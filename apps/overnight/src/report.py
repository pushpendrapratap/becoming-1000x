"""Writes the two reports of a job: brief.txt (also printed) and brief.html.

Both are built only from plan.json and state.json. Nothing is measured or decided here. The page
has no scripts and loads nothing from the network.
"""

import html
import statistics
import textwrap

import engine
import store

DEFAULT_COLOR = "#775209"
STATUS_COLORS = {"adopt": "#00634a", "reject": "#a53219"}

STYLE = """
*{box-sizing:border-box}body{background:#f4f4ee;color:#162a33;font:16px/1.48 -apple-system,BlinkMacSystemFont,sans-serif;margin:5vh auto;padding:0 22px;max-width:960px}
header,footer{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:14px}header{padding-bottom:12px;border-bottom:2px solid}
h1{color:STATUS_COLOR;font-size:34px;margin:20px 0 0}h2{font-size:17px;margin-bottom:5px}p{margin:7px 0 14px;overflow-wrap:anywhere}
section{background:white;border-left:4px solid STATUS_COLOR;padding:14px 18px;margin:18px 0}
table{width:100%;border-collapse:collapse;text-align:left;font-variant-numeric:tabular-nums}th,td{border-bottom:1px solid #c2cac8;padding:8px 5px}
th,small{color:#516168;font-size:14px}a{color:#005686}code{background:#e1e6e4;padding:5px}footer{margin-top:18px}
@media(max-width:680px){body{padding:0 10px}td{padding:5px 2px}}
.review{display:inline-block;color:white;background:#00634a;padding:10px 16px;border-radius:8px;font-weight:600;text-decoration:none}
.results{overflow-x:auto}table{min-width:600px}code{overflow-wrap:anywhere;line-height:2}
a:focus-visible,.results:focus-visible{outline:3px solid #ae4f00;outline-offset:3px}
"""


def spread(times):
    """Median [min–max], in the unit of the input."""
    if not times:
        return "—"
    return f"{statistics.median(times):.2f} [{min(times):.2f}–{max(times):.2f}]"


def screening_rows(job):
    """Yield (key, name, times, result, links). The original comes first, with an empty key."""
    state = job.state
    result = "Checks passed" if state["base_ok"] else "Incomplete"
    links = '<a aria-label="Original source" href="base.py">Source</a>'
    yield "", "Original", state["times"], result, links
    for key, candidate in state["candidates"].items():
        links = ""
        if "sha" in candidate:
            links = (
                f'<a aria-label="{key} diff" href="{key}.diff">Diff</a> · '
                f'<a aria-label="{key} source" href="{key}.py">Source</a>'
            )
        result = candidate.get("error", "Incomplete")
        if "gain" in candidate and "error" not in candidate:
            result = f"{candidate['gain']:+.1f}% · checks passed"
        yield key, candidate["name"], candidate["times"], result, links


def next_command(job, status, saved_keys):
    """The one command that makes sense next, with its heading for the page."""
    job_id = job.folder.name
    if status in ("paused", "interrupted", "queued"):
        return "Run this plan", f"./oe run {job_id} --approve"
    if saved_keys:
        key = job.state.get("best") or saved_keys[0]
        return "Re-run verification", f"./oe replay {job_id} {key} --approve"
    return "Prepare a proposal packet", f"./oe packet {job_id}"


def write_report(job):
    plan, state = job.plan, job.state
    job_id = job.folder.name
    status, reason = state["status"], state["reason"]
    if status == "running":
        # The caller holds the store lock, so nothing is running: the last runner died.
        status = "interrupted"
        reason = "Runner stopped before completion. Resume to recheck remaining work."
    best = state.get("best")
    adopted = best if status == "adopt" else None
    best_name = state["candidates"][best]["name"] if best else ""
    saved_keys = [key for key, candidate in state["candidates"].items() if "sha" in candidate]

    text_rows, html_rows = [], []
    for key, name, times, result, links in screening_rows(job):
        text_name = f"{key}  {name}" if key else name
        html_name = f"{key} &nbsp; {html.escape(name)}" if key else name
        text_rows.append(f"{text_name:<31} {spread(times):<23} {result}")
        html_rows.append(
            f"<tr><td>{html_name}</td><td>{spread(times)}</td>"
            f"<td>{html.escape(result)}</td><td>{links}</td></tr>"
        )

    fresh_text = fresh_html = "No complete fresh pairs."
    if state["pairs"]:
        before, after = zip(*state["pairs"])
        saved = f"{engine.time_saved(before, after):+.1f}%"
        weakest = f"weakest gain {min(map(engine.pair_saving, state['pairs'])):.1f}%"
        pairs = f"{len(after)}/{plan['samples']} exact pairs · {weakest}"
        times = f"{spread(before)} → {spread(after)} ms"
        fresh_text = f"Fresh   {times}\n        {saved} saved · {pairs}"
        fresh_html = f"<strong>{best} &nbsp; {saved} time saved</strong> &nbsp; {times} &nbsp; · &nbsp; {pairs}"

    heading, command = next_command(job, status, saved_keys)
    counts = f"{plan['counts']} checks / benchmark / fresh cases"
    footer = f"{state['used']:.1f}s charged · {state['attempts']} starts · $0 external · no merge"

    title = status.upper() + (f" {adopted} · {best_name}" if adopted else "")
    diffs = "  ".join(key + ".diff" for key in saved_keys)
    text = "\n".join(
        [
            title + "    /    " + plan["kind"],
            reason,
            textwrap.fill(plan["goal"], 86),
            "",
            fresh_text,
            "",
            "Screening                       Median ms [min–max]     Result",
            *text_rows,
            "",
            f"Target ≥{plan['target']}% · exact JSON · {counts}",
            footer,
            f"runs/{job_id}/   {diffs}  state.json  brief.html",
            command,
            "",
        ]
    )
    store.save(job.folder / "brief.txt", text)

    review_link = "<p>No changes applied.</p>"
    if adopted in saved_keys:
        review_link = f'<p><a class="review" href="{best}.diff">Review {best} diff →</a> &nbsp; No changes applied.</p>'
    style = STYLE.replace("STATUS_COLOR", STATUS_COLORS.get(status, DEFAULT_COLOR))
    page = f"""<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>{status.upper()} · Overnight Engineering</title>
<style>{style}</style>
<header><b>OVERNIGHT &nbsp; / &nbsp; ENGINEERING</b><span>{job_id} &nbsp; · &nbsp; {html.escape(plan['kind'])}</span></header>
<h1>{html.escape(title)}</h1>
<p><b>{html.escape(reason)}</b><br>{html.escape(plan['goal'])}</p>
{review_link}
<section>{fresh_html}</section>
<div class="results" role="region" aria-label="Screening results" tabindex="0">
<table><thead><tr><th scope="col">Screening</th><th scope="col">Median ms [min–max]</th><th scope="col">Result</th><th scope="col">Review</th></tr></thead>
<tbody>{''.join(html_rows)}</tbody></table></div>
<p><small>Positive = faster. Target ≥{plan['target']}% in screening and every fresh pair. Exact JSON · {counts}. Timings include IPC and serialization.</small></p>
<h2>{html.escape(plan['path'])} &nbsp; · &nbsp; {plan['base_sha'][:12]}</h2>
<h2>{heading}</h2><p>From the overnight tool folder · no changes to your checkout</p><code>{html.escape(command)}</code>
<footer><span>{footer}</span>
<span><a href="state.json">Log &amp; samples</a> &nbsp; <a href="plan.json">Plan</a> &nbsp; <a href="cases.json">Cases</a> &nbsp; <a href="agent.py">Agent</a></span></footer></html>"""
    store.save(job.folder / "brief.html", page)
    print(text, flush=True)

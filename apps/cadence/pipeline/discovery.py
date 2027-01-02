"""Validate one optional, self-contained activity against a checked scene of the lesson."""

import hashlib
import math
import re
from collections import Counter


def check(raw, scenes, positions, context, evaluate):
    """Only a surviving source can anchor an activity. Never accept a tutor-supplied URL or ref."""
    original = raw.get("scene") if isinstance(raw, dict) else None
    if type(original) is not int or original not in positions or positions[original] >= len(scenes):
        raise ValueError("Choose a scene by its zero-based index.")
    index = positions[original]
    scene = scenes[index]
    ref = scene.get("ref", {})
    if not ref.get("checked") or scene.get("sure") == "inferred":
        raise ValueError("Choose a scene with a verifiable passage or line.")
    if context.kind == "book":
        source = next((t for i, t, _, _ in context.passages if i == ref.get("i")), "")
        quote = ref.get("quote")
        if not quote or " ".join(quote.split()) not in " ".join(source.split()):
            raise ValueError("The complete quote must appear in the cited passage.")
    predict = _question(raw.get("predict"))
    apply = _question(raw["apply"]) if raw.get("apply") is not None else None
    if apply and apply["question"].casefold() == predict["question"].casefold():
        raise ValueError("Use a fresh case for the second question.")
    result = dict(
        scene=index,
        title=_text(raw.get("title"), 80),
        goal=_text(raw.get("goal"), 180),
        prerequisite=_text(raw.get("prerequisite"), 180),
        predict=predict,
        visual=_visual(raw.get("visual"), context, ref, evaluate),
        explain=_text(raw.get("explain"), 320),
        apply=apply,
        teach=_text(raw.get("teach"), 240),
        criteria=_list(raw.get("criteria"), 1, 4, 160),
    )
    if "decision" in raw:
        decision = raw["decision"]
        if isinstance(decision, dict):
            _optional(result, "decision", lambda: {
                key: _text(decision.get(key), 180)
                for key in ("problem", "alternative", "tradeoff", "use")
            })
    if "history" in raw:
        # A scene can pass a fuzzy citation check. History must appear verbatim.
        if context.kind == "repo":
            source = context.lines(ref["file"])[ref["line"] - 1]
        normalized = " ".join(source.split())
        if len(normalized) >= 16 and raw["history"] == normalized:
            _optional(result, "history", lambda: _text(normalized, 280))
    return result


def _optional(result, key, check_value):
    # Omit an invalid extension without losing the original checked activity.
    try:
        result[key] = check_value()
    except ValueError:
        return


def _text(value, limit, optional=False):
    # Truncation could change a condition, an answer or the meaning of a formula.
    if isinstance(value, str):
        text = " ".join(value.split())
        if (text or optional) and len(text) <= limit:
            # Types such as List<String> are ordinary text. The reader shows it all as text.
            if not re.search(r"[\x00-\x1f\ud800-\udfff]", text):
                return text
    raise ValueError(f"Use plain text up to {limit} characters.")


def _list(values, least, most, limit):
    if isinstance(values, list) and least <= len(values) <= most:
        result = [_text(value, limit) for value in values]
        if len(set(value.casefold() for value in result)) == len(result):
            return result
    raise ValueError(f"Give {least} to {most} distinct entries.")


def _question(raw):
    if not isinstance(raw, dict) or type(raw.get("answer")) is not int or raw["answer"] not in range(3):
        raise ValueError("Give a question with answer 0, 1 or 2.")
    question = dict(
        question=_text(raw.get("question"), 240),
        options=_list(raw.get("options"), 3, 3, 120),
        answer=raw["answer"],
        why=_text(raw.get("why"), 280),
        repair=_text(raw.get("repair"), 280),
    )
    if "feedback" in raw:
        _optional(question, "feedback", lambda: _list(raw["feedback"], 3, 3, 180))
    return _seated(question)


def _seated(question):
    """Put the options in an order that their own words decide.

    A tutor copies the position of the right answer from the example in its instructions, which
    the learner soon notices. The order is the same every time the same question is checked.
    """

    def place(number):
        words = f"{question['question']}\n{question['options'][number]}"
        return hashlib.sha256(words.encode()).hexdigest()

    order = sorted(range(3), key=place)
    question["answer"] = order.index(question["answer"])
    for name in ("options", "feedback"):
        if name in question:
            question[name] = [question[name][number] for number in order]
    return question


def _fork(raw, steps):
    if not isinstance(raw, dict) or not isinstance(raw.get("steps"), list) or len(raw["steps"]) != len(steps):
        raise ValueError("Give the changed state for each original step.")
    changes = [_text(detail, 180) for detail in raw["steps"]]
    if changes == [step["detail"] for step in steps]:
        raise ValueError("Show at least one change.")
    return dict(change=_text(raw.get("change"), 140), steps=changes)


def _visual(raw, context, ref, evaluate):
    kind = raw.get("kind") if isinstance(raw, dict) else None
    if kind == "sequence" or (kind == "trace" and context.kind == "repo"):
        steps = raw.get("steps")
        if not isinstance(steps, list) or not 2 <= len(steps) <= 6:
            raise ValueError("Give two to six steps.")
        if not all(isinstance(step, dict) for step in steps):
            raise ValueError("Each step needs a label and detail.")
        visual = dict(
            kind=kind,
            steps=[
                dict(label=_text(step.get("label"), 40), detail=_text(step.get("detail"), 180))
                for step in steps
            ],
        )
        if "fork" in raw:
            _optional(visual, "fork", lambda: _fork(raw["fork"], visual["steps"]))
        return visual
    if kind == "duel" or (kind == "lab" and context.kind == "book"):
        return _lab(raw, evaluate)
    if context.kind == "book":
        passage = next((text for number, text, _, _ in context.passages if number == ref.get("i")), None)
        if passage is None:
            raise ValueError("Choose a scene with a matching passage.")
        if kind == "compare":
            return _comparison(raw, passage)
        text = passage.casefold()
        if kind == "tiles" and (
            ("hypotenuse" in text and "squar" in text)
            or re.search(r"pythagor(?:ean|as[’']?s?)\s+theorem|a²\s*\+\s*b²\s*=\s*c²", text)
        ):
            return dict(kind=kind)
    raise ValueError("Choose a visual supported by this source.")


def _number(value):
    # The reader uses double precision. Exclude booleans, infinities and huge integers.
    if type(value) not in (float, int) or not -(2**53 - 1) <= value <= 2**53 - 1:
        raise ValueError("Use finite numbers in the reader's range.")
    return value


def numbers(text):
    """How often each number stands in text, also with a unit glued to it, as in 200ms or 16GB."""
    tokens = re.findall(
        r"(?<![\w.])[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?(?![\d_]|\.\d|,\d{3})",
        text.replace("−", "-"),
    )
    return Counter(float(token.replace(",", "")) for token in tokens)


def _comparison(raw, passage):
    labels = _list(raw.get("labels"), 2, 6, 40)
    values = raw.get("values")
    if not isinstance(values, list) or len(values) != len(labels):
        raise ValueError("Give one measurement per label.")
    # Only the cited passage counts. Finding the figures cannot prove the interpretation.
    if not Counter(map(_number, values)) <= numbers(passage):
        raise ValueError("Copy all measurements from the same cited passage.")
    return dict(
        kind="compare", labels=labels, values=values, unit=_text(raw.get("unit"), 40),
        condition=_text(raw.get("condition"), 180),
    )


def _lab(raw, evaluate):
    low, high, step, start = (_number(raw.get(key)) for key in ("min", "max", "step", "value"))
    if not low <= start <= high or not low < high or step <= 0:
        raise ValueError("Use an increasing slider range containing the starting value.")
    count = (high - low) / step
    if not math.isfinite(count) or not 1 <= round(count) <= 200 or abs(count - round(count)) > 1e-8:
        raise ValueError("Use an increasing range with at most 200 intervals.")
    duel = raw["kind"] == "duel"
    formulas = _list(raw.get("exprs"), 2, 2, 160) if duel else [_text(raw.get("expr"), 160)]
    for expr in formulas:
        if not expr.isascii() or re.search(r",\s*\)|\)\s*\(", expr):
            raise ValueError("Use a formula in x.")
    # Check every selectable value, including both strategies at the same input.
    ticks = [float(format(low + i * step, ".12g")) for i in range(round(count) + 1)]
    if ticks[0] != low or ticks[-1] != high or start not in ticks or len(set(ticks)) != len(ticks):
        raise ValueError("Choose a step that lands on the starting value and both endpoints.")
    curves = [tuple(evaluate(expr, {"x": x}, finite=True) for x in ticks) for expr in formulas]
    if all(len(set(curve)) == 1 for curve in curves) or len(set(curves)) != len(formulas):
        raise ValueError("Choose distinct formulas and show a change as the input varies.")
    fields = dict(exprs=formulas, labels=_list(raw.get("labels"), 2, 2, 40)) if duel else dict(expr=formulas[0])
    return dict(
        kind=raw["kind"], min=low, max=high, step=step, value=start, **fields,
        variable=_text(raw.get("variable"), 40),
        unit=_text(raw.get("unit", ""), 40, optional=True),
        condition=_text(raw.get("condition"), 180),
    )

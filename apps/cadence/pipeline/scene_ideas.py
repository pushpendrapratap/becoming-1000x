"""Check pictures of ideas in time and in argument: a timeline, an argument, a quoted passage, levels.

lesson_format.py calls these like its own kinds. WHEN and FORMAT tell a tutor when to choose a kind
and how to write it. reader/scenes-ideas.js draws them.

A problem that is noted makes the tutor answer once more, which costs the learner time. So whatever
can be understood is put right without a word, and a note says only what was lost or what the tutor
has to decide. What is let through here has room on the page. Only an argument whose five to seven
parts hang on each other in a long row, and have long texts, can lose the end of a few there.
"""

import datetime
import math
import re
from calendar import month_abbr, month_name
from difflib import SequenceMatcher

import stated
from scene_tools import (
    SIGNS, Unusable, clean_key, clean_text, elements, finite_number, not_in_the_source, short_text, tidy_number,
)

WHEN = """\
- timeline: when it matters how long things took or how far apart they were: the years of an era or
  a life, the days of a case, the milliseconds of a request. If only the order matters: sequence.
- argument: when somebody claims something and the question is whether it holds: philosophy, law, a
  disputed thesis, a design decision. It shows what supports the claim and what attacks it.
- passage: when the exact words matter: a close reading of a few sentences of a novel, a statute or
  a historical source. Only for books.
- nest: when things lie inside each other: organism, organ, cell, protein; constitution, act,
  section; cluster, topic, record. Each step goes one level further in.
"""

FORMAT = """\
timeline: one to ten "events" on a true scale. "at" is a number in "unit": year, day, ms, million
years or another. Before our era is negative: -44. With "year", a month is "1815-04" and a day
"1815-04-10". "until" makes an event last: an end from the source, or "until": "open" if none is
stated. Up to four "lanes" separate parallel events, which then name their "lane". "links" lead
from a cause to its later effect, and steps show them as "from>to". A label has up to 32
characters, a "note" up to 60. The date stands beside the label, so labels omit it. Take every
date from the source. Show one or two events per step.
  {"kind": "timeline", "unit": "year", "from": 1790, "to": 1990,
   "events": [{"k": "jenner", "at": 1796, "label": "First vaccination", "note": "with matter from a cowpox sore"},
    {"k": "campaign", "at": 1967, "until": 1977, "label": "Worldwide campaign"}],
   "links": [{"from": "jenner", "to": "campaign", "label": "made possible"}],
   "steps": [{"say": "…", "show": ["jenner"]}, {"say": "…", "show": ["campaign"]},
    {"say": "…", "show": ["jenner>campaign"]}]}

argument: a "claim" and one to seven "parts". "of" names what a part belongs to, such as the claim.
A reason, evidence or an assumption holds it up. An objection or a reply weakens it. Only with
"strikes": true does it refute: what is struck holds nothing up, and a claim with nothing under it
sinks. Strike only if the source treats the point as refuted. "by" names who argues. A text has up
to 110 characters, with five parts 80, six 60, seven 50. "weigh" judges: it "holds", is "weak"
or "open".
  {"kind": "argument", "claim": {"k": "close", "text": "The town should close Mill Street to cars."},
   "parts": [{"k": "safe", "role": "reason", "of": "close", "text": "Children cross it on their way to school."},
    {"k": "vans", "role": "objection", "of": "safe", "text": "Cars would only move to the next street."},
    {"k": "school", "role": "reply", "of": "vans", "text": "No school stands on the next street."}],
   "steps": [{"say": "…", "show": ["close", "safe"]}, {"say": "…", "show": ["vans"]},
    {"say": "…", "show": ["school"], "weigh": "close", "as": "holds"}]}

passage: 12 to 90 consecutive words of the book as "quote", copied exactly. They are looked up there
and take the place of "ref". Choose a place where the wording does the work. One to five "marks"
underline "words", copied exactly from the quote. The "note" beside them, up to 90 characters, says
what these words do here. Let the learner read first, in a step that shows nothing. Then show one mark
per step. "by" names the speaker, if the source does. Not for a repository.
  {"kind": "passage", "quote": "Queues help workers process traffic when demand grows faster than capacity.",
   "marks": [{"k": "when", "words": "when demand grows faster",
    "note": "A condition: without it a queue is only one more place to wait."}],
   "steps": [{"say": "…", "show": []}, {"say": "…", "show": ["when"]}]}

nest: two to five "levels", the outermost first, each inside the one before. "also" names up to three
things that lie beside it there. A label or name has up to 32 characters, a "note" up to 60: what the
level is or does. A step that shows a level moves the camera into it, so show one level per step. To
go back out, show an outer level again.
  {"kind": "nest", "levels": [{"k": "heart", "label": "Heart", "note": "a pump as large as your fist"},
    {"k": "cell", "label": "Muscle cell", "note": "shortens when calcium floods in", "also": ["Nerve endings"]},
    {"k": "myosin", "label": "Myosin", "note": "a protein that grips, bends and lets go", "also": ["Actin", "Mitochondria"]}],
   "steps": [{"say": "…", "show": ["heart"]}, {"say": "…", "show": ["cell"]}, {"say": "…", "show": ["myosin"]}]}
"""

# How many characters stay readable where the page puts them.
EVENT, EVENT_NOTE, LANE, LINK, UNIT = 32, 60, 20, 28, 24
CLAIM, PART, BY = 120, {5: 80, 6: 60, 7: 50}, 30
MARK_NOTE, LEVEL, LEVEL_NOTE = 90, 32, 60
PASSAGE_WORDS, PASSAGE_LENGTH = 90, 620


def _entries(raw):
    """A list of things. A tutor with only one of them may leave out the brackets."""
    return raw if isinstance(raw, list) else [raw] if isinstance(raw, (dict, str)) else []


def _key_finder(things, root=None):
    """A function that gives the key of a thing, named by its key or, as a slip, by its label."""
    names = {thing["label"].casefold(): thing["k"] for thing in reversed(things) if "label" in thing}
    keys = {thing["k"] for thing in things} | ({root} if root else set())

    def find(value):
        key = clean_key(value)
        if key in keys:
            return key
        return root if root and key == "claim" else names.get(clean_text(value, 200).casefold())

    return find


# ---- timeline

# Words for an end that has not come or is not known. The page then draws the bar to the end of the scale.
ONGOING = re.compile(r"open|ongoing|on-going|continuing|continues|present|now|today|unknown", re.I)


def _end(made):
    """The last moment of an event that is known. Of one that goes on, that is its beginning."""
    until = made.get("until", made["at"])
    return made["at"] if until == "open" else until


BEFORE_OUR_ERA = r"\bb\.?\s?c\b|\bbce\b"
# A unit that counts backwards from today. reader/scenes-ideas.js has the same rule.
AGO = re.compile(r"\sago$|^mya$", re.I)
MONTH = re.compile(r"\b(?:" + "|".join(f"{name[:3]}(?:{name[3:]})?" for name in month_name[1:]) + r"|sept)\b", re.I)


def _moment(value, in_years=False):
    """A point in time as a number. Understands 1796, "44 BCE", "c. 1450" and "14 ms".

    On a scale of years a month or a day is a part of its year: April 1815 is 1815.2917, the middle of the
    month. monthOf and dayOf in scenes-ideas.js turn that back into words.
    """
    number = finite_number(value)
    if number is not None or not isinstance(value, str):
        return number
    # A comma before exactly three digits separates thousands. Before one or two it is a decimal comma.
    text = re.sub(r"(?<=\d)(?<!\b0),(?=\d{3}(?!\d))", "", value.replace("−", "-"))
    if in_years and (date := _date(text)) is not None:
        return date
    if in_years and (year := _years_ago(text)) is not None:
        return year
    text = re.sub(r"(?<![\d.,])(\d+),(\d{1,2}|(?<=\b0,)\d+)(?![\d,])", r"\1.\2", text)
    found = re.search(r"(?<!\d)-?\d{1,15}(?:\.\d+)?", text)
    if not found or re.search(r"centur|millenn|decade|\d:\d", text, re.I):  # 14:05 is no number
        return None
    number = tidy_number(float(found.group()))
    return -abs(number) if re.search(BEFORE_OUR_ERA + r"|\bago\b", text, re.I) else number


YEARS_AGO = re.compile(r"(\d+(?:\.\d+)?)\s*(thousand|million|billion)?\s+years?\s+ago\b", re.I)


def _years_ago(text):
    """On a scale of years "10,000 years ago" is counted from today, or None for a text that says no such thing."""
    found = YEARS_AGO.search(text)
    if not found:
        return None
    size = {None: 1, "thousand": 1e3, "million": 1e6, "billion": 1e9}[found[2] and found[2].lower()]
    year = datetime.date.today().year - float(found[1]) * size
    return tidy_number(year if year > 0 else year - 1)  # there was no year 0


def _stretch(written, start):
    """The end of a stretch that stands in one text, as in "1914-1918" or "1914-18", or None."""
    found = re.fullmatch(r"\s*(\d{3,4})\s*(?:-|–|—|to)\s*(\d{2}|\d{3,4})(\s*(?:BCE|BC|CE|AD))?\s*", str(written))
    if not found:
        return None
    first, last, era = found.groups()
    if len(last) == 2:
        # "1914-08" is a month, and so is every other number up to 12.
        if len(first) != 4 or int(last) <= 12:
            return None
        last = first[:2] + last
    end = _moment(last + (era or ""))
    return end if end > start else None


def _date(text):
    """The moment of "1815-04", "1815-04-10", "April 1815" or "15 March 44 BCE" on a scale of years, or None."""
    digits = re.fullmatch(r"\s*(-?\d{3,4})-(\d\d?)(?:-(\d\d?))?\s*", text)
    if digits:
        year, month, day = (int(part or 0) for part in digits.groups())
    else:
        named = MONTH.search(text)
        year = re.search(rf"\d+(?=\s*(?:{BEFORE_OUR_ERA}))|\d{{3,}}", text, re.I)
        if not named or not year:
            return None
        month = list(month_abbr).index(named[0][:3].capitalize())
        rest = re.search(r"\d+", text[: year.start()] + " " + text[year.end() :])
        year, day = int(year[0]), int(rest[0]) if rest else 0
        if re.search(BEFORE_OUR_ERA, text, re.I):
            year = -year
    if not 1 <= month <= 12 or day > 31:
        return None  # "1914-18" is a war, and not a month
    return round(year + (month - 1 + ((day - 0.4) / 31 if day else 0.5)) / 12, 4)


def _month_and_day(moment):
    """The month from 1 to 12 and the day of a moment that _date made. A day of 0 is not known, and a month neither."""
    month, part = divmod(moment % 1 * 12, 1)
    if not moment % 1:
        return 0, 0
    return int(month) + 1, 0 if abs(part - 0.5) < 0.0015 else round(part * 31 + 0.4)


def _written(moment, in_years):
    """A moment in the words of a note to the tutor."""
    if not in_years:
        return str(moment)
    year, (month, day) = math.floor(moment), _month_and_day(moment)
    date = [str(day)] * bool(day) + [month_abbr[month]] * bool(month) + [str(abs(year))] + ["BCE"] * (year < 0)
    return " ".join(date)


# A year beside its era, in capital letters only. Neither "14 ad clicks" nor "In AD 5 years pass" names a date.
ERA = re.compile(
    r"\b(?:AD|CE|A\.D\.|C\.E\.)\s?(\d+)\b(?![.,]\d|\s+years?\b)"
    r"|(?<![\d.,])(\d+)\s?(?:AD\b|CE\b|A\.D\.|C\.E\.)|(?<![\d.,])(\d+)\s?(?:BCE?\b|B\.C\.)"
)
FIRST_CENTURY = re.compile(r"\b(?:first|1st) century (?:AD\b|CE\b|A\.D\.|C\.E\.)", re.I)


def _years_with_era(text):
    """The years that stand beside their era in a text. Those before ours are negative."""
    return {-int(before) if before else int(behind or ahead) for behind, ahead, before in ERA.findall(text)}


def _are_dates(raw, scene, context):
    """Whether years are those of a calendar. The years of a life, a loan or a forest count from its start.

    Small numbers can be either, and then they are written as "Year 14", which is true of both. A date has a month,
    or its era is named: beside it, or around all of the line as in "Rome, 27 BCE to 68 CE".
    """
    events = [entry for entry in _entries(raw.get("events")) if isinstance(entry, dict)]
    if any(_date(str(entry.get(key, ""))) is not None for entry in events for key in ("at", "from", "until", "to")):
        return True
    moments = [moment for made in scene["events"] for moment in (made["at"], _end(made))]
    years = {math.floor(moment) for moment in moments}
    low, high = min(scene["from"], *moments), max(scene["to"], *moments)
    named = _years_with_era(str(raw)) | ({1, 100} if FIRST_CENTURY.search(str(raw)) else set())
    if years & named or (len(named) > 1 and min(named) <= low and high <= max(named)):
        return True
    if 0 in years:
        # No calendar has a year 0. Years before it count as well, as in the five years before and after a merger.
        return low < 0 and max(-low, high) > 120
    if low < 0 or high > 120:
        return True
    return context.kind == "book" and bool(years & _years_with_era(context.source_text()))


def _timeline(raw, scene, context, notes):
    """Moments and stretches of time on one true scale, and what led to what."""
    scene["unit"] = unit = clean_text(raw.get("unit"), UNIT) or "year"
    in_years = bool(re.fullmatch(r"years?", unit, re.I))
    ago = bool(AGO.search(unit))
    counted = {}  # the moments counted back from today, each with the number that the tutor wrote
    listed = [lane if isinstance(lane, dict) else dict(label=lane) for lane in _entries(raw.get("lanes"))]
    lanes = [clean_text(lane.get("label"), 200) for lane in listed]
    by_key = {clean_key(lane.get("k")): i for i, lane in enumerate(listed) if clean_key(lane.get("k"))}

    def lane_of(entry, label):
        """The number of the lane that an event names. A lane that was not listed is added."""
        named = entry.get("lane")
        if finite_number(named) in range(len(lanes)):
            return int(named)
        name = clean_text(named, 200)
        if clean_key(named) in by_key:
            return by_key[clean_key(named)]
        for i, lane in enumerate(lanes):
            if name and lane.casefold() == name.casefold():
                return i
        if name:
            lanes.append(name)
            return len(lanes) - 1
        if lanes:
            notes.add(f"The event “{label}” names no lane. Give it one of: {', '.join(lanes)}.")
        return 0

    def event(entry, position):
        if not isinstance(entry, dict):
            return None
        label = short_text(entry.get("label"), EVENT, notes, "The label")
        at = _moment(entry.get("at", entry.get("from")), in_years)
        if label and at is None:
            notes.add(f"The event “{label}” has no time. Give “at” as a number in the unit “{unit}”.")
        if not label or at is None:
            return None
        written = entry.get("until", entry.get("to"))
        goes_on = isinstance(written, str) and bool(ONGOING.fullmatch(written.strip()))
        until = None if goes_on else _moment(written, in_years)
        if written is None and in_years:
            until = _stretch(entry.get("at"), at)
        if until is None and not goes_on and written not in (None, ""):
            notes.add(f"The “until” of “{label}” is no time. Give a number, or \"open\" if it goes on.")
        if ago:  # 252 lies before 66
            at, until = -abs(at), until if until is None else -abs(until)
        for text, moment in ((entry.get("at"), at), (written, until)):
            found = in_years and YEARS_AGO.search(re.sub(r"(?<=\d),(?=\d{3})", "", str(text)))
            if found:
                counted[moment] = tidy_number(float(found[1]))
        start, end = sorted([at, at if until is None else until])
        made = dict(k=clean_key(entry.get("k")), at=start, label=label, lane=lane_of(entry, label))
        if goes_on:
            made["until"] = "open"
        elif end > start:
            made["until"] = end
        note = short_text(entry.get("note"), EVENT_NOTE, notes, "The note")
        if note:
            made["note"] = note
        return made

    events = scene["events"] = elements(raw.get("events"), notes, "events", 1, 10, event)
    _keep_lanes(scene, lanes, notes)
    _set_scale(raw, scene, in_years, notes)
    if in_years and not _are_dates(raw, scene, context):
        scene["dates"] = False
    moments = [made["at"] for made in events]
    if re.fullmatch(r"(thousand|million|billion)s? years?", unit, re.I) and min(moments) >= 0 < max(moments):
        later = next(made for made in events if made["at"] > 0)
        notes.add(
            f"“{later['label']}” at {later['at']} {unit} lies after today. What lies before today is negative,"
            f" such as -{later['at']}."
        )
    if in_years and "dates" not in scene and 0 in moments and min(moments) < 0:
        notes.add("There was no year 0. Write 1 BCE as -1 and 1 CE as 1.")
    if context.kind == "book":
        not_in_the_source("dates" if in_years else "times", _untold(events, in_years, context, counted), scene, notes)
    links = _links(raw.get("links"), events, notes)
    if links:
        scene["links"] = links

    def crowd(raw_step, step, notes):
        """The notes of a step stand under the picture in four lines of about 45 characters."""
        noted = [made for made in events if made["k"] in step["show"] and "note" in made]
        lines = sum(-(-len(f"{made['label']}: {made['note']}") // 45) for made in noted)
        if len(noted) > 1 and lines > 4:
            notes.add(
                f"A step shows {len(noted)} events, and their notes do not fit together. "
                "Shorten them or show fewer events."
            )

    return [made["k"] for made in events + links], dict(is_diagram=True, extra=crowd)


def _untold(events, in_years, context, counted):
    """The moments that the book neither states nor lets its readers work out, in the words of a note.

    A book says "three years later", "1914-18", "in the 18th century" or "on the next day", and a tutor is right
    to turn that into numbers. So a moment also counts as told if a number of the book leads to it from another.
    """
    text = context.source_text()
    known = stated.Numbers(text)
    lengths, years, centuries = known, [], False
    english = len(re.findall(r"\bthe\b", text, re.I)) > len(text) / 500  # only then are the names of months known
    if in_years:
        lengths = {number for number in known if number % 1 == 0}
        years = [number for number in lengths if number > 99]
        centuries = bool(re.search("centur", text, re.I))
        if re.search(r"\b(a|next|following|previous) year\b", text, re.I):
            lengths.add(1)
        for word, size in (("decade", 10), ("centur", 100)):
            if re.search(word, text, re.I):
                lengths |= {size} | {number * size for number in lengths if number < 30}

    def size_of(moment):
        return abs(math.floor(moment) if in_years else moment)

    def told(moment):
        month, day = _month_and_day(moment) if in_years else (0, 0)
        if month and english and not re.search(rf"\b({month_name[month]}|{month_abbr[month]})\b", text, re.I):
            return False
        if day and day not in known:
            return False
        size = counted.get(moment, size_of(moment))  # the book says how long ago, and not in which year
        # Small numbers are often counted and not printed: the days of a week, the years of a plan.
        if size in known or size in range(13):
            return True
        last_digits = size % 100 in known and any(size // 100 == year // 100 for year in years)
        return last_digits or centuries and size % 50 in (0, 1)

    moments = list(dict.fromkeys(at for made in events for at in (made["at"], _end(made))))
    left = [moment for moment in moments if not told(moment)]
    starts = [size_of(moment) for moment in moments if moment not in left] + years
    whole = [moment for moment in left if not in_years or moment % 1 == 0]  # a month does not follow from a length
    while more := [moment for moment in whole if any(abs(abs(moment) - start) in lengths for start in starts)]:
        starts += map(abs, more)
        whole = [moment for moment in whole if moment not in more]
        left = [moment for moment in left if moment not in more]
    return [_written(moment, in_years) for moment in left]


def _keep_lanes(scene, lanes, notes):
    """Store the lanes that events are in. Without room for all of them the events share one line."""
    used = sorted({made["lane"] for made in scene["events"]})
    if len(used) > 4:
        notes.add(f"It has {len(used)} lanes. Use at most 4.")
    if not lanes or len(used) > 4:
        for made in scene["events"]:
            del made["lane"]
        return
    scene["lanes"] = [short_text(lanes[i], LANE, notes, "The lane") for i in used]
    for made in scene["events"]:
        made["lane"] = used.index(made["lane"])


def _set_scale(raw, scene, in_years, notes):
    """From where to where the scale goes. It always covers every event."""
    first = min(made["at"] for made in scene["events"])
    last = max(map(_end, scene["events"]))
    asked = [_moment(raw.get(end), in_years) for end in ("from", "to")]
    if AGO.search(scene["unit"]):
        asked = [moment if moment is None else -abs(moment) for moment in asked]
    low, high = sorted([first if asked[0] is None else asked[0], last if asked[1] is None else asked[1]])
    beyond = [
        made
        for made in scene["events"]
        if high > low and not low - (high - low) / 4 <= made["at"] <= high + (high - low) / 4
    ]
    if beyond and None not in asked:
        far = beyond[0]
        notes.add(
            f"“{far['label']}” at {_written(far['at'], in_years)} lies far outside the scale"
            f" from {_written(low, in_years)} to {_written(high, in_years)}."
            " Check the number or widen the scale."
        )
    if last - first > 0 and high - low > 8 * (last - first):
        # On such a scale all events would lie on one spot.
        low, high = first, last
    low, high = min(low, first), max(high, last)
    scene["from"], scene["to"] = (low, high) if high > low else (low - 1, high + 1)


def _links(raw, events, notes):
    """Which event led to which. Each link has the key that a step names it by."""
    find, links = _key_finder(events), []
    # What goes on can still be the effect of anything later.
    times = {made["k"]: (made["at"], math.inf if made.get("until") == "open" else _end(made)) for made in events}
    for entry in _entries(raw):
        if isinstance(entry, str):
            ends = re.split(r"\s*-?>\s*", entry)
            entry = dict(zip(("from", "to"), ends))
        if not isinstance(entry, dict):
            continue
        cause, effect = find(entry.get("from")), find(entry.get("to"))
        if not cause or not effect or cause == effect:
            shown = " to ".join(f"“{clean_text(entry.get(end), 24)}”" for end in ("from", "to"))
            notes.add(f"A link leads from {shown}. Both must be keys of two events.")
            continue
        key = f"{cause}>{effect}"
        if key in [link["k"] for link in links]:
            continue
        if times[cause][0] > times[effect][1]:
            notes.add(f"The link {key} goes back in time. A link leads from a cause to its later effect.")
        links.append({"k": key, "from": cause, "to": effect})
        label = short_text(entry.get("label"), LINK, notes, "The name of a link")
        if label:
            links[-1]["label"] = label
    if len(links) > 6:
        notes.add(f"It has {len(links)} links. Use at most 6.")
    return links[:6]


# ---- argument

ROLES = {
    "reason": "reason premise support pro because",
    "evidence": "evidence proof fact data example observation",
    "assumption": "assumption warrant presupposition",
    "objection": "objection attack counter counterargument criticism con",
    "reply": "reply rebuttal answer response defence defense",
}
VERDICTS = {
    "holds": "holds hold stands true strong",
    "weak": "weak fails false refuted",
    "open": "open undecided unclear",
}


def _meant(words, value):
    """Which of these words a tutor meant, who may have used another one for the same."""
    value = clean_text(value, 40).casefold()
    return next((word for word, same in words.items() if value and value in same.split()), None)


def _argument(raw, scene, context, notes):
    """A claim and the parts that hold it up or speak against it: a tree that grows from the claim."""
    claim = raw.get("claim") if isinstance(raw.get("claim"), dict) else dict(text=raw.get("claim"))
    words = short_text(claim.get("text") or claim.get("label"), CLAIM, notes, "The claim")
    if not words:
        raise Unusable("It needs a “claim” with a “k” and a “text”.")
    root = clean_key(claim.get("k")) or "claim"
    scene["claim"] = dict(k=root, text=words)
    entries = [entry for entry in _entries(raw.get("parts")) if isinstance(entry, dict)]
    longest = PART.get(min(len(entries), 7), 110)

    def part(entry, position):
        words = short_text(entry.get("text") or entry.get("label"), longest, notes, f"With {len(entries)} parts, the text")
        if not words:
            return None
        role = _meant(ROLES, entry.get("role"))
        if not role:
            notes.add(f"“{clean_text(words, 40)}” needs a role: reason, evidence, assumption, objection or reply.")
        key = clean_key(entry.get("k"))
        made = dict(k="" if key == root else key, role=role or "reason", of=entry.get("of"), text=words)
        by = short_text(entry.get("by"), BY, notes, "The name")
        if by:
            made["by"] = by
        made["strikes"] = entry.get("strikes")
        return made

    parts = scene["parts"] = elements(entries, notes, "parts", 1, 7, part)
    _plant(parts, root, notes)
    _strikes(parts, notes)
    keys = [root, *(made["k"] for made in parts)]
    named = {clean_key(key) for step in _entries(raw.get("steps")) if isinstance(step, dict)
             for key in _entries(step.get("show"))}
    on = set()

    def weigh(raw_step, step, notes):
        """What a step judges. It also says so when that cannot be true of what stands there by then."""
        if not on and named and root not in named:
            step["show"].insert(0, root)
        judged, verdict = raw_step.get("weigh"), raw_step.get("as")
        if isinstance(judged, dict):
            judged, verdict = judged.get("k"), judged.get("as", verdict)
        if judged is not None or verdict is not None:
            key = root if judged is None or judged == "claim" else clean_key(judged)
            if key not in keys:
                notes.add(f"A step weighs “{clean_text(judged, 24)}”, which is not in this argument.")
            elif not _meant(VERDICTS, verdict):
                notes.add(f"A step weighs “{key}”. Its “as” must be “holds”, “weak” or “open”.")
            else:
                step["weigh"], step["as"] = key, _meant(VERDICTS, verdict)
        for key in [*step["show"], step.get("weigh", root)]:
            # The page shows a part together with what it belongs to.
            while key != root and key not in on:
                on.add(key)
                key = next(made["of"] for made in parts if made["k"] == key)
        on.add(root)
        if step.get("as") == "holds" and _standing(parts, step["weigh"], on) != "whole":
            notes.add(f"A step says that “{step['weigh']}” holds, but what strikes it is not answered by then.")

    return keys, dict(extra=weigh)


def _plant(parts, root, notes):
    """Give every part its place in the tree. Changes their "of" and, for a reply to nothing, the role."""
    find, role_of = _key_finder(parts, root), {made["k"]: made["role"] for made in parts}

    def before(part, role):
        """The last part of this role that stands before this one, or the claim."""
        earlier = parts[: parts.index(part)]
        return next((made["k"] for made in reversed(earlier) if made["role"] == role), root)

    for part in parts:
        goal, named = find(part["of"]), clean_text(part["of"], 24)
        if goal in (None, part["k"]):
            if named:
                notes.add(f"“{part['k']}” is “of” “{named}”, which is no other part and not the claim.")
            elif part["role"] == "objection":
                notes.add(f"The objection “{part['k']}” needs an “of” that says what it attacks.")
            usual = {"reply": "objection", "evidence": "reason"}.get(part["role"])
            goal = before(part, usual) if usual else root
        part["of"] = goal
    goals = {made["k"]: made["of"] for made in parts}
    for part in parts:
        seen, key = set(), part["k"]
        while key != root and key not in seen:
            seen.add(key)
            key = goals[key]
        if key != root:
            notes.add(f"“{part['k']}” belongs to itself by a detour. Every part must lead to the claim.")
            part["of"] = goals[part["k"]] = root
        elif len(seen) > 4:
            notes.add(f"“{part['k']}” stands {len(seen)} levels under the claim. Use at most four.")
    for part in parts:
        if part["role"] != "reply" or role_of.get(part["of"]) == "objection":
            continue
        # A reply may name what was attacked and not the attack.
        attacks = [made["k"] for made in parts if made["of"] == part["of"] and made["role"] == "objection"]
        if role_of.get(part["of"]) == "reply":
            part["role"] = "objection"
        elif attacks:
            part["of"] = attacks[-1]
        else:
            notes.add(f"The reply “{part['k']}” answers no objection. Its “of” must name one.")
            part["role"] = "reason"


def _strikes(parts, notes):
    """Keep "strikes" only as true, and only where something is attacked. Without it a part only weakens."""
    for part in parts:
        written = part.pop("strikes")
        word = str("" if written is None else written).strip().casefold()
        if part["role"] not in ("objection", "reply"):
            continue
        if word in ("true", "yes", "1"):
            part["strikes"] = True
        elif word not in ("", "false", "no", "0"):
            notes.add(f"The “strikes” of “{part['k']}” must be true or false. Write true only if it is refuted.")


def _standing(parts, key, on):
    """Whether a part does its work: "whole", "cut" by a strike or "bare" of its support.

    The page has the same rule, `standing` in reader/scenes-ideas.js, and the tests compare both.
    """
    under = [made for made in parts if made["of"] == key and made["k"] in on]
    whole = {made["k"]: _standing(parts, made["k"], on) == "whole" for made in under}
    if any(whole[made["k"]] for made in under if made.get("strikes")):
        return "cut"
    if not all(whole[made["k"]] for made in under if made["role"] == "assumption"):
        return "bare"
    props = [whole[made["k"]] for made in under if made["role"] in ("reason", "evidence")]
    return "whole" if not props or any(props) else "bare"


# ---- passage

_WORD = re.compile(rf"[{SIGNS}]|[^\W_](?:[^\W_{SIGNS}]|\u00ad|['\u2018\u2019\u02bc`](?=[^\W_]))*")


def _words(text):
    """The words of a text with their places: [(word, start, end)]. Case and kinds of apostrophe do not count."""
    return [
        (re.sub("[\u2018\u2019\u02bc`]", "'", found.group().replace("\u00ad", "")).lower(), *found.span())
        for found in _WORD.finditer(text)
    ]


def _find(wanted, there):
    """Where these words stand among others: (first, end, share of them that is there), or None.

    Single words may differ, because a tutor sometimes smooths what it copies.
    """
    longest = SequenceMatcher(None, wanted, there, autojunk=False).find_longest_match()
    if not longest.size:
        return None
    low = max(0, longest.b - longest.a - 4)
    near = there[low : longest.b - longest.a + len(wanted) + 4]
    blocks = SequenceMatcher(None, wanted, near, autojunk=False).get_matching_blocks()[:-1]
    first, last = blocks[0], blocks[-1]
    start = max(0, first.b - first.a)
    end = min(len(near), last.b + len(wanted) - last.a)
    return low + start, low + end, sum(block.size for block in blocks) / len(wanted)


_STOPS = ".,;:!?…。，、；：！？"


def _with_marks(text, start, end):
    """A stretch of text together with the quotation marks and the punctuation that touch it."""
    while start and text[start - 1] in "“‘«„\"'([「『《（":
        start -= 1
    while end < len(text) and text[end] in _STOPS + "”’»\"')]」』》）":
        end += 1
    return start, end


def _passage(raw, scene, context, notes):
    """A few sentences of the book in its own words, and the words in them that are looked at."""
    if context.kind != "book":
        raise Unusable("A repository has no passages to read closely. Use “code” for its lines.")
    ref = raw.get("ref")
    asked = clean_text(raw.get("quote") or (ref.get("quote") if isinstance(ref, dict) else ref), 10_000)
    place = context.find_quote(asked)
    if place is None:
        raise Unusable("Its “quote” is not in the source. Copy 12 to 90 consecutive words exactly.")
    scene["quote"], scene["ref"] = _from_the_book(asked, place, context, notes)
    words = _words(scene["quote"])

    def mark(entry, position):
        if not isinstance(entry, dict):
            return None
        asked = clean_text(entry.get("words") or entry.get("text"), 10_000)
        wanted = [word for word, *_ in _words(asked)]
        found = _find(wanted, [word for word, *_ in words]) if wanted else None
        if not found or found[2] < 0.75:
            notes.add(f"The words “{clean_text(asked, 60)}” are not in the quote. Copy them exactly from it.")
            return None
        start, end = words[found[0]][1], words[found[1] - 1][2]
        while end < len(scene["quote"]) and not asked[-1].isalnum() and scene["quote"][end] in _STOPS:
            end += 1
        made = dict(k=clean_key(entry.get("k")), words=scene["quote"][start:end], at=start)
        note = short_text(entry.get("note"), MARK_NOTE, notes, "The note")
        if note:
            made["note"] = note
        return made

    marks = scene["marks"] = elements(raw.get("marks"), notes, "marks", 1, 5, mark)
    by = clean_text(raw.get("by"), 60)
    # Whoever says it must be named in the book. A wrong name would be worse than none.
    if by and all(word in context.positions for word, *_ in _words(by) if len(word) > 2 or re.match(f"[{SIGNS}]", word)):
        scene["by"] = by
    return [made["k"] for made in marks], {}


def _from_the_book(asked, place, context, notes):
    """The quotation as it is printed, never as the tutor typed it, and the ref that proves it.

    It may run over the end of a paragraph, which is a line break then.
    """
    near = range(max(0, place - 1), min(len(context.passages), place + 4))
    there = [(word, i, start, end) for i in near for word, start, end in _words(context.passages[i][1])]
    wanted = [word for word, *_ in _words(asked)]
    first, end, _ = _find(wanted, [word for word, *_ in there])
    found = there[first:end]
    if len(found) < 8:
        raise Unusable(f"Its “quote” has {len(found)} words. Copy 12 to 90 consecutive words.")
    size, most = 0, 0
    for _, _, start, stop in found[:PASSAGE_WORDS]:
        size += stop - start + 1
        most += size <= PASSAGE_LENGTH
    if most < len(found):
        notes.add(f"Its “quote” has {len(found)} words, which is too long for the page. Use at most {PASSAGE_WORDS}.")
        ends = [n for n in range(8, most) if re.search("[.!?。！？]", _between(found[n - 1], found[n], context))]
        found = found[: ends[-1] if ends else most]
    pieces = []
    for i in dict.fromkeys(i for _, i, _, _ in found):
        text, own = context.passages[i][1], [word for word in found if word[1] == i]
        start, stop = _with_marks(text, own[0][2], own[-1][3])
        pieces.append((i, text[start:stop]))
    number, _, page, _ = context.passages[pieces[0][0]]
    proof = pieces[0][1]
    if len(proof) > 300:
        proof = proof[: proof.rfind(" ", 0, 300)]
    return "\n".join(text for _, text in pieces), dict(quote=proof, i=number, p=page, checked=True)


def _between(word, following, context):
    """What stands between two words that follow each other. A new paragraph ends a sentence too."""
    (_, i, _, end), (_, other, start, _) = word, following
    return context.passages[i][1][end:start] if i == other else "."


# ---- nest


def _nest(raw, scene, context, notes):
    """Levels inside levels, the outermost first."""

    def level(entry, position):
        entry = dict(label=entry) if isinstance(entry, str) else entry
        label = short_text(entry.get("label"), LEVEL, notes, "The label") if isinstance(entry, dict) else ""
        if not label:
            return None
        made = dict(k=clean_key(entry.get("k")), label=label)
        note = short_text(entry.get("note"), LEVEL_NOTE, notes, "The note")
        if note:
            made["note"] = note
        also = entry.get("also")
        also = also.split(",") if isinstance(also, str) else _entries(also)
        names = [clean_text(name.get("label") if isinstance(name, dict) else name, LEVEL) for name in also]
        others = [name for name in dict.fromkeys(names) if name and name.casefold() != label.casefold()]
        # Around the outermost level there is nothing in which others could lie beside it.
        if others and position:
            made["also"] = others[:3]
        return made

    levels = scene["levels"] = elements(raw.get("levels"), notes, "levels", 2, 5, level)
    keys = [made["k"] for made in levels]
    deepest = -1

    def go(raw_step, step, notes):
        nonlocal deepest
        for depth in sorted(keys.index(key) for key in step["show"]):
            if depth > deepest + 1:
                notes.add(
                    f"A step goes to “{keys[depth]}” before “{keys[deepest + 1]}” was shown. Go one level at a time."
                )
            deepest = max(deepest, depth)

    return keys, dict(extra=go)


BUILDERS = dict(timeline=_timeline, argument=_argument, passage=_passage, nest=_nest)

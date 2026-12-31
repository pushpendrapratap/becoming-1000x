"""No text in the app may promise that your plan pays.

Claude and ChatGPT can be signed in with a plan or with an API key, which is billed separately.
A text that names only the plan is wrong for some people, and each screen has its own text. So
this reads all of them: src/, reader/ and pipeline/, without the comments.
"""

import ast
import re
import unittest

from support import APP

# "your plan", also with a name between the words. Your listening plan is the reading schedule.
YOUR_PLAN = r"\byour\b(?! listening)(?:[^.]|\.(?=\S)){0,30}\bplan\b"
PROMISE = re.compile(r"\bsubscriptions?\b|\ballowance\b|\bno API key\b|" + YOUR_PLAN, re.I)
OTHER_WAY = "billed separately"
# Texts that are right without it, and why.
CHECKED = {
    "✓ Signed in. Uses your plan.": "Setup asked the helper, and it said that it uses the plan",
}
# Strings come first, so that the // in a web address does not look like a comment.
STRING_OR_COMMENT = re.compile(
    r""""(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|(?P<comment>//[^\n]*|/\*.*?\*/|<!--.*?-->)""",
    re.S,
)


def texts(kind, source):
    """(line number, text) of everything that could be shown: strings in Python, else lines of code."""
    if kind == ".py":
        nodes = list(ast.walk(ast.parse(source)))
        docstrings = {id(node.value) for node in nodes if isinstance(node, ast.Expr)}
        for node in nodes:
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in docstrings:
                yield node.lineno, node.value
        return
    # A removed comment leaves its line breaks, so that the line numbers stay right.
    code = STRING_OR_COMMENT.sub(lambda m: "\n" * m[0].count("\n") if m["comment"] else m[0], source)
    yield from enumerate(code.splitlines(), 1)


def promises(kind, source):
    return [
        (line, text.strip())
        for line, text in texts(kind, source)
        if PROMISE.search(text) and OTHER_WAY not in text and not any(known in text for known in CHECKED)
    ]


def app_files():
    for folder, kinds in (("src", ["swift"]), ("reader", ["js", "html"]), ("pipeline", ["py"])):
        for kind in kinds:
            files = sorted((APP / folder).glob("*." + kind))
            assert files, f"no .{kind} files in {folder}/: this test would check nothing"
            yield from files


class WordingTests(unittest.TestCase):
    def test_no_text_promises_that_your_plan_pays(self):
        found = [
            f"{file.relative_to(APP)}:{line}: {text[:160]}"
            for file in app_files()
            for line, text in promises(file.suffix, file.read_text())
        ]
        if found:
            self.fail(
                "these name only the plan. Add “or is billed separately if you signed in with an API key” to the "
                "same line (LESSON_COST in reader/lesson.js has it), or say “account”:\n" + "\n".join(found)
            )

    def test_the_exceptions_are_still_in_the_app(self):
        shown = "\n".join(file.read_text() for file in app_files())
        for text in CHECKED:
            self.assertIn(text, shown, "remove it from CHECKED")

    def test_finds_a_promise_in_each_language_but_not_in_comments(self):
        for kind, source in [
            (".swift", 'note = "Uses the helper’s own sign-in and usage allowance."'),
            (".swift", 'note = "See https://example.com. No API key needed."'),
            (".swift", 'note = "Uses your \\(tutor.title) plan."'),
            (".js", "'<p>' + tutor + ' · Uses your plan' + button"),
            (".js", "`${ready ? `Uses your plan` : ''}`"),
            (".html", "<p>Written by your own subscription.</p>"),
            (".py", "LIMIT = f\"Your plan's limit of {n} was reached.\""),
        ]:
            self.assertEqual(len(promises(kind, source)), 1, source)
        for kind, source in [
            (".swift", "/// It does not count against an allowance.\nlet a = 1 // your plan"),
            (".js", "/* your plan\n */ const a = 'Uses your plan, or is billed separately.'"),
            (".js", "'<h2>Preparing your listening plan</h2>'"),
            (".html", "<!-- your plan -->"),
            (".py", '"""Uses your plan."""\na = 1  # your plan'),
        ]:
            self.assertEqual(promises(kind, source), [], source)

    def test_names_the_right_line(self):
        self.assertEqual(promises(".js", "/* one\ntwo */\nconst a = 'your plan'")[0][0], 3)


if __name__ == "__main__":
    unittest.main()

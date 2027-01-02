"""Numbers and lines of code that a book states, in the forms in which books print them."""

import unittest

import support  # noqa: F401  (finds the pipeline)
from stated import Code, Numbers


class NumbersTest(unittest.TestCase):
    def states(self, text, *values):
        known = Numbers(text)
        self.assertEqual([value for value in values if value not in known], [], text)

    def invents(self, text, *values):
        known = Numbers(text)
        self.assertEqual([value for value in values if value in known], [], text)

    def test_digits_in_all_their_forms(self):
        for text, *values in (
            ("Latency fell from 200ms to 50 ms, so p95=250ms.", 200, 50, 250),
            ("The values 3, 5, 8 and 13 were measured, then 3,5,8,21.", 3, 5, 8, 13, 21),
            ("It lists 1,024, 2,048, and 4,096 as sizes.", 1024, 2048, 4096),
            ("The price rose from ₹50,00,000 to ₹1,20,00,000.", 5_000_000, 12_000_000),
            ("It reached 10 000 people in 1990 and 25\u202f000 in 2000.", 10_000, 25_000, 1990),
            ("Der Anteil stieg von 2,5 Prozent auf 1.500.000 Menschen.", 2.5, 1_500_000),
            ("Accuracy rose from .71 to .84, and 1.5e3 runs were made.", 0.71, 0.84, 1500),
            ("It needs 10−3 seconds here, 10⁻¹ there and 2^10 or 3 × 10^8 steps.", 0.001, 0.1, 1024, 3e8),
            ("About ¾ of them, or 3/8 of the rest.", 0.75, 75, 0.375),
        ):
            self.states(text, *values)

    def test_the_sign_is_left_to_the_reader(self):
        self.states("Revenue changed by −5 percent, then fell by 12 percent at –40 degrees.", -5, 5, -12, -40)

    def test_scales_shares_and_rounding(self):
        for text, *values in (
            ("The cost fell from $1.5 million to $300,000.", 1.5, 1_500_000, 300_000, 0.3, 300),
            ("The window grew from 8K to 128K tokens, for £2m and 3 bn.", 8000, 128_000, 2_000_000, 3e9),
            ("Accuracy rose from 71% to 84%.", 0.71, 0.84, 71, 84),
            ("A call takes 0.2 s here and 1,500 ms there.", 200, 1.5),
            ("It was 66.7 percent, or 12.345 in all.", 67, 12.3, 12.35),
        ):
            self.states(text, *values)

    def test_words(self):
        for text, *values in (
            ("Forty percent moved first and sixty percent later.", 40, 60, 0.4, 0.6),
            ("Two of the three replicas answered and one did not.", 2, 3, 1),
            ("Forty-two nodes, two hundred and fifty thousand users, a hundred racks.", 42, 250_000, 100),
            ("Nineteen ninety was the year; three million two hundred thousand came.", 19, 90, 3_200_000),
            ("Half of the requests hit the cache, a quarter the disk, two thirds both.", 50, 0.5, 25, 67, 66.7),
            ("It ran twice, then a dozen times, and tripled two and a half years later.", 2, 12, 3, 2.5),
            ("A thousandth of a second, five hundredths of it, or three millionths.", 1e-3, 0.05, 3e-6),
        ):
            self.states(text, *values)

    def test_a_number_that_is_too_large_to_calculate_with_is_left_out(self):
        known = Numbers(f"Go has about 10^360 games, 1.8 × 10^308 is more than {'9' * 400}, and 7 is less.")
        self.assertIn(360, known)
        self.assertIn(7, known)
        self.assertLess(max(known), 1e300)

    def test_invented_numbers_are_caught(self):
        text = "Latency fell from 200ms to 50 ms when we set workers = 4. Forty percent stayed."
        self.invents(text, 71, 940, 2048, 0.37, 41, 45, 12)
        self.invents("The version v2 of x86 was called p95.", 2, 86, 95)
        self.invents("", 0, 1)


class CodeTest(unittest.TestCase):
    def test_lines_as_a_book_prints_them(self):
        for text, *lines in (
            ("Run x = queue.get() and then print(x) in the loop.", "x = queue.get()", "  print(x)"),
            ("Run name = ‘job’ and then print(“done”).", "name = 'job'", 'print("done")'),
            ("Run ﬁle = open(path) and ﬂush(ﬁle), then y − 1.", "file = open(path)", "flush(file)", "y - 1"),
            ("result = service.call(first_argu-\nment, second)", "result = service.call(first_argument, second)"),
            ("git\u00a0commit\u200b -m message", "$ git commit -m message", "git commit -m message"),
            ("SELECT name\nFROM users\nWHERE id = 7", "SELECT name FROM users", "WHERE id = 7;"[:-1]),
            ("kafka-topics.sh --create ➥ --topic one", "kafka-topics.sh --create --topic one"),
        ):
            known = Code(text)
            self.assertEqual([line for line in lines if line not in known], [], text)

    def test_what_a_tutor_adds_is_no_invented_code(self):
        known = Code("def run(job):\n    a = 1\n    return a + b")
        for line in ("    ...", "…", "# ...", "}", "});", "a = 1  # the first", "// what happens", "return a + b"):
            self.assertIn(line, known)

    def test_invented_code_is_caught(self):
        known = Code("def run(job):\n    n = 1\n    return job")
        for line in ("import antigravity", "n // 2", "return job * 2", "#include <stdio.h>", "a = 1"):
            self.assertNotIn(line, known)


if __name__ == "__main__":
    unittest.main()

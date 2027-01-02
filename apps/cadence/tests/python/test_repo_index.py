"""What the importer finds in source code: declarations, imports between files and areas."""

import unittest
from pathlib import Path

import support  # noqa: F401  puts pipeline/ on the import path
from repo_index import index_file, link_imports, split_into_areas
from repo_questions import _similar_words, missing_word_question, other_file_question, tour_area, who_declares

# One small file per language, with what a reader would call its declarations. Lines that only
# mention a declaration, in a comment or a string, must not count.
DECLARATIONS = {
    "a.py": (
        '''
MAX_JOBS = 4
def plain():
    """
    type of model
    class Ghost:
    """
    total = "def fake():"  # def other():
class Queue:
    async def push(self, job):
        pass
''',
        "MAX_JOBS plain Queue push",
    ),
    "a.c": (
        """
#include <stdio.h>
#define LIMIT 8
struct node { int x; };
struct node *head;
static const int64_t width = 4;
/* int ghost(void) */
static int add(int a, int b)
{
    return add(a, b);
}
int main(void) {
    if (ready()) {
}
int declared(int);
typedef struct {
} Buffer;
void Queue::push(Job job) {}
""",
        "LIMIT node add main Buffer push",
    ),
    "a.cpp": (
        """
namespace work {
class Pool : public Base {
 public:
  void run(int x) {
    for (int i = 0; i < x; i++) {
    }
  }
};
template <typename T>
T largest(T a, T b) {
""",
        "work Pool run largest",
    ),
    "a.cu": ("__global__ void __launch_bounds__(256) scan(float* x) {\n}\n", "scan"),
    "a.rs": (
        """
pub(crate) async fn fetch<'a>(url: &'a str) -> u8 {
    let mut total = 0;
    let note = "fn ghost()";
}
pub const fn size() -> usize { 1 }
impl Job { pub fn new() -> Self { Job } }
    pub fn new(limit: u8) -> Self {
let text = "a long \\
    line";
pub static LIMIT: u8 = 1;
struct Job;
impl<T> Display for Bar<T> {
macro_rules! log {
""",
        "fetch size Job new LIMIT Job Bar log",
    ),
    "a.go": (
        """
package queue
type Job struct{}
func (q *Queue) Push(job Job) {
    var local = 1
}
func New() *Queue {
var Default = New()
""",
        "Job Push New Default",
    ),
    "a.ts": (
        """
export const LIMIT: number = 4
export default async function run(job) {
  const total = job.size
  const half = (n) => n / 2
  if (total) {
  }
}
export type Job = { id: string }
export class Queue {
  private push(job: Job): void {
  }
}
// function ghost() {}
const text = `
function hidden() {}
`
const quote = /["'`]/g
function after() {}
""",
        "LIMIT run half Job Queue push text quote after",
    ),
    "A.java": (
        """
@Service
public final class Orders {
    private static final int LIMIT = 4;
    public Orders(Store store) {
    }
    @Override public List<Order> find(String id) {
        return store.load(id);
    }
    static <T> T first(List<T> items) {
        if (items.isEmpty()) {
    }
}
record Point(int x) {}
""",
        "Orders find first Point",
    ),
    "A.cs": ("public partial class Shop {\n    public async Task<int> Count() {\n", "Shop Count"),
    "a.kt": (
        """
data class Job(val id: String)
sealed class State
object Registry
val limit = 4
private suspend fun <T> List<T>.drain(): Int {
    val local = 1
""",
        "Job State Registry limit drain",
    ),
    "a.swift": (
        """
import AppKit
@MainActor final class Window: NSWindow {
    private(set) var title = ""
    @objc private func close(_ sender: Any?) {
        let local = 1
    }
    class func shared() -> Window {
}
extension String {
actor Store {
// func ghost()
""",
        "Window title close shared String Store",
    ),
    "a.sh": (
        """
#!/bin/sh
# usage() { ghost
build() {
    echo "done() { }"
}
function clean-all {
cat <<END
hidden() {
END
""",
        "build clean-all",
    ),
    "tool": ("#!/usr/bin/env python3\ndef main():\n    pass\n", "main"),
    "a.rb": ("module Work\n  class Job\n    def self.call(x)\n    def done?\n", "Work Job call done?"),
    "a.sql": (
        "-- CREATE TABLE ghost\ncreate table if not exists app.users (id int);\nCREATE VIEW v AS",
        "users v",
    ),
    "a.md": ("def not_code():\n", ""),
}


class DeclarationTests(unittest.TestCase):
    def test_each_language(self):
        for path, (text, expected) in DECLARATIONS.items():
            with self.subTest(path=path):
                names = [name for name, _ in index_file(path, text.lstrip("\n"))["symbols"]]
                self.assertEqual(names, expected.split())

    def test_lines_are_those_of_the_file(self):
        record = index_file("a.py", '"""\ndef ghost():\n"""\n\ndef real():\n    pass\n')
        self.assertEqual(record["symbols"], [["real", 5]])


class ImportTests(unittest.TestCase):
    def links(self, sources):
        """{path: the paths it imports} for a repository of these files."""
        files = [index_file(path, text) for path, text in sources.items()]
        numbers = {path: i for i, path in enumerate(sources)}
        link_imports(files, list(sources.values()), numbers)
        for i, file in enumerate(files):
            for target in file.get("imports", []):
                self.assertIn(i, files[target]["users"])
        return {f["path"]: sorted(files[t]["path"] for t in f.get("imports", [])) for f in files}

    def test_python_src_layout_and_subprojects(self):
        links = self.links(
            {
                "src/shop/__init__.py": "x = 1\n",
                "src/shop/orders.py": "from shop import stock, prices\nimport logging\n",
                "src/shop/stock.py": "from .prices import (\n    price,\n)\n",
                "src/shop/prices.py": "def price():\n    pass\n",
                "src/shop/logging.py": "x = 1\n",
                "tests/test_orders.py": "def test():\n    from shop.orders import Order\n",
                "tools/run.py": "import helper, os\n",
                "tools/helper.py": "x = 1\n",
                "ci/check.py": "import run\n",
            }
        )
        self.assertEqual(links["src/shop/orders.py"], ["src/shop/prices.py", "src/shop/stock.py"])
        self.assertEqual(links["src/shop/stock.py"], ["src/shop/prices.py"])
        self.assertEqual(links["tests/test_orders.py"], ["src/shop/orders.py"])
        self.assertEqual(links["tools/run.py"], ["tools/helper.py"])
        self.assertEqual(links["ci/check.py"], ["tools/run.py"])

    def test_a_library_is_not_a_file_of_the_same_name_in_some_package(self):
        links = self.links(
            {
                "shop/__init__.py": "",
                "shop/client.py": "from openai import OpenAI\n",
                "shop/train.py": "import torch\n",
                "shop/cli/__init__.py": "",
                "shop/cli/openai.py": "x = 1\n",
                "shop/cli/main.py": "import openai\nfrom shop.cli import openai\n",
                "shop/kernels/__init__.py": "",
                "shop/kernels/torch.py": "x = 1\n",
                "shop/kernels/fused.py": "import torch\n",
            }
        )
        self.assertEqual(links["shop/client.py"], [])
        self.assertEqual(links["shop/train.py"], [])
        self.assertEqual(links["shop/kernels/fused.py"], [])
        self.assertEqual(links["shop/cli/main.py"], ["shop/cli/openai.py"])

    def test_script(self):
        links = self.links(
            {
                "web/src/a.ts": 'import {b} from "./b.js"\nimport C from "./C"\n'
                'import d from "@/lib/d"\nimport react from "react"\n',
                "web/src/b.ts": "export const b = 1\n",
                "web/src/C/index.tsx": "export default 1\n",
                "web/src/lib/d.ts": "export default 1\n",
                "web/src/react.ts": "x\n",
                "web/run.cjs": 'const a = require("./src/a")\n',
            }
        )
        self.assertEqual(
            links["web/src/a.ts"], ["web/src/C/index.tsx", "web/src/b.ts", "web/src/lib/d.ts"]
        )
        self.assertEqual(links["web/run.cjs"], ["web/src/a.ts"])

    def test_c(self):
        links = self.links(
            {
                "src/main.c": '#include <stdio.h>\n#include "util.h"\n#include <net/socket.h>\n',
                "src/util.h": '#include "util.h"\n',
                "include/net/socket.h": "x\n",
                "lib/stdio.h": "x\n",
            }
        )
        self.assertEqual(links["src/main.c"], ["include/net/socket.h", "src/util.h"])
        self.assertEqual(links["src/util.h"], [])

    def test_rust(self):
        links = self.links(
            {
                "app/src/main.rs": "mod queue;\npub mod net;\nuse crate::net::{tcp, Addr};\n",
                "app/src/queue.rs": "use crate::net::tcp::Stream;\nmod job;\n",
                "app/src/queue/job.rs": "use super::super::net;\n",
                "app/src/net/mod.rs": "pub mod tcp;\n",
                "app/src/net/tcp.rs": "x\n",
            }
        )
        self.assertEqual(
            links["app/src/main.rs"],
            ["app/src/net/mod.rs", "app/src/net/tcp.rs", "app/src/queue.rs"],
        )
        self.assertEqual(links["app/src/queue.rs"], ["app/src/net/tcp.rs", "app/src/queue/job.rs"])
        self.assertEqual(links["app/src/net/mod.rs"], ["app/src/net/tcp.rs"])

    def test_go(self):
        links = self.links(
            {
                "go.mod": "module example.com/shop\n",
                "main.go": 'import (\n\t"fmt"\n\tq "example.com/shop/internal/queue"\n)\n',
                "internal/queue/queue.go": 'import "example.com/shop/internal/job"\n',
                "internal/queue/queue_test.go": "package queue\n",
                "internal/job/job.go": "package job\n",
            }
        )
        self.assertEqual(links["main.go"], ["internal/queue/queue.go"])
        self.assertEqual(links["internal/queue/queue.go"], ["internal/job/job.go"])

    def test_java_and_kotlin(self):
        links = self.links(
            {
                "src/main/java/a/shop/App.java": "import a.shop.data.Store;\nimport java.util.List;\n"
                "import static a.shop.data.Limits.MAX;\n",
                "src/main/java/a/shop/data/Store.java": "class Store {}\n",
                "src/main/java/a/shop/data/Limits.java": "class Limits {}\n",
                "src/main/kotlin/a/shop/Run.kt": "import a.shop.data.Store\n",
            }
        )
        self.assertEqual(
            links["src/main/java/a/shop/App.java"],
            ["src/main/java/a/shop/data/Limits.java", "src/main/java/a/shop/data/Store.java"],
        )
        self.assertEqual(
            links["src/main/kotlin/a/shop/Run.kt"], ["src/main/java/a/shop/data/Store.java"]
        )

    def test_swift_and_shell(self):
        links = self.links(
            {
                "app/main.swift": "let store = Store()  // Window\nprint(String())\n",
                "app/Store.swift": "final class Store {}\nextension String {}\n",
                "app/Window.swift": "class Window {}\n",
                "run.sh": '. "$(dirname "$0")/lib/common.sh"\nsource "$ROOT/lib/extra.sh"\n',
                "lib/common.sh": "x=1\n",
                "lib/extra.sh": "x=1\n",
            }
        )
        self.assertEqual(links["app/main.swift"], ["app/Store.swift"])
        self.assertEqual(links["run.sh"], ["lib/common.sh", "lib/extra.sh"])


def repository(sources):
    files = [index_file(path, text) for path, text in sources.items()]
    link_imports(files, list(sources.values()), {path: i for i, path in enumerate(sources)})
    return files, list(sources.values())


class QuestionTests(unittest.TestCase):
    def test_a_gap_is_not_answered_by_the_lines_around_it(self):
        text = (
            "export function run(queue) {\n"
            "  // scheduleEverything is the old way\n"
            "  const toolbar = queue.flushPending()\n"
            '  log("absent words")\n'
            "  return toolbar.render()\n"
            "}\n"
        )
        (file,), _ = repository({"a.js": text})
        for round_number in range(4):
            stop = missing_word_question(0, file, text, round_number)
            with self.subTest(answer=stop.answer):
                around = text.splitlines()
                del around[stop.line - 1]
                if stop.answer not in ("toolbar",):
                    self.assertNotIn(stop.answer, " ".join(around))
                self.assertNotIn(stop.answer, ("scheduleEverything", "absent", "words", "run"))
                self.assertNotIn(stop.answer, stop.prompt.split("\n")[1])

    def test_which_file_declares_it(self):
        files, source = repository(
            {
                "app/main.py": "from app import log\nfrom app.work import *\nimport app.db\n\n\n\n\n\n"
                "def run(job):\n    return submit(job)\n",
                "app/work.py": "def submit(job):\n    return job\n",
                "app/log.py": "def note(text):\n    pass\n",
                "app/db.py": "def open_database():\n    pass\n",
            }
        )
        stop = other_file_question(0, files, source, range(4), who_declares(files))
        self.assertEqual((stop.answer, stop.title, stop.line, stop.ask), ("app/work.py", "submit", 10, "file"))
        self.assertEqual({stop.wrong, stop.other}, {"app/log.py", "app/db.py"})
        self.assertEqual(stop.prompt.split("\n")[1], "    return submit(job)")
        stops = tour_area("app", range(4), files, source)
        self.assertEqual([s.ask for s in stops], ["", "", "file", ""])

    def test_a_call_that_may_mean_something_else_is_not_asked(self):
        files, source = repository(
            {
                "app/main.py": "from dataclasses import replace\nfrom app.work import Job\nimport app.log\n"
                "import app.db\n\n\n\n\n\ndef run(job):\n    job.submit()\n    return replace(job)\n",
                "app/work.py": "class Job:\n    def submit(self):\n        pass\n\n\ndef replace(x):\n    pass\n",
                "app/log.py": "def note(text):\n    pass\n",
                "app/db.py": "def open_database():\n    pass\n",
            }
        )
        self.assertIsNone(other_file_question(0, files, source, range(4), who_declares(files)))

    def question(self, caller, text, other, theirs):
        """The file that other_file_question marks right for the call in text, or None."""
        spare = Path(caller).parent / "spare", Path(caller).suffix
        files, source = repository(
            {
                caller: text,
                other: theirs,
                **{f"{spare[0]}{n}{spare[1]}": "" for n in range(2)},
            }
        )
        files[0]["imports"] = [1]  # what is asked about is the name, not how the link was found
        stop = other_file_question(0, files, source, range(4), who_declares(files))
        return stop and stop.answer

    def test_a_name_from_elsewhere_is_not_the_one_of_an_imported_file(self):
        cases = {
            "JavaScript library": ("src/settings.js", "import './files'\n"
                "import { parse } from 'yaml'\n\n\n\n\n\n\nexport const a = parse(1)\n",
                "src/files.js", "function parse(x) {}\n"),
            "bare name like the file": ("src/settings.js", "import './yaml'\n"
                "import { parse } from 'yaml'\n\n\n\n\n\n\nexport const a = parse(1)\n",
                "src/yaml.js", "export function parse(x) {}\n"),
            "testing library": ("src/main.tsx", "import { App } from './App'\n"
                "import { render } from '@testing-library/react'\n\n\n\n\n\n\nrender(App)\n",
                "src/App.tsx", "export const App = 1\nexport function render() {}\n"),
            "Rust standard library": ("src/queue.rs", "use std::mem::replace;\nmod job;\n"
                "\n\n\n\n\n\nfn f(a: &mut u8) { replace(a, 1); }\n",
                "src/job.rs", "fn replace() {}\n"),
            "Python builtin": ("store/files.py", "from store import disk\n\n\n\n\n\n\n\n"
                "def read(path):\n    return open(path)\n",
                "store/disk.py", "def open(path):\n    pass\n"),
            "renamed": ("app/main.py", "from app.work import submit as send\n\n\n\n\n\n\n\n"
                "def run(job):\n    return submit(job)\n",
                "app/work.py", "def submit(job):\n    pass\n"),
            "Go, the same package": ("queue/queue.go", 'import "shop/config"\n\n\n\n\n\n\n'
                "func Add(o Order) { validate(o) }\n",
                "config/config.go", "func validate(o Order) {}\n"),
            "private in C": ("src/main.c", '#include "log.h"\n\n\n\n\n\n\n'
                "int main(void) { emit_line(); }\n",
                "src/log.h", "static void emit_line(void) {}\n"),
        }
        for name, case in cases.items():
            with self.subTest(name):
                self.assertIsNone(self.question(*case))

    def test_a_name_that_the_file_imports_is_asked(self):
        after = "\n\n\n\n\n\n\n\n"
        cases = [
            ("app/main.py", "from .work import (\n    submit,  # the queue\n)" + after
             + "def run(job):\n    return submit(job)\n", "app/work.py", "def submit(job):\n    pass\n"),
            ("app/main.py", "from shop import submit" + after + "x = submit(1)\n",
             "src/shop/__init__.py", "def submit(job):\n    pass\n"),
            ("src/a.ts", "import {\n  load,\n  submit,\n} from './work.js'" + after + "submit(load())\n",
             "src/work.ts", "export function submit() {}\n"),
            ("src/a.js", "const { submit } = require('../lib/work')" + after + "submit()\n",
             "lib/work/index.js", "function submit() {}\n"),
            ("src/a.ts", "import submit from '@/work'" + after + "submit()\n",
             "src/work.ts", "export default function submit() {}\n"),
            ("src/main.rs", "mod queue;\nuse queue::{Job, submit};" + after + "fn f() { submit(1); }\n",
             "src/queue.rs", "pub fn submit(n: u8) {}\n"),
            ("app/main.py", "from app.index import submit" + after + "submit(1)\n",
             "app/index.py", "def submit(job):\n    pass\n"),
            ("app/main.py", "from app.work import *" + after + "submit(1)\n",
             "app/work.py", "def submit(job):\n    pass\n"),
            ("src/main.c", '#include "log.h"' + after + "int main(void) { emit_line(); }\n",
             "src/log.h", "void emit_line(void) {}\n"),
        ]  # fmt: skip
        for caller, text, other, theirs in cases:
            with self.subTest(caller=caller, other=other):
                self.assertEqual(self.question(caller, text, other, theirs), other)

    def test_a_name_declared_twice_has_no_single_home(self):
        files, source = repository(
            {
                "src/main.c": '#include "log.h"\n\n\n\n\n\n\nint main(void) { emit_line(); }\n',
                "src/log.h": "void emit_line(void) {}\n",
                "test/fake.c": "void emit_line(void) {}\n",
                "src/a.h": "",
                "src/b.h": "",
            }
        )
        files[0]["imports"] = [1]
        self.assertIsNone(other_file_question(0, files, source, range(5), who_declares(files)))

    def test_a_right_answer_is_not_offered_as_a_wrong_one(self):
        for word, line in [("dispatch", "web: node dispatch.js"), ("initialize", "initialize(a)")]:
            with self.subTest(word):
                options = [word, *_similar_words(word, line, [])]
                self.assertEqual(len(set(options)), 3, options)

    def test_code_comes_before_prose_and_folders_take_turns(self):
        body = "".join(f"def handle_{n}(value):\n    return transform_{n}(value)\n\n" for n in range(6))
        files, source = repository(
            {
                "README.md": "Queues help workers process traffic when demand grows.\n",
                "app/a/one.py": body,
                "app/a/two.py": body,
                "app/b/three.py": body,
            }
        )
        stops = tour_area("Project root", range(4), files, source)
        self.assertNotIn(0, [stop.file for stop in stops])
        stops = tour_area("app", [1, 2, 3], files, source)
        self.assertIn(3, [stop.file for stop in stops[:2]])

    def test_a_form_feed_does_not_move_a_branch(self):
        text = "x = 1\n\f\ndef f(a):\n    if a:\n        return one(a)\n    return b\n"
        files, _ = repository({"a.py": text})
        stop = tour_area("Project root", [0], files, [text])[0]
        self.assertEqual(stop.answer, "return one(a)")
        self.assertEqual(text.splitlines()[stop.line - 1].strip(), "return one(a)")


class AreaTests(unittest.TestCase):
    def areas(self, counts):
        files = [{"path": f"{folder}/{i}.py"} for folder, n in counts.items() for i in range(n)]
        return {name: len(members) for name, members in split_into_areas(files)}

    def test_a_small_repository_is_divided_into_its_parts(self):
        self.assertEqual(
            self.areas({"app/api": 20, "app/store": 25, "app/misc": 3}),
            {"app/api": 20, "app/store": 25, "app": 3},
        )
        self.assertEqual(self.areas({"app/api": 20, "app/misc": 11}), {"app": 31})

    def test_a_large_repository_keeps_its_areas(self):
        self.assertEqual(
            self.areas({"app/api": 100, "app/store": 100, "other": 1400}),
            {"app": 200, "other": 1400},
        )


if __name__ == "__main__":
    unittest.main()

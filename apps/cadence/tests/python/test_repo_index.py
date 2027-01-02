"""What the importer finds in source code: declarations, imports between files and areas."""

import unittest

import support  # noqa: F401  puts pipeline/ on the import path
from repo_index import index_file, link_imports, split_into_areas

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

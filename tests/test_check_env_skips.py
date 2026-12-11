"""scripts/check_env_skips_run.py and tests/_env.py.

The checker must exit 0 on the real tree and 1, naming the file, on each must-fail fixture. The helper must
skip when the environment is missing and FAIL (not skip) when REQUIRE_TEST_ENV asks for it.
"""
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, "scripts", "check_env_skips_run.py")
FIXTURES = os.path.join(ROOT, "tests", "fixtures", "env_skips")
NOT_IN_BROWSER_JOB = os.path.join(FIXTURES, "missing_from_browser_job")
RAW_SKIP = os.path.join(FIXTURES, "raw_skip")
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "web-ci.yml")


def run_check(*args):
    return subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True, cwd=ROOT, timeout=120)


SNIPPET = r"""
import sys, unittest
sys.modules["playwright"] = None   # import playwright.sync_api now raises ImportError
sys.path.insert(0, %(tests)r)
from _env import need_node, need_playwright

@need_playwright()
class PW(unittest.TestCase):
    def test_a(self): pass

class N(unittest.TestCase):
    @need_node(sqlite=False)
    def test_b(self): pass

r = unittest.TextTestRunner(stream=open(%(devnull)r, "w")).run(unittest.defaultTestLoader.loadTestsFromModule(sys.modules["__main__"]))
print(len(r.skipped), len(r.failures), len(r.errors))
for _, tb in r.failures + r.errors:
    print(tb.strip().splitlines()[-1])
"""


class CheckerOnTree(unittest.TestCase):
    def test_current_tree_exits_0(self):
        r = run_check()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_fixture_missing_from_browser_job_exits_1_and_names_the_file(self):
        r = run_check("--tests-dir", NOT_IN_BROWSER_JOB)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("fixture_needs_playwright_not_in_browser_job.py", r.stdout)
        self.assertIn("browser job", r.stdout)

    def test_fixture_raw_skip_exits_1_and_names_the_file(self):
        r = run_check("--tests-dir", RAW_SKIP)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("fixture_raw_env_skip.py", r.stdout)
        self.assertIn("hand-written environment skip", r.stdout)

    def test_browser_job_without_require_test_env_exits_1(self):
        with open(WORKFLOW, encoding="utf-8") as fh:
            text = fh.read()
        self.assertIn('REQUIRE_TEST_ENV: "1"', text)
        with tempfile.TemporaryDirectory() as d:
            wf = os.path.join(d, "web-ci.yml")
            with open(wf, "w", encoding="utf-8") as fh:
                fh.write(text.replace('REQUIRE_TEST_ENV: "1"', "X_OTHER: 1"))
            r = run_check("--workflow", wf)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("REQUIRE_TEST_ENV", r.stdout)


class HelperBehavior(unittest.TestCase):
    def run_snippet(self, require):
        env = {k: v for k, v in os.environ.items() if k != "REQUIRE_TEST_ENV"}
        env["PATH"] = tempfile.gettempdir() + os.sep + "no-node-here"  # no node on PATH
        if require is not None:
            env["REQUIRE_TEST_ENV"] = require
        code = SNIPPET % {"tests": os.path.join(ROOT, "tests"), "devnull": os.devnull}
        r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, timeout=120)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.split("\n")

    def test_missing_env_skips_by_default(self):
        self.assertEqual(self.run_snippet(None)[0], "2 0 0")

    def test_require_all_fails_with_a_clear_message(self):
        out = self.run_snippet("1")
        self.assertEqual(out[0], "0 1 1", out)  # class gate errors in setUpClass, method gate fails
        self.assertTrue(any("REQUIRE_TEST_ENV is set" in line for line in out[1:]), out)

    def test_require_node_only_still_skips_playwright(self):
        self.assertEqual(self.run_snippet("node")[0], "1 1 0")


if __name__ == "__main__":
    unittest.main()

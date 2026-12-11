"""Environment gates for tests: need_playwright() and need_node().

Locally a test that needs Playwright or node skips when it is missing. In CI the same gate must
FAIL instead, so a broken browser or node install can never hide a whole suite behind "skipped".

REQUIRE_TEST_ENV picks which gates fail instead of skipping:
  unset or 0        every gate skips (local default)
  1 (or all)        every gate fails (the browser job: Playwright and node are both installed)
  node              only need_node() fails (the unit job has node but not Playwright)
  playwright        only need_playwright() fails
  (comma lists work, for example "node,playwright")

Usage, on a class or a test method:

    from _env import need_node, need_playwright

    @need_playwright()
    @need_node()              # node with node:sqlite (node 22.5+), what the partner Worker harness needs
    class PartnerThing(unittest.TestCase): ...

    @need_node(sqlite=False)  # any node on PATH
    def test_runs_a_script(self): ...

scripts/check_env_skips_run.py keeps hand-written Playwright and node skips out of tests/.
"""
import functools
import os
import shutil
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from partner_dev_server import node_ok as _node_ok  # noqa: E402  (the repo's one node:sqlite check)

node_ok = functools.lru_cache(maxsize=None)(_node_ok)

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None


def _required(kind):
    """True when REQUIRE_TEST_ENV says a missing `kind` ("node" or "playwright") must fail."""
    parts = {p.strip().lower() for p in os.environ.get("REQUIRE_TEST_ENV", "").split(",") if p.strip()}
    return bool(parts & {"1", "all", "true", kind})


def _gate(kind, missing, message):
    """Decorator factory: pass the test through when the environment is fine, skip or fail when not."""
    def decorate(obj):
        if not missing:
            return obj
        text = message
        if _required(kind):
            text = (f"REQUIRE_TEST_ENV is set and {message}. This job must have it installed; "
                    f"a skip here would hide the whole test.")
            if isinstance(obj, type):
                def setUpClass(cls, _text=text):
                    raise AssertionError(_text)
                obj.setUpClass = classmethod(setUpClass)
                return obj

            @functools.wraps(obj)
            def failing(*args, **kwargs):
                raise AssertionError(text)
            return failing
        return unittest.skip(text)(obj)
    return decorate


def need_playwright():
    return _gate("playwright", sync_playwright is None, "Playwright is not installed (runs in the browser CI job)")


def need_node(sqlite=True):
    """sqlite=True needs node 22.5+ with node:sqlite (tests/partner_dev_server.node_ok); False needs any node."""
    if sqlite:
        return _gate("node", not node_ok(), "needs node 22.5+ with node:sqlite")
    return _gate("node", shutil.which("node") is None, "needs node on PATH")

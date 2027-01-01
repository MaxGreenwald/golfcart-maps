"""MUST FAIL fixture for scripts/check_env_skips_run.py: hand-written environment skips.

Not collected by `unittest discover -s tests` (no test_ prefix, not a package).
"""
import shutil
import unittest

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None


@unittest.skipIf(sync_playwright is None, "playwright not installed")
class RawPlaywrightSkip(unittest.TestCase):
    def test_nothing(self):
        self.assertTrue(True)


class RawNodeSkip(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_nothing(self):
        self.assertTrue(True)

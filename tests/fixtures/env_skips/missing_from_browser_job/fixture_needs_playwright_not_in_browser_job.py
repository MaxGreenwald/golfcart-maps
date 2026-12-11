"""MUST FAIL fixture for scripts/check_env_skips_run.py (tests/test_check_env_skips.py runs it).

A helper-skipped Playwright test that no web-ci browser step runs: in CI it would only ever skip.
This file is not collected by `unittest discover -s tests` (no test_ prefix, not a package).
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
from _env import need_playwright  # noqa: E402


@need_playwright()
class NotInTheBrowserJob(unittest.TestCase):
    def test_nothing(self):
        self.assertTrue(True)

#!/usr/bin/env python3
"""Keep environment skips out of tests/, and make sure Playwright tests actually run in CI.

tests/_env.py has need_playwright() and need_node(). They skip locally and FAIL when
REQUIRE_TEST_ENV is set (web-ci sets it). This check fails (exit 1, naming the file) when:

  a) a test module uses need_playwright but the web-ci browser job never runs it (no step
     mentions the module name or tests/<module>.py), so its tests would only ever skip;
  b) a test still hand-writes an environment skip: a skip/skipIf/skipUnless/skipTest call, or an
     `is None` test, on sync_playwright, node_ok(), or shutil.which("node"), instead of the helper;
  c) the browser job does not set REQUIRE_TEST_ENV while a module uses need_playwright.

Usage:
  python scripts/check_env_skips_run.py                      # the repo's tests/ and web-ci.yml
  python scripts/check_env_skips_run.py --tests-dir DIR [--workflow FILE]
Exit 0 when clean, 1 otherwise. tests/fixtures/env_skips/ holds a tree that must fail.
"""
from __future__ import annotations

import argparse
import ast
import glob
import os
import re
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
HELPER_FILES = {"_env.py", "partner_dev_server.py"}  # they define the checks the others must call through the helper
SKIP_CALLS = {"skip", "skipIf", "skipUnless", "skipTest", "SkipTest"}


def _env_words(src):
    """What in a source snippet reads the environment that the helper owns."""
    hits = []
    if "sync_playwright" in src:
        hits.append("sync_playwright")
    if "node_ok" in src:
        hits.append("node_ok")
    if re.search(r"""which\(\s*["']node["']""", src):
        hits.append('shutil.which("node")')
    return hits


def raw_env_skips(path):
    """[(line, text)] for each hand-written environment skip in one test file."""
    src = open(path, encoding="utf-8").read()
    tree = ast.parse(src, path)
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            fn = node.func
            name = fn.attr if isinstance(fn, ast.Attribute) else getattr(fn, "id", "")
            if name in SKIP_CALLS:
                seg = ast.get_source_segment(src, node) or ""
                msg = " ".join(a.value for a in node.args if isinstance(a, ast.Constant) and isinstance(a.value, str))
                words = _env_words(seg)
                if not words and re.search(r"playwright|\bnode\b", msg, re.I):
                    words = ["skip message about playwright/node"]
                if words:
                    found.append((node.lineno, f"{name}(...) on {', '.join(words)}"))
        elif isinstance(node, ast.Compare) and any(isinstance(o, (ast.Is, ast.IsNot)) for o in node.ops):
            seg = ast.get_source_segment(src, node) or ""
            if "sync_playwright" in seg:
                found.append((node.lineno, f"`{seg}` (use need_playwright())"))
    return sorted(set(found))


def uses_need_playwright(path):
    tree = ast.parse(open(path, encoding="utf-8").read(), path)
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and getattr(node.func, "id", "") == "need_playwright":
            return True
    return False


def job_block(workflow_text, job):
    """The text of one top-level job in a workflow file (two-space-indented key to the next one)."""
    m = re.search(rf"^  {re.escape(job)}:\s*\n(.*?)(?=^  [A-Za-z0-9_-]+:\s*$|\Z)", workflow_text, re.S | re.M)
    return m.group(1) if m else ""


def runs_module(block, module):
    """True when the job runs this test module: tests.<module>, tests/<module>.py, or a whole-dir discover."""
    if re.search(r"unittest\s+discover", block):
        return True
    return re.search(rf"(?<![\w])(?:tests[./])?{re.escape(module)}(?:\.py)?(?![\w])", block) is not None


def check(tests_dir, workflow_path):
    problems = []
    files = sorted(glob.glob(os.path.join(tests_dir, "*.py")))
    wf = open(workflow_path, encoding="utf-8").read()
    browser = job_block(wf, "browser")
    if not browser:
        problems.append(f"{workflow_path}: no `browser:` job found")
    pw_modules = []
    for path in files:
        base = os.path.basename(path)
        if base in HELPER_FILES:
            continue
        rel = os.path.relpath(path, ROOT) if path.startswith(ROOT) else path
        for line, what in raw_env_skips(path):
            problems.append(f"{rel}:{line}: hand-written environment skip, {what}. Use need_playwright() or need_node() from tests/_env.py")
        if uses_need_playwright(path):
            pw_modules.append((rel, base[:-3]))
    for rel, module in pw_modules:
        if not runs_module(browser, module):
            problems.append(f"{rel}: uses need_playwright() but no step in the web-ci browser job runs {module}, so it would only ever skip")
    if pw_modules and not re.search(r"REQUIRE_TEST_ENV\s*:\s*[\"']?(1|all|playwright)", browser):
        problems.append(f"{workflow_path}: browser job does not set REQUIRE_TEST_ENV=1, so a missing Playwright would skip {len(pw_modules)} module(s) silently")
    return problems


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--tests-dir", default=os.path.join(ROOT, "tests"))
    ap.add_argument("--workflow", default=os.path.join(ROOT, ".github", "workflows", "web-ci.yml"))
    args = ap.parse_args(argv)
    problems = check(args.tests_dir, args.workflow)
    if problems:
        for p in problems:
            print("FAIL", p)
        print(f"check_env_skips_run: {len(problems)} problem(s)")
        return 1
    print(f"check_env_skips_run: ok ({len(glob.glob(os.path.join(args.tests_dir, '*.py')))} files under {args.tests_dir})")
    return 0


if __name__ == "__main__":
    sys.exit(main())

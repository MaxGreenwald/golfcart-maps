"""deploy_web.sh production refuses before the build or wrangler when CLOUDFLARE_ACCOUNT_ID is unset or empty.

Run: python3 -m unittest tests.test_deploy_account_preflight -v

Why: on Dec 12 2026 (ptc cart paths deploy) the first production attempt stopped at wrangler
because CLOUDFLARE_ACCOUNT_ID was not set, after the build had already run.

Same temp-repo setup as tests/test_deploy_chromium_preflight.py: the deploy scripts are copied
into a temp git repo whose master equals origin/master, with an allowlisted reusable ref, so the
prod gate passes. npx and wrangler are stubs that write a sentinel. GCM_BOT_LOG and
GCM_DEPLOY_REFS point at temp files, never /workspace/gcm. The account id values here are dummies.

Missing cases (unset, empty, whitespace, empty in .env) need no browser. The cases where the
account id is present continue to the Chromium preflight and then stop at the next step, so they
are skipped where Chromium cannot launch (the data CI job) and run in the browser CI job.
"""
import os
import subprocess
import unittest
import os as _env_os, sys as _env_sys
if _env_os.path.dirname(_env_os.path.abspath(__file__)) not in _env_sys.path:
    _env_sys.path.insert(0, _env_os.path.dirname(_env_os.path.abspath(__file__)))
from _env import need_playwright

from tests import test_deploy_chromium_preflight as base

MISSING_MSG = "production deploy refused: CLOUDFLARE_ACCOUNT_ID missing"
DUMMY = "dummy-account-id-7f3a"


class AccountPreflight(base.ChromiumPreflight):
    def setUp(self):
        super().setUp()
        self.env.pop("CLOUDFLARE_ACCOUNT_ID", None)

    def write_dotenv(self, text):
        with open(os.path.join(self.repo, ".env"), "w", encoding="utf-8") as f:
            f.write(text)

    def assert_refused(self, proc, label):
        out = proc.stdout + "\n" + proc.stderr
        print("%s exit=%s wrangler_called=%s" % (
            label, proc.returncode, "yes" if os.path.exists(self.sentinel) else "no"), flush=True)
        self.assertEqual(proc.returncode, 1, out)
        self.assertIn("cloudflare account preflight FAIL", proc.stderr)
        self.assertIn(MISSING_MSG, proc.stderr)
        self.assertNotIn("cloudflare account preflight OK", proc.stdout)
        self.assertNotIn("chromium preflight", out)
        self.assert_nothing_deployed(proc)
        self.assertFalse(os.path.exists(os.path.join(self.tmp.name, "deploy_refs_used.json")),
                         "one_time ref recorded as used:\n" + out)

    def assert_passed_account_check(self, proc):
        out = proc.stdout + "\n" + proc.stderr
        self.assertIn("cloudflare account preflight OK", proc.stdout, out)
        self.assertNotIn(MISSING_MSG, proc.stderr)
        self.assertNotIn(DUMMY, out, "the account id value was printed")
        # Temp repo has no check_single_source.py, so the script stops at the next step.
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("check_single_source.py", proc.stderr)
        self.assert_nothing_deployed(proc)

    def test_unset_account_id_refuses_before_build_and_upload(self):
        self.assert_refused(self.deploy(), "UNSET-ACCOUNT-ID")

    def test_empty_account_id_refuses_before_build_and_upload(self):
        self.env["CLOUDFLARE_ACCOUNT_ID"] = ""
        self.assert_refused(self.deploy(), "EMPTY-ACCOUNT-ID")

    def test_whitespace_account_id_refuses_before_build_and_upload(self):
        self.env["CLOUDFLARE_ACCOUNT_ID"] = "   "
        self.assert_refused(self.deploy(), "BLANK-ACCOUNT-ID")

    def test_empty_account_id_in_dotenv_refuses(self):
        self.write_dotenv("CLOUDFLARE_ACCOUNT_ID=\n")
        self.assert_refused(self.deploy(), "EMPTY-DOTENV-ACCOUNT-ID")

    def test_empty_env_wins_over_dotenv_like_wrangler(self):
        self.env["CLOUDFLARE_ACCOUNT_ID"] = ""
        self.write_dotenv("CLOUDFLARE_ACCOUNT_ID=%s\n" % DUMMY)
        self.assert_refused(self.deploy(), "EMPTY-ENV-DOTENV-SET")

    @need_playwright()
    def test_present_account_id_passes_the_check(self):
        self.env["CLOUDFLARE_ACCOUNT_ID"] = DUMMY
        proc = self.deploy()
        print("PRESENT-ACCOUNT-ID exit=%s" % proc.returncode, flush=True)
        self.assert_passed_account_check(proc)

    @need_playwright()
    def test_account_id_only_in_dotenv_passes_the_check(self):
        self.write_dotenv('OTHER=1\nexport CLOUDFLARE_ACCOUNT_ID="%s"\n' % DUMMY)
        proc = self.deploy()
        print("DOTENV-ACCOUNT-ID exit=%s" % proc.returncode, flush=True)
        self.assert_passed_account_check(proc)

    def test_check_script_never_prints_the_value(self):
        env = dict(self.env, CLOUDFLARE_ACCOUNT_ID=DUMMY)
        proc = subprocess.run(["python3", os.path.join(base.ROOT, "scripts/check_cloudflare_account.py")],
                              cwd=self.repo, env=env, capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertNotIn(DUMMY, proc.stdout + proc.stderr)


# The inherited Chromium cases would run again here with the account id unset; keep them in their own module.
for _name in [n for n in dir(base.ChromiumPreflight) if n.startswith("test_")]:
    setattr(AccountPreflight, _name, None)
del _name


if __name__ == "__main__":
    unittest.main()

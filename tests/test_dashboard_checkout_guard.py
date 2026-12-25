"""Staleness/dirty guard for scripts/dashboard.py (morning dashboard hung on a stale, dirty checkout Dec 21-25, 2026).

Must-fail coverage: a synthetic stale checkout (old detached HEAD, behind origin/master) and a checkout whose
scripts/dashboard.py has uncommitted edits must be refused quickly; a clean checkout at origin/master, including a
detached HEAD there, must pass. Also checks that the dashboard never calls the optional YouTube metrics script."""
import os, shutil, subprocess, sys, tempfile, time, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import dashboard as D

ENV = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com",
       "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"}


def git(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, text=True, env=ENV).stdout.strip()


class CheckoutGuard(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="gcm-dashboard-guard-")
        self.repo = os.path.join(self.tmp, "repo")
        os.makedirs(os.path.join(self.repo, "scripts"))
        git(self.tmp, "init", "-q", "-b", "master", self.repo)
        self.script = os.path.join(self.repo, "scripts", "dashboard.py")
        shutil.copy(os.path.join(ROOT, "scripts", "dashboard.py"), self.script)
        git(self.repo, "add", "scripts/dashboard.py")
        git(self.repo, "commit", "-q", "-m", "old dashboard")
        self.old = git(self.repo, "rev-parse", "HEAD")
        with open(os.path.join(self.repo, "README"), "w") as f:
            f.write("newer master\n")
        git(self.repo, "add", "README")
        git(self.repo, "commit", "-q", "-m", "newer master")
        # origin/master points at the newer commit, like a fetched remote-tracking ref.
        git(self.repo, "update-ref", "refs/remotes/origin/master", "HEAD")
        self.current = git(self.repo, "rev-parse", "HEAD")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def problem(self):
        return D.checkout_problem(self.repo, self.script)

    def test_clean_origin_master_passes(self):
        self.assertIsNone(self.problem())

    def test_clean_detached_head_at_origin_master_passes(self):
        git(self.repo, "checkout", "-q", "--detach", "origin/master")
        self.assertIsNone(self.problem())

    def test_stale_detached_checkout_is_refused(self):
        git(self.repo, "checkout", "-q", "--detach", self.old)
        t = time.time()
        msg = self.problem()
        self.assertIsNotNone(msg)
        self.assertIn("stale", msg)
        self.assertIn("behind origin/master", msg)
        self.assertLess(time.time() - t, 5)

    def test_dirty_dashboard_script_is_refused(self):
        with open(self.script, "a") as f:
            f.write("\n# local uncommitted edit\n")
        msg = self.problem()
        self.assertIsNotNone(msg)
        self.assertIn("uncommitted local changes", msg)

    def test_stale_and_dirty_reports_both(self):
        git(self.repo, "checkout", "-q", "--detach", self.old)
        with open(self.script, "a") as f:
            f.write("\n# local uncommitted edit\n")
        msg = self.problem()
        self.assertIn("stale", msg)
        self.assertIn("uncommitted local changes", msg)

    def test_cli_exits_nonzero_fast_on_stale_checkout_without_writing(self):
        git(self.repo, "checkout", "-q", "--detach", self.old)
        out = os.path.join(self.tmp, "out.md")
        t = time.time()
        p = subprocess.run([sys.executable, self.script, "--prod", "--days", "7", "--out", out],
                           capture_output=True, text=True, timeout=10)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("dashboard refused to run", p.stderr)
        self.assertFalse(os.path.exists(out))
        self.assertLess(time.time() - t, 5)

    def test_not_a_git_checkout_is_skipped(self):
        plain = os.path.join(self.tmp, "plain")
        os.makedirs(os.path.join(plain, "scripts"))
        script = os.path.join(plain, "scripts", "dashboard.py")
        shutil.copy(self.script, script)
        self.assertIsNone(D.checkout_problem(plain, script))


class YoutubeStaysDecoupled(unittest.TestCase):
    def test_dashboard_does_not_run_youtube_metrics(self):
        with open(os.path.join(ROOT, "scripts", "dashboard.py")) as f:
            src = f.read()
        self.assertNotIn("youtube_metrics", src)
        self.assertNotIn("yt-dlp", src)


if __name__ == "__main__":
    unittest.main()

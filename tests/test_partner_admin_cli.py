"""scripts/partner_admin.py against the real partner Worker code (t701s3633).

The CLI reads the bot token from a chmod 600 file, never prints it, and only reaches /bot/*.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from partner_dev_server import node_ok  # noqa: E402

TOKEN = "c" * 64


@unittest.skipUnless(node_ok(), "needs Node 22.5+ (node:sqlite)")
class PartnerAdminCli(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        env = dict(os.environ, PARTNER_DEV_ENV=json.dumps({"BOT_ADMIN_TOKEN": TOKEN}))
        cls.proc = subprocess.Popen(["node", os.path.join(ROOT, "tests", "partner_worker_http.mjs")],
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, cwd=ROOT)
        cls.url = cls.sid = ""
        while not cls.url:
            line = cls.proc.stdout.readline()
            if not line:
                raise RuntimeError("partner_worker_http.mjs exited")
            if line.startswith("SHOP "):
                cls.sid = line.split()[1]
            if line.startswith("READY "):
                cls.url = line.split()[1]
        cls.tmp = tempfile.mkdtemp()
        cls.good = os.path.join(cls.tmp, "good")
        with open(cls.good, "w") as f:
            f.write(TOKEN + "\n")
        os.chmod(cls.good, 0o600)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=5)
        cls.proc.stdout.close()

    def cli(self, *args, token_file=None):
        env = dict(os.environ, GCM_PARTNER_URL=self.url, GCM_SITE="https://golfcartmap.test",
                   GCM_PARTNER_BOT_TOKEN_FILE=token_file or self.good)
        r = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "partner_admin.py"), *args],
                           capture_output=True, text=True, env=env, timeout=30)
        self.assertNotIn(TOKEN, r.stdout + r.stderr, "token must never be printed")
        return r

    def test_flow(self):
        sid = self.sid
        r = self.cli("show", sid)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("owner_email=(none) open_claim_links=0", r.stdout)
        r = self.cli("claim-link", sid)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertRegex(r.stdout, r"url=https://golfcartmap\.test/api/partner/claim/[a-f0-9]{48} expires_at=\d+ revoked_previous=0")
        r = self.cli("reissue", sid)
        self.assertIn("revoked_previous=1", r.stdout)
        self.assertIn("open_claim_links=1", self.cli("show", sid).stdout)
        r = self.cli("revoke", sid)
        self.assertEqual(r.stdout.strip(), "revoked shop=%s links=1" % sid)
        self.assertIn("open_claim_links=0", self.cli("show", sid).stdout)
        r = self.cli("set-owner", sid, "Owner@Example.com")
        self.assertIn("owner_email=owner@example.com", r.stdout)
        r = self.cli("claim-link", sid)
        self.assertEqual(r.returncode, 1)
        self.assertIn("HTTP 409", r.stdout)
        r = self.cli("clear-owner", sid)
        self.assertIn("owner_email=(none)", r.stdout)

    def test_create_find_update_shop(self):
        r = self.cli("create-shop", "--name", "Beach Golf Cart Rentals & Sales", "--slug", "beach-golf-cart-rentals",
                     "--region", "sd", "--logo-url", "https://img.example.com/logo.png", "--owner", "NMB@Example.com")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("slug=beach-golf-cart-rentals", r.stdout)
        self.assertIn("owner_email=nmb@example.com live=yes", r.stdout)
        self.assertIn("logo_url=https://img.example.com/logo.png", r.stdout)
        sid = r.stdout.split("id=")[1].split()[0]
        r = self.cli("find", "beach-golf-cart-rentals")
        self.assertIn("id=%s " % sid, r.stdout)
        r = self.cli("create-shop", "--name", "Again", "--slug", "beach-golf-cart-rentals", "--region", "sd")
        self.assertEqual(r.returncode, 1)
        self.assertIn("HTTP 409", r.stdout)
        self.assertIn("--slug beach-golf-cart-rentals-2", r.stdout)
        r = self.cli("create-shop", "--name", "Nowhere", "--region", "atlantis")
        self.assertEqual(r.returncode, 1)
        self.assertIn("HTTP 400", r.stdout)
        r = self.cli("update-shop", sid, "--pending", "--disable", "--name", "BGCR", "--logo-url", "https://img.example.com/2.png")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn('name="BGCR"', r.stdout)
        self.assertIn("live=no disabled=yes", r.stdout)
        self.assertIn("logo_url=https://img.example.com/2.png", r.stdout)
        r = self.cli("update-shop", sid, "--live", "--enable")
        self.assertIn("live=yes disabled=no", r.stdout)
        self.assertIn("live=yes", self.cli("show", sid).stdout)
        self.assertEqual(self.cli("update-shop", sid).returncode, 2)
        self.assertEqual(self.cli("update-shop", "beach-golf-cart-rentals", "--live").returncode, 2)

    def test_qr_links(self):
        r = self.cli("create-shop", "--name", "QR Shop", "--slug", "qr-shop", "--region", "sd")
        sid = r.stdout.split("id=")[1].split()[0]
        r = self.cli("qr-create", sid, "--label", "Cart stickers")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertRegex(r.stdout, r"created code=[a-z2-9]{8} url=https://\S+/q/[a-z2-9]{8} label=\"Cart stickers\" target=shop-map")
        code = r.stdout.split("code=")[1].split()[0]
        r = self.cli("qr-set", code, "--url", "https://example.com/sale", "--lock")
        self.assertIn("target=https://example.com/sale disabled=no locked=yes", r.stdout)
        r = self.cli("qr-set", code, "--url", "javascript:alert(1)")
        self.assertEqual(r.returncode, 1)
        self.assertIn("HTTP 400", r.stdout)
        r = self.cli("qr-set", code, "--default", "--unlock", "--disable")
        self.assertIn("target=shop-map disabled=yes locked=no", r.stdout)
        r = self.cli("qr-popup", sid, "--headline", "Welcome!", "--code", "ask", "--no-logo")
        self.assertEqual(r.stdout.strip(), 'popup headline="Welcome!" message="" show_logo=no code=ask')
        r = self.cli("qr-list", sid)
        self.assertIn("link code=%s" % code, r.stdout)
        self.assertIn("change at=", r.stdout)
        self.assertIn("actor=bot action=popup", r.stdout)
        self.assertEqual(self.cli("qr-set", code).returncode, 2)
        self.assertEqual(self.cli("qr-list", "qr-shop").returncode, 2)

    def test_wrong_token_is_401(self):
        bad = os.path.join(self.tmp, "bad")
        with open(bad, "w") as f:
            f.write("d" * 64)
        os.chmod(bad, 0o600)
        r = self.cli("show", self.sid, token_file=bad)
        self.assertEqual(r.returncode, 1)
        self.assertIn("HTTP 401", r.stdout)

    def test_token_file_must_be_private(self):
        loose = os.path.join(self.tmp, "loose")
        with open(loose, "w") as f:
            f.write(TOKEN)
        os.chmod(loose, 0o644)
        r = self.cli("show", self.sid, token_file=loose)
        self.assertEqual(r.returncode, 2)
        self.assertIn("chmod 600", r.stderr)

    def test_slug_is_not_an_id(self):
        r = self.cli("show", "markskarts")
        self.assertEqual(r.returncode, 2)


if __name__ == "__main__":
    unittest.main()

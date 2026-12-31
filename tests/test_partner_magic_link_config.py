"""Partner email sign-in config: keys stay secrets, copy has no em dashes, CI runs the Worker tests."""
from pathlib import Path
import os
import re
import unittest

ROOT = Path(os.path.dirname(os.path.abspath(__file__))).parent


class PartnerMagicLinkConfig(unittest.TestCase):
    def test_keys_are_never_plain_vars(self):
        text = (ROOT / "workers" / "partner" / "wrangler.toml").read_text(encoding="utf-8")
        live = [l for l in text.splitlines() if l.strip() and not l.lstrip().startswith("#")]
        for key in ("MAILER_KEY", "BOT_ADMIN_TOKEN", "PARTNER_SESSION_SECRET"):
            self.assertFalse([l for l in live if re.match(r"\s*%s\s*=" % key, l)], key + " must be a secret")

    def test_sign_in_copy_has_no_em_dashes(self):
        for rel in ("lib/partner_auth.js",):
            self.assertNotIn("\u2014", (ROOT / rel).read_text(encoding="utf-8"), rel)

    def test_ci_runs_the_magic_link_tests(self):
        ci = (ROOT / ".github" / "workflows" / "web-ci.yml").read_text(encoding="utf-8")
        self.assertIn("node --test tests/partner_magic_link.test.mjs", ci)

    def test_tokens_are_stored_hashed(self):
        src = (ROOT / "workers" / "partner" / "src" / "index.js").read_text(encoding="utf-8")
        self.assertIn("INSERT INTO login_tokens(token_hash,", src)
        self.assertIn("await sha256Hex(token), email, purpose", src)


if __name__ == "__main__":
    unittest.main()

"""Deployed partner Worker config must never opt in to the passwordless /auth/dev login."""
from pathlib import Path
import os
import re
import unittest

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
TOML = os.path.join(ROOT, "workers", "partner", "wrangler.toml")
SRC = os.path.join(ROOT, "workers", "partner", "src", "index.js")


class PartnerDevAuthConfig(unittest.TestCase):
    def test_wrangler_toml_never_sets_allow_dev_auth(self):
        text = Path(TOML).read_text(encoding="utf-8")
        live = [l for l in text.splitlines() if l.strip() and not l.lstrip().startswith("#")]
        self.assertFalse([l for l in live if re.match(r"\s*ALLOW_DEV_AUTH\s*=", l)], "ALLOW_DEV_AUTH must not be a deployed var")

    def test_auth_dev_checks_the_opt_in_before_anything_else(self):
        src = Path(SRC).read_text(encoding="utf-8")
        block = src[src.index("u.pathname === '/auth/dev'"):][:400]
        first_check = block.splitlines()[1].strip()
        self.assertIn("devAuthAllowed(env)", first_check)
        self.assertIn("403", first_check)


if __name__ == "__main__":
    unittest.main()

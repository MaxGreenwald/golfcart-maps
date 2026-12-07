"""web-ci.yml supply-chain guard: every third-party action is pinned to a full commit SHA, and the
workflow token is read-only. A moved tag or a compromised action cannot change what CI runs."""
import os
import re
import unittest

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
WORKFLOW = os.path.join(ROOT, ".github", "workflows", "web-ci.yml")
USES = re.compile(r"^\s*-?\s*uses:\s*(\S+)(.*)$", re.M)
PINNED = re.compile(r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$")


class CiWorkflowHardening(unittest.TestCase):
    def setUp(self):
        with open(WORKFLOW, encoding="utf-8") as handle:
            self.text = handle.read()

    def test_every_action_is_pinned_to_a_full_sha_with_a_version_comment(self):
        found = USES.findall(self.text)
        self.assertTrue(found, "no uses: lines found")
        for ref, rest in found:
            if ref.startswith("./"):
                continue
            self.assertRegex(ref, PINNED, "pin %s to a 40-character commit SHA" % ref)
            self.assertRegex(rest, r"#\s*v\d", "add a '# vX.Y.Z' comment after %s" % ref)

    def test_workflow_token_is_read_only_at_the_top_level(self):
        self.assertRegex(self.text, r"(?m)^permissions:\n  contents: read\n")
        self.assertNotRegex(self.text, r"(?m)^\s+permissions:\s*\n?\s*(write-all|.*: write)")


if __name__ == "__main__":
    unittest.main()

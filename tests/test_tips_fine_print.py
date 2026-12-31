"""Tips & fine print on the map names Golf Cart Maps LLC and omits retired lines.

The map shell is public/index.html (served as /map). Privacy policy copy lives
in public/privacy.html and is outside this check.
"""
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as handle:
        return handle.read()


def tips_block(html):
    match = re.search(
        r'<details id="more">.*?Tips & fine print.*?</details>',
        html,
        re.S,
    )
    if not match:
        raise AssertionError("Tips & fine print details block missing")
    return match.group(0)


class TipsFinePrint(unittest.TestCase):
    def test_map_tips_copy(self):
        html = read("public/index.html")
        block = tips_block(html)
        self.assertIn("© 2026 Golf Cart Maps LLC", block)
        self.assertIn("Golf Cart Maps LLC accepts no liability", block)
        self.assertNotIn("Matchimus LLC", block)
        self.assertNotIn("Available today in Greater San Diego.", block)
        self.assertNotIn("Data: OSM", block)
        self.assertRegex(
            block,
            r'<div id="foot" style="display:block">Request new areas:',
        )
        self.assertNotIn("  Request new areas:", block)
        self.assertIn("not legal advice", block)
        self.assertIn('id="dmeta"', block)

    def test_region_load_does_not_write_osm_date_line(self):
        app = read("public/app.js")
        self.assertNotIn("Data: OSM", app)
        self.assertIn("$('dmeta').textContent='';", app)
        self.assertIn("Verified by 2 sources:", app)
        self.assertIn("last verified", app)

    def test_privacy_page_untouched_by_this_check(self):
        privacy = read("public/privacy.html")
        self.assertIn("Golf Cart Maps LLC", privacy)
        self.assertNotIn("Tips & fine print", privacy)


if __name__ == "__main__":
    unittest.main()

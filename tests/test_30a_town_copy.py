"""Town page copy must agree with the 30A map's community-rule tiers.

Every official_ban / official_rental ban in research/regions/30a.json must be
cited by a town page, and a page citing one may not tell readers LSVs are
simply fine. shop_only areas get no town-page copy.
"""
import glob, json, os, re, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OFFICIAL = ("official_ban", "official_rental")
# Communities with their own town page: the answer itself must state the rule.
OWN_PAGE = {"rosemary-beach": "official_ban", "alys-beach": "official_ban",
            "seacrest-beach": "official_ban", "watercolor": "official_rental",
            "sandestin": "official_rental"}


def towns():
    out = {}
    for f in glob.glob(os.path.join(ROOT, "content/towns/30a/*.json")):
        t = json.load(open(f))
        out[t["slug"]] = t
    return out


def bans():
    return json.load(open(os.path.join(ROOT, "research/regions/30a.json")))["bans"]


class TownCopyMatchesTiers(unittest.TestCase):
    def test_every_official_ban_is_cited_by_a_town_page(self):
        cited = {u for t in towns().values() for u in t.get("sources", [])}
        for b in bans():
            if b.get("tier") in OFFICIAL:
                self.assertIn(b["url"], cited, b["label"])

    def test_pages_citing_a_community_rule_do_not_say_lsvs_are_fine(self):
        urls = {b["url"] for b in bans() if b.get("tier") in OFFICIAL}
        for slug, t in towns().items():
            hit = urls & set(t.get("sources", []))
            if not hit:
                continue
            if slug in OWN_PAGE or slug == "watersound-beach":
                # the page is about the restricted community itself
                self.assertNotEqual(t["lsv"]["allowed"], "yes", slug)
                self.assertNotRegex(t["answer_short"], r"(?i)LSVs yes", slug)
            else:
                # a wider town: an FAQ must warn about the community inside it
                self.assertTrue(any(re.match(r"(No|Only)\b", f["a"]) and re.search(r"(?i)rental|own condo rules|community", f["a"]) for f in t["faq"]), slug)
            rule_urls = {r.get("source_url") for r in t["rules"]}
            for u in hit:
                self.assertTrue(u in rule_urls or slug == "watercolor" and u.startswith("https://fl-wcca"), (slug, u))

    def test_own_page_answer_states_the_community_rule(self):
        ts = towns()
        for slug, tier in OWN_PAGE.items():
            a = ts[slug]["answer_short"]
            if tier == "official_ban":
                self.assertRegex(a, r"community's own rules do not allow golf carts or LSVs", slug)
            else:
                self.assertRegex(a, r"outside rental carts and LSVs are not allowed", slug)
                self.assertRegex(a, r"owners' carts", slug)

    def test_shop_only_areas_get_no_town_copy(self):
        shop = {b["url"] for b in bans() if b.get("tier") == "shop_only"}
        for slug, t in towns().items():
            self.assertFalse(shop & set(t.get("sources", [])), slug)
            self.assertNotIn("Shop map only", json.dumps(t), slug)

    def test_no_em_dashes(self):
        for slug, t in towns().items():
            self.assertNotIn("\u2014", json.dumps(t, ensure_ascii=False), slug)


if __name__ == "__main__":
    unittest.main()

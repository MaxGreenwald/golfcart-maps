"""Every row of the Oct 22 backlinks list renders as a followed, descriptive Local resources link on its town or region page."""
import collections, csv, glob, json, os, re, shutil, sys, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import seo_towns as T, seo_pages as P, seo_common as C
DROPPED = {"https://www.cityofmarcoisland.com/police/page/low-speed-vehicles"}  # 404 on Oct 22, 2026
def all_resources():
    for f in glob.glob(os.path.join(T.TOWNS, "*", "*.json")):
        t = json.load(open(f)); yield "/%s/%s" % (t["region"], t["slug"]), t.get("local_resources", [])
    for slug, items in json.load(open(P.RES)).items(): yield "/" + slug, items
class LocalLinks(unittest.TestCase):
    def test_counts_and_shape(self):
        items = [(p, r) for p, L in all_resources() for r in L]
        self.assertEqual(len(items), 60 + 23 + 4 + 11 + 24 + 4 + 4 + 68 + 70 + 77 + 30 + 3)   # prior batches, plus 24 region pages added to reach 100 towns, plus 4 on the Nov 16 town guides (t151s713), plus 4 Orange Beach Canal Road trail sources, plus 68 Evolution dealer region pages (Dec 16 2026), plus 70 more in Evolution dealer region batch 2 (Dec 16 2026), plus 77 in batch 3 (Dec 16 2026), plus 30 held-back dealer towns (Dec 17 2026), plus 3 local citations for Cocoa Beach, Myrtle Beach and Panama City Beach (Dec 29 2026)
        urls = [r["url"] for _, r in items]
        by_page = collections.defaultdict(list)
        for p, r in items: by_page[p].append(r["url"])
        for p, us in by_page.items(): self.assertEqual(len(us), len(set(us)), p)
        # Shared on purpose: the same statute covers more than one town.
        shared = {
            "https://www.flsenate.gov/Laws/Statutes/2026/0316.2122",  # Fort Myers and Siesta Key
            "https://www.scstatehouse.gov/code/t56c002.php",  # Port Royal and Georgetown
            "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=VEH&sectionNum=21716",  # Morro Bay and Pismo Beach
            "https://www.flsenate.gov/Laws/Statutes/2025/316.2122",  # Islamorada and Key Largo
            "https://statutes.capitol.texas.gov/GetStatute.aspx?Code=TN&Value=551.303",  # Texas LSV law, every new Texas Evolution dealer town
            "https://www.azleg.gov/ars/28/00966.htm",  # Arizona LSV law, every new Arizona Evolution dealer town
            "https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=VEH&sectionNum=21260",  # California LSV law, every new California Evolution dealer town
            "https://www.ncleg.gov/EnactedLegislation/Statutes/HTML/BySection/Chapter_20/GS_20-121.1.html",  # North Carolina LSV law, every new North Carolina Evolution dealer town
            "https://delcode.delaware.gov/title21/c021/sc01/index.html",  # Delaware LSV law, Frankford and Dover
            "https://law.justia.com/codes/georgia/title-40/chapter-6/article-13/part-1/section-40-6-362/",  # Georgia LSV law, every new Georgia Evolution dealer town
            "https://legislature.idaho.gov/statutesrules/idstat/title49/t49ch6/sect49-663/",  # Idaho LSV law, every new Idaho Evolution dealer town (batch 3)
            "https://www.ilga.gov/documents/legislation/ilcs/documents/062500050K11-1426.2.htm",  # Illinois LSV law, every new Illinois Evolution dealer town (batch 3)
            "https://iga.in.gov/ic/2026/Title_9/Article_21/Chapter_5.pdf",  # Indiana LSV law, every new Indiana Evolution dealer town (batch 3)
            "https://www.ksrevisor.gov/statutes/chapters/ch08/008_015_0101.html",  # Kansas LSV law, every new Kansas Evolution dealer town (batch 3)
            "https://legis.la.gov/Legis/Law.aspx?d=181445",  # Louisiana LSV law, every new Louisiana Evolution dealer town (batch 3)
            "https://www.legislature.mi.gov/Laws/MCL?objectName=MCL-257-660",  # Michigan LSV law, every new Michigan Evolution dealer town (batch 3)
            "https://www.revisor.mn.gov/statutes/cite/169.224",  # Minnesota LSV law, every new Minnesota Evolution dealer town (batch 3)
            "https://revisor.mo.gov/main/OneSection.aspx?section=304.029",  # Missouri LSV law, every new Missouri Evolution dealer town (batch 3)
            "https://nebraskalegislature.gov/laws/statutes.php?statute=60-6,380",  # Nebraska LSV law, every new Nebraska Evolution dealer town (batch 3)
            "https://law.justia.com/codes/new-mexico/chapter-66/article-3/part-12/section-66-3-1103/",  # New Mexico LSV law, every new New Mexico Evolution dealer town (batch 3)
            "https://www.leg.state.nv.us/nrs/NRS-484B.html",  # Nevada LSV law, every new Nevada Evolution dealer town (batch 3)
            "https://www.nysenate.gov/legislation/laws/VAT/2262",  # New York LSV law, every new New York Evolution dealer town (batch 3)
            "https://codes.ohio.gov/ohio-revised-code/section-4511.214",  # Ohio LSV law, every new Ohio Evolution dealer town (batch 3)
            "https://law.justia.com/codes/oklahoma/title-47/section-47-11-805-1/",  # Oklahoma LSV law, every new Oklahoma Evolution dealer town (batch 3)
            "https://www.oregonlegislature.gov/bills_laws/ors/ors811.html",  # Oregon LSV law, every new Oregon Evolution dealer town (batch 3)
            "https://www.legis.state.pa.us/WU01/LI/LI/CT/HTM/75/00.035.093.000..HTM",  # Pennsylvania LSV law, every new Pennsylvania Evolution dealer town (batch 3)
            "https://sdlegislature.gov/Statutes/32-25-27",  # South Dakota LSV law, every new South Dakota Evolution dealer town (batch 3)
            "https://law.lis.virginia.gov/vacode/title46.2/chapter8/section46.2-908.3/",  # Virginia LSV law, every new Virginia Evolution dealer town (batch 3)
            "https://app.leg.wa.gov/RCW/default.aspx?cite=46.61.725",  # Washington LSV law, every new Washington Evolution dealer town (batch 3)
            "https://mca.legmt.gov/bills/mca/title_0610/chapter_0080/part_0030/section_0780/0610-0080-0030-0780.html",  # Montana LSV law, every new Montana dealer town
            "https://law.justia.com/codes/mississippi/title-63/chapter-32/section-63-32-3/",  # Mississippi statute, dealer towns with no street list
            "https://law.justia.com/codes/alabama/title-11/title-2/chapter-73/section-11-73-2/",  # Alabama Class 2 LSV statute, dealer towns with no street list
            "https://law.justia.com/codes/tennessee/title-55/chapter-8/part-1/section-55-8-185/",  # Tennessee LSV law, every new Tennessee dealer town
            "https://law.justia.com/codes/arkansas/title-14/subtitle-3/chapter-54/subchapter-14/section-14-54-1410/",  # Arkansas golf cart statute, every new Arkansas dealer town
        }
        dups = {u for u, n in collections.Counter(urls).items() if n > 1}
        self.assertEqual(dups, shared)
        self.assertFalse(DROPPED & set(urls))
        for p, r in items:
            self.assertTrue(r["url"].startswith("https://"), r)
            self.assertGreaterEqual(len(r["name"].split()), 3, r)  # descriptive anchor, not "click here"
            self.assertNotRegex(" ".join(r.values()), r"(?i)\bbeta\b|click here")
    def test_region_page_renders_followed(self):
        out = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, out); P.build(out)
        h = open(os.path.join(out, "outerbanks.html")).read()
        sec = h.split("<h2>Local resources</h2>", 1)[1].split("</ul>", 1)[0]
        for a in re.findall(r'<a [^>]*>', sec): self.assertNotIn("nofollow", a)
        self.assertIn('href="https://www.outerbanks.org/"', sec); self.assertIn('href="https://www.nagsheadnc.gov/"', sec)
        self.assertNotIn("Local resources", open(os.path.join(out, "sandiego.html")).read())
    def test_town_page_renders_every_link(self):
        out = tempfile.mkdtemp(); self.addCleanup(shutil.rmtree, out)
        open(os.path.join(out, "sitemap.xml"), "w").write("<urlset></urlset>"); T.build(out)
        h = open(os.path.join(out, "sandiego", "coronado.html")).read()
        sec = h.split("<h2>Local resources</h2>", 1)[1].split("</ul>", 1)[0]
        self.assertEqual(sec.count("<li>"), 2); self.assertNotIn("nofollow", sec)
if __name__ == "__main__": unittest.main()

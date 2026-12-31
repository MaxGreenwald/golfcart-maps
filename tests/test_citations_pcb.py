import glob, html, json, os, subprocess, sys, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import seo_common as C
import seo_pages

def load(p):
    with open(os.path.join(ROOT, p), encoding="utf-8") as f:
        return json.load(f)

CITATIONS = {
    "cocoabeach": ("https://www.cocoabeachwaterfrontliving.com/blog/posts/2026-11-18-can-you-drive-a-golf-cart-in-cocoa-beach/", "Can You Drive a Golf Cart in Cocoa Beach, FL? by Carrie Liotta"),
    "myrtlebeach": ("https://grandstranddispatch.com/horry-county/2026/10/golf-cart-rules-myrtle-beach-north-myrtle-beach-horry/", "Golf cart rules in Myrtle Beach, North Myrtle Beach and Horry County"),
    "panamacitybeach": ("https://emeraldcoastdispatch.com/", "Emerald Coast Dispatch local news"),
}

class CitationsAndPCB(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.regs = load("public/data/regions.json")
        cls.effective = C.effective_rules()
        cls.pages = {}
        for r in cls.regs:
            if r.get("slug") in CITATIONS:
                cls.pages[r["slug"]] = seo_pages.region_page(r, cls.effective[r["id"]])
        cls.index = load("public/data/pcb/index.json")
        cls.segs = []
        for f in sorted(glob.glob(os.path.join(ROOT, "public/data/pcb/tiles/*.json"))):
            cls.segs.extend(load(f))
        js = r"""
const fs=require('fs'),path=require('path');
const R=require(path.resolve('public/roadrule.js'));
const rules=JSON.parse(fs.readFileSync('public/data/rules.json'));
const regs=JSON.parse(fs.readFileSync('public/data/regions.json'));
const reg=regs.find(r=>r.id==='pcb');
const dir='public/data/pcb/tiles';
const segs=fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort().flatMap(f=>JSON.parse(fs.readFileSync(path.join(dir,f))));
const out={};
for(const v of ['golf_cart','lsv']){
 for(const [kind,r] of [['legal',R.ruleFor(rules,reg,v)],['mode',R.modeRule(rules,reg,v)]]){
  const synthetic=[20,25,30,35,40].map(n=>R.cls([0,'residential',n,'d',0,1,2,[]],r));
  out[v+'_'+kind]={max:r.max_posted,cite:r.cite,local_details:r.local_details||[],
   synthetic,classes:segs.map(s=>R.cls(s,r)),sub:R.modeSub(r,R.ruleFor(rules,reg,'golf_cart'))};
 }
}
const app=fs.readFileSync('public/app.js','utf8');
const start=app.indexOf('function localRulePopup()'),end=app.indexOf('function ruleNotes()');
const esc=t=>String(t??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const popup=reg=>start>=0&&end>start?new Function('REG','esc',app.slice(start,end)+';return localRulePopup();')(reg,esc):'';
out.popup=popup(reg);
out.otherPopup=popup(regs.find(r=>r.id==='cocoabeach'));
out.popupUsed=app.includes('$' + '{localRulePopup()}');
process.stdout.write(JSON.stringify(out));
"""
        r = subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, text=True, check=True)
        cls.out = json.loads(r.stdout)

    def test_local_citations_on_requested_pages(self):
        for slug, (url, title) in CITATIONS.items():
            with self.subTest(slug=slug):
                page = html.unescape(self.pages[slug])
                self.assertIn("<h2>Local resources</h2>", page)
                block = page.split("<h2>Local resources</h2>", 1)[1].split("</ul>", 1)[0]
                self.assertIn(f'<a href="{url}">', block)
                self.assertIn(title, block)
        self.assertNotIn("walton-county-golf-cart-lsv-road-rules", self.pages["panamacitybeach"])
        self.assertIn("clip_id=4536&amp;meta_id=240956", self.pages["cocoabeach"])

    def test_pcb_page_and_app_share_25_mph_rule(self):
        out = self.out
        page = html.unescape(self.pages["panamacitybeach"])
        main = page.split("<body", 1)[1]
        for bad in ("UNCONFIRMED", "FLHSMV/FDOT", "30 mph", "app uses the designation"):
            self.assertNotIn(bad, main)
        for k in ("golf_cart_legal", "golf_cart_mode"):
            r = out[k]
            self.assertEqual(r["max"], 25)
            self.assertEqual(r["synthetic"], [0, 0, 3, 3, 3])
            self.assertNotIn("UNCONFIRMED", r["cite"])
            self.assertIn(r["cite"], page)
            self.assertIn("25 mph", r["sub"])
            self.assertTrue(r["local_details"])
            for detail in r["local_details"]:
                self.assertIn(detail, page)
                self.assertIn(detail, html.unescape(out["popup"]))
        for url in (
            "https://www.pcbfl.gov/183/Low-Speed-Vehicles-LSVs",
            "https://mcclibraryfunctions.azurewebsites.us/api/ordinanceDownload/14445/857499/pdf?forceDownload=true",
        ):
            self.assertIn(url, page)
            self.assertIn(url, html.unescape(out["popup"]))
        self.assertIn("Sec. 22-107", page)
        self.assertIn("only at designated crossings marked with official signs", page)
        self.assertTrue(out["popupUsed"])
        self.assertEqual(out["otherPopup"], "")
        self.assertEqual(out["lsv_legal"]["max"], 35)
        self.assertEqual(out["lsv_legal"]["synthetic"], [0, 0, 0, 0, 3])

    def test_pcb_prohibited_streets_are_closed(self):
        out = self.out
        names = self.index["names"]
        banned = {
            "Front Beach Road", "Hutchison Boulevard", "Panama City Beach Parkway", "US 98",
            "Thomas Drive", "South Thomas Drive", "North Lagoon Drive", "Churchwell Road",
            "Churchwell Drive", "Beckrich Road", "Alf Coleman Road", "Clara Avenue",
            "Hill Road", "Hills Road", "Powell Adams Road", "SR 79", "Arnold Road",
        }
        seen = set()
        failures = []
        for i, s in enumerate(self.segs):
            n = names[s[0]]
            if s[3] == "c":
                continue
            south_jackson = n == "Richard Jackson Boulevard" and max(p[1] for p in s[7]) <= 30.19602
            if n in banned or south_jackson or n == "Beach Boulevard":
                seen.add(n)
                for k in ("golf_cart_legal", "golf_cart_mode"):
                    if out[k]["classes"][i] != 3:
                        failures.append((k, n, s[:4]))
            if n in ("Hutchison Boulevard", "Panama City Beach Parkway", "US 98"):
                if out["lsv_legal"]["classes"][i] != 3:
                    failures.append(("lsv", n, s[:4]))
            if n == "Richard Jackson Boulevard" and min(p[1] for p in s[7]) >= 30.19614:
                self.assertFalse(len(s) > 9 and s[9] == 4, "north Richard Jackson is not an ordinance ban")
            if s[2] is not None and s[2] > 25 and out["golf_cart_legal"]["classes"][i] != 3:
                failures.append(("speed", n, s[:4]))
        self.assertEqual(failures[:10], [])
        self.assertTrue({"Front Beach Road", "Hutchison Boulevard", "Clara Avenue", "Thomas Drive"} <= seen)
        self.assertTrue(any(c != 3 for c in out["golf_cart_legal"]["classes"]))

    def test_other_florida_regions_keep_state_rule(self):
        other = next(r for r in self.regs if r["state"] == "FL" and not r.get("rule"))
        state = load("public/data/rules.json")["FL"]
        self.assertEqual(self.effective[other["id"]]["golf_cart"]["cite"], state["golf_cart"]["cite"])
        self.assertEqual(self.effective[other["id"]]["golf_cart"]["max_posted"], state["golf_cart"]["max_posted"])

if __name__ == "__main__":
    unittest.main()

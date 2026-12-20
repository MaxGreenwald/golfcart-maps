"""Search helpers for the town picker stay compatible with pickerList."""
import json, os, subprocess, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PUB = os.path.join(ROOT, "public")
NODE = r"""
const G=require(process.argv[1]), R=JSON.parse(require('fs').readFileSync(process.argv[2]));
const extra=R.concat([{id:'hid',short:'Hidden Town',name:'Hidden Town, FL',slug:'hiddentown',label:'Secret Cove',aliases:['Palm Key'],state:'FL',hidden:true}]);
console.log(JSON.stringify({
  az:G.pickerList(R,null,false).map(o=>o.text),
  tybee:G.filterList(R,null,false,'Tybee').map(o=>o.id),
  florida:G.filterList(R,null,false,'Florida').map(o=>o.id),
  fl:G.filterList(R,null,false,'FL').map(o=>o.id),
  empty:G.filterList(R,null,false,'').map(o=>o.id),
  keep:G.filterList(extra,'hid',false,'Palm Key').map(o=>o.id),
  hidden:G.filterList(extra,null,false,'Palm Key').map(o=>o.id)
}));
"""


class CityPickHelpers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        out = subprocess.run(
            ["node", "-e", NODE, os.path.join(PUB, "regions.js"), os.path.join(PUB, "data/regions.json")],
            capture_output=True, text=True, check=True,
        ).stdout
        cls.r = json.loads(out)
        with open(os.path.join(PUB, "data/regions.json")) as f:
            cls.regs = json.loads(f.read())

    def test_az_order_unchanged(self):
        names = self.r["az"]
        self.assertEqual(names, sorted(names, key=str.casefold))

    def test_search_city_and_state(self):
        self.assertIn("tybee", self.r["tybee"])
        self.assertTrue(self.r["florida"])
        self.assertTrue(all(next(x["state"] for x in self.regs if x["id"] == i) == "FL" for i in self.r["florida"]))
        self.assertIn("villages", self.r["fl"])

    def test_empty_query_is_full_picker(self):
        vis = [o["id"] for o in json.loads(subprocess.run(
            ["node", "-e", "const G=require(process.argv[1]),R=JSON.parse(require('fs').readFileSync(process.argv[2]));console.log(JSON.stringify(G.pickerList(R,null,false)))",
             os.path.join(PUB, "regions.js"), os.path.join(PUB, "data/regions.json")],
            capture_output=True, text=True, check=True).stdout)]
        self.assertEqual(self.r["empty"], vis)

    def test_hidden_keep_id_alias(self):
        self.assertIn("hid", self.r["keep"])
        self.assertNotIn("hid", self.r["hidden"])

    def test_picker_markup(self):
        with open(os.path.join(PUB, "index.html")) as f:
            html = f.read()
        self.assertIn('src="citypick.js"', html)
        self.assertIn("#cityPickQ{", html)
        self.assertIn("font:600 16px", html)
        self.assertNotIn("—", html[html.index("#cityPick"):html.index("#cityPick") + 2500])
        with open(os.path.join(PUB, "sw.js")) as f:
            self.assertIn("'citypick.js'", f.read())


if __name__ == "__main__":
    unittest.main()

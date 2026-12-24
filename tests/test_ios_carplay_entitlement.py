"""CarPlay must ship in every iOS build (Max t914s5473, Dec 23 2026).

Builds 58, 59 (App Store 1.3) and 60 (App Store 1.4) were signed without
com.apple.developer.carplay-maps because ios-testflight.yml swapped in the
no-CarPlay entitlements file on every push to ios-release, so Golf Cart Maps
disappeared from CarPlay screens. These checks pin the fix in the repo; the
workflow itself checks the signed archive and the exported ipa before upload.
"""
import plistlib
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CARPLAY = "com.apple.developer.carplay-maps"


def rd(p):
    return (ROOT / p).read_text(encoding="utf-8")


class IosCarPlayEntitlement(unittest.TestCase):
    def test_app_entitlements_include_carplay(self):
        ent = plistlib.loads((ROOT / "ios/App/App/App.entitlements").read_bytes())
        self.assertIs(ent.get(CARPLAY), True)
        self.assertIn(CARPLAY, rd("ios/App/App/App.entitlements"))

    def test_info_plist_declares_carplay_scene(self):
        info = plistlib.loads((ROOT / "ios/App/App/Info.plist").read_bytes())
        scenes = info["UIApplicationSceneManifest"]["UISceneConfigurations"]
        self.assertIn("CPTemplateApplicationSceneSessionRoleApplication", scenes)
        delegates = [c.get("UISceneDelegateClassName", "") for c in scenes["CPTemplateApplicationSceneSessionRoleApplication"]]
        self.assertTrue(any(d.endswith(".CarPlaySceneDelegate") for d in delegates), delegates)

    def test_xcode_project_signs_with_carplay_entitlements(self):
        pbx = rd("ios/App/App.xcodeproj/project.pbxproj")
        found = re.findall(r"CODE_SIGN_ENTITLEMENTS = ([^;]+);", pbx)
        self.assertTrue(found, "no CODE_SIGN_ENTITLEMENTS in project")
        self.assertEqual(set(found), {"App/App.entitlements"})
        self.assertNotIn("NoCarPlay", pbx)

    def test_release_workflow_never_drops_carplay(self):
        wf = rd(".github/workflows/ios-testflight.yml")
        self.assertNotIn("NoCarPlay", wf)
        self.assertNotIn("inputs.carplay", wf)
        self.assertNotRegex(wf, r"(?m)^\s+carplay:\s*$")
        # Archive check is unconditional: the grep that requires CarPlay is not guarded by an if.
        self.assertRegex(wf, r"(?m)^\s+grep -q com\.apple\.developer\.carplay-maps build/ent\.plist \|\|")
        self.assertNotRegex(wf, r'if \[ "\$\{\{ inputs\.carplay \}\}"')
        # Exported ipa is checked before the upload step.
        ipa_check = wf.index("grep -q com.apple.developer.carplay-maps build/ipa-ent.plist ||")
        upload = wf.index("- name: Upload to TestFlight")
        self.assertLess(ipa_check, upload)
        self.assertIn("<key>destination</key><string>export</string>", wf[:upload])

    def test_version_is_1_4_1_in_workflow_and_project(self):
        self.assertIn("MARKETING_VERSION=1.4.1 ", rd(".github/workflows/ios-testflight.yml"))
        self.assertEqual(rd("ios/App/App.xcodeproj/project.pbxproj").count("MARKETING_VERSION = 1.4.1;"), 2)


if __name__ == "__main__":
    unittest.main()

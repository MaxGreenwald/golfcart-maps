"""Unit tests for native iOS StoreKit 2 $1/month subscription paywall and CarPlay entitlement preservation."""
import json
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def rd(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


class TestIOSStoreKitPaywall(unittest.TestCase):
    def test_swift_storekit_plugin_and_policy_exist_and_wire_product_id(self):
        policy = rd("ios/App/App/GCMStoreKitPolicy.swift")
        plugin = rd("ios/App/App/GCMStoreKitPlugin.swift")
        voice = rd("ios/App/App/GCMVoice.swift")
        self.assertIn('monthlyProductID = "com.matchimus.golfcartmaps.unlimited.monthly"', policy)
        self.assertIn("import StoreKit", plugin)
        self.assertIn("@objc(GCMStoreKit)", plugin)
        self.assertIn("CAPBridgedPlugin", plugin)
        for method in ("getProduct", "purchase", "restore", "getEntitlement"):
            self.assertIn(f'name: "{method}"', plugin)
        self.assertIn("Product.products(for:", plugin)
        self.assertIn("product.purchase()", plugin)
        self.assertIn("Transaction.currentEntitlements", plugin)
        self.assertIn("Transaction.updates", plugin)
        self.assertIn("AppStore.sync()", plugin)
        self.assertIn("bridge?.registerPluginInstance(GCMStoreKitPlugin())", voice)
        self.assertNotIn("\u2014", policy)
        self.assertNotIn("\u2014", plugin)

    def test_storekit_config_matches_asc_1_dollar_monthly(self):
        cfg = json.loads(rd("ios/App/App/GCMUnlimited.storekit"))
        groups = cfg["subscriptionGroups"]
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0]["id"], "22752688")
        subs = groups[0]["subscriptions"]
        self.assertEqual(len(subs), 1)
        sub = subs[0]
        self.assertEqual(sub["productID"], "com.matchimus.golfcartmaps.unlimited.monthly")
        self.assertEqual(sub["displayPrice"], "1.00")
        self.assertEqual(sub["recurringSubscriptionPeriod"], "P1M")

    def test_pbxproj_includes_storekit_files_with_unique_ids_and_keeps_carplay(self):
        pbx = rd("ios/App/App.xcodeproj/project.pbxproj")
        for fname in ("GCMStoreKitPlugin.swift", "GCMStoreKitPolicy.swift"):
            self.assertIn(f"/* {fname} in Sources */", pbx)
            self.assertIn(f"path = {fname};", pbx)
        for uid in ("C0A900000000000000000001", "C0A900000000000000000002",
                    "C0A900000000000000000003", "C0A900000000000000000004"):
            self.assertGreaterEqual(pbx.count(uid), 2)
        # CarPlay entitlement and version untouched
        self.assertEqual(pbx.count("CODE_SIGN_ENTITLEMENTS = App/App.entitlements;"), 2)
        self.assertIn("com.apple.developer.carplay-maps", rd("ios/App/App/App.entitlements"))

    def test_pay_js_ios_uses_native_storekit_no_stripe_redirect_and_keeps_web_stripe(self):
        pay = rd("public/pay.js")
        self.assertIn("com.matchimus.golfcartmaps.unlimited.monthly", pay)
        self.assertIn("GCMStoreKit", pay)
        self.assertNotIn("https://golfcartmap.com/?upgrade=map", pay)
        self.assertNotIn("payMapExt", pay)
        self.assertIn("Keep getting cart-legal routes", pay)
        self.assertIn("Restore Purchases", pay)
        self.assertIn(
            "Subscription automatically renews monthly unless canceled at least 24 hours before the end of the current period.",
            pay,
        )
        self.assertIn("https://golfcartmap.com/terms", pay)
        self.assertIn("https://golfcartmap.com/privacy", pay)
        # Web Stripe checkout remains intact for non-iOS users
        self.assertIn('id="payMapSub"', pay)
        self.assertIn("api('checkout',post({plan:'map'}))", pay)
        self.assertIn("Secure checkout by Stripe.", pay)
        self.assertNotIn("\u2014", pay)
        self.assertFalse(re.search(r"\bbeta\b", pay, re.I))


if __name__ == "__main__":
    unittest.main()

"""Scorecard headline: filtered WAI only (no Unfiltered caveat)."""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import dashboard as D


class ExcludeLine(unittest.TestCase):
    def test_headline_is_filtered_without_unfiltered_caveat(self):
        md = D.render({"weekly_active": 40, "weekly_active_route_users": 12,
                       "weekly_active_unfiltered": 274, "weekly_active_route_users_unfiltered": 36,
                       "days": 7, "totals": {}, "daily": []},
                      "production", "https://gcm-analytics.example/stats", "2026-10-25")
        self.assertIn("Weekly active installs: **40** (route users: 12)", md)
        self.assertNotIn("Unfiltered", md)
        self.assertNotIn("unfiltered", md)
        self.assertNotIn("Excluded internal/test installs", md)

    def test_old_worker_still_renders(self):
        md = D.render({"weekly_active": 274, "weekly_active_route_users": 36, "days": 7, "totals": {"installs": 274}, "daily": []},
                      "production", "https://gcm-analytics.example/stats", "2026-10-25")
        self.assertIn("Weekly active installs: **274** (route users: 36)", md)
        self.assertNotIn("Unfiltered", md)


class FailedSearches(unittest.TestCase):
    BASE = {"weekly_active": 1, "weekly_active_route_users": 1, "days": 7, "totals": {}, "daily": [],
            "towns": [{"town": "sd", "routes_searched": 30}]}
    F = {"days": 7, "total": 3, "truncated": False, "by_reason": [{"reason": "no_legal_route", "n": 2}, {"reason": "no_road_nearby", "n": 1}],
         "by_town": [{"town": "sd", "failed": 3, "no_legal_route": 2}], "daily": [{"day": "2026-12-01", "failed": 3}],
         "top_routes": [{"from": "32.96,-117.27", "to": "32.72,-117.16", "n": 2}]}

    def test_section_has_reason_town_rate_and_repeated_routes(self):
        md = D.render(self.BASE, "production", "https://x/stats", "2026-12-01", failed=self.F)
        self.assertIn("## Failed searches", md)
        self.assertIn("**3**", md)
        self.assertIn("| sd | 3 | 2 | 10% |", md)
        self.assertIn("| 32.96,-117.27 | 32.72,-117.16 | 2 |", md)

    def test_older_worker_says_so_and_callers_that_do_not_ask_see_nothing(self):
        self.assertIn("not available yet", D.render(self.BASE, "production", "https://x/stats", "2026-12-01", failed=None))
        self.assertNotIn("Failed searches", D.render(self.BASE, "production", "https://x/stats", "2026-12-01"))


if __name__ == "__main__":
    unittest.main()

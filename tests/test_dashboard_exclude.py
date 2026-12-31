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


class RouteFunnel(unittest.TestCase):
    BASE = {"weekly_active": 4, "weekly_active_route_users": 3, "days": 7,
            "totals": {"installs": 4, "sessions": 5, "events": 20},
            "daily": [{"routes_searched": 10, "routes_found": 8, "routes_completed": 3}]}

    def test_four_steps_overall_and_phone_vs_carplay(self):
        s = dict(self.BASE, funnel={
            "overall": {"searched": 10, "started": 6, "engaged": 4, "completed": 3, "found": 8},
            "phone": {"searched": 7, "started": 4, "engaged": 3, "completed": 2, "found": 6},
            "web": {"searched": 5, "started": 2, "engaged": 1, "completed": 1, "found": 4},
            "ios": {"searched": 2, "started": 2, "engaged": 2, "completed": 1, "found": 2},
            "carplay": {"searched": 3, "started": 2, "engaged": 1, "completed": 1, "found": 2},
        })
        md = D.render(s, "production", "https://gcm-analytics.example/stats", "2026-12-18")
        self.assertIn("Routes searched: 10 · found a legal route: 8 (80%) · completed: 3 (38% of found)", md)
        self.assertIn("Weekly active installs: **4** (route users: 3)", md)
        self.assertIn("| searched | 10 | 7 | 5 | 2 | 3 |", md)
        self.assertIn("| started | 6 | 4 | 2 | 2 | 2 |", md)
        self.assertIn("| engaged | 4 | 3 | 1 | 2 | 1 |", md)
        self.assertIn("| completed | 3 | 2 | 1 | 1 | 1 |", md)
        self.assertIn("Phone vs CarPlay: searched 7 vs 3, started 4 vs 2, engaged 3 vs 1, completed 2 vs 1.", md)
        self.assertIn("Legal routes found (searched with ok): overall 8 · phone 6 · CarPlay 2.", md)

    def test_older_worker_without_funnel_keeps_the_headline(self):
        md = D.render(self.BASE, "production", "https://gcm-analytics.example/stats", "2026-12-18")
        self.assertIn("Routes searched: 10 · found a legal route: 8 (80%) · completed: 3 (38% of found)", md)
        self.assertIn("not available yet", md)
        self.assertNotIn("| searched |", md)


class GuideConversion(unittest.TestCase):
    BASE = {"weekly_active": 1, "weekly_active_route_users": 1, "days": 7, "totals": {}, "daily": []}

    def test_section_lists_views_and_clicks_by_page(self):
        s = dict(self.BASE, guides=[
            {"page": "/portaransas", "views": 10, "clicks": 4, "map": 3, "app_store": 1, "play_store": 0},
            {"page": "/guides/golf-cart-laws-by-state-2026", "views": 5, "clicks": 1, "map": 1, "app_store": 0, "play_store": 0},
        ])
        md = D.render(s, "production", "https://x/stats", "2026-12-20")
        self.assertIn("## Guide conversion", md)
        self.assertIn("| /portaransas | 10 | 4 | 3 | 1 | 0 | 30% |", md)
        self.assertIn("| /guides/golf-cart-laws-by-state-2026 | 5 | 1 | 1 | 0 | 0 | 20% |", md)
        self.assertNotIn("\u2014", md)

    def test_older_worker_says_so(self):
        md = D.render(self.BASE, "production", "https://x/stats", "2026-12-20")
        self.assertIn("## Guide conversion", md)
        self.assertIn("not available yet", md)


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

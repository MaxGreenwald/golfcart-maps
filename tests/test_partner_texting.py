"""Texts and review requests in the partner admin, on the real partner Worker locally (texting off, which is
how production starts): the shop saves settings, adds renters with the consent box, reads the message log
("Would send"), and a renter answers the how-was-it page: thumbs down leaves a private note, thumbs up
opens the shop's Google link. Nothing is sent anywhere."""
import os
import re
import sys
import unittest
import os as _env_os, sys as _env_sys
_env_dir = _env_os.path.dirname(_env_os.path.abspath(__file__))
if _env_dir not in _env_sys.path:
    _env_sys.path.insert(0, _env_dir)
from _env import need_node, need_playwright
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from partner_dev_server import PartnerDev, node_ok, sign_in

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

SHOTS = os.environ.get("SHOTS_DIR") or os.environ.get("SHOTS") or ""
LA = ZoneInfo("America/Los_Angeles")
GOOGLE = "https://g.page/r/CbeachmodeReview/review"
SEED = {"slug": "beachmode", "name": "Beach Mode Rentals", "owner": "owner@example.com", "region_id": "sd",
        "shop": {"color": "#14b8c4", "return_by": "23:30", "rental": {"return_spot": "Crystal Pier lot", "phone": "858-555-0100"}},
        "calls": []}
# The run never depends on the clock: quiet hours are off, except when taking daytime screenshots of the defaults.
if not (SHOTS and 9 <= datetime.now(LA).hour < 20):
    SEED["calls"] = [["/shop/texting", {"quiet_start": "00:00", "quiet_end": "00:00"}]]


def shot(target, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        target.screenshot(path=os.path.join(SHOTS, name))


@need_playwright()
@need_node()
class TextingAndReviews(unittest.TestCase):
    def add_renter(self, pg, name, email, phone, when, consent):
        pg.fill("#bkName", name)
        pg.fill("#bkEmail", email)
        pg.fill("#bkPhone", phone)
        pg.fill("#bkReturn", when.strftime("%Y-%m-%dT%H:%M"))
        if consent:
            pg.check("#bkConsent")
        pg.click("#addBooking")
        pg.wait_for_function("(n) => (document.querySelector('#bkRows') || {innerText: ''}).innerText.includes(n)", arg=name, timeout=8000)

    def test_settings_log_and_review_gate(self):
        with PartnerDev(SEED, env={"DEV_FIRE_ALARMS": "1"}) as dev, sync_playwright() as pw:
            b = pw.chromium.launch()
            pg = b.new_page(viewport={"width": 1000, "height": 1200}, timezone_id="America/Los_Angeles")
            pg.route("**://photon.komoot.io/**", lambda r: r.abort())
            pg.route("**://nominatim.openstreetmap.org/**", lambda r: r.abort())
            pg.route("**://*.tile.openstreetmap.org/**", lambda r: r.abort())
            sign_in(pg, dev.url, "owner@example.com")
            pg.wait_for_selector("#textingCard #saveTexting")
            self.assertIn("off for now", pg.inner_text("#txState"))
            self.assertIn("Would send", pg.inner_text("#txState"))
            self.assertEqual(pg.input_value("#txReviewVia"), "off")
            self.assertFalse(pg.is_checked("#txGate"), "the review gate is off by default")
            self.assertIn("The Google policy discourages review gating", pg.inner_text("#textingCard"))

            # Review requests need the Google link.
            pg.select_option("#txReviewVia", "text")
            pg.select_option("#txReviewDelay", "15")
            pg.click("#saveTexting")
            pg.wait_for_function("() => document.body.innerText.includes('Add your Google review link')", timeout=8000)
            pg.fill("#txReviewUrl", GOOGLE)
            pg.click("#saveTexting")
            pg.wait_for_function("() => document.body.innerText.includes('Texting settings saved')", timeout=8000)
            shot(pg.locator("#textingCard"), "texting-settings-empty.png")

            now = datetime.now(LA)
            self.add_renter(pg, "Jamie Rivera", "jamie@example.com", "858-555-0100", now - timedelta(minutes=50), True)
            self.add_renter(pg, "Sam Okafor", "sam@example.com", "858-555-0111", now - timedelta(minutes=45), True)
            self.add_renter(pg, "Priya Shah", "priya@example.com", "858-555-0122", now + timedelta(hours=3), True)
            self.add_renter(pg, "No Consent Nico", "nico@example.com", "858-555-0133", now + timedelta(hours=4), False)
            pg.wait_for_function("() => document.querySelectorAll('#txRows tr[data-msg=review] [data-status=would_send]').length >= 2", timeout=8000)

            rows = pg.inner_text("#bkRows")
            self.assertIn("Text would send", rows)
            self.assertIn("Text: not set up", rows, "no consent, no text")
            log = pg.inner_text("#txRows")
            self.assertIn("Would send", log)
            self.assertIn("Waiting", log)
            self.assertIn("Welcome text", log)
            self.assertIn("Reminder text", log)
            self.assertIn("Review request (text)", log)
            self.assertIn("(858) ***-0100", log)
            self.assertNotIn("858-555-0100", log)
            self.assertNotIn("Nico", log, "nothing is queued for a renter who did not agree")
            self.assertIn("Reply STOP to opt out.", log)
            self.assertNotIn("\u2014", pg.inner_text("#textingCard"))
            pg.locator("#bkPreview").evaluate("e => e.hidden = true")
            shot(pg.locator("#bookingsCard"), "texting-booking-consent.png")
            shot(pg.locator("#textingCard"), "texting-settings-and-log.png")

            reviews = re.findall(r"/r/([0-9a-f]{24})", log)
            self.assertEqual(len(reviews), 2)
            mobile = b.new_context(viewport={"width": 390, "height": 760}, timezone_id="America/Los_Angeles")
            names = {}
            for t in reviews:
                rp = mobile.new_page()
                rp.goto(dev.url + "/r/" + t, wait_until="domcontentloaded")
                names[t] = rp
            first, second = reviews
            # Default, ask everyone: the Google link for every renter, private feedback beside it.
            rp = names[first]
            body = rp.inner_text("body")
            self.assertIn("Leave a Google review", body)
            self.assertIn("privately", body)
            self.assertEqual(rp.get_attribute("a.up", "href"), GOOGLE)
            self.assertEqual(rp.locator("button[value=down]").count(), 0, "no thumbs gate by default")
            shot(rp, "review-ask-everyone.png")
            # The shop turns the gate on: thumbs up and thumbs down.
            pg.check("#txGate")
            pg.click("#saveTexting")
            pg.wait_for_function("() => document.body.innerText.includes('Texting settings saved')", timeout=8000)
            for t in reviews:
                names[t].goto(dev.url + "/r/" + t, wait_until="domcontentloaded")
            # Thumbs down: private note.
            rp = names[first]
            shot(rp, "review-ask.png")
            rp.click("button[value=down]")
            rp.wait_for_selector("textarea[name=feedback]")
            self.assertIn("leave a public Google review", rp.inner_text("body"))
            rp.fill("textarea[name=feedback]", "Cart 4 died on Pacific Beach Dr and nobody picked up the shop phone.")
            rp.fill("input[name=contact]", "858-555-0199")
            shot(rp, "review-feedback.png")
            rp.click("button.send")
            rp.wait_for_function("() => document.body.innerText.includes('will read this')", timeout=8000)
            shot(rp, "review-thanks.png")
            # Thumbs up: the shop's Google link, by a 303 (not followed here, so the test never visits Google).
            up = mobile.request.post(dev.url + "/r/" + second + "/rate", form={"rating": "up"}, max_redirects=0)
            self.assertEqual(up.status, 303)
            self.assertEqual(up.headers["location"], GOOGLE)
            mobile.close()

            pg.reload(wait_until="domcontentloaded")
            pg.wait_for_selector("#fbTable", timeout=10000)
            self.assertIn("1 thumbs up, 1 thumbs down", pg.inner_text("#fbSummary"))
            self.assertIn("Cart 4 died on Pacific Beach Dr", pg.inner_text("#fbList"))
            self.assertIn("858-555-0199", pg.inner_text("#fbList"))
            shot(pg.locator("#textingCard"), "texting-feedback.png")
            b.close()


if __name__ == "__main__":
    unittest.main()

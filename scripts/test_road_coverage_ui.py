"""Road coverage overview: class label, no weekly charts, All regions table pages at 50 rows.

URL defaults to the local dist server. CI sets URL to http://localhost:8765/road-coverage/.
"""
import os
from playwright.sync_api import sync_playwright
from _check import ck, fail, finish

URL = os.environ.get("URL", "http://localhost:8765/road-coverage/")
LABEL = "Automated Road-Class Model verified, likely legal"
OLD = "Likely legal, check signs"


def vis_count(pg):
    return pg.locator("#regions tbody tr:visible").count()


def stat(pg):
    return pg.locator("#pgStat").text_content() or ""


def match_count(pg):
    text = pg.locator("#cnt").text_content() or ""
    return int(text.split(" of ", 1)[0])


def drive(pg):
    pg.goto(URL, wait_until="domcontentloaded")
    pg.wait_for_selector("#regions tbody tr")
    pg.wait_for_selector("#pager:not([hidden])")
    total = pg.locator("#regions tbody tr").count()
    ck("more than 50 regions", total > 50, total)
    ck("page 1 shows 50 rows", vis_count(pg) == 50, vis_count(pg))
    ck("page 1 indicator", stat(pg).startswith("Page 1 of "), stat(pg))
    ck("previous disabled on first page", pg.locator("#pgPrev").is_disabled())
    ck("next enabled when another page exists", pg.locator("#pgNext").is_enabled())
    body = pg.locator("body").inner_text()
    live = (pg.locator(".live").inner_text() or "").strip()
    ck("header badge says last updated", live.startswith("Last Updated:"), live)
    ck("header badge does not say built", not live.startswith("Built"), live)
    ck("new class label", LABEL in body)
    ck("old class label gone", OLD not in body)
    ck("weekly chart gone", "Road data updates per week" not in body)
    ck("growth chart gone", "Regions on the map over time" not in body)
    ck("no other verified in the overview", "verified" not in body.replace(LABEL, "").lower())
    ck("no em dash on the overview", "\u2014" not in body)
    pages = int(stat(pg).split(" of ", 1)[1])
    pg.click("#pgNext")
    ck("page 2 shows 50 rows", vis_count(pg) == 50, vis_count(pg))
    ck("page 2 indicator", stat(pg).startswith("Page 2 of "), stat(pg))
    ck("previous enabled on page 2", pg.locator("#pgPrev").is_enabled())
    pg.click("#pgPrev")
    ck("previous returns to page 1", stat(pg).startswith("Page 1 of "), stat(pg))
    pg.click("#pgNext")
    pg.locator("#regions th").nth(2).click()
    ck("sort returns to page 1", stat(pg).startswith("Page 1 of "), stat(pg))
    ck("sort still shows 50 rows", vis_count(pg) == 50, vis_count(pg))
    name = pg.locator("#regions tbody tr:visible td a").first.inner_text()
    pg.fill("#q", name)
    narrowed = vis_count(pg)
    ck("name filter leaves 50 or fewer", 1 <= narrowed <= 50, narrowed)
    ck("pager hidden at 50 or fewer", not pg.locator("#pager").is_visible())
    pg.fill("#q", "")
    pg.click("#pgNext")
    pg.fill("#q", "a")
    ck("text filter returns to page 1", stat(pg).startswith("Page 1 of "), stat(pg))
    many = match_count(pg)
    if many > 50:
        ck("broad filter still pages at 50", vis_count(pg) == 50, vis_count(pg))
        ck("pager visible above 50", pg.locator("#pager").is_visible())
    else:
        ck("broad filter hides pager at 50 or fewer", not pg.locator("#pager").is_visible(), many)
    pg.fill("#q", "")
    counts = pg.evaluate("""() => {
      const by = {};
      document.querySelectorAll('#regions tbody tr').forEach(r => { by[r.dataset.st] = (by[r.dataset.st] || 0) + 1; });
      return by;
    }""")
    small = next((s for s, n in counts.items() if n <= 50), None)
    big = next((s for s, n in counts.items() if n > 50), None)
    pg.click("#pgNext")
    if small:
        pg.select_option("#stf", small)
        ck("state filter returns to page 1 or hides the pager", stat(pg).startswith("Page 1 of "), stat(pg))
        ck("small state hides the pager", not pg.locator("#pager").is_visible(), small)
        ck("small state shows every match", vis_count(pg) == counts[small], (small, vis_count(pg), counts[small]))
    if big:
        pg.select_option("#stf", big)
        ck("large state shows page 1", stat(pg).startswith("Page 1 of "), stat(pg))
        ck("large state shows 50 rows", vis_count(pg) == 50, (big, vis_count(pg)))
        ck("large state keeps the pager", pg.locator("#pager").is_visible(), big)
    pg.select_option("#stf", "")
    for _ in range(pages - 1):
        pg.click("#pgNext")
    last = total - (pages - 1) * 50
    ck("last page next is disabled", pg.locator("#pgNext").is_disabled())
    ck("last page shows the remainder", vis_count(pg) == last, (vis_count(pg), last))
    pg.click("#regions tbody tr:visible td a")
    pg.wait_for_selector("#rmap")
    region = pg.locator("body").inner_text()
    region_live = (pg.locator(".live").inner_text() or "").strip()
    ck("region header badge says last updated", region_live.startswith("Last Updated:"), region_live)
    ck("region header badge does not say built", not region_live.startswith("Built"), region_live)
    ck("region page has the class label", LABEL in region)
    ck("region page drops the old label", OLD not in region)
    ck("region page has no other verified", "verified" not in region.replace(LABEL, "").lower())
    ck("region page has no em dash", "\u2014" not in region)


def drive_narrow(pg):
    pg.set_viewport_size({"width": 375, "height": 800})
    pg.goto(URL, wait_until="domcontentloaded")
    pg.wait_for_selector("#pager:not([hidden])")
    ck("375px still shows 50 rows", vis_count(pg) == 50, vis_count(pg))
    overflow = pg.evaluate("() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1")
    ck("375px page does not scroll sideways", overflow, pg.evaluate("() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]"))
    ck("375px pager is on screen", pg.locator("#pgNext").is_visible())


try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        page.add_init_script("window.NO_TRACK=1")
        drive(page)
        drive_narrow(page)
        browser.close()
except Exception as exc:
    fail("road coverage page", repr(exc))
finish()

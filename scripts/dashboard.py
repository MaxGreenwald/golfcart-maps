#!/usr/bin/env python3
"""Daily analytics dashboard for the Manager bot: reads the gcm-analytics Worker's /stats and writes
/workspace/gcm/dashboard/YYYY-MM-DD.md (date in America/Los_Angeles).

  python3 scripts/dashboard.py                 # preview Worker (the only one deployed today), last 30 days
  python3 scripts/dashboard.py --prod          # production Worker, once Max approves its deploy
  python3 scripts/dashboard.py --days 7 --out /tmp/x.md

The stats key comes from $GCM_STATS_KEY, else /home/box/.secrets/gcm_stats_key. Uses only the standard library.
All data is anonymous: per-install random IDs, town level, no personal data (see public/privacy.html)."""
import argparse, datetime, json, os, sys, urllib.request
from zoneinfo import ZoneInfo

SUB = "maxgreenwald-assistant.workers.dev"
URLS = {"preview": f"https://gcm-analytics-preview.{SUB}", "production": f"https://gcm-analytics.{SUB}"}


def key():
    k = os.environ.get("GCM_STATS_KEY")
    if not k:
        try: k = open("/home/box/.secrets/gcm_stats_key").read().strip()
        except OSError: sys.exit("no stats key: set GCM_STATS_KEY or create /home/box/.secrets/gcm_stats_key")
    return k


def fetch(base, days):
    req = urllib.request.Request(f"{base}/stats?days={days}", headers={"x-stats-key": key(), "user-agent": "gcm-dashboard"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def fetch_failed(base, days):
    """Failed route searches (/failed-searches). None when the Worker is older than that route or unreachable."""
    req = urllib.request.Request(f"{base}/failed-searches?days={days}", headers={"x-stats-key": key(), "user-agent": "gcm-dashboard"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except Exception:
        return None


def failed_section(f, towns):
    """Markdown for the failed-search section. towns = /stats towns (for the failure rate per town)."""
    if f is None:
        return ["## Failed searches", "", "_not available yet (the analytics Worker has no /failed-searches route)_", ""]
    searched = {t.get("town"): t.get("routes_searched") or 0 for t in (towns or [])}
    by_town = [{**t, "rate": pct(t["failed"], searched.get(t["town"], 0))} for t in f.get("by_town") or []]
    md = ["## Failed searches", "",
          f"Searches that found no route in the last {f.get('days')} days: **{f.get('total', 0)}**"
          + (" (capped; read fewer than all)" if f.get("truncated") else ""), "",
          "By reason:", "", table(f.get("by_reason"), [("reason", "reason"), ("searches", "n")]),
          "By town:", "", table(by_town, [("town", "town"), ("failed", "failed"), ("no legal route", "no_legal_route"), ("share of that town's searches", "rate")]),
          "Most repeated start and end areas (0.01 degree cells, about 0.7 mi; latitude,longitude):", "",
          table(f.get("top_routes"), [("from", "from"), ("to", "to"), ("searches", "n")]),
          "Daily:", "", table(f.get("daily"), [("day", "day"), ("failed", "failed")])]
    return md


def table(rows, cols, empty="_none yet_"):
    if not rows: return empty + "\n"
    out = ["| " + " | ".join(h for h, _ in cols) + " |", "|" + "---|" * len(cols)]
    for r in rows: out.append("| " + " | ".join(str(r.get(k) if r.get(k) not in (None, "") else "–") for _, k in cols) + " |")
    return "\n".join(out) + "\n"


def pct(a, b): return f"{100 * a / b:.0f}%" if b else "–"


def funnel_section(s):
    """4-step route funnel overall, and phone (web + iPhone) vs CarPlay. Missing on an older Worker."""
    f = s.get("funnel")
    if not f:
        return ["## Route funnel", "", "_not available yet (the analytics Worker has no 4-step route funnel)_", ""]
    def g(block, key):
        return (block or {}).get(key) or 0
    overall, phone = f.get("overall") or {}, f.get("phone") or {}
    web, ios, cp = f.get("web") or {}, f.get("ios") or {}, f.get("carplay") or {}
    def line(label, key):
        return f"| {label} | {g(overall, key)} | {g(phone, key)} | {g(web, key)} | {g(ios, key)} | {g(cp, key)} |"
    return ["## Route funnel", "",
            "Four steps, once per trip: searched (added a destination), started (Start), engaged (moved more than 25 ft), completed (arrived).",
            "Phone is web + iPhone. Each event is tagged `web`, `ios`, or `carplay` (`pl` in the browser, stored as `platform`).",
            "",
            "| step | overall | phone (web + iPhone) | web | iPhone | CarPlay |",
            "|---|---|---|---|---|---|",
            line("searched", "searched"), line("started", "started"), line("engaged", "engaged"), line("completed", "completed"),
            "",
            (f"Phone vs CarPlay: searched {g(phone, 'searched')} vs {g(cp, 'searched')}, "
             f"started {g(phone, 'started')} vs {g(cp, 'started')}, "
             f"engaged {g(phone, 'engaged')} vs {g(cp, 'engaged')}, "
             f"completed {g(phone, 'completed')} vs {g(cp, 'completed')}."),
            (f"Legal routes found (searched with ok): overall {g(overall, 'found')} · phone {g(phone, 'found')} · CarPlay {g(cp, 'found')}."),
            ""]


def guide_section(s):
    """Guide views and CTA clicks by source page. Missing on an older Worker."""
    rows = s.get("guides")
    if rows is None:
        return ["## Guide conversion", "", "_not available yet (the analytics Worker has no guide conversion stats)_", ""]
    shown = []
    for r in rows:
        views = r.get("views") or 0
        mapped = r.get("map") or 0
        shown.append({
            "page": r.get("page") or "",
            "views": views,
            "clicks": r.get("clicks") or 0,
            "map": mapped,
            "app_store": r.get("app_store") or 0,
            "play_store": r.get("play_store") or 0,
            "map_rate": pct(mapped, views),
        })
    return ["## Guide conversion", "",
            "Town guide and /guides pages: views, then clicks into the live map, the App Store, or Google Play, by source page.",
            "",
            table(shown, [("page", "page"), ("views", "views"), ("clicks", "clicks"), ("map", "map"),
                          ("App Store", "app_store"), ("Google Play", "play_store"), ("map / views", "map_rate")])]


def exclude_line(s):
    """Kept for callers/tests. Headline numbers are filtered permanently (EXCLUDE_IIDS);
    do not print an Unfiltered caveat."""
    return []


def render(s, env, base, today, failed=False):
    t, d = s.get("totals") or {}, s.get("daily") or []
    srch = sum(x.get("routes_searched") or 0 for x in d); found = sum(x.get("routes_found") or 0 for x in d)
    done = sum(x.get("routes_completed") or 0 for x in d)
    md = [f"# Golf Cart Maps analytics: {today}", ""]
    if env == "preview":
        md += ["> **PREVIEW DATA, NOT REAL USERS.** Source: the preview Worker (`gcm-analytics-preview`), which only gets events from",
               "> `*.golfcart-maps.pages.dev` preview builds (our own testing). Production analytics (golfcartmap.com, iOS, CarPlay) is",
               "> not deployed yet; it waits for Max's approval. Do not use these numbers for decisions or reports.", ""]
    md += [f"Source: `{base}/stats` · window: last {s.get('days')} days (days are UTC) · generated {s.get('generated')}", "",
           "## Headline", "",
           f"- Weekly active installs: **{s.get('weekly_active', 0)}** (route users: {s.get('weekly_active_route_users', 0)})",
           *exclude_line(s),
           f"- {s.get('days')}-day installs: {t.get('installs') or 0} · sessions: {t.get('sessions') or 0} · events: {t.get('events') or 0}",
           f"- Routes searched: {srch} · found a legal route: {found} ({pct(found, srch)}) · completed: {done} ({pct(done, found)} of found)", "",
           *funnel_section(s),
           "## Daily", "",
           table(d, [("day", "day"), ("active installs", "active_installs"), ("new installs", "new_installs"), ("sessions", "sessions"),
                     ("town views", "town_views"), ("routes searched", "routes_searched"), ("routes found", "routes_found"),
                     ("routes completed", "routes_completed"), ("road reports", "road_reports")]),
           "## Towns", "",
           table(s.get("towns"), [("town", "town"), ("installs", "installs"), ("views", "views"), ("routes searched", "routes_searched"),
                                  ("completed", "routes_completed"), ("road reports", "road_reports")]),
           *guide_section(s),
           "## Platforms", "",
           table(s.get("platforms"), [("platform", "platform"), ("PWA", "pwa"), ("installs", "installs"), ("sessions", "sessions")]),
           "## Acquisition (sessions by UTM)", "",
           table(s.get("sources"), [("utm_source", "utm_source"), ("utm_medium", "utm_medium"), ("utm_campaign", "utm_campaign"),
                                    ("sessions", "sessions"), ("installs", "installs")]),
           "## Referrers", "", table(s.get("referrers"), [("referrer host", "ref"), ("sessions", "sessions")]),
           "## First touch (how installs first arrived)", "", table(s.get("first_touch"), [("first-touch source", "ft_source"), ("installs", "installs")]),
           "## Events", "", table(merge_aliases(s.get("events")), [("event", "event"), ("count", "n"), ("installs", "installs")])]
    if failed is not False:   # False = the caller did not ask (older callers and tests); None = asked but unavailable
        md += failed_section(failed, s.get("towns"))
    return "\n".join(md)


ALIASES = {"testflight_click": "app_store_click"}  # old badge event name; counted as the same metric


def merge_aliases(events):
    """Fold legacy event names into their current name (counts summed; installs summed as an upper bound)."""
    out = {}
    for r in events or []:
        name = ALIASES.get(r.get("event"), r.get("event"))
        o = out.setdefault(name, {"event": name, "n": 0, "installs": 0})
        o["n"] += r.get("n") or 0; o["installs"] += r.get("installs") or 0
    return sorted(out.values(), key=lambda r: -r["n"])



GIT_TIMEOUT = 5  # seconds; the staleness check must never be what makes a scheduled run hang


def _git(repo, *args):
    """Run a local git command. Returns stdout, or None when git is missing, slow, or fails."""
    import subprocess
    try:
        p = subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, timeout=GIT_TIMEOUT)
    except Exception:
        return None
    return p.stdout.strip() if p.returncode == 0 else None


def checkout_problem(repo=None, script=None):
    """Why this checkout must not run the scheduled dashboard, or None when it is fine.

    Stale (HEAD is behind origin/master) or a locally modified scripts/dashboard.py made the
    weekday morning dashboard hang on Dec 21-25, 2026. Detached HEAD is fine when it is current.
    Skips quietly when git or origin/master is unavailable (for example a source tarball)."""
    repo = repo or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    script = script or os.path.abspath(__file__)
    if _git(repo, "rev-parse", "--is-inside-work-tree") != "true":
        return None
    problems = []
    if _git(repo, "rev-parse", "--verify", "--quiet", "origin/master") is not None:
        behind = _git(repo, "rev-list", "--count", "HEAD..origin/master")
        if behind and behind.isdigit() and int(behind) > 0:
            head = (_git(repo, "rev-parse", "--short", "HEAD") or "?")
            problems.append(f"checkout is stale: HEAD {head} is {behind} commit(s) behind origin/master")
    rel = os.path.relpath(script, repo)
    dirty = _git(repo, "status", "--porcelain", "--", rel)
    if dirty:
        problems.append(f"{rel} has uncommitted local changes ({dirty.splitlines()[0].strip()})")
    if not problems:
        return None
    return ("dashboard refused to run: " + "; ".join(problems) + ". "
            f"Fix the checkout at {repo} (archive local changes, then move it to clean origin/master) "
            "or run scripts/dashboard.py from a current master worktree.")

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--prod", action="store_true"); ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--out"); ap.add_argument("--url", help="override the Worker base URL")
    a = ap.parse_args()
    problem = checkout_problem()
    if problem:
        sys.exit(problem)
    env = "production" if a.prod else "preview"; base = a.url or URLS[env]
    today = datetime.datetime.now(ZoneInfo("America/Los_Angeles")).date().isoformat()
    md = render(fetch(base, a.days), env, base, today, failed=fetch_failed(base, a.days))
    out = a.out or f"/workspace/gcm/dashboard/{today}.md"
    os.makedirs(os.path.dirname(out), exist_ok=True); open(out, "w").write(md)
    print(out)


if __name__ == "__main__":
    main()

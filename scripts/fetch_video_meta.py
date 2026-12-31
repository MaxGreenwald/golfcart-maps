#!/usr/bin/env python3
"""Fill content/video_meta.json from YouTube for every id in content/videos.json.

Add a video later: one line in content/videos.json ("region-slug": "VIDEO_ID"), then run
this script. Title and thumbnail come from YouTube oEmbed. Upload date and description
come from the public watch page. A full ISO 8601 timestamp with timezone is kept when
the page has one; a date-only value becomes midnight UTC (T00:00:00Z). publishDate and
dateText must agree. Nothing is filled in by hand.

  python scripts/fetch_video_meta.py
  python scripts/fetch_video_meta.py --check
"""
import datetime, http.cookiejar, json, os, re, sys, time, urllib.error, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import town_videos as V

UA = "Mozilla/5.0 (compatible; GolfCartMaps/1.0; +https://golfcartmap.com)"
DATE = re.compile(r"^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})$")
_OPENER = None


def _opener():
    """YouTube watch pages 429 without cookies from a prior youtube.com visit."""
    global _OPENER
    if _OPENER is None:
        jar = http.cookiejar.CookieJar()
        _OPENER = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
        req = urllib.request.Request(
            "https://www.youtube.com/@golfcartmap",
            headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"},
        )
        with _OPENER.open(req, timeout=40) as res:
            res.read()
    return _OPENER


def _get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9"})
    delay = 8
    for attempt in range(8):
        try:
            with _opener().open(req, timeout=40) as res:
                body = res.read()
                final = res.geturl()
                if "google.com/sorry" in final or b"google.com/sorry" in body[:500]:
                    raise urllib.error.HTTPError(url, 429, "YouTube rate limited", res.headers, None)
                return body
        except urllib.error.HTTPError as err:
            if err.code not in (429, 500, 502, 503) or attempt == 7:
                raise
            time.sleep(delay)
            delay = min(delay * 2, 90)


ISO_DT_RE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})")


def _date_only(text):
    m = DATE.match(text)
    if not m:
        raise SystemExit(f"YouTube date {text!r} is not Mon D, YYYY")
    return datetime.date(int(m.group(3)), datetime.datetime.strptime(m.group(1), "%b").month, int(m.group(2))).isoformat()


def _iso(text):
    """Keep a timezone-aware timestamp, or midnight UTC when only a calendar date is known."""
    return V.normalize_upload_date(text if V.DATE_RE.match((text or "").strip()) else _date_only(text) if DATE.match(text or "") else text)


def iso_timestamps(html, calendar_date):
    """ISO 8601 publish/upload timestamps on the watch page whose date matches calendar_date."""
    found = []
    for key in ("publishDate", "uploadDate"):
        found.extend(re.findall(r'"' + key + r'"\s*:\s*"(' + ISO_DT_RE.pattern + r')"', html))
    out = []
    for item in found:
        if item.startswith(calendar_date) and item not in out and V.parse_upload_datetime(item):
            out.append(item)
    return out


def parse_watch(html, title):
    """Upload date and description from a YouTube watch page. Both date fields must agree."""
    published = re.findall(r'"publishDate":\{"simpleText":"([^"]+)"\}', html)
    shown = re.findall(r'"dateText":\{"simpleText":"([^"]+)"\}', html)
    if len(published) != 1 or published != shown:
        raise SystemExit(f"watch page dates disagree for {title!r}: publish={published} shown={shown}")
    if title not in html and title.replace("&", "\\u0026") not in html:
        raise SystemExit(f"watch page does not contain the oEmbed title {title!r}")
    # Watch pages use attributedDescriptionBodyText or the shorter attributedDescription key.
    desc = None
    for marker in ('attributedDescriptionBodyText":{"content":', 'attributedDescription":{"content":'):
        i = html.find(marker)
        if i >= 0:
            desc, _ = json.JSONDecoder().raw_decode(html[i + len(marker):])
            break
    if desc is None:
        raise SystemExit(f"YouTube description missing for {title!r}")
    if not isinstance(desc, str) or not desc.strip():
        raise SystemExit(f"YouTube description empty for {title!r}")
    calendar = _date_only(published[0])
    # Prefer YouTube's full timestamp. Fall back to midnight UTC on the calendar date.
    stamps = iso_timestamps(html, calendar)
    return V.normalize_upload_date(stamps[0] if stamps else calendar), desc


def fetch_one(vid):
    if not V.ID_RE.match(vid):
        raise SystemExit(f"not a YouTube id: {vid}")
    raw = json.loads(_get(f"https://www.youtube.com/oembed?format=json&url=https://youtu.be/{vid}"))
    title, thumb = raw.get("title"), raw.get("thumbnail_url")
    if not title or not thumb or not thumb.startswith("https://i.ytimg.com/"):
        raise SystemExit(f"oEmbed missing title or i.ytimg.com thumbnail for {vid}")
    html = _get(f"https://www.youtube.com/watch?v={vid}&hl=en&gl=US&bpctr=9999999999").decode("utf-8", "replace")
    uploaded, desc = parse_watch(html, title)
    return {"title": title, "description": desc, "thumbnailUrl": thumb, "uploadDate": uploaded}


def fetch_all(mapping=None):
    mapping = V.load_map() if mapping is None else mapping
    out = {}
    for i, vid in enumerate(sorted(set(mapping.values()))):
        if i:
            time.sleep(1.5)
        out[vid] = fetch_one(vid)
    return out


def main(argv):
    check = "--check" in argv
    got = fetch_all()
    if check:
        have = V.load_meta()
        if got != have:
            for vid in sorted(set(got) | set(have)):
                if got.get(vid) != have.get(vid):
                    print(f"DIFF {vid}")
            raise SystemExit("content/video_meta.json does not match YouTube")
        print("video metadata matches YouTube")
        return 0
    text = json.dumps(got, ensure_ascii=False, indent=2) + "\n"
    open(V.META_PATH, "w", encoding="utf-8").write(text)
    print(f"wrote {len(got)} videos to content/video_meta.json")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

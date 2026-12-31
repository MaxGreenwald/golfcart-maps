#!/usr/bin/env python3
"""Self-hosted promo videos on static pages (public/video/), with their VideoObject JSON-LD.
Home: shops and dealers video with a renter QR scan scene. /for-rental-shops: QR walkthrough (Max t831u, Dec 9 2026).
Silent, demo shop only (Tidepool Carts, code TIDE24). Captures: research/qr-videos/README.md.
uploadDate carries a timezone offset (Search Console rejects date-only values)."""
import html

SITE = "https://golfcartmap.com"

VIDEOS = {
    "home": {
        "src": "/video/home-prospect.mp4",
        "poster": "/video/home-prospect-poster.jpg",
        "name": "How Golf Cart Map works for rental shops and dealers",
        "description": ("A one minute tour of Golf Cart Map for rental shops and dealers: renters scan the cart's QR sticker "
                        "and their shop's map of legal cart roads opens, with legal routes, return reminders, problem reports, "
                        "partner stops, a rules quiz, off-limits zones and a sales mode for dealers."),
        "duration": "PT1M10S",
        "uploadDate": "2026-12-09T12:00:00-08:00",
        "ev": "promo_video",
    },
    "shops_qr": {
        "src": "/video/shops-qr-walkthrough.mp4",
        "poster": "/video/shops-qr-walkthrough-poster.jpg",
        "name": "Golf Cart Map QR sticker walkthrough for rental shops",
        "description": ("Step by step for rental shops: make a renter access code, print the QR cart sticker and counter card, "
                        "a renter scans it and the shop's map unlocks (or types the code), routes stay on legal cart roads, "
                        "and the shop sees how many renters used each code."),
        "duration": "PT39S",
        "uploadDate": "2026-12-09T12:00:00-08:00",
        "ev": None,
    },
}


def video_tag(key, label=None):
    v = VIDEOS[key]
    ev = f' data-ev="{v["ev"]}"' if v["ev"] else ""
    lab = html.escape(label or v["name"], quote=True)
    return (f'<video controls playsinline muted preload="none" poster="{v["poster"]}" width="1280" height="720"{ev} aria-label="{lab}">\n'
            f'<source src="{v["src"]}" type="video/mp4">\n</video>')


def video_ld(key):
    v = VIDEOS[key]
    return {"@context": "https://schema.org", "@type": "VideoObject", "name": v["name"], "description": v["description"],
            "thumbnailUrl": SITE + v["poster"], "uploadDate": v["uploadDate"], "duration": v["duration"],
            "contentUrl": SITE + v["src"]}

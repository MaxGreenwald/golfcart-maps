# QR videos (Max t831u, Dec 9 2026)

Two silent videos, same look as the Nov 20 shops and dealers video:

- `public/video/home-prospect.mp4` (home page, 1:10): the earlier video plus one QR scene at 0:14
  (renter scans the cart sticker, the shop page opens with the code, the map unlocks). The first two
  title cards were rebuilt without "LSVs" and the Partner stops scene was re-recorded with an offer
  that does not say "free". Everything else is the Nov 20 cut, unchanged.
- `public/video/shops-qr-walkthrough.mp4` (/for-rental-shops, 0:39): make a code, print the QR kit,
  renter scans, or types the code, legal route, then the code's use count in Renter access codes.

Demo data only: shop "Tidepool Carts" (slug tidepool), code TIDE24, served by
`scripts/partner_dev.mjs` on an in-memory database. Requests to golfcartmap.com are answered by
the local server (common.py `guard`), so nothing touches production.

Rebuild (box paths): `python3 cap.py` (captures), `python3 segs.py pkit camscan typecode puses stops map`,
then `python3 compose.py`. The home video re-uses pieces of the Nov 20 cut by its scene-change times
(`compose.py home`). Text rules: no em dashes, never "free", never "LSV" on screen.
Scene lists with times: `*-timestamps.txt`.

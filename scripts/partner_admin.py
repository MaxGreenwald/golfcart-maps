#!/usr/bin/env python3
"""Bot admin CLI for the gcm-partner Worker (Max, card t701s3633, Nov 30 2026).

Uses the BOT_ADMIN_TOKEN Worker secret, read from a chmod 600 file, so linking a shop owner
needs no super-admin Google sign-in. The token only reaches /bot/* routes on the Worker.

  scripts/partner_admin.py show <shop_id>
  scripts/partner_admin.py claim-link <shop_id>     # new single-use 14-day link; turns off the old one
  scripts/partner_admin.py reissue <shop_id>        # same as claim-link
  scripts/partner_admin.py revoke <shop_id>         # turn off the shop's open claim link
  scripts/partner_admin.py set-owner <shop_id> <email>
  scripts/partner_admin.py clear-owner <shop_id>

Env: GCM_PARTNER_BOT_TOKEN_FILE (default /workspace/gcm/secrets/partner_bot_admin_token),
GCM_PARTNER_URL (default the production Worker; the Pages proxy does not forward Authorization),
GCM_SITE (default https://golfcartmap.com, used to print full claim links).
The token is never printed.
"""
import json
import os
import re
import stat
import sys
import urllib.error
import urllib.request

TOKEN_FILE = os.environ.get("GCM_PARTNER_BOT_TOKEN_FILE", "/workspace/gcm/secrets/partner_bot_admin_token")
BASE = os.environ.get("GCM_PARTNER_URL", "https://gcm-partner.maxgreenwald-assistant.workers.dev").rstrip("/")
SITE = os.environ.get("GCM_SITE", "https://golfcartmap.com").rstrip("/")
SHOP_ID = re.compile(r"^[a-f0-9]{8,64}$")


def die(msg, code=2):
    print("partner_admin: " + msg, file=sys.stderr)
    sys.exit(code)


def read_token():
    try:
        st = os.stat(TOKEN_FILE)
    except OSError:
        die("token file missing: " + TOKEN_FILE)
    if st.st_mode & (stat.S_IRWXG | stat.S_IRWXO):
        die("token file must be chmod 600: " + TOKEN_FILE)
    tok = open(TOKEN_FILE, encoding="utf-8").read().strip()
    if len(tok) < 32:
        die("token file looks wrong (too short): " + TOKEN_FILE)
    return tok


def call(method, path, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("authorization", "Bearer " + read_token())
    req.add_header("user-agent", "gcm-partner-admin-cli")
    if data is not None:
        req.add_header("content-type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b"{}")
        except ValueError:
            return e.code, {"error": "HTTP %d" % e.code}


def main(argv):
    if len(argv) < 2 or argv[0] not in {"show", "claim-link", "reissue", "revoke", "set-owner", "clear-owner"}:
        die(__doc__.strip(), 2)
    cmd, sid = argv[0], argv[1]
    if not SHOP_ID.match(sid):
        die("shop_id must be the shop's hex id, not the slug")
    if cmd == "show":
        status, j = call("GET", "/bot/shops/" + sid)
    elif cmd in ("claim-link", "reissue"):
        status, j = call("POST", "/bot/shops/%s/claim-link" % sid, {})
    elif cmd == "revoke":
        status, j = call("POST", "/bot/shops/%s/claim-link/revoke" % sid, {})
    elif cmd == "set-owner":
        if len(argv) < 3 or "@" not in argv[2]:
            die("set-owner needs <shop_id> <email>")
        status, j = call("POST", "/bot/shops/%s/owner" % sid, {"email": argv[2]})
    else:
        status, j = call("POST", "/bot/shops/%s/owner" % sid, {"email": ""})
    if status >= 400:
        print("FAIL %s %s HTTP %d: %s" % (cmd, sid, status, j.get("error", "")))
        return 1
    if cmd == "show":
        s = j["shop"]
        print("shop id=%s slug=%s owner_email=%s open_claim_links=%d" % (s["id"], s["slug"], s["owner_email"] or "(none)", j.get("open_claim_links", 0)))
    elif cmd in ("claim-link", "reissue"):
        print("claim_link shop=%s url=%s%s expires_at=%d revoked_previous=%d" % (j["shop_id"], SITE, j["path"], j["expires_at"], j.get("revoked_previous", 0)))
    elif cmd == "revoke":
        print("revoked shop=%s links=%d" % (j["shop_id"], j["revoked"]))
    else:
        s = j["shop"]
        print("owner shop=%s slug=%s owner_email=%s" % (s["id"], s["slug"], s["owner_email"] or "(none)"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

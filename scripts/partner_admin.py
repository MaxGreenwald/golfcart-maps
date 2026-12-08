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
  scripts/partner_admin.py find <slug>              # look up a shop id by its slug
  scripts/partner_admin.py create-shop --name NAME --region REGION_ID [--slug SLUG]
      [--logo-url https://...] [--owner EMAIL] [--pending]   # live unless --pending
  scripts/partner_admin.py update-shop <shop_id> [--name NAME] [--logo-url URL]
      [--enable | --disable] [--live | --pending]

Env: GCM_PARTNER_BOT_TOKEN_FILE (default /workspace/gcm/secrets/partner_bot_admin_token),
GCM_PARTNER_URL (default the production Worker; the Pages proxy does not forward Authorization),
GCM_SITE (default https://golfcartmap.com, used to print full claim links).
The token is never printed.
"""
import argparse
import json
import os
import re
import stat
import sys
import urllib.error
import urllib.parse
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


def print_shop(prefix, s, extra=""):
    print("%s id=%s slug=%s name=%s region=%s owner_email=%s live=%s disabled=%s logo_url=%s%s" % (
        prefix, s["id"], s["slug"], json.dumps(s.get("name", "")), s.get("region_id", ""), s.get("owner_email") or "(none)",
        "yes" if s.get("live", True) else "no", "yes" if s.get("disabled") else "no", s.get("logo_url") or "(none)", extra))


def shop_cmd(argv):
    """create-shop, update-shop and find. Returns an exit code."""
    cmd = argv[0]
    if cmd == "find":
        if len(argv) < 2:
            die("find needs <slug>")
        status, j = call("GET", "/bot/shops?slug=" + urllib.parse.quote(argv[1]))
        if status >= 400:
            print("FAIL find %s HTTP %d: %s" % (argv[1], status, j.get("error", "")))
            return 1
        print_shop("shop", j["shop"])
        return 0
    ap = argparse.ArgumentParser(prog="partner_admin.py " + cmd)
    if cmd == "update-shop":
        ap.add_argument("shop_id")
    ap.add_argument("--name")
    ap.add_argument("--logo-url", dest="logo_url")
    if cmd == "create-shop":
        ap.add_argument("--slug")
        ap.add_argument("--region", required=True)
        ap.add_argument("--owner")
        ap.add_argument("--pending", action="store_true", help="hidden from public pages until marked live")
    else:
        g = ap.add_mutually_exclusive_group()
        g.add_argument("--enable", action="store_true")
        g.add_argument("--disable", action="store_true")
        l = ap.add_mutually_exclusive_group()
        l.add_argument("--live", action="store_true")
        l.add_argument("--pending", action="store_true")
    a = ap.parse_args(argv[1:])
    if cmd == "create-shop":
        if not a.name:
            die("create-shop needs --name")
        body = {"name": a.name, "region_id": a.region, "live": not a.pending}
        for k in ("slug", "logo_url"):
            if getattr(a, k):
                body[k] = getattr(a, k)
        if a.owner:
            if "@" not in a.owner:
                die("--owner must be an email")
            body["owner_email"] = a.owner
        status, j = call("POST", "/bot/shops", body)
        if status >= 400:
            hint = (" (try --slug %s)" % j["suggestion"]) if j.get("suggestion") else ""
            print("FAIL create-shop HTTP %d: %s%s" % (status, j.get("error", ""), hint))
            return 1
        print_shop("created", j["shop"])
        return 0
    if not SHOP_ID.match(a.shop_id):
        die("shop_id must be the shop's hex id, not the slug (use find <slug>)")
    body = {}
    if a.name is not None:
        body["name"] = a.name
    if a.logo_url is not None:
        body["logo_url"] = a.logo_url
    if a.enable or a.disable:
        body["disabled"] = bool(a.disable)
    if a.live or a.pending:
        body["live"] = bool(a.live)
    if not body:
        die("update-shop needs at least one of --name --logo-url --enable --disable --live --pending")
    status, j = call("PATCH", "/bot/shops/" + a.shop_id, body)
    if status >= 400:
        print("FAIL update-shop %s HTTP %d: %s" % (a.shop_id, status, j.get("error", "")))
        return 1
    print_shop("updated", j["shop"])
    return 0


def main(argv):
    if argv and argv[0] in {"find", "create-shop", "update-shop"}:
        return shop_cmd(argv)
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
        print("shop id=%s slug=%s owner_email=%s open_claim_links=%d live=%s disabled=%s region=%s logo_url=%s name=%s" % (
            s["id"], s["slug"], s["owner_email"] or "(none)", j.get("open_claim_links", 0),
            "yes" if s.get("live", True) else "no", "yes" if s.get("disabled") else "no",
            s.get("region_id", ""), s.get("logo_url") or "(none)", json.dumps(s.get("name", ""))))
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

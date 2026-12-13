#!/usr/bin/env python3
"""Exit 0 only if CLOUDFLARE_ACCOUNT_ID is set and non-empty where wrangler will look for it.

scripts/deploy_web.sh production runs this before the build or any wrangler call. On Dec 12 2026
(ptc cart paths deploy) the first production attempt stopped at wrangler because
CLOUDFLARE_ACCOUNT_ID was not set, after the build had already run.

Wrangler reads the variable from its process environment. Wrangler 3 also loads ./.env from the
working directory (the repo root for deploy_web.sh) and fills in only keys that are not already
in the environment. So this passes when CLOUDFLARE_ACCOUNT_ID is non-empty in the environment,
or, when the environment does not set it at all, non-empty in ./.env. An empty value in the
environment wins over .env, as in wrangler, and fails.

Checks presence only: the value is never printed, logged or compared.

Run: python3 scripts/check_cloudflare_account.py
"""
import os
import sys

VAR = "CLOUDFLARE_ACCOUNT_ID"
QUOTES = "'\"" + chr(96)


def dotenv_value(path):
    """Value of VAR in a .env file, or None if the file or key is absent. Handles an optional
    'export ', surrounding quotes, and a trailing ' #' comment. Later lines win."""
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return None
    found = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        key, sep, val = line.partition("=")
        if not sep or key.strip() != VAR:
            continue
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in QUOTES:
            val = val[1:-1]
        else:
            val = val.split(" #", 1)[0].strip()
        found = val
    return found


def present(env=None, cwd=None):
    env = os.environ if env is None else env
    if VAR in env:
        return bool(env[VAR].strip()), "environment"
    v = dotenv_value(os.path.join(cwd or os.getcwd(), ".env"))
    if v is not None:
        return bool(v.strip()), ".env"
    return False, "environment"


def main():
    ok, where = present()
    if not ok:
        print("cloudflare account preflight FAIL: %s is unset or empty in the %s wrangler will use; "
              "export %s before deploying, then deploy again" % (VAR, where, VAR), file=sys.stderr)
        return 1
    print("cloudflare account preflight OK (%s has %s)" % (where, VAR))
    return 0


if __name__ == "__main__":
    sys.exit(main())

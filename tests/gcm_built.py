"""One shared web dist and one native dist for unit tests that only read the build.

`scripts/build_web.py` copies public/ (including every region tile) and writes the
SEO pages. Doing that once per test module made `unittest discover` rebuild the
same tree about ten times. Tests that inspect a finished build call web() or
native(). Tests that check the builder itself still call build_web.build().
"""
from __future__ import annotations

import atexit
import os
import sys
import tempfile

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_web as B  # noqa: E402

_TMP = None
_WEB = None
_NATIVE = None


def _root():
    global _TMP
    if _TMP is None:
        _TMP = tempfile.TemporaryDirectory(prefix="gcm-built-")
        atexit.register(_TMP.cleanup)
    return _TMP.name


def web():
    """Path to a native=False dist. Built once per process."""
    global _WEB
    if _WEB is None:
        _WEB = os.path.join(_root(), "web")
        B.build(out=_WEB, native=False)
    return _WEB


def native():
    """Path to a native=True dist. Built once per process."""
    global _NATIVE
    if _NATIVE is None:
        _NATIVE = os.path.join(_root(), "native")
        B.build(out=_NATIVE, native=True)
    return _NATIVE

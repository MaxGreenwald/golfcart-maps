"""public/qrkit.js QR levels for permanent stickers (Max t668u).

1. Every symbol qrkit draws at levels M, Q and H reads back correctly with an independent
   Python reader written here from ISO/IEC 18004: format bits (level and mask, BCH checked),
   the codeword stream, every Reed-Solomon block, the byte-mode header, the text, and the pad bytes.
2. A level H short link with the center logo square blanked out (what the QR codes tab prints)
   still decodes with OpenCV's QR reader, as does a plain one. Skips when OpenCV is missing
   (web-ci installs opencv-python-headless for this test)."""
import json
import os
import shutil
import subprocess
import unittest
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _env import need_node  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URLS = [
    "https://golfcartmap.com/q/abcd2345",
    "https://golfcartmap.com/q/zz9yx8wv",
    "https://golfcartmap.com/p/lajollacartco/go?code=TESTCODE",
    "https://partner-portal-mvp.golfcart-maps.pages.dev/p/" + "beachmode" * 4 + "/go?code=DESKCODE12",
    "http://a.co",
]

try:
    import cv2
    import numpy as np
except ImportError:
    cv2 = None

# ISO/IEC 18004 table 9: (blocks, total codewords, data codewords) per version 1..10.
RS = {
    "M": [[(1, 26, 16)], [(1, 44, 28)], [(1, 70, 44)], [(2, 50, 32)], [(2, 67, 43)], [(4, 43, 27)], [(4, 49, 31)],
          [(2, 60, 38), (2, 61, 39)], [(3, 58, 36), (2, 59, 37)], [(4, 69, 43), (1, 70, 44)]],
    "Q": [[(1, 26, 13)], [(1, 44, 22)], [(2, 35, 17)], [(2, 50, 24)], [(2, 33, 15), (2, 34, 16)], [(4, 43, 19)],
          [(2, 32, 14), (4, 33, 15)], [(4, 40, 18), (2, 41, 19)], [(4, 36, 16), (4, 37, 17)], [(6, 43, 19), (2, 44, 20)]],
    "H": [[(1, 26, 9)], [(1, 44, 16)], [(2, 35, 13)], [(4, 25, 9)], [(2, 33, 11), (2, 34, 12)], [(4, 43, 15)],
          [(4, 39, 13), (1, 40, 14)], [(4, 40, 14), (2, 41, 15)], [(4, 36, 12), (4, 37, 13)], [(6, 43, 15), (2, 44, 16)]],
}
LEVEL_BITS = {1: "L", 0: "M", 3: "Q", 2: "H"}
ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]]
MASKS = [
    lambda i, j: (i + j) % 2 == 0, lambda i, j: i % 2 == 0, lambda i, j: j % 3 == 0, lambda i, j: (i + j) % 3 == 0,
    lambda i, j: (i // 2 + j // 3) % 2 == 0, lambda i, j: (i * j) % 2 + (i * j) % 3 == 0,
    lambda i, j: ((i * j) % 2 + (i * j) % 3) % 2 == 0, lambda i, j: ((i * j) % 3 + (i + j) % 2) % 2 == 0,
]

EXP = [0] * 512
LOG = [0] * 256
_x = 1
for _i in range(255):
    EXP[_i] = _x
    LOG[_x] = _i
    _x <<= 1
    if _x & 256:
        _x ^= 0x11D
for _i in range(255, 512):
    EXP[_i] = EXP[_i - 255]


def gmul(a, b):
    return 0 if a == 0 or b == 0 else EXP[LOG[a] + LOG[b]]


def rs_ecc(data, n):
    g = [1]
    for i in range(n):
        ng = [0] * (len(g) + 1)
        for j, c in enumerate(g):
            ng[j] ^= c
            ng[j + 1] ^= gmul(c, EXP[i])
        g = ng
    msg = list(data) + [0] * n
    for i in range(len(data)):
        c = msg[i]
        if c:
            for j in range(len(g)):
                msg[i + j] ^= gmul(g[j], c)
    return msg[len(data):]


def function_map(n, v):
    f = [[False] * n for _ in range(n)]
    for r0, c0 in ((0, 0), (0, n - 8), (n - 8, 0)):
        for r in range(8):
            for c in range(8):
                f[r0 + r][c0 + c] = True
    for i in range(n):
        f[6][i] = f[i][6] = True
    for i in range(9):
        f[8][i] = f[i][8] = True
    for i in range(8):
        f[8][n - 1 - i] = f[n - 1 - i][8] = True
    for r in ALIGN[v - 1]:
        for c in ALIGN[v - 1]:
            if (r < 9 and c < 9) or (r < 9 and c > n - 10) or (r > n - 10 and c < 9):
                continue
            for a in range(-2, 3):
                for b in range(-2, 3):
                    f[r + a][c + b] = True
    if v >= 7:
        for i in range(6):
            for j in range(3):
                f[i][n - 11 + j] = f[n - 11 + j][i] = True
    return f


def read_format(m):
    bits = [m[8][c] for c in (0, 1, 2, 3, 4, 5, 7, 8)] + [m[r][8] for r in (7, 5, 4, 3, 2, 1, 0)]
    word = int("".join(bits), 2) ^ 0x5412
    data = word >> 10
    rem = data << 10
    for i in range(14, 9, -1):
        if rem & (1 << i):
            rem ^= 0x537 << (i - 10)
    return data, ((data << 10) | rem) == word


def read_symbol(m):
    n = len(m)
    v = (n - 17) // 4
    data5, bch_ok = read_format(m)
    level, mask = LEVEL_BITS[data5 >> 3], data5 & 7
    f = function_map(n, v)
    bits = []
    col, up = n - 1, True
    while col > 0:
        if col == 6:
            col -= 1
        for r in (range(n - 1, -1, -1) if up else range(n)):
            for c in (col, col - 1):
                if not f[r][c]:
                    b = m[r][c] == "1"
                    if MASKS[mask](r, c):
                        b = not b
                    bits.append(int(b))
        up = not up
        col -= 2
    cw = [int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits) - 7, 8)]
    blocks = [(total, dc) for count, total, dc in RS[level][v - 1] for _ in range(count)]
    datas = [[] for _ in blocks]
    eccs = [[] for _ in blocks]
    k = 0
    for i in range(max(dc for _, dc in blocks)):
        for b, (_, dc) in enumerate(blocks):
            if i < dc:
                datas[b].append(cw[k])
                k += 1
    for i in range(max(t - dc for t, dc in blocks)):
        for b, (t, dc) in enumerate(blocks):
            if i < t - dc:
                eccs[b].append(cw[k])
                k += 1
    return {"version": v, "level": level, "mask": mask, "bch_ok": bch_ok, "datas": datas, "eccs": eccs, "blocks": blocks}


def qrkit(urls, levels):
    js = (
        "const k=require(%s);const out={};for(const u of %s){for(const L of %s){const rows=k.modules(u,L);out[L+' '+u]={rows,box:k.logoBox(rows.length)}}}"
        "process.stdout.write(JSON.stringify(out))"
    ) % (json.dumps(os.path.join(ROOT, "public", "qrkit.js")), json.dumps(urls), json.dumps(levels))
    return json.loads(subprocess.check_output(["node", "-e", js]))


def render(rows, blank=None, cell=8, quiet=4):
    n = len(rows)
    img = np.full(((n + quiet * 2) * cell, (n + quiet * 2) * cell), 255, np.uint8)
    for r, row in enumerate(rows):
        for c, ch in enumerate(row):
            if ch != "1":
                continue
            if blank and blank["at"] <= r < blank["at"] + blank["size"] and blank["at"] <= c < blank["at"] + blank["size"]:
                continue
            y, x = (r + quiet) * cell, (c + quiet) * cell
            img[y:y + cell, x:x + cell] = 0
    return img


@need_node(sqlite=False)
class QrLevels(unittest.TestCase):
    def test_every_level_reads_back_to_the_standard(self):
        got = qrkit(URLS, ["M", "Q", "H"])
        for key, v in got.items():
            level, url = key.split(" ", 1)
            s = read_symbol(v["rows"])
            self.assertTrue(s["bch_ok"], key)
            self.assertEqual(s["level"], level, key)
            for d, e, (t, dc) in zip(s["datas"], s["eccs"], s["blocks"]):
                self.assertEqual(rs_ecc(d, t - dc), e, "Reed-Solomon block " + key)
            data = [b for d in s["datas"] for b in d]
            bits = "".join(format(b, "08b") for b in data)
            self.assertEqual(bits[:4], "0100", key)
            ln_bits = 8 if s["version"] < 10 else 16
            n = int(bits[4:4 + ln_bits], 2)
            body = bits[4 + ln_bits:4 + ln_bits + 8 * n]
            self.assertEqual(bytes(int(body[i:i + 8], 2) for i in range(0, len(body), 8)).decode("ascii"), url, key)
            used = (4 + ln_bits + 8 * n + 4 + 7) // 8
            pads = data[used:]
            self.assertEqual(pads, [0xEC if i % 2 == 0 else 0x11 for i in range(len(pads))], key)

    def test_higher_levels_cost_size_not_correctness(self):
        got = qrkit([URLS[0]], ["M", "H"])
        self.assertEqual(len(got["H " + URLS[0]]["rows"]), 33)  # version 4: big modules on a small sticker
        self.assertLess(len(got["M " + URLS[0]]["rows"]), 33)

    @unittest.skipIf(cv2 is None, "needs opencv")
    def test_level_h_with_center_logo_still_scans(self):
        got = qrkit(URLS[:3], ["H"])
        det = cv2.QRCodeDetector()
        for key, v in got.items():
            url = key.split(" ", 1)[1]
            box = v["box"]
            n = len(v["rows"])
            self.assertLessEqual((box["size"] / n) ** 2, 0.06, "logo covers at most about 5% of the symbol")
            for blank in (None, box):
                text, _, _ = det.detectAndDecode(render(v["rows"], blank))
                self.assertEqual(text, url, "%s logo=%s" % (url, bool(blank)))


if __name__ == "__main__":
    unittest.main()

"""Build both videos (Max t831u): the home video with a QR scan scene, and the shops QR walkthrough.
Same look as home-prospect.mp4 (prospect.py). Silent, no 'free', no 'LSV' on screen, no em dashes."""
import os, subprocess, glob, sys
from playwright.sync_api import sync_playwright
import assemble as A
from assemble import E, OUT, BUILD, FPS, CSS
Q = "/workspace/gcm/engineer/qr_videos"
OLD = "/workspace/gcm/video/home-prospect.mp4"
S = lambda n, i=0: f"{OUT}/{n}/seg{i}.mp4"
ENC = ["-r", str(FPS), "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-pix_fmt", "yuv420p", "-profile:v", "high",
       "-c:a", "aac", "-b:a", "64k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart"]

def shot(html_body, path, transparent=False):
    with sync_playwright() as pw:
        b = pw.chromium.launch(); pg = b.new_page(viewport={"width": 1920, "height": 1080})
        extra = "body{background:transparent !important}" if transparent else ""
        pg.set_content(f"<!doctype html><html><head><style>{CSS}{extra}</style></head><body>{html_body}</body></html>")
        pg.wait_for_timeout(150); pg.screenshot(path=path, omit_background=transparent); b.close()

def probe(f):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).strip())

def run(args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)

def fullbleed(seg, png, out, ss=0, t=None, speed=1.0):
    t = t or (probe(seg) - ss) / speed
    vf = f"[0:v]setpts=(PTS-STARTPTS)/{speed},scale=1920:1080:flags=lanczos,fps={FPS}[v];[v][1:v]overlay=0:0,format=yuv420p[o]"
    run(["-ss", str(ss), "-i", seg, "-loop", "1", "-i", png, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
         "-filter_complex", vf, "-map", "[o]", "-map", "2:a", "-t", f"{t:.3f}", *ENC, out])
    return t

def framed(seg, png, kind, out, ss=0, t=None, speed=1.0):
    x, y, w, h = A.DESK_BOX if kind == "desk" else A.PHONE_BOX
    t = t or (probe(seg) - ss) / speed
    vf = f"[1:v]setpts=(PTS-STARTPTS)/{speed},scale={w}:{h}:flags=lanczos,fps={FPS}[v];[0:v][v]overlay={x}:{y}:shortest=1,format=yuv420p[o]"
    run(["-loop", "1", "-i", png, "-ss", str(ss), "-i", seg, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
         "-filter_complex", vf, "-map", "[o]", "-map", "2:a", "-t", f"{t:.3f}", *ENC, out])
    return t

def oldcut(a, b, out):
    """Frame-accurate piece of the current home video (cut points are its own scene changes)."""
    vf = f"[0:v]trim=start={a - 0.005}:end={b - 0.005},setpts=PTS-STARTPTS,format=yuv420p[o]"
    run(["-i", OLD, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-filter_complex", vf, "-map", "[o]", "-map", "1:a",
         "-t", f"{b - a:.3f}", *ENC, out])
    return probe(out)

def overlay_text(kicker, title, sub):
    return ('<div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(4,32,44,.92) 0%,rgba(4,32,44,.78) 55%,rgba(4,32,44,.35) 100%)"></div>'
            '<div style="position:absolute;left:140px;top:0;bottom:0;width:1300px;display:flex;flex-direction:column;justify-content:center">'
            f'<div style="font-size:32px;color:#7fd3dc;font-weight:700;letter-spacing:.1em;text-transform:uppercase">{E(kicker)}</div>'
            f'<div style="font-size:92px;font-weight:800;line-height:1.04;margin:20px 0 30px">{E(title)}</div>'
            f'<div style="font-size:44px;line-height:1.3;color:#e2f3f5">{E(sub)}</div></div>')

def side_bg(kind, title, sub, tag):
    x, y, w, h = A.DESK_BOX if kind == "desk" else A.PHONE_BOX
    body = f'<div class="frame" style="left:{x-6}px;top:{y-6}px;width:{w+12}px;height:{h+12}px"></div>'
    if kind == "phone":
        body += f'<div class="side" style="top:300px"><div class="n">{E(tag)}</div><h1>{E(title)}</h1><p>{E(sub)}</p></div>'
        body += '<div style="position:absolute;left:110px;bottom:60px;font-size:30px;font-weight:800;color:#7fd3dc">Golf Cart Map</div>'
    else:
        body += f'<div class="cap"><span class="pill">{E(tag)}</span><span class="ctext"><b>{E(title)}.</b> {E(sub)}</span><span class="view">Golf Cart Map</span></div>'
    return body

def cta(line, url):
    return ('<div style="position:absolute;inset:0;background:rgba(4,32,44,.82)"></div><div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">'
            '<div style="font-size:128px;font-weight:800">Golf Cart Map</div>'
            f'<div style="font-size:46px;color:#d8eef1;margin:24px 0 48px">{E(line)}</div>'
            f'<div style="font-size:64px;font-weight:800;background:#14b8c4;color:#04202c;padding:18px 48px;border-radius:999px">{E(url)}</div></div>')

QR_HOME = ("Scan for your map", "One scan, the map opens",
           "Renters scan the QR sticker on their rental cart. The shop's code is built in, so their map unlocks right away.")

class Reel:
    def __init__(self, pfx):
        self.pfx, self.parts, self.stamps, self.t, self.k = pfx, [], [], 0.0, 0
        for f in glob.glob(os.path.join(BUILD, f"{pfx}_*")): os.remove(f)
    def nxt(self):
        self.k += 1; return os.path.join(BUILD, f"{self.pfx}_{self.k:02d}")
    def add(self, path, d, label):
        self.parts.append(path); self.stamps.append((self.t, label)); self.t += d
    def card(self, seg, ss, t, html, label):
        p = self.nxt(); shot(html, p + ".png", True); self.add(p + ".mp4", fullbleed(seg, p + ".png", p + ".mp4", ss=ss, t=t), label)
    def scene(self, kind, seg, ss, t, sp, tag, title, sub):
        p = self.nxt(); shot(side_bg(kind, title, sub, tag), p + ".png")
        self.add(p + ".mp4", framed(seg, p + ".png", kind, p + ".mp4", ss=ss, t=t, speed=sp), f"{tag}: {title}")
    def old(self, a, b, label):
        p = self.nxt(); self.add(p + ".mp4", oldcut(a, b, p + ".mp4"), label)
    def write(self, out, title):
        lst = os.path.join(BUILD, f"{self.pfx}_list.txt")
        open(lst, "w").write("".join(f"file '{x}'\n" for x in self.parts))
        run(["-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", "-movflags", "+faststart", out])
        total = probe(out)
        lines = [f"{int(a//60)}:{int(a%60):02d}  {lab}" for a, lab in self.stamps]
        open(out.replace(".mp4", "-timestamps.txt"), "w").write(f"{title}, {int(total//60)}:{int(total%60):02d}\n" + "\n".join(lines) + "\n")
        print("\n".join(lines)); print(out, round(total, 2), os.path.getsize(out))

def home():
    r = Reel("home")
    r.card(S("map"), 0, 5.0, overlay_text("The problem", "Which roads can a golf cart drive on?",
           "Renters and buyers usually can't tell which roads are legal for their cart."), "The problem: which roads can a golf cart drive on? (moving real map)")
    r.card(S("map"), 5.0, 4.5, overlay_text("The problem", "Shops answer it all day",
           "and worry about renters ending up on a road their cart should never be on."), "The problem: shops answer it all day (moving real map)")
    r.old(9.521029, 14.021029, "The answer: Golf Cart Map")
    tag, title, sub = QR_HOME
    r.scene("phone", S("camscan"), 0, None, 1.5, tag, title, sub)
    r.old(14.021029, 33.423372, "For rental shops, Legal routes, Return reminders, Problem reports")
    r.scene("phone", S("stops"), 0, None, 1.2, "Partner stops", "Send renters to local spots", "Take me there gives a legal route to your partners and favorite places.")
    r.old(38.673372, 59.270378, "Rules quiz, Off-limits zones, For dealers, Why shops and dealers like it")
    r.old(59.270378, 63.79, "Call to action: Golf Cart Map, golfcartmap.com (moving real map)")
    r.write(f"{Q}/final/home-prospect.mp4", "Golf Cart Map home page video (home-prospect.mp4)")

def shops():
    r = Reel("shops")
    r.card(S("map"), 0, 4.5, overlay_text("For rental shops", "Your QR sticker, start to finish",
           "From your counter to a legal-roads map on every renter's phone."), "Title: Your QR sticker, start to finish (moving real map)")
    r.scene("desk", S("pkit", 0), 0, None, 1.0, "1. Make a code", "Renter access codes", "Pick how long a code lasts, then choose it for your QR kit")
    r.scene("desk", S("pkit", 1), 0, None, 1.0, "2. Print the kit", "Cart sticker and counter card", "Your shop name and color, with the code printed under the QR")
    r.scene("phone", S("camscan"), 0, None, 1.3, "3. Renter scans", "Scan the sticker, the map opens",
            "The code is built into the QR, so your shop's map unlocks in one scan.")
    r.scene("phone", S("typecode"), 0, None, 1.0, "4. Or type the code", "No camera handy? Type it in",
            "Renters open your shop page and enter the code from the sticker or counter card.")
    r.scene("phone", S("stops"), 0, None, 1.1, "5. Ride legal roads", "Only roads the cart can drive",
            "Green roads are legal for the cart. Routes stay on them, turn by turn.")
    r.scene("desk", S("puses"), 0, None, 1.0, "6. See it in your portal", "Every code and its uses", "Renter access codes shows how many renters used each code")
    r.card(S("map"), 5.5, 4.5, cta("Put a QR on every cart", "golfcartmap.com/for-rental-shops"), "Call to action: golfcartmap.com/for-rental-shops (moving real map)")
    r.write(f"{Q}/final/shops-qr-walkthrough.mp4", "Golf Cart Map QR walkthrough for rental shops (shops-qr-walkthrough.mp4)")

def poster(mp4, at, png):
    run(["-ss", str(at), "-i", mp4, "-frames:v", "1", "-vf", "scale=1280:720:flags=lanczos", "-q:v", "3", png])

if __name__ == "__main__":
    w = sys.argv[1:] or ["home", "shops"]
    if "home" in w: home()
    if "shops" in w: shops()

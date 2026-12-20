"""Compose title cards + recorded segments into one 1080p MP4. Text never uses em dashes."""
import json, os, subprocess, sys, html
from playwright.sync_api import sync_playwright
OUT = "/workspace/gcm/engineer/qr_videos/clips"
BUILD = "/workspace/gcm/engineer/qr_videos/parts"
os.makedirs(BUILD, exist_ok=True)
FPS = 30
FONT = "Inter, 'Noto Sans', sans-serif"
CSS = f"""*{{box-sizing:border-box;margin:0}}body{{width:1920px;height:1080px;overflow:hidden;font-family:{FONT};color:#fff;
background:radial-gradient(1400px 900px at 20% 10%,#11657a 0%,#0b3c50 55%,#062634 100%)}}
.cap{{position:absolute;left:0;right:0;bottom:0;height:100px;background:#04202c;display:flex;align-items:center;padding:0 48px;gap:28px}}
.pill{{background:#14b8c4;color:#04202c;font-weight:800;font-size:26px;padding:10px 20px;border-radius:999px;white-space:nowrap}}
.ctext{{font-size:34px;font-weight:600;line-height:1.15;flex:1;min-width:0}}
.view{{margin-left:auto;font-size:22px;color:#9fd8df;letter-spacing:.06em;text-transform:uppercase;white-space:nowrap}}
.frame{{position:absolute;border-radius:14px;background:#000;box-shadow:0 18px 60px rgba(0,0,0,.5)}}
.side{{position:absolute;left:110px;top:200px;width:1050px}}
.side .n{{font-size:28px;color:#7fd3dc;font-weight:700;letter-spacing:.08em;text-transform:uppercase}}
.side h1{{font-size:84px;line-height:1.02;margin:18px 0 28px;font-weight:800}}
.side p{{font-size:40px;line-height:1.3;color:#d8eef1}}
"""

def render(htmls):
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        pg = b.new_page(viewport={"width": 1920, "height": 1080})
        for path, body in htmls:
            pg.set_content(f"<!doctype html><html><head><style>{CSS}</style></head><body>{body}</body></html>")
            pg.wait_for_timeout(150)
            pg.screenshot(path=path)
        b.close()

E = html.escape
DESK_BOX = (110, 12, 1700, 955)          # x, y, w, h  (1000x562 * 1.7)
PHONE_BOX = (1330, 22, 434, 940)         # 390x844 scaled to 940 tall

def seg_bg(i, total, short, caption, view, kind, side=None):
    x, y, w, h = DESK_BOX if kind == "desk" else PHONE_BOX
    body = f'<div class="frame" style="left:{x-6}px;top:{y-6}px;width:{w+12}px;height:{h+12}px"></div>'
    if kind == "phone" and side:
        body += f'<div class="side"><div class="n">{i} of {total}</div><h1>{E(side[0])}</h1><p>{E(side[1])}</p></div>'
    body += f'<div class="cap"><span class="pill">{i}. {E(short)}</span><span class="ctext">{E(caption)}</span><span class="view">{E(view)}</span></div>'
    return body

def title_html(kicker, title, sub, foot=""):
    return (f'<div style="position:absolute;left:160px;right:160px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center">'
            f'<div style="font-size:32px;color:#7fd3dc;font-weight:700;letter-spacing:.1em;text-transform:uppercase">{E(kicker)}</div>'
            f'<div style="font-size:104px;font-weight:800;line-height:1.02;margin:22px 0 34px">{E(title)}</div>'
            f'<div style="font-size:46px;line-height:1.3;color:#d8eef1;max-width:1500px">{E(sub)}</div>'
            f'<div style="font-size:28px;color:#8fb9c3;margin-top:46px">{E(foot)}</div></div>')

def enc_args():
    return ["-r", str(FPS), "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "96k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart"]

def still(png, dur, out, fin=False, fout=False):
    """Hard cuts between pieces (no fade through black); only the very first and last pieces fade."""
    vf = ",".join(([f"fade=in:st=0:d=0.4"] if fin else []) + ([f"fade=out:st={dur-0.5}:d=0.5"] if fout else []) + ["format=yuv420p"])
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-loop", "1", "-t", f"{dur}", "-i", png, "-f", "lavfi", "-t", f"{dur}", "-i", "anullsrc=r=48000:cl=stereo",
                    "-vf", vf, "-shortest", *enc_args(), out], check=True)

def composite(bg, seg, kind, out, speed=1.0):
    x, y, w, h = DESK_BOX if kind == "desk" else PHONE_BOX
    dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", seg]).strip()) / speed
    vf = (f"[1:v]setpts=PTS/{speed},scale={w}:{h}:flags=lanczos,fps={FPS}[v];[0:v][v]overlay={x}:{y}:shortest=1,"
          f"format=yuv420p[o]")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-loop", "1", "-i", bg, "-i", seg, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
                    "-filter_complex", vf, "-map", "[o]", "-map", "2:a", "-t", f"{dur:.3f}", *enc_args(), out], check=True)
    return dur

def build(plan, out_mp4, prefix):
    """plan: list of ("still", html, dur, label) or ("seg", seg_path, kind, bg_html, label, speed)."""
    pngs, parts = [], []
    for k, p in enumerate(plan):
        png = os.path.join(BUILD, f"{prefix}_{k:02d}.png")
        pngs.append((png, p[1] if p[0] == "still" else p[3]))
    render(pngs)
    t, stamps = 0.0, []
    for k, p in enumerate(plan):
        png = pngs[k][0]
        part = os.path.join(BUILD, f"{prefix}_{k:02d}.mp4")
        if p[0] == "still":
            still(png, p[2], part); d = p[2]; label = p[3]
        else:
            d = composite(png, p[1], p[2], part, p[5] if len(p) > 5 else 1.0); label = p[4]
        if label:
            stamps.append((t, label))
        t += d
        parts.append(part)
    lst = os.path.join(BUILD, f"{prefix}_list.txt")
    open(lst, "w").write("".join(f"file '{x}'\n" for x in parts))
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", "-movflags", "+faststart", out_mp4], check=True)
    return stamps, t

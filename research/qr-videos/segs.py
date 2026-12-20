"""Turn screencast frames between mark pairs into CFR 30fps mp4 segments (raw page size)."""
import json, os, subprocess, sys, bisect
OUT = "/workspace/gcm/engineer/qr_videos/clips"
FPS = 30

def segments(name):
    m = json.load(open(os.path.join(OUT, name, "meta.json")))
    marks = m["marks"]
    res = []
    for i in range(0, len(marks) - 1, 2):
        a, b = marks[i], marks[i + 1]
        assert a["page"] == b["page"], (name, a, b)
        frames = m["pages"][a["page"]]["frames"]
        ts = [f[0] for f in frames]
        out = os.path.join(OUT, name, "seg%d.mp4" % (i // 2))
        n = int(round((b["t"] - a["t"]) * FPS))
        lst = os.path.join(OUT, name, "seg%d.txt" % (i // 2))
        # pick last frame at or before each output time
        prev, run = None, 0
        lines = []
        for k in range(n):
            t = a["t"] + k / FPS
            j = max(0, bisect.bisect_right(ts, t) - 1)
            fn = frames[j][1]
            if fn != prev and prev is not None:
                lines.append(f"file '{prev}'\nduration {run / FPS:.5f}")
                run = 0
            prev = fn; run += 1
        lines.append(f"file '{prev}'\nduration {run / FPS:.5f}")
        lines.append(f"file '{prev}'")
        open(lst, "w").write("ffconcat version 1.0\n" + "\n".join(lines) + "\n")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst,
                        "-vf", f"fps={FPS},scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p", "-frames:v", str(n),
                        "-c:v", "libx264", "-crf", "14", "-preset", "fast", out], check=True)
        res.append({"file": out, "kind": m["kind"], "size": m["size"], "dur": n / FPS})
    return res

if __name__ == "__main__":
    for nm in sys.argv[1:]:
        for s in segments(nm):
            print(s)

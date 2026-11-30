"""Survey every Caltrans camera with live video and keep the ones worth playing.

Reads all 12 district camera lists from cwwp2.dot.ca.gov, opens each live HLS
stream, measures the newest video segment (resolution, frame rate, bitrate) and
writes survey.json. Then `python scripts/survey-cameras.py --pick` filters it into
public/cameras.json for the app.

    python scripts/survey-cameras.py [path-to-ffmpeg]
    python scripts/survey-cameras.py --pick
"""
import json, re, subprocess, sys, tempfile, os, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor
FF = sys.argv[1] if len(sys.argv) > 1 else "ffmpeg"

# ---- pick: keep cameras with decent video -------------------------------
MIN_W, MIN_H, MIN_KBPS = 640, 360, 300

def pick(src="survey.json", dst="public/cameras.json"):
    """Keep cameras with decent video, written compactly (history photos are
    rebuilt in the app from the still's folder: previous/<id>-<n>.jpg)."""
    rows = json.load(open(src))
    keep = []
    for r in rows:
        p = r["probe"]
        if not p.get("ok") or p["w"] < MIN_W or p["h"] < MIN_H or p["kbps"] < MIN_KBPS:
            continue
        base = r["still"].rsplit("/", 1)[0]
        regular = all(h["url"] == f'{base}/previous/{r["id"]}-{h["ago"]}.jpg' for h in r["history"])
        keep.append({"d": r["district"], "id": r["id"], "n": r["name"], "p": r["place"], "r": r["route"],
                     "e": round(r["elevation"]), "s": r["stream"], "i": r["still"], "m": r["historyMinutes"],
                     "h": len(r["history"]) if regular else [h["url"] for h in r["history"]],
                     "q": f'{p["w"]}x{p["h"]}'})
    json.dump(keep, open(dst, "w"), separators=(",", ":"))
    print(f"kept {len(keep)} of {len(rows)} cameras with video")

if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "--pick":
    pick(); sys.exit(0)

UA = {"User-Agent": "Mozilla/5.0 highway-score camera survey"}
def get(url, limit=None, timeout=8):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(limit) if limit else r.read()
cams = []
for d in range(1, 13):
    url = f"https://cwwp2.dot.ca.gov/data/d{d}/cctv/cctvStatusD{d:02d}.json"
    try:
        js = json.loads(get(url, timeout=30))
    except Exception as e:
        print("district", d, "failed", e, flush=True); continue
    n = 0
    for item in js["data"]:
        c = item["cctv"]
        s = c["imageData"].get("streamingVideoURL") or ""
        if c.get("inService") == "true" and s.startswith("https://"):
            c["_district"] = d; cams.append(c); n += 1
    print("district", d, "with video:", n, "of", len(js["data"]), flush=True)

def probe(c):
    url = c["imageData"]["streamingVideoURL"]
    out = {"ok": False}
    try:
        m = get(url).decode("utf-8", "ignore")
        base = url
        lines = [l.strip() for l in m.splitlines() if l.strip()]
        if any(l.startswith("#EXT-X-STREAM-INF") for l in lines):
            sub = next(l for l in lines if not l.startswith("#"))
            base = urllib.parse.urljoin(url, sub)
            m = get(base).decode("utf-8", "ignore")
            lines = [l.strip() for l in m.splitlines() if l.strip()]
        durs = [float(re.findall(r"#EXTINF:([\d.]+)", l)[0]) for l in lines if l.startswith("#EXTINF")]
        segs = [l for l in lines if not l.startswith("#")]
        if not segs: return out
        # Only the start of the newest segment is needed to read the resolution;
        # its full size (Content-Length) gives the bitrate.
        req = urllib.request.Request(urllib.parse.urljoin(base, segs[-1]), headers=UA)
        with urllib.request.urlopen(req, timeout=8) as r:
            size = int(r.headers.get("Content-Length") or 0)
            seg = r.read(500_000)
        size = size or len(seg)
        with tempfile.NamedTemporaryFile(suffix=".ts", delete=False) as f:
            f.write(seg); fn = f.name
        r = subprocess.run([FF, "-hide_banner", "-i", fn], capture_output=True, text=True, timeout=20)
        os.unlink(fn)
        mm = re.search(r"Video: (\w+).*?, (\d{2,5})x(\d{2,5})", r.stderr)
        fps = re.search(r"([\d.]+) fps", r.stderr)
        if mm:
            out = {"ok": True, "codec": mm.group(1), "w": int(mm.group(2)), "h": int(mm.group(3)),
                   "fps": float(fps.group(1)) if fps else None,
                   "kbps": round(size * 8 / 1000 / (durs[-1] if durs else 2), 1)}
    except Exception as e:
        out["err"] = str(e)[:80]
    return out

# Probe in parallel with an overall deadline; a stream that hangs just counts as failed.
from concurrent.futures import as_completed, TimeoutError as FTimeout
ex = ThreadPoolExecutor(96)
futs = {ex.submit(probe, c): i for i, c in enumerate(cams)}
res = [{"ok": False, "err": "timeout"}] * len(cams)
done = 0
try:
    for f in as_completed(futs, timeout=1500):
        res[futs[f]] = f.result(); done += 1
        with open("survey.partial.jsonl", "a") as pf:
            pf.write(json.dumps([futs[f], res[futs[f]]]) + "\n")
        if done % 100 == 0: print("probed", done, "of", len(cams), flush=True)
except FTimeout:
    print("deadline reached with", done, "probed", flush=True)
ex.shutdown(wait=False, cancel_futures=True)
rows = []
for c, p in zip(cams, res):
    s = c["imageData"]["static"]; loc = c["location"]
    hist = []
    for i in range(12, 0, -1):
        u = s.get(f"referenceImage{i}UpdatesAgoURL") or s.get(f"referenceImage{i}UpdateAgoURL")
        if u: hist.append({"ago": i, "url": u})
    rows.append({"district": c["_district"], "id": s["currentImageURL"].split("/")[-2],
        "name": loc.get("locationName"), "place": loc.get("nearbyPlace"), "county": loc.get("county"),
        "route": loc.get("route"), "direction": loc.get("direction"),
        "elevation": float(loc.get("elevation") or 0),
        "lat": float(loc.get("latitude") or 0), "lon": float(loc.get("longitude") or 0),
        "stream": c["imageData"]["streamingVideoURL"], "still": s["currentImageURL"],
        "historyMinutes": float(s.get("referenceImageUpdateFrequency") or 15), "history": hist, "probe": p})
json.dump(rows, open("survey.json", "w"))
ok = [r for r in rows if r["probe"]["ok"]]
from collections import Counter
print("cameras with video:", len(rows), "streams that played:", len(ok))
print("resolutions:", Counter(f'{r["probe"]["w"]}x{r["probe"]["h"]}' for r in ok).most_common(12))
print("kbps buckets:", Counter(int(r["probe"]["kbps"]//250*250) for r in ok).most_common(10), flush=True)
os.makedirs("public", exist_ok=True)
pick()
os._exit(0)

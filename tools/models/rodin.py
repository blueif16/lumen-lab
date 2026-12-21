#!/usr/bin/env python3
"""Image to 3D with Hyper3D Rodin Gen-2.5: submit, poll, download, and keep the task record.

  python3 -I tools/models/rodin.py OUT_DIR --image concept.png [--tier Gen-2.5-Low] [--faces 200000]

Our plan has Basic API access: only Gen-2.5-Low and Gen-2.5-Extreme-Low (and rigging). Every other tier, and leaving the
tier out, answers API_NO_ACTIVE_SUBSCRIPTION; they need Full access (Business or Unlimited). docs.hyper3d.ai Quick Start.
  python3 -I tools/models/rodin.py OUT_DIR --resume            # poll and download a task already in OUT_DIR/task.json
  python3 -I tools/models/rodin.py --balance

The key is read from ~/.hyper3d_key (Bearer auth) and never printed. OUT_DIR gets task.json (the request, the
response, every status and the files), and the downloaded files. Docs: docs.hyper3d.ai/en/api-specification/rodin-gen2-5,
check-status, download-results. Base cost 0.5 credits; Gen-2.5-Extreme-High +0.5; texture_mode=extreme-high +2.
"""
import argparse, json, mimetypes, sys, time, urllib.error, urllib.request, uuid as uuidlib
from pathlib import Path

BASE = "https://api.hyper3d.com/api/v2/"


def key() -> str:
    return Path("~/.hyper3d_key").expanduser().read_text().strip().splitlines()[0].strip()


def post_json(path: str, body: dict | None) -> dict:
    data = json.dumps(body or {}).encode()
    req = urllib.request.Request(BASE + path, data=data, method="POST" if body is not None else "GET",
                                 headers={"Authorization": f"Bearer {key()}", "Content-Type": "application/json"})
    if body is None:
        req = urllib.request.Request(BASE + path, headers={"Authorization": f"Bearer {key()}"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


def post_form(path: str, fields: list[tuple[str, str]], files: list[tuple[str, Path]]) -> dict:
    b = uuidlib.uuid4().hex
    parts: list[bytes] = []
    for k, v in fields:
        parts.append(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    for k, p in files:
        ct = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        parts.append(f'--{b}\r\nContent-Disposition: form-data; name="{k}"; filename="{p.name}"\r\n'
                     f"Content-Type: {ct}\r\n\r\n".encode() + p.read_bytes() + b"\r\n")
    parts.append(f"--{b}--\r\n".encode())
    req = urllib.request.Request(BASE + path, data=b"".join(parts), method="POST",
                                 headers={"Authorization": f"Bearer {key()}",
                                          "Content-Type": f"multipart/form-data; boundary={b}"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return {"error": f"HTTP {e.code}", "body": e.read().decode(errors="replace")[:2000]}


def save(rec: dict, out: Path) -> None:
    (out / "task.json").write_text(json.dumps(rec, indent=2))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out", nargs="?")
    ap.add_argument("--image", action="append", default=[], help="up to 5; the first sets the material")
    ap.add_argument("--label", action="append", default=[], help="view of each image: F, B, L, R, FL, ... or ?")
    ap.add_argument("--tier", default="Gen-2.5-Low")
    ap.add_argument("--mesh-mode", default="Raw", choices=["Raw", "Quad"])
    ap.add_argument("--faces", type=int, default=200000, help="quality_override, target face count")
    ap.add_argument("--material", default="PBR", choices=["PBR", "Shaded", "All", "Hybrid", "None"])
    ap.add_argument("--format", default="glb")
    ap.add_argument("--prompt", default=None)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--symmetric", default=None, choices=["symmetric", "balanced", "asymmetric", "unknown"])
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--balance", action="store_true")
    ap.add_argument("--every", type=float, default=10.0, help="seconds between status checks")
    a = ap.parse_args()

    if a.balance:
        print(json.dumps(post_json("check_balance", None)))
        return 0
    if not a.out:
        ap.error("OUT_DIR is needed")
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    if a.resume:
        rec = json.loads((out / "task.json").read_text())
    else:
        if not a.image:
            ap.error("--image is needed")
        fields = [("tier", a.tier), ("mesh_mode", a.mesh_mode), ("quality_override", str(a.faces)),
                  ("material", a.material), ("geometry_file_format", a.format)]
        if a.prompt:
            fields.append(("prompt", a.prompt))
        if a.seed is not None:
            fields.append(("seed", str(a.seed)))
        if a.symmetric:
            fields.append(("is_symmetric", a.symmetric))
        if a.label:
            fields.append(("image_label", json.dumps(a.label)))
        imgs = [Path(p) for p in a.image]
        resp = post_form("rodin", fields, [("images", p) for p in imgs])
        rec = {"request": {"fields": dict(fields), "images": [str(p.resolve()) for p in imgs]},
               "submitted": resp, "submitted_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "status": []}
        save(rec, out)
        if resp.get("error") or not resp.get("uuid"):
            print("submit failed:", json.dumps(resp), file=sys.stderr)
            return 1
        print(f"submitted {resp['uuid']}, consumed {resp.get('consumed')}", flush=True)

    sub = rec["submitted"]["jobs"]["subscription_key"]
    task = rec["submitted"]["uuid"]
    t0 = time.time()
    while True:
        st = post_json("status", {"subscription_key": sub})
        states = [j.get("status") for j in st.get("jobs", [])]
        rec["status"].append({"t": round(time.time() - t0), "jobs": states})
        save(rec, out)
        print(f"{round(time.time() - t0)}s {states}", flush=True)
        if st.get("error"):
            print("status error:", st, file=sys.stderr)
            return 1
        if states and all(s == "Done" for s in states):
            break
        if any(s == "Failed" for s in states):
            print("task failed", file=sys.stderr)
            return 1
        time.sleep(a.every)

    dl = post_json("download", {"task_uuid": task})
    rec["files"] = [{"name": f["name"]} for f in dl.get("list", [])]
    for f in dl.get("list", []):
        dest = out / Path(f["name"]).name
        urllib.request.urlretrieve(f["url"], dest)
        print("got", dest, dest.stat().st_size, flush=True)
    rec["done_at"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    save(rec, out)
    return 0


if __name__ == "__main__":
    sys.exit(main())

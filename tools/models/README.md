# Making a 3D model for a lab

How a model gets from nothing to `public/lab-assets/<name>.glb`, for the 3D labs (`docs/design/lab3d.md`).
The first one is the heart for the heart-dissection lab.

## 1. Picture

A front-on concept picture of the thing as a matte teaching model on a plain light ground, one object, nothing cut off.

- The prompt: `prompts/<name>.txt` (written from the `image-prompting` skill). Image 1 is a real reference; for the heart,
  Patrick J. Lynch's "Heart anterior exterior view.jpg" from Wikimedia Commons (CC BY 2.5).
- Run, with the newest GPT image model the tool lists (`--list-models`; gpt-image-2.6 on 2026-12-20):

      python3 -I /home/ran/3d_director/qingming/tools/shyfai_image.py OUT_PREFIX \
        --prompt-file tools/models/prompts/heart.txt --model gpt-image-2.6 --size 1024x1024 --ref heart_lynch.jpg

- Keep the result outside the scratchpad: the heart's is `/home/ran/learnEASE-wt/shots/heart-lab/concept.png`.

## 2. Image to 3D

The picture goes to an image-to-3D service, which returns a textured GLB. **Not chosen yet**; status on 2026-12-20:

| Service | Status |
|---|---|
| Hyper3D Rodin (`rodin.py`) | Works at `Gen-2.5-Low` and `Gen-2.5-Extreme-Low` only: the plan has Basic API access (Quick Start, "Prerequisites"). Every other tier, or no tier, answers `API_NO_ACTIVE_SUBSCRIPTION`; those need Full access (Business or Unlimited). 0.5 credits a model. |
| Meshy | 402, "Task creation on the free plan is no longer supported". |
| Tripo | Balance 0. |
| Hunyuan3D on Hugging Face | Blocked by our permission check; not tried. |

`rodin.py` submits a picture, waits and downloads the GLB once the account has API access:
`python3 -I tools/models/rodin.py --help`. The key is read from `~/.hyper3d_key`; never print or commit it.

## 3. Clean

    tools/models/clean.sh in.glb out.glb [TRIS=50000]

Welds, simplifies to about TRIS triangles, then compresses with meshopt and WebP textures at 2K (no Draco, no KTX2), as
`docs/design/lab3d.md` asks. Prints triangles and bytes before and after. On `public/lab-assets/skull.glb` (2026-12-20):
117,103 triangles and 830,724 bytes before, 50,000 triangles and 420,356 bytes after, in about 10 s.

## 4. Parts

Write `public/lab-assets/<name>.parts.json`: the named points (and paths) a lab can label and the student can tap, in the
model's own coordinates, each with a `label` and an `about`. Find the coordinates by tapping the model in a probe lab
(`tests/lab3d/fixtures/probe-<name>.json`):

    pnpm tsx tests/lab3d/probe.ts probe-<name> '[[0, 0.5, 0.4, "aorta"], …]' http://localhost:3111

## 5. Register

Put the GLB and its parts file in `public/lab-assets/` and add the asset where the others are listed, so `assetListMd`
offers it to the job that writes 3D labs. Then a lab can name it in `assets` and call `model('<name>', …)`.

The heart-dissection lab is written and was run against `skull` in its place (scratchpad copy
`heart-dissection.skull.json`): blood-red `'plate'` look, a "Cut open" slider driving `cut()`, tap a part to name it and
light it up, and a "Listen" button that plays `heartbeat`. Once the heart exists, swap `skull` for `heart` and add it to
`tests/lab3d/fixtures/`.

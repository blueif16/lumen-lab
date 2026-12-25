# Building a 3D model in code

Each `<name>.mjs` here makes `public/lab-assets/<name>.glb` and `<name>.parts.json`: the model with every piece as a node of
its own, and the names, texts, take-apart directions and paths that belong to it. Change the script, run it again, commit both.
What each model holds, where it comes from and which sources its names were checked against: `docs/design/lab3d-assets.md`.

## Once

    mkdir -p ~/.cache/learnease-models && cd ~/.cache/learnease-models && npm init -y
    npm install manifold-3d three @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer three-mesh-bvh sharp

They're only needed to make a model, so they aren't in the app's `package.json`. `LAB_TOOLS` points somewhere else if you like.

## A model

    node tools/models/build/eye.mjs                    # writes into public/lab-assets/
    LAB_OUT=/some/folder node tools/models/build/eye.mjs   # or somewhere to look at it first

Seconds to three minutes (the volcano). Then look at it (`/dev/lab3d` with a fixture that shows it), register a new one in
`lib/assets/shared.ts` and run `pnpm vitest run tests/lab3d`, which checks that every name leads to a piece, that every point
lies on the model and that the file is under 1.5 MB.

Some read downloads:

| Script | Needs | From |
|---|---|---|
| `brain`, `heart-inside` | `LAB_BP3D`: one folder with all `.obj` files of `isa_BP3D_4.0_obj_99.zip` | https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html |
| `earth` | `LAB_NASA`: `world.topo.bathy.200407.3x5400x2700.jpg`, `night16.jpg` (`BlackMarble_2016_01deg.jpg`) | NASA Blue Marble and Black Marble |
| `moon` | `LAB_NASA`: `lroc_color_poles_4k.tif`, `ldem_16_uint.tif` | NASA SVS, CGI Moon Kit |
| `molecules` | `LAB_PUBCHEM`: `<name>.sdf`, the 3D conformer of each | https://pubchem.ncbi.nlm.nih.gov |

## The kit (`kit.mjs`)

- Solids are exact (Manifold): `turned`, `plate`, `rod`, `ball`, `tube`, and `solid(f, box, edge)` for organic shapes from a
  distance function (`sd.*` has the pieces, `sd.melt` joins them softly). Cut with `behind`, `.subtract`, `.trimByPlane`.
- Two coats that touch: make each one whole and subtract the next one in. A thin wall as one distance function gets holes.
- `new Model(name)`, `look(color)`, `part(name, solid, look, { parent, at })`, `point(name, label, at, about, { node, apart, from })`,
  `path(name, label, points, about, { carries, color, through })`, `animation(name, seconds, frames, tracks)`, `save()`.
- `part` bakes how open each place is into its colours, so hollows are dark in any light. Each piece sees only itself, or it
  would carry its neighbours' shade away when it's taken out; `around` adds what never moves.
- `LIGHT` in the kit makes base colours darker, because the lab's lights lift them. If those lights change, change that one number.
- `at` is where a piece turns and moves about. Its mesh sits on a child node, since compressing moves the node a mesh is on.

// Builds public/widget-frame/vendor/three.js: three.js and the add-ons the 3D lab kit uses (public/widget-frame/stage3d.js),
// as one plain script that sets one global, window.widgetThree. Widget frames load plain scripts from our own folder only, so
// nothing here is fetched at run time. stage3d.js takes the global away before a lab's script runs.
//
//   node scripts/vendor-three.mjs
//
// It downloads the pinned version with `npm pack` into a temporary folder and bundles it with the esbuild that tsx brings.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const VERSION = "0.187.0";
const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "public/widget-frame/vendor");
const work = mkdtempSync(path.join(os.tmpdir(), "vendor-three-"));
const modules = path.join(work, "node_modules");
mkdirSync(path.join(modules, "three"), { recursive: true });
execFileSync("npm", ["pack", `three@${VERSION}`, "--silent"], { cwd: work, stdio: ["ignore", "ignore", "inherit"] });
const tgz = readdirSync(work).find((f) => f.endsWith(".tgz"));
execFileSync("tar", ["-xzf", tgz, "-C", path.join(modules, "three"), "--strip-components=1"], { cwd: work });

const entry = path.join(work, "entry.js");
writeFileSync(entry, `
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import * as BufferGeometryUtils from "three/examples/jsm/utils/BufferGeometryUtils.js";
// The meshopt decoder compiles WebAssembly when it loads, so it loads only for a model that needs it.
const meshopt = () => import("three/examples/jsm/libs/meshopt_decoder.module.js").then((m) => m.MeshoptDecoder);
globalThis.widgetThree = { THREE, GLTFLoader, OrbitControls, CSS2DRenderer, CSS2DObject, RoomEnvironment, RoundedBoxGeometry, BufferGeometryUtils, meshopt };
`);

// The esbuild that tsx depends on.
const require = createRequire(createRequire(path.join(root, "package.json")).resolve("tsx/package.json"));
const esbuild = require("esbuild");
await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  format: "iife",
  minify: true,
  target: "es2022",
  legalComments: "none",
  nodePaths: [modules],
  outfile: path.join(out, "three.js"),
  banner: { js: `/* three.js r${VERSION.split(".")[1]} (MIT, the three.js authors) with GLTFLoader, OrbitControls, CSS2DRenderer, RoomEnvironment, RoundedBoxGeometry, BufferGeometryUtils and the meshoptimizer decoder (MIT, Arseny Kapoulkine). Built by scripts/vendor-three.mjs; licences in three.LICENSE.txt. */` },
});
copyFileSync(path.join(modules, "three/LICENSE"), path.join(out, "three.LICENSE.txt"));
console.log(`three ${VERSION}: ${Math.round(statSync(path.join(out, "three.js")).size / 1024)} KB in ${path.relative(root, out)}/three.js`);

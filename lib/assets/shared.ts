// Our own assets, shared by everyone: they ship with the app in public/lab-assets/, a model's parts file next to it as
// <name>.parts.json (skull.glb, skull.parts.json). To add one, put its file there and a line here; tests/lab3d/assets.test.ts
// checks that every file is there, is what its kind says, and that its parts file passes. A person's own are in ./store.ts.
import type { AssetCredit, AssetKind } from "./types";

export interface SharedAsset {
  name: string;
  kind: AssetKind;
  /** In public/lab-assets/. */
  file: string;
  title: string;
  credit: AssetCredit | null;
}

export const SHARED_FOLDER = "public/lab-assets";

export const SHARED_ASSETS: readonly SharedAsset[] = [
  {
    name: "skull",
    kind: "model",
    file: "skull.glb",
    title: "Human skull",
    credit: {
      title: "Skull (ScatteringSkull), Khronos glTF Sample Assets",
      author: "Vladimir Petkovic",
      licence: "CC0 1.0",
      url: "https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ScatteringSkull",
      changes: "simplified and compressed (meshopt, quantized), its texture as 2K WebP, with gltf-transform optimize; its dark scattering glass made plain bone",
    },
  },
  {
    name: "lantern",
    kind: "model",
    file: "lantern.glb",
    title: "Old street lantern on its pole",
    credit: {
      title: "Lantern, Khronos glTF Sample Assets",
      author: "sbtron and Frank Galligan",
      licence: "CC0 1.0",
      url: "https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Lantern",
      changes: "compressed (meshopt, quantized), textures as 1K WebP, with gltf-transform optimize; its three parts kept apart",
    },
  },
  {
    name: "heartbeat",
    kind: "sound",
    file: "heartbeat.m4a",
    title: "A human heart beating at 61 beats a minute, 14 s",
    credit: {
      title: "Human heart beating at 61 bpm",
      author: "Benboncan (Freesound)",
      licence: "CC BY 3.0",
      url: "https://commons.wikimedia.org/wiki/File:Human_heart_beating_at_61_bpm_(Cc-by-3.0).ogg",
      changes: "converted to mono AAC",
    },
  },
];

export const sharedAsset = (name: string) => SHARED_ASSETS.find((a) => a.name === name) ?? null;

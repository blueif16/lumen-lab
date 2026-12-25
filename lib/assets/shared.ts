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
    name: "heart",
    kind: "model",
    file: "heart.glb",
    title: "Human heart, seen from the front",
    credit: {
      title: "Heart anterior exterior view",
      author: "Patrick J. Lynch",
      licence: "CC BY 2.5",
      url: "https://commons.wikimedia.org/wiki/File:Heart_anterior_exterior_view.jpg",
      changes: "his drawing made into a model for LearnEase: a picture after it with gpt-image-2.6, the model from that with Hyper3D Rodin Gen-2.5-Low, simplified from 200,000 to 50,000 triangles and compressed (meshopt, textures as 2K WebP) with tools/models/clean.sh; its parts placed by hand from its bounds",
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
  // The ones below are built by tools/models/build/ (its README says how), each part named and checked: docs/design/lab3d-assets.md.
  {
    name: "brain",
    kind: "model",
    file: "brain.glb",
    title: "Human brain in its parts: every lobe and fold, and what lies deep inside",
    credit: {
      title: "BodyParts3D",
      author: "The Database Center for Life Science",
      line: "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International",
      licence: "CC BY 4.0",
      url: "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html",
      changes: "65 of its parts thinned, coloured by lobe, named and put into one file: tools/models/build/brain.mjs",
    },
  },
  {
    name: "heart-inside",
    kind: "model",
    file: "heart-inside.glb",
    title: "Human heart cut open: its four chambers, valves and vessels",
    credit: {
      title: "BodyParts3D",
      author: "The Database Center for Life Science",
      line: "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International",
      licence: "CC BY 4.0",
      url: "https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html",
      changes: "the front of the walls cut off, the vessels made hollow, the wall of the ventricles parted into left and right, the chambers coloured by the blood they hold: tools/models/build/heart-inside.mjs",
    },
  },
  {
    name: "eye",
    kind: "model",
    file: "eye.glb",
    title: "Human eye cut in half, seen from the side",
    credit: {
      title: "Human eye cut in half, our own model",
      author: "LearnEase",
      licence: "made by LearnEase for LearnEase",
      url: "https://openstax.org/books/anatomy-and-physiology-2e/pages/14-1-sensory-perception",
      changes: "built from its measurements in code, every part a node of its own: tools/models/build/eye.mjs",
    },
  },
  {
    name: "tooth",
    kind: "model",
    file: "tooth.glb",
    title: "Lower molar in the jaw, cut open",
    credit: {
      title: "Lower molar in the jaw, our own model",
      author: "LearnEase",
      licence: "made by LearnEase for LearnEase",
      url: "https://openstax.org/books/anatomy-and-physiology-2e/pages/23-3-the-mouth-pharynx-and-esophagus",
      changes: "built from its measurements in code, every part a node of its own: tools/models/build/tooth.mjs",
    },
  },
  {
    name: "animal-cell",
    kind: "model",
    file: "animal-cell.glb",
    title: "Animal cell cut open (its parts larger than life, not to scale)",
    credit: {
      title: "Animal cell cut open, our own model",
      author: "LearnEase",
      licence: "made by LearnEase for LearnEase",
      url: "https://openstax.org/books/biology-2e/pages/4-3-eukaryotic-cells",
      changes: "built from its measurements in code, every part a node of its own: tools/models/build/animal-cell.mjs",
    },
  },
  {
    name: "plant-cell",
    kind: "model",
    file: "plant-cell.glb",
    title: "Plant cell cut open (its parts larger than life, not to scale)",
    credit: {
      title: "Plant cell cut open, our own model",
      author: "LearnEase",
      licence: "made by LearnEase for LearnEase",
      url: "https://openstax.org/books/biology-2e/pages/4-3-eukaryotic-cells",
      changes: "built from its measurements in code, every part a node of its own: tools/models/build/plant-cell.mjs",
    },
  },
  {
    name: "leaf",
    kind: "model",
    file: "leaf.glb",
    title: "Block cut out of a leaf, with a vein and a pore",
    credit: {
      title: "Block cut out of a leaf, our own model",
      author: "LearnEase",
      licence: "made by LearnEase for LearnEase",
      url: "https://openstax.org/books/biology-2e/pages/30-4-leaves",
      changes: "built from its measurements in code, every part a node of its own: tools/models/build/leaf.mjs",
    },
  },
  {
    name: "dna",
    kind: "model",
    file: "dna.glb",
    title: "DNA double helix, 21 base pairs: the start of the human gene for beta-globin",
    credit: {
      title: "DNA double helix, our own model of B-DNA",
      author: "LearnEase",
      licence: "made by LearnEase for LearnEase",
      url: "https://www.ncbi.nlm.nih.gov/nuccore/NM_000518.5",
      changes: "built atom group by atom group from the measurements of B-DNA; the letters are the first 21 of the gene in NCBI NM_000518.5: tools/models/build/dna.mjs",
    },
  },
  {
    name: "molecules",
    kind: "model",
    file: "molecules.glb",
    title: "Twelve molecules side by side: water, carbon dioxide, oxygen, nitrogen, methane, ammonia, ethene, ethanol, benzene, glucose, caffeine and a salt crystal",
    credit: {
      title: "3D conformers from PubChem",
      author: "National Library of Medicine (US)",
      licence: "public domain (US government work)",
      url: "https://pubchem.ncbi.nlm.nih.gov/",
      changes: "atoms and bonds drawn as balls and sticks, the salt crystal added: tools/models/build/molecules.mjs",
    },
  },
  {
    name: "earth",
    kind: "model",
    file: "earth.glb",
    title: "The Earth, with a quarter that lifts off to show its layers",
    credit: {
      title: "Blue Marble: Next Generation, July, with topography and bathymetry",
      author: "NASA Earth Observatory",
      licence: "public domain (NASA)",
      url: "https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/",
      changes: "the picture put on a globe, the layers inside built from their depths: tools/models/build/earth.mjs",
    },
  },
  {
    name: "earth-night",
    kind: "texture",
    file: "earth-night.webp",
    title: "The Earth at night, its city lights (a map to put on a globe)",
    credit: {
      title: "Black Marble 2016",
      author: "NASA Earth Observatory",
      licence: "public domain (NASA)",
      url: "https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/",
      changes: "made smaller, as WebP",
    },
  },
  {
    name: "moon",
    kind: "model",
    file: "moon.glb",
    title: "The Moon, both sides, with its heights four times as high as they are",
    credit: {
      title: "CGI Moon Kit: colour from LROC, heights from LOLA",
      author: "NASA Scientific Visualization Studio",
      licence: "public domain (NASA)",
      url: "https://science.nasa.gov/svs/cgi-moon-kit/",
      changes: "colour and heights put on a globe: tools/models/build/moon.mjs",
    },
  },
  {
    name: "engine",
    kind: "model",
    file: "engine.glb",
    title: "One cylinder of a four-stroke petrol engine, cut open, with a full cycle to play",
    credit: {
      title: "One cylinder of a four-stroke petrol engine, our own model",
      author: "LearnEase",
      licence: "made by LearnEase for LearnEase",
      url: "https://www.energy.gov/eere/vehicles/articles/internal-combustion-engine-basics",
      changes: "built from its measurements in code, every part a node of its own: tools/models/build/engine.mjs",
    },
  },
  {
    name: "jet-engine",
    kind: "model",
    file: "jet-engine.glb",
    title: "Turbofan engine of an airliner, cut open, with its shafts to turn",
    credit: {
      title: "Turbofan engine of an airliner, our own model",
      author: "LearnEase",
      licence: "made by LearnEase for LearnEase",
      url: "https://www.grc.nasa.gov/www/k-12/airplane/aturbf.html",
      changes: "built from its measurements in code, every part a node of its own: tools/models/build/jet-engine.mjs",
    },
  },
  {
    name: "volcano",
    kind: "model",
    file: "volcano.glb",
    title: "Composite volcano cut in half, erupting (not to scale)",
    credit: {
      title: "Composite volcano cut in half, our own model",
      author: "LearnEase",
      licence: "made by LearnEase for LearnEase",
      url: "https://pubs.usgs.gov/gip/volc/types.html",
      changes: "built from its measurements in code, every part a node of its own: tools/models/build/volcano.mjs",
    },
  },
];

export const sharedAsset = (name: string) => SHARED_ASSETS.find((a) => a.name === name) ?? null;

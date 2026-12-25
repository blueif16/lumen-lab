// The Moon in thousands of kilometres, the side we see to the front. Its colours and heights are from NASA's Lunar
// Reconnaissance Orbiter; the heights are drawn four times as high as they are, so the relief can be seen.
import { Model } from "./kit.mjs";
import { globe, sharp, source, webp } from "./pictures.mjs";

const m = new Model("moon");
const R = 1.7374, HIGHER = 4;
const [W, H] = [2048, 1024];
// Half metres above 10 km below the mean radius, as the file says; the picture starts at longitude -180.
const raw = await sharp(source("ldem_16_uint.tif"), { limitInputPixels: false }).resize(W, H, { kernel: "lanczos3" }).toColourspace("grey16").raw({ depth: "ushort" }).toBuffer();
const dem = new Uint16Array(raw.buffer, raw.byteOffset, W * H);
const metres = (x, y) => dem[Math.min(H - 1, Math.max(0, y)) * W + ((x % W) + W) % W] * 0.5 - 10000;
const height = (lon, lat) => (metres(Math.round(((lon + 180) / 360) * W), Math.round(((90 - lat) / 180) * H)) / 1e6) * HIGHER;

// The relief finer than the mesh, as a map of slopes.
const slopes = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) {
  const across = Math.max(0.08, Math.sin(((y + 0.5) / H) * Math.PI)) * ((2 * Math.PI * 1737400) / W), down = (Math.PI * 1737400) / H;
  for (let x = 0; x < W; x++) {
    const dx = ((metres(x + 1, y) - metres(x - 1, y)) / (2 * across)) * HIGHER, dy = ((metres(x, y - 1) - metres(x, y + 1)) / (2 * down)) * HIGHER;
    const n = 1 / Math.hypot(dx, dy, 1);
    slopes.set([-dx * n, -dy * n, n].map((v) => Math.round((v * 0.5 + 0.5) * 255)), (y * W + x) * 3);
  }
}
const relief = m.texture("relief", await sharp(slopes, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 82, effort: 6 }).toBuffer());
const look = m.look("#ffffff", { rough: 1, map: m.texture("colour", await webp("lroc_color_poles_4k.tif", 2048, 76)), name: "surface" });
look.setNormalTexture(relief);
const { mesh, place } = globe(R, { across: 160, up: 80, height });
m.part("surface", mesh, look, { shade: 0 });

const at = (lon, lat) => place(lon, lat, R + height(lon, lat));
const spot = (name, label, lon, lat, about) => m.point(name, label, at(lon, lat), about, { from: place(lon, lat, 1).map((x) => Number(x.toFixed(3))) });
spot("mare_imbrium", "Mare Imbrium", -15.6, 32.8, "A plain of dark lava, over 1,100 km across, that filled a giant impact basin. Early astronomers took such plains for seas: mare is Latin for sea.");
spot("mare_serenitatis", "Mare Serenitatis", 17.5, 28, "The Sea of Serenity, one of the dark lava plains you can see without a telescope.");
spot("mare_tranquillitatis", "Mare Tranquillitatis", 31.4, 8.5, "The Sea of Tranquillity. The first people on the Moon landed at its edge.");
spot("mare_crisium", "Mare Crisium", 59.1, 17, "A round, dark plain near the Moon's eastern edge, easy to find by eye.");
spot("oceanus_procellarum", "Oceanus Procellarum", -57.4, 18.4, "The Ocean of Storms, the largest of the dark lava plains.");
spot("apollo_11", "Apollo 11 landing site", 23.433, 0.688, "Neil Armstrong and Buzz Aldrin landed here in July 1969.");
spot("tycho", "Tycho", -11.36, -43.31, "A young crater, 85 km wide. The bright streaks around it are rock thrown out by the impact.");
spot("copernicus", "Copernicus", -20.08, 9.62, "A crater about 93 km wide, with stepped walls and peaks in the middle.");
spot("kepler", "Kepler", -38, 8.1, "A small, bright crater with rays of its own.");
spot("montes_apenninus", "Montes Apenninus", -3, 20, "A mountain range at the edge of Mare Imbrium, pushed up by the impact that made its basin.");
spot("mare_orientale", "Mare Orientale", -92.8, -19.4, "An impact basin like a target, with rings of mountains. It sits right at the edge of the side we see.");
spot("south_pole_aitken", "South Pole–Aitken basin", -169, -53, "On the far side: about 2,500 km across and one of the largest impact basins known in the Solar System.");
await m.save({ folder: process.env.LAB_OUT, level: "medium" });

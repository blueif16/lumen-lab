// The pictures of /dev/images/look, as he would write them, with their spots' places measured by hand on the pictures
// themselves. The tests use them too, and tests/images/try-places.ts holds the look at a picture (lib/images/places.ts) to them.
import type { WidgetSpec } from "@/lib/board/types";

const ALDRIN = "https://thumb.wikimedia.org/wikipedia/commons/thumb/9/98/Aldrin_Apollo_11_original.jpg/1920px-Aldrin_Apollo_11_original.jpg";
const ICARUS = "https://upload.wikimedia.org/wikipedia/commons/c/c2/Pieter_Bruegel_de_Oude_-_De_val_van_Icarus.jpg";
const aral = (year: string) => `https://assets.science.nasa.gov/dynamicimage/assets/science/esd/eo/woc/images/aral/aralsea_tmo_${year}.jpg`;
const picture = (title: string, data: Record<string, unknown>): WidgetSpec => ({ kind: "image", title, data });

const moon = {
  visor: { x: 0.452, y: 0.036, w: 0.124, h: 0.116 }, pack: { x: 0.484, y: 0.166, w: 0.094, h: 0.066 },
  prints: { x: 0.165, y: 0.86, w: 0.165, h: 0.115 }, foot: { x: 0.93, y: 0.675, w: 0.07, h: 0.17 }, cross: { x: 0.672, y: 0.105, w: 0.04, h: 0.04 },
};
const fall = {
  icarus: { x: 0.8, y: 0.71, w: 0.08, h: 0.075 }, plough: { x: 0.365, y: 0.5, w: 0.14, h: 0.38 }, shepherd: { x: 0.493, y: 0.498, w: 0.046, h: 0.157 },
  angler: { x: 0.845, y: 0.868, w: 0.055, h: 0.1 }, ship: { x: 0.682, y: 0.278, w: 0.228, h: 0.38 },
};

// COPY: what these pictures say.
export const PICTURES: Record<string, WidgetSpec> = {
  spots: picture("A man on the Moon", {
    source: "web", url: ALDRIN, link: "https://commons.wikimedia.org/wiki/File:Aldrin_Apollo_11_original.jpg",
    alt: "An astronaut in a white suit stands on the grey surface of the Moon.",
    caption: "Buzz Aldrin on the Moon in July 1969. Neil Armstrong took the photo.",
    seen: { of: ALDRIN },
    spots: [
      { name: "The visor", says: "It works like a curved mirror. In it you can see Neil Armstrong taking this photo, with the lander beside him.", look: "the gold visor of the helmet", at: moon.visor },
      { name: "Chest pack", says: "With the switches on this box he worked his radio, and the fan and the pump that kept him cool.", look: "the white box with switches on his chest", at: moon.pack },
      { name: "Footprints", says: "The Moon has no wind and no rain, so these can stay for millions of years.", look: "ribbed boot prints in the dust at the bottom", at: moon.prints },
      { name: "The lander's foot", says: "The gold film around the lander's legs kept off the heat of the Sun.", look: "crumpled gold foil at the right edge", at: moon.foot },
      { name: "Small crosses", says: "They aren't on the Moon. A glass plate in the camera put them on every photo, so that distances can be measured in it.", look: "a thin black cross on the ground, right of the helmet", at: moon.cross },
    ],
  }),
  find: picture("The fall of Icarus", {
    source: "web", url: ICARUS, link: "https://commons.wikimedia.org/wiki/File:Pieter_Bruegel_de_Oude_-_De_val_van_Icarus.jpg",
    alt: "A painting of a coast: a man ploughs a field above a green sea with ships.",
    caption: "Landscape with the Fall of Icarus, about 1560, long thought to be by Pieter Bruegel.",
    find: "Icarus flew too close to the sun and fell. Where is he, and who goes on as if nothing had happened?",
    seen: { of: ICARUS },
    spots: [
      { name: "Icarus", says: "Only his legs are still above the water. Without the title you would hardly see him.", look: "two bare legs just above the water", at: fall.icarus },
      { name: "The ploughman", says: "He is the biggest figure in the painting, and he looks only at his furrow.", look: "a man in a red shirt behind a plough", at: fall.plough },
      { name: "The shepherd", says: "He leans on his stick and looks up, but away from the place where Icarus fell.", look: "a man with a stick among his sheep", at: fall.shepherd },
      { name: "The angler", says: "He sits closest to Icarus and has eyes only for his line.", look: "a man sitting on the shore with his back to us", at: fall.angler },
      { name: "The ship", says: "The splash is right beside it, and it sails on.", look: "a big ship with full sails", at: fall.ship },
    ],
  }),
  years: picture("The Aral Sea in 2000 and in 2018", {
    source: "web", url: aral("2000238"), link: "https://earthobservatory.nasa.gov/world-of-change/AralSea",
    alt: "The Aral Sea from space, in 2000 and in 2018: most of the water is gone.",
    caption: "The rivers that fed this sea were led off to water fields. The thin yellow line is its shore in 1960.",
    compare: { names: ["2000", "2018"], url: aral("2018233") },
  }),
  plain: picture("Hubble above the Earth", {
    source: "web", url: "https://upload.wikimedia.org/wikipedia/commons/3/3f/HST-SM4.jpeg",
    alt: "The Hubble Space Telescope above the Earth, seen from the Space Shuttle in 2009.",
    caption: "Hubble orbits about 540 km up, above the air that blurs telescopes on the ground.",
  }),
  // What he writes while nobody can look at the picture: the spots are there, and nothing pretends to know where.
  unplaced: picture("A man on the Moon, not looked at yet", {
    source: "web", url: ALDRIN, alt: "An astronaut on the Moon.", caption: "Buzz Aldrin on the Moon in July 1969.",
    find: "What tells you there is no air here?",
    spots: [
      { name: "The black sky", says: "On Earth the air scatters sunlight and makes the sky blue. Here nothing does, so it is black in the middle of the day." },
      { name: "Sharp shadows", says: "No air or cloud softens the light, so the shadows are hard and very dark." },
    ],
  }),
  german: picture("Die Ausrüstung eines Astronauten bei der Außenbordtätigkeit im Einzelnen", {
    source: "web", url: ALDRIN, alt: "Ein Astronaut auf dem Mond.",
    caption: "Buzz Aldrin während der Außenbordtätigkeit im Juli 1969, aufgenommen von Neil Armstrong mit einer Mittelformatkamera auf der Mondoberfläche.",
    seen: { of: ALDRIN },
    spots: [
      { name: "Sonnenschutzvisier mit Goldbeschichtung", says: "Die hauchdünne Goldbeschichtung wirft die Wärmestrahlung der Sonne zurück. Im Spiegelbild erkennt man Neil Armstrong, die Mondlandefähre und die aufgestellte Sonnenwindfolie.", at: moon.visor },
      { name: "Fernbedienungseinheit", says: "Über die Schalter wurden Sprechfunkverbindung, Sauerstoffversorgung und Kühlwasserpumpe gesteuert.", at: moon.pack },
      { name: "Schuhsohlenabdrücke im Mondstaub", says: "Ohne Wind und Niederschlag bleiben sie jahrmillionenlang erhalten.", at: moon.prints },
      { name: "Wärmeschutzfolie", says: "Mehrlagenisolierung an den Landebeinen.", at: moon.foot },
    ],
  }),
  chinese: picture("伊卡洛斯的坠落", {
    source: "web", url: ICARUS, alt: "一幅海边风景画，前景是一个犁地的农夫。", find: "伊卡洛斯飞得离太阳太近，掉进了海里。他在哪里？谁都没有注意到他？",
    seen: { of: ICARUS },
    spots: [
      { name: "伊卡洛斯", says: "水面上只剩下他的两条腿。要是不看标题，你几乎不会发现他。", look: "露出水面的两条腿", at: fall.icarus },
      { name: "犁地的农夫", says: "他是画里最大的人物，眼睛只看着脚下的犁沟。", look: "穿红衣服、扶着犁的人", at: fall.plough },
      { name: "钓鱼的人", says: "他离伊卡洛斯最近，却只盯着自己的鱼线。", look: "背对我们坐在岸边的人", at: fall.angler },
    ],
  }),
};

/** Healthy and ill: one generated picture in two halves. Made once with our image service (Dec 24, gpt-image-2.6, 29 s, the first try). */
export const HALVES: WidgetSpec = picture("An airway in asthma", {
  source: "generated", aspect: "16:9",
  alt: "An airway of the lung cut across: wide open when healthy, almost closed in an asthma attack.",
  caption: "In an attack the muscle tightens, the lining swells and mucus fills the gap that is left, so little air gets through.",
  compare: { names: ["Healthy", "In an attack"] },
  prompt: "A clean medical textbook illustration in two halves of equal width that meet in the exact middle of the picture, with no gap, line or border between them. Both halves show the same thing from the same viewpoint, at the same size and in the same place within their half: one small airway of the lung cut straight across, a round tube seen end on, filling most of the half, on a plain very pale blue background. From the outside in, the tube has a thin outer layer, a ring of pink-red muscle, a soft pink lining with small folds, and the open space in the middle where the air passes, shown white. Left half, a healthy airway: the ring of muscle is thin and relaxed, the lining is thin, and the open space is wide and round, more than half as wide as the tube. Right half, the same airway in an asthma attack: the ring of muscle is thick and tight, the lining is swollen and a deeper red, and the open space is a small uneven star, about a fifth as wide as the tube, partly filled with yellowish mucus. The outer edge of the tube is the same circle in both halves. Flat colours with soft shading and thin dark outlines. No words, letters or numbers.",
});

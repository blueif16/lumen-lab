// The pictures of /dev/images/look, as he would write them, with their spots' places measured by hand on the pictures
// themselves. The tests use them too, and tests/images/try-places.ts holds the look at a picture (lib/images/places.ts) to them.
// The first four stand in /dev/widgets as well, as the fixtures they are.
import type { WidgetSpec } from "@/lib/board/types";
import type { Box } from "@/lib/images/schema";
import find from "@/tests/widgets/fixtures/image-find.json";
import plain from "@/tests/widgets/fixtures/image-plain.json";
import spots from "@/tests/widgets/fixtures/image-spots.json";
import years from "@/tests/widgets/fixtures/image-years.json";

const ALDRIN = "https://thumb.wikimedia.org/wikipedia/commons/thumb/9/98/Aldrin_Apollo_11_original.jpg/1920px-Aldrin_Apollo_11_original.jpg";
const ICARUS = "https://upload.wikimedia.org/wikipedia/commons/c/c2/Pieter_Bruegel_de_Oude_-_De_val_van_Icarus.jpg";
const picture = (title: string, data: Record<string, unknown>): WidgetSpec => ({ kind: "image", title, data });

const moon = {
  visor: { x: 0.452, y: 0.036, w: 0.124, h: 0.116 }, pack: { x: 0.484, y: 0.166, w: 0.094, h: 0.066 },
  prints: { x: 0.165, y: 0.86, w: 0.165, h: 0.115 }, foot: { x: 0.93, y: 0.675, w: 0.07, h: 0.17 },
};
const fall = {
  icarus: { x: 0.8, y: 0.71, w: 0.08, h: 0.075 }, plough: { x: 0.365, y: 0.5, w: 0.14, h: 0.38 },
  angler: { x: 0.845, y: 0.868, w: 0.055, h: 0.1 },
};

// COPY: what these pictures say.
export const PICTURES: Record<string, WidgetSpec> = {
  spots: spots as WidgetSpec,
  find: find as WidgetSpec,
  years: years as WidgetSpec,
  plain: plain as WidgetSpec,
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

const full = {
  icarus: fall.icarus, plough: fall.plough, angler: fall.angler, shepherd: { x: 0.493, y: 0.498, w: 0.046, h: 0.157 }, ship: { x: 0.682, y: 0.278, w: 0.228, h: 0.38 },
  city: { x: 0.28, y: 0.205, w: 0.21, h: 0.1 }, horse: { x: 0.077, y: 0.59, w: 0.14, h: 0.24 }, sun: { x: 0.645, y: 0.222, w: 0.03, h: 0.03 },
};
/** As much as the schema lets him write, in words as long as they get: every state has to hold it. */
const MOST: [string, string, string, Box][] = [
  ["Ikarus", "Nur seine Beine ragen noch aus dem Wasser. Ohne den Titel des Gemäldes würde man ihn zwischen Segelschiff, Schafherde und Angler kaum bemerken, und genau darauf kam es dem Maler offenbar an.", "zwei nackte Beine, die knapp über der Wasseroberfläche zwischen dem großen Segelschiff und dem Ufer zu sehen sind", full.icarus],
  ["Der Pflüger mit dem Holzräderpflug", "Er ist die größte Figur des Gemäldes und achtet ausschließlich auf seine Ackerfurche. Ein Sprichwort jener Zeit lautete, dass kein Pflug stehen bleibt, nur weil irgendwo ein Mensch stirbt.", "ein Mann mit leuchtend rotem Hemd, der hinter einem Pferd einen Pflug mit Holzrädern durch die Ackerfurche schiebt", full.plough],
  ["Der himmelwärts blickende Schafhirte", "Er stützt sich auf seinen Hirtenstab und schaut nach oben, allerdings in die falsche Richtung.", "ein Mann mit Hirtenstab zwischen seinen Schafen", full.shepherd],
  ["Der Angler am Küstenstreifen", "Er sitzt Ikarus am nächsten und hat nur Augen für seine Angelschnur.", "jemand, der mit dem Rücken zu uns am Ufer sitzt", full.angler],
  ["Das Dreimasthandelsschiff mit Vollzeug", "Der Aufprall geschah unmittelbar daneben, und trotzdem segelt es weiter.", "ein großes Schiff mit geblähten Segeln", full.ship],
  ["Mittelmeerhafenstadtbefestigungsanlage", "Die Hafenstadt liegt weit entfernt im Dunst.", "helle Häuser und Mauern am Wasser", full.city],
  ["Das Arbeitspferd", "Es zieht den Pflug.", "ein Pferd vor dem Pflug", full.horse],
  ["Die Sonne", "Sie steht schon am Horizont, obwohl sie doch das Wachs geschmolzen haben soll.", "eine gelbe Scheibe über dem Wasser", full.sun],
];
Object.assign(PICTURES, {
  most: picture("Landschaft mit dem Sturz des Ikarus und allen, die nichts bemerkt haben", {
    source: "web", url: ICARUS, alt: "Eine Küstenlandschaft mit einem pflügenden Bauern.", seen: { of: ICARUS },
    find: "Ikarus ist der Sonne zu nahe gekommen und abgestürzt. Wo ist er, und wer macht einfach weiter, als wäre nichts gewesen?",
    caption: "Landschaft mit dem Sturz des Ikarus, um 1560, lange Zeit Pieter Bruegel dem Älteren zugeschrieben. Das Unglück ist am Rand versteckt, der Alltag steht vorn.",
    spots: MOST.map(([name, says, look, at]) => ({ name, says, look, at })),
  }),
  mostspots: picture("Landschaft mit dem Sturz des Ikarus, Stelle für Stelle", {
    source: "web", url: ICARUS, alt: "Eine Küstenlandschaft mit einem pflügenden Bauern.", seen: { of: ICARUS },
    caption: "Landschaft mit dem Sturz des Ikarus, um 1560, lange Zeit Pieter Bruegel dem Älteren zugeschrieben. Das Unglück ist am Rand versteckt, der Alltag steht vorn.",
    spots: MOST.map(([name, says, look, at]) => ({ name, says, look, at })),
  }),
  one: picture("What is this?", {
    source: "web", url: ALDRIN, alt: "An astronaut on the Moon.", seen: { of: ALDRIN }, find: "Who took this photo?",
    spots: [{ name: "Neil Armstrong", says: "He stands in front of Aldrin and is mirrored in the visor.", look: "the small white figure in the middle of the visor", at: { x: 0.5, y: 0.07, w: 0.022, h: 0.03 } }],
  }),
  // The same thing in several places: every one of them is right.
  prints: picture("Where somebody walked", {
    source: "web", url: ALDRIN, alt: "An astronaut on the Moon.", seen: { of: ALDRIN }, find: "Where can you see that people have walked here?",
    caption: "There is no wind and no rain on the Moon to wipe the prints away.",
    spots: [
      { name: "Footprints", says: "The soles of the boots had ribs, so that they wouldn't slip.", look: "ribbed prints in the dust", at: moon.prints,
        also: [{ x: 0.215, y: 0.62, w: 0.07, h: 0.055 }, { x: 0.08, y: 0.55, w: 0.055, h: 0.045 }, { x: 0.05, y: 0.745, w: 0.095, h: 0.05 }, { x: 0, y: 0.955, w: 0.1, h: 0.045 }] },
      { name: "The boots", says: "There is dust on them up to the ankle.", look: "what he stands on", at: { x: 0.45, y: 0.51, w: 0.23, h: 0.07 } },
    ],
  }),
  // Two pictures that don't have the same shape can't lie on each other.
  apart: picture("On the Moon and above the Earth", {
    source: "web", url: ALDRIN, alt: "An astronaut on the Moon, and the Hubble Space Telescope.", caption: "Neil Armstrong took the first in 1969, a Space Shuttle crew the second in 2009.",
    compare: { names: ["Mondoberfläche im Juli 1969", "Hubble-Weltraumteleskop 2009"], url: "https://upload.wikimedia.org/wikipedia/commons/3/3f/HST-SM4.jpeg" },
  }),
});

/** Healthy and ill: one generated picture in two halves. Made once with our image service (Dec 24, gpt-image-2.6, 29 s, the first try). */
export const HALVES: WidgetSpec = picture("An airway in asthma", {
  source: "generated", aspect: "16:9",
  alt: "An airway of the lung cut across: wide open when healthy, almost closed in an asthma attack.",
  caption: "In an attack the muscle tightens, the lining swells and mucus fills the gap that is left, so little air gets through.",
  compare: { names: ["Healthy", "In an attack"] },
  prompt: "A clean medical textbook illustration in two halves of equal width that meet in the exact middle of the picture, with no gap, line or border between them. Both halves show the same thing from the same viewpoint, at the same size and in the same place within their half: one small airway of the lung cut straight across, a round tube seen end on, filling most of the half, on a plain very pale blue background. From the outside in, the tube has a thin outer layer, a ring of pink-red muscle, a soft pink lining with small folds, and the open space in the middle where the air passes, shown white. Left half, a healthy airway: the ring of muscle is thin and relaxed, the lining is thin, and the open space is wide and round, more than half as wide as the tube. Right half, the same airway in an asthma attack: the ring of muscle is thick and tight, the lining is swollen and a deeper red, and the open space is a small uneven star, about a fifth as wide as the tube, partly filled with yellowish mucus. The outer edge of the tube is the same circle in both halves. Flat colours with soft shading and thin dark outlines. No words, letters or numbers.",
});

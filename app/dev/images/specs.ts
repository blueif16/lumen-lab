// The pictures the dev page and the real run (tests/images/real-run.ts) make, in one dev study session. Asking again for the
// same picture in the same session is free (lib/images/resolve.ts), so the page shows what the run made without paying again.
import type { WidgetSpec } from "@/lib/board/types";
import { db, sessions } from "@/lib/db";

export const DEV_SESSION = "s_dev_images";
export const DEV_BOARD = "b_dev_images";

/** The dev session the pictures belong to: the install's own (no owner), so the dev page can show them to anyone. */
export function ensureDevSession(id = DEV_SESSION) {
  db.insert(sessions).values({ id, courseId: "dev-images", packVersion: 0, createdAt: Date.now(), ownerId: null })
    .onConflictDoNothing().run();
}

const image = (title: string, data: Record<string, unknown>): WidgetSpec => ({ kind: "image", title, data });

export const GENERATED: WidgetSpec[] = [
  image("Prop roots of a red mangrove", {
    source: "generated", aspect: "16:9",
    alt: "Red mangrove trees standing in clear shallow water, their arching roots reaching down into the mud.",
    caption: "The arching prop roots hold the tree up in soft mud and let it breathe at low tide.",
    prompt: "A real photograph of red mangrove trees at the edge of a tidal lagoon in the Florida Keys at low tide, taken from knee height in the shallow water about 3 m from the nearest tree, 28 mm lens, sharp from front to back. The nearest tree stands on many arching prop roots that come down from its trunk and branches into the water and the grey mud; barnacles and small oysters cover the lower parts of the roots, and a few thin young roots hang from the branches towards the water. Behind it, more mangroves make a dense green wall. Light: a high sun in a clear sky from the left, sharp root shadows on the mud, the water clear enough near the camera to see the bottom. Neutral white balance, true greens and browns, highlights with detail. No people.",
  }),
  image("Inside the Earth", {
    source: "generated", aspect: "1:1",
    alt: "The Earth with a quarter cut away, showing the crust, the mantle, the outer core and the inner core, each labelled.",
    prompt: "A clean textbook illustration of the Earth with one quarter cut away, so the layers inside show as a wedge, on a plain white background. From the outside in: the thin rocky crust, with blue oceans and green and brown continents on the surface; the thick mantle in orange-red, about the outer half of the radius; the liquid outer core in yellow-orange, about a third of the radius; the solid inner core, a pale yellow-white ball at the centre, about a fifth of the radius. Four labels in a plain dark sans-serif typeface, each joined to its layer by a thin straight leader line: \"Crust\", \"Mantle\", \"Outer core\", \"Inner core\". Flat colours with soft shading and thin dark outlines. No other text.",
  }),
  image("A street in Pompeii, 79 AD", {
    source: "generated", aspect: "3:4",
    alt: "A paved Roman street in Pompeii with stepping stones, a food counter with clay jars on the left, red painted walls on the right and Vesuvius at the end.",
    caption: "Stepping stones let people cross without stepping in the street, which carried rain and waste.",
    prompt: "A real photograph of the Via di Mercurio in Pompeii on an ordinary spring morning in 79 AD, taken from the raised pavement at eye height, 35 mm lens, looking north up the street. The street is paved with large worn polygonal blocks of grey basalt with deep cart ruts; high kerbed pavements run along both sides, and three tall stepping stones cross the street in the middle distance. On the left, an open-fronted food counter with large clay jars set into a counter faced with pieces of coloured marble; on the right, plastered house fronts painted deep red below and cream above, with election notices painted on the plaster in red Latin capital letters. A few people in plain wool tunics far up the street, small and a little soft. At the end of the street rises Vesuvius as it was before the eruption: one high green wooded peak under a clear sky. Light: low morning sun from the right, the left side of the street in shade. Neutral white balance, true colours.",
  }),
];

export const WEB: WidgetSpec[] = [
  image("Marie Curie", { source: "web", query: "Marie Curie portrait", alt: "A photograph of Marie Curie." }),
  image("The Hubble Space Telescope", {
    source: "web", query: "Hubble Space Telescope in orbit", alt: "The Hubble Space Telescope above the Earth.",
    caption: "Hubble orbits about 540 km up, above the air that blurs telescopes on the ground.",
  }),
  image("A mitochondrion", { source: "web", query: "mitochondrion electron micrograph", alt: "An electron micrograph of a mitochondrion, with its folded inner membrane." }),
];

/** What the dev page shows: two of each. */
export const SHOWN = [GENERATED[0], GENERATED[1], WEB[0], WEB[1]];

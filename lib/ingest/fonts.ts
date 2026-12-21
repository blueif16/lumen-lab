// Fonts for the characters and families a slide's own fonts don't cover, in the serverless Chromium (lib/ingest/browser.ts).
// That build brings Open Sans and nothing else: arrows, maths signs, Chinese, Korean and emoji came out as empty boxes, and
// Arial or Times as Open Sans. These are what this machine and our tests fall back to, so a slide measures and looks the
// same in a Vercel function as it does here. From npm, so the function carries them: next.config.ts adds these files to
// the routes that draw. No imports, so next.config.ts can read it.

/** Folders under node_modules, and the files in them a function carries. */
export const FALLBACK_FONTS: { dir: string; files: string[] }[] = [
  // DejaVu: arrows, maths, Greek, Cyrillic; and what Linux draws system-ui and monospace in
  { dir: "dejavu-fonts-ttf/ttf", files: ["DejaVuSans.ttf", "DejaVuSans-Bold.ttf", "DejaVuSerif.ttf", "DejaVuSerif-Bold.ttf", "DejaVuSansMono.ttf", "DejaVuSansMono-Bold.ttf"] },
  // The sizes of Arial and Helvetica, Times New Roman, and Courier New, as Liberation gives them on Linux
  ...["arimo", "tinos", "cousine"].map((f) => ({ dir: `@expo-google-fonts/${f}`, files: ["400Regular", "400Regular_Italic", "700Bold", "700Bold_Italic"].map((w) => `${w}/*.ttf`) })),
  { dir: "@expo-google-fonts/noto-sans-sc", files: ["400Regular/*.ttf"] }, // Chinese, and Japanese kana
  { dir: "@expo-google-fonts/noto-sans-kr", files: ["400Regular/*.ttf"] }, // Korean
  { dir: "@expo-google-fonts/noto-color-emoji", files: ["400Regular/*.ttf"] },
];

/** Families the slides name, and the font of the same width that stands in for each. */
export const METRIC_TWINS: [string, string[]][] = [["Arimo", ["Arial", "Helvetica"]], ["Tinos", ["Times New Roman", "Times"]], ["Cousine", ["Courier New", "Courier"]]];

/** The folders that hold them, under node_modules. */
export const fallbackFontDirs = () => [...new Set(FALLBACK_FONTS.flatMap(({ dir, files }) => files.map((f) => `${dir}/${f}`.replace(/\/[^/]*$/, ""))))];

/** For next.config.ts: globs from the project root. */
export const fallbackFontFiles = () => FALLBACK_FONTS.flatMap(({ dir, files }) => files.map((f) => `./node_modules/${dir}/${f}`));

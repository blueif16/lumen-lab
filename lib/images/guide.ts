// How he writes a picture, for his board instructions (the cached part, next to WIDGET_KIT_MD's entries). He writes an image
// widget himself; the server makes or finds it (lib/images/resolve.ts). The prompt-writing part comes from the image-prompting
// skill (~/.claude/skills/image-prompting and de-ai-look's prompting.md) and from what our real run showed (Dec 20).
import { IMAGE_LIMITS } from "./schema";

export const IMAGE_GUIDE_MD = `### image: a picture
\`{"kind": "image", "title": …, "data": {…}}\`, written as a widget item. The server makes or finds the picture while you go on talking, and its place shows "building" until it is there: a generated one takes about 15-20 s, a web one a second or two.

Use one when seeing it teaches more than words would: what something really looks like, a place, a scene, a person.
- **A real, particular thing** (a person who lived, a place, an artwork, a specimen, a machine): from the web, so they see the real one. \`{"source": "web", "query": …, "alt": …, "caption"?: …}\`
- **Anything that should look rich or real and that no photo shows** (a scene from the past, a cutaway, a process, an idea made visible): generated. \`{"source": "generated", "prompt": …, "alt": …, "caption"?: …, "aspect": "16:9" | "3:2" | "1:1" | "3:4"}\`. At most ${IMAGE_LIMITS.generatedPerBoard} on a board and ${IMAGE_LIMITS.generatedPerSession} in a study session; the same prompt again in the session is the same picture, at no cost.
- \`alt\`: what the picture shows, one sentence. \`caption\`: optional, one line under it (up to 160 characters).
- Its place: 16:9 at w 6 is h 11, at w 8 h 14; 3:2 at w 6 is h 12; 1:1 at w 4 is h 12; 3:4 at w 4 is h 16. A web picture's shape isn't known: w 4, h 14 fits most.

**Writing the prompt.** The model draws everything you name, so write it like a spec of this one picture.
- Say what kind of picture it is, then what is in it and where. Name only what belongs in it, and say it positively: naming a thing to leave out tends to bring it in.
- Give the facts you are teaching exactly: how many, which parts, in what order, how big against each other. Gaps get filled with clichés.
- Words in the picture: give the exact text in quotes and where it goes ("four labels, each with a leader line: "Crust", "Mantle", "Outer core", "Inner core""). Text you only describe comes out in the wrong words.
- A photograph: say "a real photograph" once; an ordinary, specific place; the camera's position, height and lens in mm; the light by its source and direction ("low morning sun from the right"); "neutral white balance, true colours". Leave out cinematic, epic, dramatic, 8k, masterpiece, hyperrealistic, golden hour, bokeh: they make it look fake.
- An illustration: name the style plainly ("a clean textbook cutaway illustration, flat colours, thin dark outlines, plain white background").
- 60 to 200 words.

**Writing the search.** It searches Wikimedia Commons, and only openly licensed pictures are used, always shown with their author and licence. Write 2 to 4 words the way Commons names its files: the thing's usual English name, and one word for the kind if it matters ("Marie Curie portrait", "mitochondria TEM", "Hubble Space Telescope"). Longer descriptions match figures from papers instead. No links. If nothing fits, the widget fails and you hear why: try other words, or generate it.`;

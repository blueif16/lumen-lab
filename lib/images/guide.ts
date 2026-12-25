// How he writes a picture, for his board instructions (the cached part, next to WIDGET_KIT_MD's entries). He writes an image
// widget himself; the server makes it or searches for it (lib/images/resolve.ts). The prompt-writing part comes from the image-prompting
// skill (~/.claude/skills/image-prompting and de-ai-look's prompting.md) and from what our real run showed (Dec 20).
// Comparing two states, and spots, are since Dec 24 (docs/design/picture.md). He hears of spots only while something can look at
// the finished picture and say where they are.
import { offersOf } from "../widgets/offers";
import { IMAGE_LIMITS, LIMITS, PLACES_ON } from "./schema";

/** Whether the server lets him `set` a divider. Until lib/widgets/offers.ts knows pictures it refuses that, so he isn't told of it. */
export const CAN_SET = "divider" in offersOf({ kind: "image", title: "", data: { source: "web", url: "https://a.example/1.jpg", alt: "Two states.", compare: { names: ["A", "B"], url: "https://a.example/2.jpg" } } }).settable;

export const COMPARE_MD = `**Two states of one thing** (before and after, healthy and ill, then and now): both lie on each other and they drag a divider across. Add \`"compare": {"names": ["Healthy", "Ill"]}\`, the names up to 30 characters.
- Generated: one picture, "aspect" "16:9", that holds both. Begin the prompt with "Two halves of equal width that meet in the exact middle, with no gap, line or border between them. Both show the same thing from the same viewpoint, at the same size and in the same place within their half: …", then what each half shows ("Left half: …", "Right half: …"), and what is exactly the same in both.
- From the web: only when you have the addresses of two pictures taken from the same place with the same frame: \`"url"\` and \`"compare": {"names": ["2000", "2018"], "url": …}\`.${CAN_SET ? "\n- `set` its `divider` while you talk: 100 shows only the first, 0 only the second, 50 half of each." : ""}`;

export const SPOTS_MD = `**A picture to look into.** Add up to ${LIMITS.spots.max} \`"spots"\`, in the order you'd go through them: \`{"name": "Stepping stones", "says": "They let people cross without stepping in the dirt.", "look": "three high flat stones across the street"}\`. \`name\` is a word or two, \`says\` one sentence, and \`look\` what it looks like in the picture. Never say where it is: the finished picture is looked at, each spot is marked where it really is, and one that isn't in the picture gets no mark. A generated picture's prompt must name every spot.
- \`set\` its \`spot\` to 1, 2, 3 … while you talk and the picture goes there; 0 is the whole picture. So put it up, then say a sentence, set the next spot, say the next sentence.
- \`"find": "What tells you how people crossed this street?"\` hides the spots until they have found them, with \`look\` as the hint. Ask before you explain. The \`caption\` stands at the end, as what to take away from it. \`call\` its \`show\` to show them one. You hear when they are done and what they missed, or when they are stuck.
- Its state \`unmarked\` names the spots that aren't marked in the picture: tell those in words, never "look here".`;

export const IMAGE_GUIDE_MD = `### image: a picture
\`{"kind": "image", "title": …, "data": {…}}\`, written as a widget item. The server makes or finds the picture while you go on talking, and its place shows "building" until it is there: a generated one takes about 15-20 s, a web search about a second, and an address none.

Use one only when seeing it explains the point better than words would.
- **A real thing that exists** (a device, a place, a person, an experiment, a photo or a figure from a paper): from the web, so they see the real one. When you have the picture's address (from your research), give it: \`{"source": "web", "url": …, "link"?: …, "alt": …, "caption"?: …}\`, with \`link\` the page it is on. Without one, give a search: \`{"source": "web", "query": …, "alt": …, "caption"?: …}\`. Use the picture that shows the point most plainly.
- **Anything that should look rich or real and that no photo shows** (a scene from the past, a cutaway, a process, an idea made visible): generated. \`{"source": "generated", "prompt": …, "alt": …, "caption"?: …, "aspect": "16:9" | "3:2" | "1:1" | "3:4"}\`. At most ${IMAGE_LIMITS.generatedPerBoard} on a board and ${IMAGE_LIMITS.generatedPerSession} in a study session; the same prompt again in the session is the same picture, at no cost.
- \`alt\`: what the picture shows, one sentence. \`caption\`: optional, one line under it (up to 160 characters).
- Its place: 16:9 at w 6 is h 11, at w 8 h 14; 3:2 at w 6 is h 12; 1:1 at w 4 is h 12; 3:4 at w 4 is h 16. A web picture's shape isn't known: w 4, h 14 fits most. They can zoom into every picture.${PLACES_ON ? " With spots, or two states: w 7 to 12, h 11 to 16." : " With two states: w 6 to 8, h 11 to 14."}

${COMPARE_MD}${PLACES_ON ? `\n\n${SPOTS_MD}` : ""}

**Writing the prompt.** The model draws everything you name, so write it like a spec of this one picture.
- Say what kind of picture it is, then what is in it and where. Name only what belongs in it, and say it positively: naming a thing to leave out tends to bring it in.
- Give the facts you are teaching exactly: how many, which parts, in what order, how big against each other. Gaps get filled with clichés.
- Words in the picture: give the exact text in quotes and where it goes ("four labels, each with a leader line: "Crust", "Mantle", "Outer core", "Inner core""). Text you only describe comes out in the wrong words.
- A photograph: say "a real photograph" once; an ordinary, specific place; the camera's position, height and lens in mm; the light by its source and direction ("low morning sun from the right"); "neutral white balance, true colours". Leave out cinematic, epic, dramatic, 8k, masterpiece, hyperrealistic, golden hour, bokeh: they make it look fake.
- An illustration: name the style plainly ("a clean textbook cutaway illustration, flat colours, thin dark outlines, plain white background").
- 60 to 200 words.

**Writing the search.** It searches the web and takes the first good picture on the pages it finds. Name the thing plainly, in 2 to 6 words, and the kind of picture if it matters ("Franka robot arm gripper", "heart valves diagram", "Pompeii street stepping stones"). A \`url\` is the picture's own address (what an <img> loads), not the page it is on. If it doesn't load or nothing fits, the widget fails and you hear why: try other words, another address, or generate it.`;

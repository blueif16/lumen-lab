// What the stand-in model (scripts/stand-in-model.ts) answers when a drawing is asked for that the page works out itself
// (lib/slide-kit/scenes.ts): "draw the pulley", "draw the moon", with any id of app/design/scenes/examples.ts. The slide goes
// the whole way of a real one: the act, the builder, the checks, the frame, and the steps the student goes through.
import { SCENES, slideOf } from "../../app/design/scenes/examples";

const asked = (text: string) => (/\bdraw/i.test(text) ? SCENES.find((s) => new RegExp(`\\b${s.id.replace(/-/g, "[- ]")}\\b`, "i").test(text)) : undefined);

/** The act of making the slide, for the "live" role. */
export const sceneAsked = (question: string) => {
  const s = asked(question);
  return s ? { type: "make", material: null, format: "drawing", title: s.title, brief: `Draw it as a scene: ${s.id}.` } : null;
};

/** The slide itself, for the "slide_builder" role, also when the title is one of theirs (scripts/scenes.ts). null: another drawing was asked for. */
export function sceneSlide(user: string): string | null {
  const id = /Draw it as a scene: ([\w-]+)\./.exec(user)?.[1];
  const s = SCENES.find((x) => x.id === id || user.includes(`"title": ${JSON.stringify(x.title)}`));
  return s ? slideOf(s).replace(/<\/section>\s*$/, `<!-- summary: ${s.scene.title}. -->\n</section>`) : null;
}

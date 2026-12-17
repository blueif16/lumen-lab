import { describe, expect, it } from "vitest";
import { commandIn } from "../../lib/client/spoken";

describe("plain commands", () => {
  it.each([
    ["Next.", "next"], ["OK, next please", "next"], ["go on", "next"], ["Next. Next.", "next"], ["stop stop stop", "stop"], ["Wait, go back.", "back"],
    ["Go back to the lesson.", "resume"], ["Open it!", "open"], ["Let’s go back to the lesson", "resume"],
    // As Flux wrote down recorded voices.
    ["siguiente", "next"], ["vuelve a la lección.", "resume"], ["Suivant.", "next"], ["Arrête.", "stop"], ["Weiter.", "next"], ["Zurück zur Lektion.", "resume"],
    ["Avanti.", "next"], ["Torna indietro.", "back"], ["volgende", "next"], ["Ga verder.", "next"], ["戻って", "back"], ["止まって", "stop"],
    ["Arrête, s'il te plaît.", "stop"], ["Вернись!", "back"], ["Вернёмся к уроку", "resume"], ["आगे बढ़ो।", "next"], ["Parar", "stop"],
  ])("%s", (said, command) => { expect(commandIn(said)).toBe(command); });

  it.each(["Go back to what you said about tokens", "What comes next?", "Next, what is a token?", "Stop using long words", "No.", "Okay", "", "?!"])("%s isn't one", (said) => {
    expect(commandIn(said)).toBe(null);
  });
});

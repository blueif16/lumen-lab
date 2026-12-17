import { describe, expect, it } from "vitest";
import { answerIn, commandIn } from "../../lib/client/spoken";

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

describe("an answer to pick", () => {
  const labels = ["The tap", "The tank", "The gutter, after rain"];
  it.each([
    ["the tank", 1], ["Okay, the gutter, after rain.", 2], ["The first one.", 0], ["The second one, I think.", 1], ["The last one", 2], ["Number 3", 2],
    ["La segunda.", 1], ["Die erste.", 0], ["Второй вариант.", 1], ["L'ultima.", 2], ["二番目", 1], ["De derde.", 2],
  ])("%s", (said, n) => { expect(answerIn(said, labels)).toBe(n); });

  it.each(["The fourth one", "The tap and the tank", "Why the tap?", ""])("%s isn't one", (said) => {
    expect(answerIn(said, labels)).toBe(-1);
  });
});

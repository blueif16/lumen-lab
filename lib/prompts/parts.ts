// Where the long system prompts can be cut, for a provider whose cache only knows whole pieces (lib/providers/claude.ts).
// The prompts themselves are put together in ./build.ts and ./board.ts.
import { LEARNING_HEADING } from "../learning";

export const COURSE_PACK = "\n\n# Course pack\n\n";
/** What the student has done in this session comes after this: it grows at its end. */
export const SESSION_PATH = "\n\n# Session path\n\n";
/** How a board works comes after this: the same for everybody, and longer than all the rest. */
export const BOARD_MANUAL = "\n\n# Board\n\n";
/** What has happened on a board comes after this: it grows with every turn. */
export const BOARD_LOG = "\n\n## On the board so far\n\n";
const LEARNING = `\n\n${LEARNING_HEADING}\n\n`;

export interface Parts {
  /** The rules he teaches by: the same for everybody. */
  rules: string;
  /** The course: the same for everybody who studies it. */
  course: string;
  /** On a board only. */
  manual: string;
  /** This student's own: how they like to learn, and the session's path. */
  own: string;
  /** This board's own. */
  log: string;
}

/** Every word of a session's prompt, by how long and for how many it stays the same. null: it isn't a session's. */
export function partsOf(system: string): Parts | null {
  // The last ones, because what comes before may be a document's own text; only the rules are all ours.
  const cut = (text: string, mark: string, at = text.lastIndexOf(mark)) => (at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at)]);
  const [upToLog, log] = cut(system, BOARD_LOG);
  const [session, manual] = cut(upToLog, BOARD_MANUAL);
  const [upToPath, path] = cut(session, SESSION_PATH);
  const [upToLearning, learning] = cut(upToPath, LEARNING);
  const [rules, course] = cut(upToLearning, COURSE_PACK, upToLearning.indexOf(COURSE_PACK));
  return path && course ? { rules, course, manual, own: learning + path, log } : null;
}

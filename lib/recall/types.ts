// What a person knows, as the pages and the server share it (docs/design/memory.md).

/** Where a question was asked: a step of a lesson, or a thing on a board. */
export interface AskedAt {
  sessionId?: string;
  nodeId?: string;
  lessonId?: string;
  stepId?: string;
  boardId?: string;
  thingId?: string;
}

/** One time a question was put to someone, from their first answer until they left it. */
export interface Asking {
  /** The first answer. */
  at: number;
  /** What they answered first, in its own words. null: they tapped something without words, or it isn't known. */
  picked: string | null;
  /** The first answer was right. */
  right: boolean;
  /** How many answers they have given this time. */
  tries: number;
  /** They got it in the end. */
  solved: boolean;
  /** They had help with it before their first answer. */
  helped: boolean;
  /** How sure they said they were. Missing: nobody asked. */
  sure?: boolean;
  /** Put to them when they came back, or because they asked for it: not in the lesson that had just taught it. */
  again?: boolean;
  from: AskedAt;
}

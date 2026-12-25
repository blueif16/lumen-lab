// What the student reads around "I think this is wrong" and when a slide was corrected. What he answers to a doubt is
// written by the model (lib/prompts/check.ts, reportUser).
// COPY: all of these.
export const checkWords = {
  /** The button in the corner of the lesson. */
  doubt: "I think this is wrong",
  heading: "What looks wrong to you?",
  /** Under the heading. */
  hint: "I'll go over this slide again, and over what I've said about it. If I made a mistake, I'll tell you.",
  placeholder: "You can also leave this empty.",
  send: "Check it again",
  cancel: "Never mind",
  close: "Close",
  checking: "I'm working it out again from the start.",
  /** Above his answer. */
  verdict: {
    wrong: "You're right, this was wrong.",
    holds: "I've checked it again, and it's right.",
    unsure: "I can't tell for sure.",
  },
  /** He made the slide himself, so he draws it again. */
  correcting: "I'm fixing the slide now. It takes a few seconds.",
  /** The teacher's own slide isn't ours to change. */
  teachers: "This slide comes from your course, so I can't change it. From now on I'll go by what I've just told you.",
  /** He couldn't check it: the model is away. */
  later: "I can't check this right now, because the service I think with isn't working. I've kept your note. Until it works again, compare this slide with your book or ask your teacher.",
  corrected: (label: string) => `I made a mistake on slide ${label}, and I've fixed it.`,
  /** Nothing right came of it, so the slide went. */
  taken: (label: string) => `Slide ${label} had a mistake that I couldn't fix, so I've taken it away.`,
  show: "Show me the slide",
  failed: "Your note didn't get through. Try it again.",
} as const;

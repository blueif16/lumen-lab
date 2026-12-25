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
  /** In the same place, once it's done. */
  fixed: "I've fixed the slide.",
  /** The teacher's own slide isn't ours to change. */
  teachers: "This slide comes from your course, so I can't change it. From now on I'll go by what I've just told you.",
  /** He couldn't check it, because the model is away. The second line stands under the first. */
  later: "I can't check this right now.",
  laterWhy: "The service I think with isn't working at the moment. I've kept your note, and until it's back you can compare this slide with your book or ask your teacher.",
  /** They've asked all they may for now, so he can't check it. What stands under it says when that goes on. */
  kept: "I've kept your note.",
  /** With the slide's title: nobody remembers which one was 4.a. */
  corrected: (title: string) => `I made a mistake on the slide “${title}”, and I've fixed it.`,
  /** Nothing right came of it, so the slide went. */
  taken: (title: string) => `The slide “${title}” had a mistake that I couldn't fix, so I've taken it away.`,
  show: "Show me the slide",
  failed: "Your note didn't get through. Try it again.",
} as const;

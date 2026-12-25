// COPY: the page that says what we keep, who else sees some of it, and how to delete it. Everything here is checked against the
// code (docs/design/safety.md, "What the page says and where it's true"): change them together.
import { copy } from "@/lib/copy";

const name = copy.app.name;

export const WORDS = {
  title: "What we keep",
  lede: `${name} writes down what you do here, because your instructor can only go on with you tomorrow if he knows where you stopped today. This page says what that is, who else gets to see some of it, and how you delete it.`,
  link: "What we keep",

  kept: {
    title: "What is written down",
    items: [
      ["Your courses.", "The slides you upload, what we read from them, and the courses we make for you."],
      ["What you give us to make a course from.", "From a document, a link or a text you paste, we keep the text and the pictures we find in it. Some pages of a PDF need another look, because they are scanned or have formulas or drawings on them. When a PDF has such pages, we keep the PDF itself with the course too, and it's deleted when you delete the course."],
      ["What happens in a lesson.", "The questions you ask and what he answers, how far you are, what you pick when he asks you something, and your boards with everything on them. When you mark a place on a slide, a picture of that slide with your mark is kept with your question."],
      ["What he remembers about you.", "What you wrote about how you'd like to be taught, the lines he added to it, and which questions he has asked you and how they went."],
      ["What you save.", "The things you saved from a board, and the files you added for 3D scenes."],
      ["Your account, if you made one.", "Your name, your email address and the colour you picked. We can check your password but not read it, because only a scrambled form of it is kept. If you signed in with Google, we also keep the number Google knows you by and the address of your picture there."],
      ["If you have no account,", "a cookie in this browser is the only thing that connects you with your courses. When the cookie is gone, nobody can tell any more which courses were yours, and that includes us. So delete what you don't want to leave behind while you still have it."],
    ],
    voice: "The sound of your voice isn't kept. It's turned into text while you talk, and the text is kept like a question you typed.",
    address: "We don't write down your internet address. For about two days we keep a scrambled form of it, so that one address can't use up what is there for everybody.",
  },

  others: {
    title: "Who else sees some of it",
    lede: "He needs the services of other companies to do his work. Those that help him teach get what their part needs, and we never send them your name or your email address. If you write your name in a question yourself, it's in that question. What each company does with what it gets, and for how long, is in its own privacy policy.",
    items: [
      { who: "Anthropic", link: "https://www.anthropic.com/legal/privacy", what: "makes and runs Claude, the language model he thinks with. It gets your questions, your slides, the picture of a slide you marked, the text of a document you made a course from, pictures of those pages of it that need another look, and what he remembers about you." },
      { who: "Deepgram", link: "https://deepgram.com/privacy", what: "turns what you say into text and what he says into sound. It gets the sound from your microphone, only while you have it switched on, and the sentences he says to you." },
      { who: "Exa", link: "https://exa.ai/privacy-policy", what: "searches the web when he looks something up for you. It gets the words he searches for." },
      { who: "Our picture service", link: null, what: "draws a picture when he wants one for your board. It gets his description of the picture." },
      { who: "Wikipedia", link: "https://foundation.wikimedia.org/wiki/Policy:Privacy_policy", what: "is where the facts come from when you ask for a course. It gets the names of the articles we look for." },
      { who: "Other websites", link: null, what: "show you a picture when he puts one from the web on your board. Your browser loads it from that website, which can see your internet address, as with any page you visit. When you give us a link to make a course from, our server opens it, so that website sees our address and not yours." },
      { who: "Supabase and Vercel", link: "https://supabase.com/privacy", second: "https://vercel.com/legal/privacy-policy", what: "run our database, our files and this website. Everything on this page is stored with them." },
      { who: "Google", link: "https://policies.google.com/privacy", what: "knows that you use us if you sign in with it." },
    ],
    own: "policy",
  },

  remove: {
    title: "Delete it",
    lede: "What you delete here is gone from our database and our files, and nobody can bring it back. If he was still writing something when you pressed the button, that goes about an hour later.",
    courses: "Your courses",
    own: "The course goes with its slides, its files and everything you did in it.",
    library: "This course is there for everybody, so it stays. What you did in it goes, and it leaves your courses.",
    saved: "What you saved",
    savedBody: "It goes from your saved things. If it's still on a board, it stays there.",
    memory: "What he remembers about you",
    memoryBody: (asked: number) => asked ? `He forgets what is written here, and the ${asked === 1 ? "question he has asked" : `${asked} questions he has asked`} you.` : "He forgets what is written here.",
    memoryNone: "Nothing yet.",
    recall: "Look through the questions one by one",
    list: "Our mailing list",
    listBody: "Type the address that should come off it.",
    listDone: "If that address was on the list, it isn't any more.",
    email: "Email address",
    takeOff: "Take it off",
    all: "Everything",
    allBody: (account: boolean) => `${account ? "Your account" : "All that belongs to this browser"} goes, with every course you made, everything you did in a lesson, what he remembers and what you saved. You start again as somebody new.`,
    none: "There is nothing of yours here yet.",
    press: "Delete",
    pressAll: "Delete everything",
    forget: "Make him forget",
    sure: "Yes, for good",
    keep: "Keep it",
    failed: "That didn't work, so nothing was deleted. Try again in a moment.",
    gone: "Everything is deleted.",
  },
};

// The courses offered to everyone, on /explore and as starter courses. Most are a topic and a plan without slides yet.
// To give one its slides: put the deck under samples/ and name it in `files`. Adding the course then reads those files
// exactly like an upload (lib/ingest/catalog.ts).

export const SUBJECTS = ["maths", "science", "computing", "languages", "history"] as const;
export type Subject = (typeof SUBJECTS)[number];

export interface CatalogEntry {
  slug: string;
  subject: Subject;
  title: string;
  /** What it covers, in one or two sentences. */
  about: string;
  /** Who it's written for. */
  audience: string;
  /** Its slides by title: the real ones when it has files, otherwise the plan. */
  topics: string[];
  /** Under samples/, in order. Missing until the course has its slides. */
  files?: string[];
}

export const CATALOG: CatalogEntry[] = [
  {
    slug: "fractions", subject: "maths", title: "Fractions you can see",
    about: "What a fraction is, how to tell which of two is bigger, and how to add them, with pizzas, chocolate bars and number lines.",
    audience: "Children from about 9 to 12, on their own or with a parent",
    topics: ["A fraction is a part of a whole", "The same amount, written two ways", "Which is bigger, 3/4 or 5/8?", "Adding fractions with different bottoms", "Fractions on a number line"],
  },
  {
    slug: "derivatives", subject: "maths", title: "Derivatives, one slope at a time",
    about: "How you find the slope of a curve at a single point, and what that slope tells you about the curve.",
    audience: "Secondary school and the first year of university",
    topics: ["The slope of a straight line", "Zooming in on a curve", "The derivative as a limit", "Rules that save you the limit", "Where a curve is at its highest"],
  },
  {
    slug: "chance", subject: "maths", title: "Chance with coins and dice",
    about: "What a probability is, why two dice make seven more often than twelve, and how to tell when two events depend on each other.",
    audience: "Anyone from about 12",
    topics: ["Counting what can happen", "Two dice, thirty-six outcomes", "And, or, and not", "When one result changes the next", "Expected value"],
  },
  {
    slug: "tides", subject: "science", title: "Why the sea rises twice a day",
    about: "How the moon and the sun pull on the oceans, why there are two high tides a day and not one, and why some tides are much bigger than others.",
    audience: "Anyone from about 10",
    topics: ["The moon pulls on the water", "Two bulges, not one", "High water twice a day", "Spring tides and neap tides", "Why some coasts barely have a tide"],
  },
  {
    slug: "cells", subject: "science", title: "Inside a cell",
    about: "The parts of an animal and a plant cell, what each part does, and how a cell makes a copy of itself.",
    audience: "Secondary school biology",
    topics: ["The smallest living thing", "The nucleus keeps the instructions", "Where the energy comes from", "Plant cells and their walls", "One cell becomes two"],
  },
  {
    slug: "heart", subject: "science", title: "The heart and circulation",
    about: "Why your heart is really two pumps side by side, the trip one drop of blood takes through your lungs and your body, and how William Harvey showed in 1628 that blood goes round.",
    audience: "Secondary school biology",
    topics: [
      "The heart and circulation", "Four chambers", "Two loops", "Valves and heart sounds", "Heart rate and exercise", "Cardiac output",
      "How we know blood goes round", "Sources and credits",
    ],
    files: ["heart-deck.html"],
  },
  {
    slug: "greenhouse", subject: "science", title: "How the greenhouse effect works",
    about: "Why some gases keep heat in, where the extra carbon dioxide comes from, and how we measure what it does.",
    audience: "Secondary school and adults",
    topics: ["Light in, heat out", "Gases that hold heat", "The carbon cycle", "Reading the Keeling curve", "What a degree of warming means"],
  },
  {
    slug: "vlas", subject: "computing", title: "VLAs in one sitting",
    about: "What a vision-language-action model is, how robot control turned into predicting the next token, and where the field stood in 2026, with π0.5 as the worked example.",
    audience: "Engineers and students who know roughly what a neural network is",
    topics: [
      "A VLA is a vision-language model that also writes motor commands", "Robot control became next-token prediction", "Three shifts in four years",
      "π0.5 thinks in words, then moves in flows", "π0.5 learns in tokens, then acts in flows", "In 2026 the question moved", "A VLA buys generalization",
    ],
    files: ["vla-deck.html"],
  },
  {
    slug: "full-duplex", subject: "computing", title: "Full duplex: AI that listens while it speaks",
    about: "Why a voice assistant stops talking when you only said “mm-hm”, how the newer models listen and speak at the same time, how OpenAI's Skydive uses a computer the same way, and what all of that costs per hour.",
    audience: "Anyone curious about voice AI. You don't need to have built a model",
    topics: [
      "Full duplex", "Duplex Went Mainstream in 2026, and Skydive Brought It to Computers", "The Map: Six Parts and How They Connect",
      "Turn-Based Voice Mistakes a Nod for an Interruption", "Five Properties Make Duplex Different", "Six Moments, Part One: One Side Is Talking",
      "Six Moments, Part Two: Both Sides Are Talking", "Glossary: The Words Used in This Deck", "Part 2: How It Works",
      "Each Generation of Voice AI Removed One Wait", "Inside, the Model Runs on a Fixed Clock", "Four Places to Put the Decision to Speak",
      "The Voice Keeps Going While the Work Runs on a Side Path", "Keeping Every Frame on Schedule Is the Hard Part", "Part 3: Landscape",
      "The Field Moved From Research Demo to Default Product in 30 Months", "What Each Model Can Do Today", "No Duplex Model Leads Every Test",
      "Duplex Models Still Answer When They Should Stay Quiet", "Part 4: Cost", "Duplex Agents Cost About Twice as Much, and Part of That Is Thinking",
      "Three Reasons a Duplex Hour Costs More", "Part 5: Skydive", "The Output Stream Gained an Action Channel",
      "Skydive Never Stops Looking at the Screen", "17× Faster to React, Over 5× Faster to Finish", "Skydive and GPT-Live Share a Design, Not a Model",
      "Each Click Must Name the Frame It Was Based On", "Safety Checks Had to Move Inside the Loop", "Part 6: Where to Use It",
      "Applications Where Timing Changes the Result", "Use Duplex Only Where People Interrupt", "Test duplex on the one task where you interrupt the most",
      "Sources",
    ],
    files: ["duplex-deck.html"],
  },
  {
    slug: "neural-networks", subject: "computing", title: "How a neural network learns",
    about: "What the weights of a network are, how training changes them, and why the first layers of a deep network learn so slowly.",
    audience: "Students who have met a derivative before",
    topics: ["What a network learns", "The loss and its gradient", "Why gradients vanish", "Three ways out", "Training a small network by hand"],
  },
  {
    slug: "recursion", subject: "computing", title: "Recursion, one call at a time",
    about: "How a function can call itself without running forever, traced call by call, with a stack you can watch grow and shrink.",
    audience: "Anyone who has written a few functions",
    topics: ["A function that calls itself", "The base case", "The call stack, drawn", "Recursion on lists and trees", "When a loop is better"],
  },
  {
    slug: "spanish-past", subject: "languages", title: "Spanish past tenses: preterite or imperfect?",
    about: "When Spanish uses each of its two past tenses, with short stories that need both.",
    audience: "Learners who know the present tense",
    topics: ["Two ways to talk about the past", "Finished actions", "Background and habits", "Both in one sentence", "Verbs that change their meaning"],
  },
  {
    slug: "characters", subject: "languages", title: "Reading Chinese characters by their parts",
    about: "How most characters are built from a part that hints at the meaning and a part that hints at the sound, so new ones stop looking random.",
    audience: "Beginners in Chinese, children and adults",
    topics: ["Strokes and their order", "Radicals hint at the meaning", "Sound parts hint at the reading", "Taking a character apart", "Guessing a new character"],
  },
  {
    slug: "printing-press", subject: "history", title: "The printing press and what it changed",
    about: "How Gutenberg's press worked, how fast printed books spread across Europe, and what changed once anyone could print a pamphlet.",
    audience: "Secondary school history and adults",
    topics: ["Books before printing", "Movable type", "The press spreads", "Pamphlets and the Reformation", "Printing and science"],
  },
  {
    slug: "roman-republic", subject: "history", title: "Why the Roman Republic fell",
    about: "How Rome was governed for five hundred years without a king, and the hundred years in which that stopped working.",
    audience: "Secondary school history and adults",
    topics: ["Consuls, the senate and the people", "An empire run by a city", "The Gracchi brothers", "Armies loyal to their generals", "Caesar crosses the Rubicon"],
  },
];

export const findEntry = (slug: string) => CATALOG.find((e) => e.slug === slug) ?? null;
export const hasSlides = (e: CatalogEntry) => !!e.files?.length;
export const bySubject = (subject: Subject) => CATALOG.filter((e) => e.subject === subject);
/** Entries with their slides come first: those are the ones you can add today. */
export const starters = () => CATALOG.filter(hasSlides);

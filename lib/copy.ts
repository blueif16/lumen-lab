// Every word the student sees in the app's own interface. Components import from here and never hardcode text.
// Style: say what the person does or what just happened, in whole plain sentences. Buttons are verbs.
import type { CallRole, Preset } from "./types";
import type { VoiceId } from "./voices";

export const copy = {
  app: {
    name: "Lumen Lab",
    description: "Open your course slides, point at the part you don't get, and see it explained on a new slide.",
  },
  home: {
    heading: "Your courses",
    empty: "You don't have a course yet. Add some slides to make one.",
    newCourse: "New course",
    courseName: "Course name",
    create: "Create course",
    addSlides: "Add slides",
    dropHint: "Drop PowerPoint (.pptx) or HTML files here, or click to choose them. A whole deck in one file is fine.",
    start: "Start studying",
    resume: "Keep studying",
    notReady: "You can start once all the slides are ready.",
    slideCount: (n: number) => (n === 1 ? "1 slide" : `${n} slides`),
    progress: (done: number, total: number) => `${done} of ${total} slides ready`,
    status: {
      pending: "Waiting", extracting: "Reading the slide", digesting: "Working out the key ideas", ready: "Ready", failed: "Didn't work",
    },
    badFile: (name: string) => `We couldn't read ${name}, so it was left out. PowerPoint (.pptx) and HTML files work here.`,
    uploadFailed: "The upload didn't go through. Try again.",
    uploading: "Uploading your files",
    finishing: "All the slides are read. The course will be ready in a few seconds.",
    noneReady: "None of these slides could be read. Check that the file opens on your computer, then add it again.",
    startFailed: "The study session didn't start. Try again.",
    createFailed: "The course wasn't created. Try again.",
  },
  /** Course maps (lib/roadmap): what is said while one is made, and why one can't be made. */
  maps: {
    notes: {
      brief: "Working out what the course should cover",
      reading: (title: string) => `Reading about ${title}`,
      planning: "Splitting the course into units",
      writing: (n: number, total: number, title: string) => `Making slide ${n} of ${total}: ${title}`,
      importing: "Getting the slides ready for the instructor",
    },
    /** How long until something opens, from now. */
    wait: (ms: number) => {
      const minutes = Math.ceil(ms / 60_000);
      if (minutes <= 10) return "in a few minutes";
      if (minutes <= 75) return "in about an hour";
      return `in ${Math.round(minutes / 60)} hours`;
    },
    error: {
      topic: "Type what you'd like to learn, in up to 200 characters.",
      notTeachable: "We couldn't tell what to teach from that. Try a subject or a question, such as \"how volcanoes work\".",
      /** The plan we made didn't hold, twice. */
      planFailed: "The plan for this course didn't come together. That was our mistake, and nothing is wrong with what you gave us.",
      // COPY: also what a course's page says when its plan or a unit couldn't be written.
      modelDown: "We can't write a course right now, because the service we write them with isn't working. Nothing is wrong with what you gave us, so try the same again later. The courses that are already made still open.",
      unitFailed: "This unit's slides couldn't be made.",
      noSlides: "None of this unit's slides could be read, so the unit is empty. Try making it again.",
      stopped: "The server stopped twice while this was being made. Try again.",
      noMap: "This course wasn't made from a course map.",
      tooMany: (count: number, wait: string) => `You've started ${count} new courses in the last 24 hours, and that's the most for one day. You can start another ${wait}.`,
      tooSoon: (n: number, wait: string) => `Unit ${n} opens a day after the unit before it was made, so you can make it ${wait}.`,
      planning: "This course is still being planned. Its units can be made once the plan is ready.",
      failedMap: "This course couldn't be planned, so it has no units to make.",
      noUnit: (n: number | string) => `This course has no unit ${n}.`,
      making: (n: number) => `Unit ${n} is being made right now.`,
      made: (n: number) => `Unit ${n} is already made.`,
      before: (n: number, m: number) => `Unit ${n} comes after unit ${m}, which isn't ready yet.`,
      catalogHasSlides: "This course already has its slides, so add it from the library.",
      elsewhere: "Courses can only be made from this app.",
      noSlide: "There's no picture of this slide, because the slide doesn't exist or isn't read yet.",
    },
  },
  /** Courses made from the student's own material: a file, a link or a text they pasted (lib/roadmap/document.ts). Why there is none. */
  documents: {
    empty: "Choose a file, or paste a text or a link to learn from.",
    tooShort: (min: number) => `That's too little to make a course from. Paste at least ${min} characters, or search for the subject instead.`,
    tooLong: (max: number) => `That's more than ${max.toLocaleString("en")} characters, which is the most one course can take. Paste the part you want to learn first.`,
    tooBig: "That file is larger than 50 MB, which is more than we can read.",
    linkTooBig: "What is behind that link is larger than 20 MB, and we can't open that much from a link. Download it, then choose the file here.",
    kind: "We can't read that kind of file. A PDF, a Word file (.docx), a text file or a web page you saved works.",
    broken: "We couldn't open that file. If it opens on your computer, save it as a PDF there and choose the PDF here.",
    oldWord: "That's an old Word file, or one with a password. Open it in Word, save it as .docx without a password, and choose that one here.",
    locked: "That PDF is locked with a password. Save a copy without one and try again.",
    link: "We couldn't open that link. If you have to sign in to see the page, save it as a PDF and choose the file here.",
    linkEmpty: "We found hardly any text behind that link. Copy the part you want to learn and paste it here, or save the page as a PDF and choose the file.",
    fileEmpty: "There's nothing in that file. If you can see something in it on your computer, save it or download it again and choose the new one.",
    notTeachable: "We couldn't find anything to teach in that. Try notes, an article or a chapter: text that explains something.",
  },
  /** The pages around the slides: the landing page, My courses, Explore and the import box. */
  site: {
    nav: { label: "Lumen Lab", home: "Lumen Lab home", search: "Search", explore: "Explore", library: "My courses", about: "About", import: "Import slides" },
    keepStudying: "Keep studying",
    allYours: "All your courses",
    footer: "Ask for anything you want to learn. An instructor goes through it with you, one slide at a time, and you can stop him to ask.",
  },
  /** The person in the top right corner (docs/design/accounts.md). */
  account: {
    open: "Your account",
    guest: "Guest",
    guestTitle: "You're trying Lumen Lab as a guest",
    guestBody: "Your courses are kept in this browser. Sign up to keep them when you use another one.",
    signUp: "Sign up",
    signIn: "Sign in",
    signOut: "Sign out",
    google: "Continue with Google",
    /** Between the Google button and the email form. */
    or: "or with your email",
    googleFailed: "Signing in with Google didn't work. Try again.",
    haveAccount: "I have an account",
    newHere: "I'm new here",
    name: "Your name",
    email: "Email",
    password: "Password",
    color: "Your colour",
    colorName: (n: number) => `Colour ${n}`,
    working: "One moment",
    failed: "That didn't work. Check what you typed and try again.",
    signedIn: (name: string) => `Signed in as ${name}`,
    // What the account routes say when something is wrong (lib/account).
    needName: "Write your name, up to 60 characters.",
    badEmail: "That doesn't look like an email address. Check it and try again.",
    shortPassword: (min: number) => `Your password needs at least ${min} characters.`,
    longPassword: (max: number) => `That password is too long. Use up to ${max} characters.`,
    taken: "That email is already signed up. Sign in with it instead.",
    wrong: "That email and password don't match an account. Check them and try again.",
    tooMany: "There were too many tries with this email. Wait ten minutes, then try again.",
    elsewhere: "Signing in only works from this app.",
    badName: "A name can be up to 60 characters long.",
    badAvatar: "That avatar isn't one you can pick.",
    /** The button and the card on the course pages (components/front/Account.tsx). */
    card: {
      open: "Log in or sign up",
      logIn: "Log in",
      logOut: "Log out",
      why: "Then your courses are there on any computer.",
      next: "Continue",
      noAccount: "No account yet?",
      haveAccount: "Have an account?",
    },
  },
  /** The front page (/): the name, the shapes, him, the live demo and the two ways in (docs/design/front.md). */
  front: {
    title: "Lumen Lab",
    him: {
      label: "The instructor. Click to take him with you as your cursor, or to send him back here.",
      /** The tiny note beside him in the logo, until they first click him. */
      take: "click to take me with you",
      tap: "tap me",
      hello: "Hi, I'm your instructor, and I'm your cursor now. Point at something and I'll tell you what it does.",
      /** On a touch screen, where there's no mouse to be. */
      touch: "Hi, I'm your instructor. Tap the green button and I'll take you through a whole lesson.",
      /** What he says when they point at a thing. */
      help: {
        logo: "This is my place. Click it if you'd like your own arrow back.",
        tutorial: "This opens it full screen, and I'll walk you through a whole lesson, one step at a time.",
        video: "Or watch the demo video first.",
        videoSoon: "The demo video is coming soon. The tutorial works now.",
        courses: "This is where you bring your own slides, or open one of our courses.",
        /** The keys in "You can take over any time". The ones with a recording further down take them to it. */
        next: "Press this when you're ready, and I go on to my next step. Click it here to watch.",
        ask: "This stops me, and you can type whatever you want to know. Click it here to watch.",
        slide: "When a few sentences aren't enough, ask me and I'll draw you a new slide.",
        talk: "Hold V and just say it. I listen for as long as you hold it.",
        board: "This is where we work something out together. Click it here to see one.",
        game: "I can turn a slide into a quiz or a game for you. Click it here to see one.",
        /** "He gets to know how you learn". */
        wish: "You tell me something like this, in your own words.",
        reply: "Then I change how I teach you, starting with the next step.",
        kept: "I write it down, so I still know it in your next course.",
        plan: "And this is how I'd go through your next slide.",
        /** The folder tabs, each while it isn't in front, and the recording in the one that is. */
        "tab-teach": "Click this one to watch me go through a slide.",
        "tab-ask": "Click this one to see how you ask me something.",
        "tab-point": "Click this one to see how you drag me onto part of a slide.",
        "tab-draw": "Click this one to see how you circle something and ask about it.",
        "tab-game": "Click this one to see a slide that became a game.",
        "tab-board": "Click this one to see a heart you can turn and cut open.",
        clip: "This was recorded in the real app. Click it to stop it, and click again to go on.",
      },
      /** Where he leads them when they don't point at anything for a while, one after another, each only once. */
      hints: {
        demo: "That's a real lesson over there. Go in and press Start, and I'll teach you the first slide.",
        tutorial: "The green button takes you through the whole lesson.",
        more: "There's more further down. Scroll, and I'll come with you.",
        lines: "Point at one of these lines and I'll explain it, the way I do on your slides.",
        keys: "These are the things you can do while I teach. Point at one and I'll tell you about it.",
        know: "Point at these and I'll tell you what I do with what you say to me.",
        tabs: "Try one of these tabs. Each one shows something we can do together.",
        end: "That's everything on this page. Leave your email here if you'd like to hear when it's out.",
      },
      /** The first time they roll a shape. */
      space: "You can push these around. Click an empty spot and another one falls.",
    },
    courses: "Courses",
    tutorial: "Enter the tutorial",
    video: "Watch the demo video",
    videoTitle: "The Lumen Lab demo",
    videoSoon: "The demo video is coming soon.",
    close: "Close",
    /** Under the first view: the three things, then the way in (components/front/Rest.tsx). */
    rest: {
      teach: {
        /** A small slide is drawn between the two (components/front/SlideIcon.tsx). */
        title: "He teaches right on your",
        titleEnd: "slide",
        body: "He talks you through each slide a few lines at a time. As he speaks, his cursor moves to the part he means and underlines it, so you always know where to look.",
        slide: "Why gradients vanish",
        lines: ["Each layer multiplies the gradient by its slope", "A sigmoid's slope is never above 0.25", "Ten layers: at most 0.25¹⁰, about a millionth"],
        /** What he says about each line. */
        voices: ["On its way back, the gradient is multiplied once in every layer it passes.", "And this number is small. For a sigmoid it's 0.25 at most.", "So after ten layers, about a millionth of it is left."],
      },
      lead: {
        title: "You can take over any time",
        body: "Press → when you're ready for his next step. Type a question, or hold V and just say it. Ask for a new slide, open the board to work something out, or get a quiz you can play.",
        keys: [["→", "Next step"], ["/", "Type a question"], ["", "A new slide"], ["V", "Hold and talk"], ["", "The board"], ["", "A quiz or a game"]] as [string, string][],
        /** For somebody with a finger and no keys (lib/client/touch.ts). */
        touch: {
          body: "Press the arrow when you're ready for his next step. Type a question, or press Talk and just say it. Ask for a new slide, open the board to work something out, or get a quiz you can play.",
          keys: [["", "Next step"], ["", "Type a question"], ["", "A new slide"], ["", "Talk to him"], ["", "The board"], ["", "A quiz or a game"]] as [string, string][],
        },
      },
      know: {
        title: "He gets to know how you learn",
        body: "Tell him in your own words how you like to learn. He remembers it, and what you ask along the way, and plans the next steps from that.",
        wish: "Go slowly, and show me an example with numbers before the rule.",
        reply: "All right. Smaller steps, and the numbers first.",
        remembered: "Remembered: wants small steps, numbers first",
        plan: ["An example with numbers", "Then the rule", "Your turn to try one"],
      },
      /** The folder tabs, one per way of working with him, each with a short recording from the real app (components/front/Moves.tsx). */
      moves: {
        title: "How you work with him",
        body: "Each tab is a short recording from the real app. Pick one to see how it's done.",
        tabs: [
          { id: "teach", label: "He teaches", how: "Press → and he goes on. His pointer shows the part he's talking about.", touch: "Press the arrow and he goes on. His pointer shows the part he's talking about." },
          { id: "ask", label: "Ask him", how: "Press / and type your question. He answers right on the slide.", touch: "Press Ask and type your question. He answers right on the slide." },
          { id: "point", label: "Point with him", how: "Drag him onto any part of the slide, and he tells you about it." },
          { id: "draw", label: "Draw on it", how: "Press D, circle the part you mean, and ask about it.", touch: "Press Draw, circle the part you mean, and ask about it." },
          { id: "game", label: "Play a game", how: "He can turn a slide into a game. Drag each card to where it goes." },
          { id: "board", label: "The board in 3D", how: "Tap a part to see its name. Drag to turn the heart, and slide Cut open to look inside." },
        ],
        play: "Play",
        pause: "Pause",
      },
    },
    /** The end of the page: an email for the day it's out, and for news (components/front/MailingList.tsx). */
    mail: {
      title: "Want to know when it's out?",
      body: "We'll email you on the day, and now and then with news.",
      field: "Your email",
      join: "Tell me",
      joining: "One moment",
      joined: "Thanks! We'll write to you when it's out.",
      failed: "That didn't go through. Try again.",
      tooMany: "That was a lot of tries. Wait ten minutes, then try again.",
      elsewhere: "This only works from our own page.",
    },
  },
  landing: {
    heading: "Study your slides with someone who explains them",
    lede: "Open the slides from your class, and an instructor goes through them with you, one step at a time. He points at each part as he talks about it, and when something doesn't make sense, you can stop him and ask.",
    importSlides: "Bring your own slides or notes",
    explore: "Explore courses",
    frame: "This is Lumen Lab itself, with sample answers in place of the model. Click the slide, then press → to go on.",
    keys: [["→", "next step"], ["/", "ask about the slide"], ["V", "hold and talk"]] as [string, string][],
    drag: "or drag him onto anything",
    framePhone: "Here he goes through a slide one step at a time. Open the sample to try Lumen Lab itself, with sample answers in place of the model.",
    openSample: "Open the sample full screen",
    sampleTitle: "Lumen Lab sample",
    meet: {
      heading: "Meet the instructor",
      lede: "He's the purple cursor with a face, and he works right on your slide, where you're already looking.",
    },
    rows: [
      {
        title: "He takes you through each slide",
        body: "He reads the slide with you a few lines at a time. He moves to the part he's talking about and rings or underlines it, so you always know where to look. When you're ready for the next step, press →.",
      },
      {
        title: "Stop him whenever you like",
        body: "If something doesn't make sense, ask about it right away. Type the question, hold V and say it, point at the part, or pick him up and drop him on it. He answers right there in a few steps, then goes on from where he stopped.",
      },
      {
        title: "He makes new slides, quizzes and games",
        body: "Some questions need more than a few sentences. Then he draws you a new slide, or turns the idea into a quiz or a game you can play straight away. What he makes goes into your course, next to the slide you asked about.",
      },
      {
        title: "Tell him how you like to learn",
        body: "Say it in your own words, for example \"go slowly, and show me an example with numbers before the rule\". He follows that on every slide, and he can remember what you tell him about yourself.",
      },
    ],
    /** The words inside the four small scenes next to the rows. */
    scene: {
      slide: "Why gradients vanish",
      lines: ["Each layer multiplies the gradient by its slope", "A sigmoid's slope is never above 0.25", "Ten layers: at most 0.25¹⁰, about a millionth"],
      steps: [
        "On its way back, the gradient is multiplied once in every layer it passes.",
        "And this number is small. For a sigmoid it's 0.25 at most.",
        "So after ten layers, about a millionth of it is left.",
      ],
      ways: ["Type", "Hold V", "Point at it", "Drop him on it"],
      question: "Why 0.25 at most?",
      answer: "The curve is steepest in the middle, and even there its slope is only a quarter.",
      listening: "Listening",
      made: "The gradient, layer by layer",
      madeLabel: "2.a",
      game: "Which ones learn fine in a deep network?",
      bins: ["Learns slowly", "Learns fine"],
      cards: ["Sigmoid", "ReLU", "Residual path"],
      wishLabel: "How do you like to learn?",
      wish: "Go slowly, and show me an example with numbers before the rule.",
      reply: "All right. Smaller steps, and the numbers first.",
      remembered: "Remembered: wants small steps, numbers first",
    },
    import: {
      heading: "Bring the slides or the notes you have",
      body: "Slides from your class can be PowerPoint or HTML files, and they keep the look your teacher gave them. If what you have is a PDF, a Word document, your own notes or a link, he plans a course from it and makes the slides himself. Either way you can start as soon as he has read it.",
      files: ["Week 3 vanishing gradients.pptx", "Chapter 4.pdf"],
    },
    catalog: {
      heading: "Courses to start with",
      body: "Pick a subject and let him teach it to you. A few courses already have their slides. The others show what they'll cover until their slides are made.",
      all: "See all courses",
    },
    close: {
      heading: "Start with what you have",
      body: "Drop your slides, a document or your notes here, and he'll go through them with you once he has read them.",
    },
  },
  /** One course: its slides or its course map, and how far the student is (docs/design/explore.md, "The course page"). */
  course: {
    back: "All courses",
    slidesLine: (n: number) => (n === 1 ? "1 slide" : `${n} slides`),
    /** Without a full stop, because the questions that wait may follow. */
    finished: (done: number, total: number) => (done === 0 ? "You haven't finished a slide yet" : done >= total ? "You've finished every slide" : `You've finished ${done} of ${total} slides`),
    keepStudying: "Keep studying",
    start: "Start studying",
    startNew: "Start from the beginning",
    starting: "Opening",
    startFailed: "The lesson didn't open. Try again.",
    notReady: "You can start once all the slides are read.",
    theSlides: "The slides",
    pickSlide: "Pick any slide to start there.",
    startHere: "Start here",
    /** For a screen reader, on the picture of a slide. */
    startAt: (title: string) => `Start at the slide \u201c${title}\u201d`,
    stoppedHere: "You stopped here",
    doneMark: "Finished",
    addSlides: "Add slides",
    dropHint: "Drop PowerPoint or HTML files here, or click to choose them.",
    uploading: "Uploading your files",
    // A course map.
    asked: (topic: string) => `You asked to learn about \u201c${topic}\u201d.`,
    /** `name`: the file's, or the link. */
    madeFrom: {
      pdf: (name: string) => `Made from your PDF \u201c${name}\u201d.`,
      docx: (name: string) => `Made from your Word file \u201c${name}\u201d.`,
      web: (name: string) => `Made from the web page you saved, \u201c${name}\u201d.`,
      file: (name: string) => `Made from your file \u201c${name}\u201d.`,
      link: (name: string) => `Made from the page behind your link, ${name}`,
      text: () => "Made from the text you pasted.",
    },
    /** Over how much of their document we read (lib/passages/reading.ts). */
    whatWeRead: "What we read of it",
    /** In the course's field, after "We read 9 of its 12 pages.": a link down to the pages we didn't. */
    whatIsMissing: "Which pages are missing?",
    planning: "He's reading up on the topic and splitting it into units.",
    planFailed: "The plan couldn't be made.",
    unit: (n: number) => `Unit ${n}`,
    making: "Being made",
    ready: "Ready",
    study: (n: number) => `Study unit ${n}`,
    /** A unit they have finished. */
    studyAgain: (n: number) => `Look at unit ${n} again`,
    /** The same for imported slides, when they have finished every one. */
    lookAgain: "Look at the slides again",
    make: (n: number) => `Make unit ${n}`,
    makingNow: "Starting",
    opens: (when: string) => `Opens ${when}`,
    after: (n: number) => `Opens the day after unit ${n} is made`,
    tryAgain: "Try again",
    sources: "Planned from",
    sourcesNone: "The sources will be listed here once the plan is made.",
    unitDone: (done: number, total: number) => `${done} of ${total} slides finished`,
  },
  /** My courses: the student's own collection. */
  collection: {
    title: "My courses",
    heading: "My courses",
    lede: "Everything you're learning, with where you stopped. Point at a course to see what's in it.",
    empty: "Nothing here yet. Search for something you want to learn, or bring your own slides.",
    search: "Find something to learn",
    topics: "What's in it",
    map: "Course map",
    units: (n: number) => (n === 1 ? "1 unit" : `${n} units`),
    stoppedAt: (title: string) => `You stopped at \u201c${title}\u201d.`,
    pickUp: "Pick up where you stopped",
    more: (n: number) => `and ${n} more`,
    count: (n: number) => (n === 1 ? "1 course" : `${n} courses`),
    all: "All your courses",
    library: "From the library",
    libraryBody: "Courses we've planned on many subjects, each with a drawing of what it's about.",
  },
  /** When something opens, said the way a person would. */
  when: {
    today: (time: string) => `today at ${time}`,
    tomorrow: (time: string) => `tomorrow at ${time}`,
    day: (day: string, time: string) => `on ${day} at ${time}`,
    now: "now",
  },
  /** The main page: one box over the art (docs/design/explore.md). */
  search: {
    title: "Lumen Lab: what do you want to learn?",
    heading: "What do you want to learn?",
    label: "Search for a subject or a topic",
    placeholder: "Any subject or topic",
    subjects: "Or start from a subject",
    searching: "Looking",
    yours: "In your courses",
    slides: (n: number) => (n === 1 ? "1 slide" : `${n} slides`),
    plan: "Planned, no slides yet",
    nothing: (q: string) => `Nothing on \u201c${q}\u201d yet`,
    offer: "He can plan a course on it for you. He reads up on the topic, splits it into units, and makes the first unit into slides you can study today. Each unit after that opens a day later.",
    make: (q: string) => `Plan a course on \u201c${q}\u201d`,
    making: "Planning your course",
    closest: "The closest we have",
    alsoMake: (q: string) => `Or plan a new course on \u201c${q}\u201d`,
    // COPY: for whatever went wrong when the server had no words for it, so it has to be true of all of it.
    failed: "We couldn't start this course just now. Nothing is wrong with your topic, so try it again later.",
    progress: (done: number, total: number) => `${done} of ${total} done`,
    more: "What is Lumen Lab?",
    yourCourses: "Your courses",
    allYours: "All your courses",
  },
  /**
   * The art behind the search page (components/art). Every piece of it is something people found or wrote; pointing at one
   * shows its title and note, and clicking it puts its topic in the search box.
   */
  art: {
    looks: { firmament: "Firmament", conversation: "Conversation", construction: "Construction" },
    switchLabel: "Background",
    captions: {
      firmament: "After Giotto's ceiling in Padua and Andreas Cellarius's star atlas of 1660. Drag to turn the sky. Point at anything to see what it is, and click it to look it up.",
      conversation: "Lines that people wrote, in their own languages and notations. Your pointer parts the stream. Click a line to look it up.",
      construction: "After Oliver Byrne's Euclid of 1847, drawn in colour instead of letters. Drag anywhere to draw a circle with the compass. Click a figure to look it up.",
    },
    lookUp: "Click to look it up",
    firmament: {
      planets: [
        { title: "Kepler's third law", note: "A planet further from the sun takes longer to go round, and its year squared grows as its distance cubed. Johannes Kepler, 1619.", topic: "Kepler's laws of planetary motion" },
        { title: "Mars", note: "Kepler worked out from the orbit of Mars that planets move on ellipses, not circles.", topic: "Why planets move in ellipses" },
        { title: "Jupiter's moons", note: "Galileo saw four moons going round Jupiter in 1610, so not everything went round the Earth.", topic: "Galileo and the telescope" },
      ],
      letters: [
        { glyph: "字", title: "字, a written character", note: "Most Chinese characters join a part that hints at the meaning to a part that hints at the sound.", topic: "Reading Chinese characters" },
        { glyph: "α", title: "Alpha", note: "The Greeks took their letters from the Phoenicians and added letters for vowels.", topic: "The history of the alphabet" },
        { glyph: "ج", title: "Jīm, a letter of Arabic", note: "Arabic is written from right to left, and most of its letters join the one after.", topic: "Arabic script" },
        { glyph: "ज्ञान", title: "Jñāna, knowledge", note: "A Sanskrit word, written in Devanagari, the script Hindi uses today.", topic: "Sanskrit" },
        { glyph: "Ж", title: "Zhe, a letter of Cyrillic", note: "Cyrillic was made in the 9th century to write the Slavic languages.", topic: "Learning Russian" },
        { glyph: "Ω", title: "Omega", note: "The last letter of the Greek alphabet, and in physics the sign for electrical resistance.", topic: "Ancient Greek" },
        { glyph: "知", title: "知, to know", note: "The character Confucius uses when he says what knowing is.", topic: "Confucius and the Analects" },
      ],
      years: [
        { label: "300 BC", title: "Euclid's Elements", note: "Thirteen books that build geometry from a few plain starting points. They were taught for two thousand years.", topic: "Euclid's Elements" },
        { label: "1440", title: "The printing press", note: "Around 1440 Gutenberg began printing with movable metal type, and books became cheap.", topic: "The printing press" },
        { label: "1543", title: "The sun in the middle", note: "Copernicus put the sun, not the Earth, at the centre of the planets' orbits.", topic: "The Copernican revolution" },
        { label: "1687", title: "Newton's Principia", note: "The three laws of motion and gravity, in one book.", topic: "Newton's laws of motion" },
        { label: "1859", title: "On the Origin of Species", note: "Charles Darwin's account of how species change by natural selection.", topic: "Evolution by natural selection" },
        { label: "1953", title: "The double helix", note: "Watson and Crick, working from Rosalind Franklin's X-ray pictures, described the shape of DNA.", topic: "DNA" },
        { label: "1969", title: "Apollo 11", note: "The first people to walk on the Moon.", topic: "The Moon landing" },
      ],
      figures: [
        { title: "Euclid's first proposition", note: "Two circles drawn through each other's centres give an equilateral triangle. Book I, Proposition 1.", topic: "Euclid's Elements" },
        { title: "The pentagram", note: "Each line of a regular five-pointed star is cut in the golden ratio, about 1.618.", topic: "The golden ratio" },
      ],
      networks: [
        { title: "A neural network", note: "Layers of simple units, each passing a weighted sum to the next. Training changes the weights.", topic: "How a neural network learns" },
        { title: "The bridges of Königsberg", note: "In 1736 Leonhard Euler showed that no walk crosses each of the city's seven bridges exactly once. That was the start of graph theory.", topic: "Graph theory" },
        { title: "A tree of calls", note: "A function that calls itself, drawn as a tree: each call waits for the ones below it.", topic: "Recursion" },
      ],
    },
    /**
     * Lines people wrote, as they wrote them. `text` is drawn in the stream; a part between ^ marks is raised, one between
     * _ marks lowered. `title` says
     * who and when, `note` what it means.
     */
    conversation: [
      { text: "知之为知之，不知为不知，是知也", subject: "history", title: "Confucius, the Analects", note: "To know what you know, and to say so when you don't: that is knowing.", topic: "Confucius and the Analects" },
      { text: "γνῶθι σεαυτόν", subject: "history", title: "Carved at the temple of Apollo at Delphi", note: "Know yourself.", topic: "Ancient Greek philosophy" },
      { text: "a² + b² = c²", subject: "maths", title: "Pythagoras' theorem", note: "The square on the longest side of a right triangle equals the squares on the other two sides together.", topic: "Pythagoras' theorem" },
      { text: "e^iπ^ + 1 = 0", subject: "maths", title: "Euler's identity", note: "Five of the most important numbers in one line. It follows from a formula Leonhard Euler published in 1748.", topic: "Euler's identity" },
      { text: "E = mc²", subject: "science", title: "Albert Einstein, 1905", note: "Mass and energy are two forms of the same thing.", topic: "Special relativity" },
      { text: "الجبر", subject: "maths", title: "al-Khwarizmi, Baghdad, about 820", note: "Al-jabr means restoring. It was in the title of his book on solving equations, and gave algebra its name.", topic: "Algebra" },
      { text: "शून्य", subject: "maths", title: "Brahmagupta, 628", note: "Śūnya means empty. Brahmagupta wrote down the rules for calculating with zero.", topic: "The history of zero" },
      { text: "Je pense, donc je suis", subject: "history", title: "René Descartes, 1637", note: "I think, therefore I am.", topic: "Descartes" },
      { text: "∇ · E = ρ / ε_0_", subject: "science", title: "James Clerk Maxwell, 1865", note: "One of the four equations of electricity and magnetism, in the notation used today.", topic: "Maxwell's equations" },
      { text: "Sapere aude", subject: "history", title: "Horace, taken up by Kant in 1784", note: "Dare to know. Kant made it the motto of the Enlightenment.", topic: "The Enlightenment" },
      { text: "the Analytical Engine weaves algebraical patterns just as the Jacquard-loom weaves flowers and leaves", subject: "computing", title: "Ada Lovelace, 1843", note: "From her notes on Charles Babbage's engine, which include what is often called the first computer program.", topic: "Ada Lovelace" },
      { text: "I propose to consider the question, \u201cCan machines think?\u201d", subject: "computing", title: "Alan Turing, 1950", note: "The first line of his paper on whether a machine could think.", topic: "The Turing test" },
      { text: "1, 1, 2, 3, 5, 8, 13, 21, 34", subject: "maths", title: "Fibonacci, 1202", note: "Each number is the sum of the two before it. Fibonacci used it in a puzzle about rabbits.", topic: "The Fibonacci sequence" },
      { text: "Eppur si muove", subject: "science", title: "Said to be Galileo's, 1633", note: "And yet it moves. The story goes that he said it after he was made to deny that the Earth moves.", topic: "Galileo" },
      { text: "2H_2_ + O_2_ → 2H_2_O", subject: "science", title: "Antoine Lavoisier, 1783", note: "He showed that water is made of hydrogen and oxygen.", topic: "Chemical reactions" },
      { text: "Veni, vidi, vici", subject: "history", title: "Julius Caesar, 47 BC", note: "I came, I saw, I conquered: his report of a quick victory at Zela.", topic: "Julius Caesar" },
      { text: "Liberté, égalité, fraternité", subject: "history", title: "The French Revolution", note: "Liberty, equality, brotherhood: the motto of the Revolution, and of France today.", topic: "The French Revolution" },
      { text: "Периодический закон", subject: "science", title: "Dmitri Mendeleev, 1869", note: "The periodic law: put the elements in order, and their properties come back at regular steps.", topic: "The periodic table" },
      { text: "πάντα ῥεῖ", subject: "history", title: "Heraclitus, as later writers summed him up", note: "Everything flows.", topic: "Heraclitus" },
      { text: "hello, world", subject: "computing", title: "Brian Kernighan, 1978", note: "The first program in his and Dennis Ritchie's book on C. People still write it first in a new language.", topic: "Learning to program" },
      { text: "To be, or not to be, that is the question", subject: "languages", title: "William Shakespeare, Hamlet, about 1600", note: "Hamlet asks himself whether it is better to live or to die.", topic: "Hamlet" },
      { text: "En un lugar de la Mancha, de cuyo nombre no quiero acordarme", subject: "languages", title: "Miguel de Cervantes, Don Quixote, 1605", note: "Somewhere in La Mancha, a place whose name I'd rather not remember: the first line of the book.", topic: "Don Quixote" },
      { text: "Die Grenzen meiner Sprache bedeuten die Grenzen meiner Welt", subject: "languages", title: "Ludwig Wittgenstein, 1921", note: "The limits of my language mean the limits of my world.", topic: "Wittgenstein" },
      { text: "学而时习之，不亦说乎", subject: "languages", title: "Confucius, the first line of the Analects", note: "Isn't it a pleasure to learn something and practise it often?", topic: "Confucius and the Analects" },
    ] as { text: string; subject: "maths" | "science" | "computing" | "languages" | "history"; title: string; note: string; topic: string }[],
    /** The figures that construct themselves in the Construction look, after Oliver Byrne's Euclid. */
    construction: {
      euclid: { title: "Euclid, Book I, Proposition 1", note: "How to build a triangle with three equal sides on a line, with only a compass and a straight edge.", topic: "Euclid's Elements" },
      pythagoras: { title: "Book I, Proposition 47", note: "Pythagoras' theorem: the two smaller squares together are as big as the largest one.", topic: "Pythagoras' theorem" },
      golden: { title: "The golden rectangle", note: "Cut a square off it, and what's left has the same shape. The spiral through the squares grows by the golden ratio.", topic: "The golden ratio" },
      kepler: { title: "Kepler's second law", note: "A planet sweeps out equal areas in equal times, so it moves fastest when it's closest to the sun. Johannes Kepler, 1609.", topic: "Kepler's laws of planetary motion" },
      letter: { title: "A letter built with compass and ruler", note: "Renaissance writers such as Luca Pacioli drew the Roman capitals from squares and circles.", topic: "The history of the alphabet" },
      llull: { title: "Ramon Llull's wheels", note: "Around 1300 Llull turned wheels of letters against each other to list every combination of ideas. Leibniz later took up the idea of reasoning by calculation.", topic: "The history of computing" },
      gears: { title: "The Antikythera mechanism", note: "Bronze gears made in Greece more than two thousand years ago and recovered from a shipwreck in 1901. They worked out where the sun and the moon would be.", topic: "The Antikythera mechanism" },
    },
  },
  library: {
    heading: "My courses",
    empty: "You don't have a course yet. Import the slides from your class, or add one of the starter courses below.",
    starters: "Starter courses",
    startersBody: "These have their slides ready. Add one to try the instructor on it.",
    exploreAll: "Explore all courses",
    fromCatalog: "From the course library",
  },
  /** /courses: the name, one big box for their own slides, our own courses, and theirs (docs/design/courses.md). */
  courses: {
    title: "Courses",
    /** Top left, to the front page. */
    back: "Back",
    backLabel: "Back to Lumen Lab",
    heading: "Learn from your own slides",
    body: "Drop a PowerPoint, PDF, Word, HTML or text file in this box. The instructor reads it, then goes through it with you one slide at a time.",
    choose: "Choose files",
    name: "Give your course a name",
    paste: "Paste what you want to learn",
    nameLater: "Name it, or we'll pick a name",
    ours: "Or start with one of our courses",
    yours: "Your courses",
    /** In their place, before there are any. */
    yoursEmpty: "The courses you make from your own slides will be here.",
    open: "Open",
    openFailed: "The course didn't open. Try again.",
  },
  importer: {
    heading: "Import slides or notes",
    choose: "Drop your files here, or click to choose them",
    hint: "PowerPoint (.pptx) and HTML slides stay as they are. From a PDF, a Word file (.docx), a text file or an article you saved, we write the slides for you.",
    dropNow: "Drop them to import",
    chosen: (n: number) => (n === 1 ? "1 file" : `${n} files`),
    other: "Choose other files",
    name: "Course name",
    create: "Create course",
    sending: "Uploading your files",
    skipped: (names: string) => `Left out, because we can't read that kind of file: ${names}`,
    noneLeft: "We can't read that kind of file. PowerPoint (.pptx), PDF, Word (.docx), HTML and text files work.",
    alone: (names: string) => `We make one course from one document, so these were left out: ${names}. Import them on their own.`,
    reading: "Reading it",
    /** For a text or a link. A file has copy.home.uploadFailed. */
    failed: "The course wasn't made. Try again.",
    paste: "Paste text or a link instead",
    files: "Choose files instead",
    pasteLabel: "Text or a link to learn from",
    nameLater: "Name it, or we'll pick a name",
    pasteHint: "Notes, an article or a chapter, or the link to one. We write the slides from it.",
    /** In place of the count, when what they pasted is nothing but a link. */
    isLink: "That's a link, so we'll open it and read what is there.",
    count: (n: number, max: number) => `${n.toLocaleString("en")} of ${max.toLocaleString("en")} characters`,
    /** In its place while the text is too short to make a course from. */
    short: (n: number, min: number) => `${n === 1 ? "1 character" : `${n} characters`} so far, and a course needs at least ${min}.`,
  },
  explore: {
    heading: "Explore courses",
    lede: "Courses on many subjects, for the instructor to teach you. A few have their slides already. For the others you can see what they'll cover, and their slides will come later.",
    search: "Search courses",
    searchHint: "Search by subject or topic",
    none: (q: string) => `No course matches "${q}". Try another word, or import your own slides about it.`,
    all: "All subjects",
    subjects: { maths: "Maths", science: "Science", computing: "Computing", languages: "Languages", history: "History" },
    slides: (n: number) => (n === 1 ? "1 slide" : `${n} slides`),
    notYet: "No slides yet",
    added: "In your courses",
    back: "Explore courses",
    audience: "Who it's for",
    itsSlides: "Its slides",
    plan: "What it will cover",
    add: "Add to my courses",
    adding: "Adding the course",
    open: "Open in my courses",
    addFailed: "The course wasn't added. Try again.",
    noSlides: "Its slides aren't made yet. If you have your own slides on this, import them, and he'll teach you from those.",
    notYetBody: "Its slides aren't made yet. He can plan it as a course for you now and make the first unit today, or you can bring your own slides on it.",
    importOwn: "Import your own slides",
    more: (subject: string) => `More in ${subject}`,
  },
  presets: {
    simpler: "Explain simpler", example: "Give an example", visual: "Show me visually",
    steps: "Step by step", why: "Why does this matter?", quiz: "Quiz me",
  } satisfies Record<Preset, string>,
  ask: {
    placeholder: "Ask about this",
    placeholderSlide: "Ask about this slide",
    placeholderDrawing: "Ask about what you drew",
    submit: "Ask",
    close: "Close",
    thinking: "Reading your question",
    // COPY: beside a button that asks it again. It may have failed a moment ago or days ago.
    failed: "This question didn't get an answer. It's kept here, so you can ask it again.",
    tooMany: "That's a lot of questions in one minute. Give it a few seconds and ask again.",
    retry: "Try again",
  },
  pen: {
    hint: "Circle or underline the part you mean",
    undo: "Undo",
    done: "Stop drawing",
    drawing: "Your drawing on the slide",
  },
  answer: {
    makeSlide: "Make this a slide",
    makingSlide: "Making the slide",
    /** On the card of an answer he gave on a board. */
    openBoard: "Open the board",
    failed: "The answer stopped partway.",
    dismiss: "Close",
  },
  chat: {
    title: "Chat",
    open: "Open chat",
    close: "Close chat",
    empty: "Ask anything about the slide you're on. Your questions and the companion's answers stay here, and new slides show up on the course map.",
    onSlide: (label: string) => `On slide ${label}`,
    send: "Send",
    builtSlides: (n: number) => (n === 1 ? "Built 1 slide" : `Built ${n} slides`),
  },
  /** Play mode: he reads each step out loud and goes on by himself (docs/TEACHING.md, "Play mode"). */
  play: {
    play: "Play",
    pause: "Pause",
    goOn: "Go on",
    /** Beside the play button, until they have started him once. */
    start: "Press Play and I'll start.",
    /** At the end of an answer, before he goes back to the lesson by himself. */
    backIn: (seconds: number) => `Back to the lesson in ${seconds}…`,
    /** In the settings. */
    title: "Play",
    about: "In Play I read each step out loud and go on by myself. When you talk, type or touch the slide, I stop, and later I go on from the sentence I was in.",
    /** After it, for somebody with keys (lib/client/touch.ts). */
    aboutKeys: "Space pauses me.",
    modes: { step: "Step by step", play: "Play" },
    pauseLabel: "Pause after each step",
    pauses: { short: "Short", normal: "Normal", long: "Long" },
    speedLabel: "How fast I talk",
    speeds: { slower: "Slower", normal: "Normal", faster: "Faster" },
    voiceLabel: "My voice",
    /** Each one's name and a few words about how it sounds, from Deepgram's own description (lib/voices.ts). */
    voices: {
      cole: "Cole, an American man",
      hermes: "Hermes, a lively, expressive man",
      aries: "Aries, a warm, upbeat man",
      selene: "Selene, an energetic, expressive woman",
      iris: "Iris, a cheerful young woman",
    } satisfies Record<VoiceId, string>,
  },
  deck: {
    tree: "Map", chat: "Chat", question: "Ask", draw: "Draw",
    fullScreen: "Full screen", leaveFullScreen: "Leave full screen",
    previous: "Previous slide", next: "Next slide",
    backTo: (label: string) => `Back to slide ${label}`,
    continueTo: (label: string) => `Continue to slide ${label}`,
    building: "Building this slide",
    failed: "This slide didn't come out right.",
    retry: "Try again",
    plainVersion: "This is a plain version, because the full slide didn't come out right.",
    endOfCourse: "That's the last slide.",
    newSlides: "Your course has new slides.",
    refresh: "Refresh course",
    backToCourses: "All courses",
    backToCourse: "Back to the course page",
    loadFailed: "This study session couldn't be opened.",
  },
  /** What an icon stands for. */
  kind: { text: "Written answer", slide: "New slide" },
  marker: {
    working: "Working on it",
    answerReady: "Your answer is here",
    building: (n: number) => (n === 1 ? "Building a slide" : `Building ${n} slides`),
    slidesReady: (n: number) => (n === 1 ? "Your new slide is ready" : `${n} new slides are ready`),
    failed: "This one didn't work",
    openSlide: (label: string) => `Open slide ${label}`,
    askAgain: "Ask something else here",
  },
  companion: {
    name: "Study companion",
    openChat: "Chat with your study companion",
    working: "I'm working on your question.",
    slideReady: (label: string, title: string) => `I made slide ${label} for you: ${title}`,
    slidesReady: (n: number) => `I made ${n} slides for you.`,
    answerReady: (label: string) => `I answered your question on slide ${label}.`,
    answersReady: (n: number) => `I answered ${n} of your questions.`,
    // COPY
    failed: (label: string) => `I couldn't answer your question on slide ${label}. I've kept it, so you can ask it again.`,
    failedMany: (n: number) => `I couldn't answer ${n} of your questions. I've kept them, so you can ask them again.`,
    open: "Open it",
    read: "Read it",
    stay: "Not now",
  },
  /** What he says when he can't think, because the model or our own server doesn't answer (lib/client/away.ts). */
  away: {
    // COPY: all of these.
    /** In place of a slide's lesson. */
    lesson: "I can't explain this slide right now, because the service I think with isn't working. You can still read all the slides, and I'll start by myself as soon as it works again.",
    /** The same, when he has explained something in this course already. */
    lessonTold: "I can't explain this slide right now, because the service I think with isn't working. You can still read all the slides, and what I've already told you is still here. I'll start by myself as soon as it works again.",
    /** On the slides after that. */
    lessonAgain: "I still can't explain anything, so read this slide on your own for now. I'll start by myself as soon as I can.",
    lessonOffline: "I can't reach our server right now. Maybe your internet is gone. You can still read the slides you've already opened, and I'll start by myself as soon as I get through.",
    /** Only this one lesson went wrong. */
    lessonOnce: "I couldn't work out how to explain this slide. When you come back to it I'll try again. For now you can go on to the next one.",
    question: "I can't answer that right now, because the service I think with isn't working. I've kept your question, and when it works again I'll ask if you still want the answer.",
    questionOffline: "I can't answer that right now, because I can't reach our server. I've kept your question, and as soon as I get through I'll ask if you still want the answer.",
    /** Something they pressed that isn't a question: a slide once more, or an answer made into a slide. */
    press: "I can't do that right now, because the service I think with isn't working. Try it again in a while.",
    pressOffline: "I can't do that right now, because I can't reach our server. Maybe your internet is gone. Try it again in a while.",
    /** It works again, and his question to them has these two buttons. */
    back: "I can think again. Shall I answer your question now?",
    /** The same, when they had asked all they may for that day, and can ask again. */
    open: "You can ask me things again. Shall I answer your question now?",
    yes: "Yes, answer it",
    no: "Not now",
    board: "I can't put anything on the board right now, because the service I think with isn't working. Everything that's here stays, and you can still use it. Ask me again in a while.",
    boardOffline: "I can't reach our server right now. Maybe your internet is gone. Everything on the board stays here, so ask me again when you're back online.",
    /** They come back to a board and it doesn't come. */
    boardWaits: "I can't get your board right now. I'll keep trying, and it comes up here as soon as I get through.",
    /** They come back to a board on which nothing ever came. */
    boardEmpty: "I didn't get anything onto this board last time. Ask me once more, and I'll put it up.",
    /** Under the board, in place of either of the first two, once it works again. */
    boardBack: "I can think again. If you still want what you asked for, ask me once more.",
  },
  /** The line under a question while it's being worked on. The router writes its own for typed questions. */
  status: {
    working: "Working on your question",
    presets: {
      simpler: "Putting this in easier words", why: "Looking at why this matters", example: "Working out an example",
      visual: "Drawing this", steps: "Breaking this into steps", quiz: "Writing a question for you",
    },
  },
  /** The one page for every address that leads nowhere, also a course's or a lesson's that was deleted (app/not-found.tsx). */
  notFound: {
    title: "This page isn't here",
    body: "It may have been deleted, or there's a mistake in the address.",
    courses: "Go to the courses",
  },
  /** What the server answers when a request can't go through. */
  error: {
    question: "Something went wrong with this question. Try it again.",
    unexpected: "Something went wrong. Try it again.",
    tooMany: "At most 10 questions a minute. Wait a few seconds and ask again.",
    courseName: "Give the course a name of up to 120 characters.",
    courseShared: "This course is there for everybody, so its name stays as it is.",
    noCourse: "This course doesn't exist.",
    noPack: "This course has no slides ready yet.",
    uploadElsewhere: "Uploads only work from this app.",
    uploadNoSize: "The upload didn't say how large it is.",
    uploadTooBig: "That's too much for one upload. Try fewer files at a time.",
    uploadEmpty: "There were no files in this upload.",
    noCatalog: "That course isn't in the library.",
    catalogNoSlides: "That course has no slides yet.",
    catalogShared: "This course comes from the library and everyone shares it, so you can't add slides to it. Make a course of your own for your slides.",
  },
  /** Signing up and in, and the person's name and avatar (docs/design/accounts.md). */
  tree: {
    title: "Course map",
    path: "Where you are",
    slide: (label: string) => `Slide ${label}`,
    slides: "Slides",
    grown: (n: number) => (n === 1 ? "1 new slide" : `${n} new slides`),
    close: "Close the map",
    pending: "Building",
    failed: "Didn't work",
    answers: (n: number) => (n === 1 ? "1 answer" : `${n} answers`),
  },
  /** Around the slide: the rail at the top, the dock at the bottom, and the page while it opens. */
  around: {
    /** Beside the progress line, after the number of the slide they're on. */
    of: (n: number) => `of ${n}`,
    positionLong: (at: number, of: number) => `Slide ${at} of ${of}`,
    opening: "Opening your slides",
    /** On the course map, beside the slide they're on. */
    here: "You're here",
    teacherSlides: (n: number) => (n === 1 ? "1 slide from your course" : `${n} slides from your course`),
    madeForYou: (n: number) => (n === 1 ? "1 made for you" : `${n} made for you`),
    shape: "Shape",
    colour: "Colour",
    shapes: { drop: "Drop", arrow: "Arrow", glance: "Glance" },
    colours: { purple: "Purple", pink: "Pink", slate: "Slate", sand: "Sand" },
  },
  speed: {
    title: "Speed",
    close: "Close the speed chart",
    about: "How long Lumen Lab takes to answer and to make a slide, measured on every question and every model call.",
    empty: "Ask something, and you'll see here how long each step took.",
    running: "Still working on it",
    question: "The last question",
    roles: {
      router: "Plan", answer: "Answer", slide_builder: "Slide", repair: "Fix", warmup: "Warm-up", digest: "Read a slide", course_summary: "Sum up the course",
      lesson: "Write a lesson", lesson_change: "Change a lesson", live: "Answer in steps",
      map_plan: "Plan a course map", read_page: "Read a page of a document", map_slide: "Make a slide for a course map", board: "A turn on a board",
    } satisfies Record<CallRole, string>,
    waiting: "Waiting for the first word",
    writing: "Writing",
    firstSeen: "First thing to see",
    slideShown: "Slide on screen",
    plan: "Plan ready",
    seconds: (ms: number) => `${(ms / 1000).toFixed(ms < 9_950 ? 2 : 1)} s`,
    rate: (perSecond: number) => `${Math.round(perSecond).toLocaleString("en")} tokens/s`,
    percent: (share: number) => `${Math.round(share * 100)}%`,
    call: (wait: string, whole: string, tokens: number | null) => `first word after ${wait}, done after ${whole}${tokens === null ? "" : `, ${tokens.toLocaleString("en")} tokens written`}`,
    fromCache: (share: string) => `${share} of the prompt came from the cache`,
    callFailed: "this call didn't go through",
    servedBy: (model: string) => `Served by ${model}`,
    session: (n: number) => (n === 1 ? "1 question in this session" : `${n} questions in this session`),
    half: "Half are under",
    most: "9 in 10 are under",
    target: "Target for half",
    measured: "Measured",
    none: "Nothing measured yet",
    since: { hour: "Last hour", day: "Last 24 hours", all: "Everything" },
    targets: "Against our targets",
    met: "on target",
    missed: "too slow",
    tooFew: "too few",
    twoNumbers: "Half of the calls were faster than the first number, and 9 in 10 were faster than the one under it.",
    under: (limit: string) => `under ${limit}`,
    atLeast: (share: string) => `at least ${share}`,
    goodSlides: "Slides that came out as designed",
    goodSlidesOf: (good: number, n: number, repaired: number) => `${good} of ${n}, ${repaired} of them after one fix`,
    byRole: "By step",
    byModel: "By the model that answered",
    columns: { calls: "Calls", firstWord: "First word", whole: "Whole call", rate: "Tokens/s", cached: "From cache", failed: "Failed" },
    download: "Every call as",
  },
  /**
   * The tour (docs/design/tour.md). He says it, in the first person. A key in braces, {→}, is drawn as a keycap.
   * task: what to do. hint: said harder after a while with nothing done. done: what just happened, before the next task.
   */
  tour: {
    name: "Tour",
    /** The box on the front page, for somebody who can't see it. */
    box: "A real lesson about the heart, with your instructor",
    stepOf: (n: number, total: number) => `Step ${n} of ${total}`,
    skip: "Skip this step",
    leave: "Leave the tour",
    left: "You can take the tour again from the settings, or at /tour.",
    finished: "That's the tour. You can take it again from the settings.",
    again: "Take the tour again",
    starting: "Opening a fresh copy of the heart course for the tour.",
    preparing: "Getting the heart course ready for you. This only happens the first time.",
    noSample: "The heart course isn't here, so the tour can't start.",
    startFailed: "The tour didn't start. Try again.",
    tryAgain: "Try again",
    toCourses: "All courses",
    invite: {
      title: "New here? Let me show you how I teach.",
      body: "It's a real lesson about the heart. You try each thing once, and you can skip any part.",
      start: "Show me",
      later: "Not now",
    },
    listen: {
      task: "I'll talk you through these slides. Press {Space} when you're ready and I'll start.",
      start: "Start",
      hint: "Space is the long key at the bottom of your keyboard. The play button next to my words starts me too.",
      listening: "{→} skips to my next step, {←} goes back one. {↓} is the next slide, {↑} the one before.",
      stepMode: "Right now you go through my steps yourself. Press {P} and I'll read them out to you.",
      teachingOff: "My teaching is switched off, so I've got nothing to say yet.",
      switchOn: "Switch it on",
      done: "{→} and {←} move through my steps, {↓} and {↑} through the slides. Press {P} if you'd rather go at your own pace.",
    },
    ask: {
      task: "Stop me whenever you like: press {/} and type, hold {V} and talk, or grab me with the mouse and drop me on the drawing. I'll explain the part you drop me on.",
      /** The card's button drops him on the drawing for them. */
      drop: "Drop me on the drawing",
      /** Still on slide 1: the question to try is about the drawing on slide 2. */
      before: "Next I'll show you how to stop me. Let's do it on slide 2, where the drawing of the heart is.",
      toSlide: "Take me to slide 2",
      hint: "The quickest way: press {/}, type your question and press Enter.",
      waiting: "I'm thinking about your question. My answer comes right here on the slide.",
      failed: "Your question didn't come through. Ask it again.",
      done: "I stop as soon as you start, answer you right here, and then go back to where I was by myself.",
      /** In Step mode the answer waits for Resume. */
      doneStep: "I stop as soon as you start and answer you right here. When you've read it, press Resume next to me and I'll go back to where I was.",
    },
    board: {
      task: "This slide has a board of its own, a canvas where I can put things for you. Ask me to open it: hold {V} and say \"open my board\", press {/} and type it, or press the button.",
      /** Not on slide 2, where the board is. */
      elsewhere: "Your board is on slide 2, the one with the four chambers.",
      toSlide: "Take me to slide 2",
      /** The button asks him for them, in these words. */
      open: "Open my board",
      ask: "Open my board",
      hint: "No microphone? Press Open my board below and I'll take it as if you'd asked me.",
      waiting: "I'm opening your board.",
      failed: "That didn't come through. Ask me again, or press the button.",
      done: "That's your board for this slide. It stays here, and I'll open it again whenever you ask.",
    },
    make: {
      task: "On the board you can ask me for things. Hold {V} and say \"show me the heart in 3D\" or \"show me a picture of it\", or press a button.",
      threeD: "Show it in 3D",
      askThreeD: "Show me the heart in 3D",
      picture: "Show me a picture",
      askPicture: "Show me a picture of the heart",
      /** They asked for the picture first: the 3D heart is what the next step uses. */
      after: "That's a picture on your board. Now ask me for the heart in 3D.",
      hint: "No microphone? Press Show it in 3D and I'll take it as if you'd asked me.",
      done: "That's a 3D lab. It's live: you can turn it, cut it and tap it.",
    },
    return: {
      task: "Turn the heart round and cut it open with the slider. When you're done, press Back to the slide at the top.",
      hint: "Back to the slide is the button at the top right of the board.",
      done: "We're back on the slide, and I go on from where I stopped.",
    },
    game: {
      task: "I can turn any slide into a game. Hold {V} and say \"let me practise the order\", or press {/} and type it.",
      make: "Make me a game",
      ask: "Let me practise the order",
      elsewhere: "I can turn any slide into a game. Let's try it on slide 3, the one with the two loops.",
      toSlide: "Take me to slide 3",
      hint: "No microphone? Press {/} and type: let me practise the order.",
      /** He asked before making it: the game is one of the offers in his bubble. */
      pick: "Pick the game in my bubble and I'll make it for you.",
      waiting: "I'm making your game. It takes a little while, so keep listening if you like.",
      ready: "Your game is ready. Open it from my bubble.",
      playing: "Put the cards in the right order. If one goes in the wrong place, you'll see why.",
      done: "Any slide can become a game or a quiz like this one, and I make new slides whenever you need them.",
    },
    map: {
      task: "Press {T} for the map of your course: every slide, and the ones I've made for you along the way.",
      open: "Show me the map",
      hint: "T opens it and closes it. The button with the branches at the bottom does the same.",
      done: "Click any slide on the map to go there. Press {T} again to close it.",
    },
    import: {
      task: "That's how I work. Now try it with something of your own: slides, a PDF, a Word file, or text that you paste.",
      add: "Add my slides",
      finishHere: "Finish here",
      home: "Drop your file on this box, or click it to choose one. Then press Create course.",
      elsewhere: "Your slides go in a new course. You make one on the My courses page.",
      goHome: "Go to My courses",
      course: "Drop your .pptx or .html files on the Add slides box, or click it to pick them.",
      done: "I'm reading your slides now. When they're ready, press Start studying.",
    },
    /** The short one, on the slide they're on (lib/tour/quick.ts). */
    quick: {
      again: "Show me the buttons",
      finished: "That's all you need. The settings have this again, and the long tour too.",
      left: "The settings have this again whenever you want it.",
      long: "Take the long tour",
      pause: {
        task: "I talk and point, and you listen. Press {Space} and I'll stop.",
        hint: "Space is the long key at the bottom of your keyboard. The pause button by my words does the same.",
        done: "Now I wait for you. {→} and {←} go through my steps, {↓} and {↑} through the slides.",
      },
      box: {
        /** `thing`: a part of their slide, in quotes, or the words below. */
        task: (thing: string) => `When something isn't clear, press {/} and ask me. Or pick me up and drop me on ${thing}.`,
        anything: "anything on the slide",
        hint: "The yellow Ask button at the bottom opens it too.",
        done: "I answer you right here. You can also hold {V} and just say it.",
      },
      map: {
        task: "{T} opens the map of this course, so you can see where you are.",
        hint: "The Map button at the bottom does the same.",
        done: "Click any slide to go there. {T} closes it again.",
      },
      on: {
        task: "Those are the buttons. Press {Space} and I'll go on with this slide.",
        hint: "The play button by my words does the same.",
      },
    },
    /** The lines above that name a key or the mouse, for somebody with a finger (lib/tour/words.ts). */
    touch: {
      quick: {
        pause: {
          task: "I talk and point, and you listen. Press the pause button by my words and I'll stop.",
          hint: "It's the button with the two bars, right under what I say.",
          done: "Now I wait for you. The arrows by my words go from step to step.",
        },
        box: {
          task: (thing: string) => `When something isn't clear, press Ask. Or drag me onto ${thing}.`,
          hint: "Ask is the yellow button in the bar at the bottom.",
          done: "I answer you right here. You can type or talk.",
        },
        map: {
          task: "The button with the branches opens the map of this course, so you can see where you are.",
          hint: "It's in the bar at the bottom.",
          done: "Tap any slide to go there. The same button closes it again.",
        },
        on: { task: "Those are the buttons. Press play by my words and I'll go on with this slide." },
      },
      listen: {
        task: "I'll talk you through these slides. Press Start when you're ready.",
        hint: "The play button by my words starts me too.",
        listening: "The arrows by my words go from step to step. The ones at the bottom go from slide to slide.",
        stepMode: "Right now you go through my steps yourself. Press the play button in the bar at the bottom and I'll read them out to you.",
        done: "If you'd rather go at your own pace, press the first button in the bar at the bottom. Then I wait for you after each step.",
      },
      ask: {
        task: "Stop me whenever you like. Press Ask to type or talk, or drag me onto the drawing.",
        drop: "Drop me there",
        hint: "The quickest way: press Ask, type your question and send it.",
        done: "I answer you right here, and then I go back to where I was by myself.",
        doneStep: "When you've read my answer, press Resume next to me and I'll go back to where I was.",
      },
      board: {
        task: "This slide has a board, where I can put things for you. Open it, or press Ask and say \"open my board\".",
        hint: "Press Open my board below and I'll take it as if you'd asked me.",
      },
      make: {
        task: "On the board you can ask me for things. Press a button, or tap me and ask for the heart in 3D.",
        picture: "Show a picture",
        hint: "Press Show it in 3D and I'll take it as if you'd asked me.",
      },
      return: {
        task: "Turn the heart round and cut it open. When you're done, the button at the top right takes you back to the slide.",
        hint: "Press the button with the ring at the top right.",
      },
      game: {
        task: "I can turn any slide into a game. Press the button, or press Ask and say \"let me practise the order\".",
        hint: "Press Make me a game and I'll take it as if you'd asked me.",
      },
      map: {
        task: "The button with the branches opens the map of your course: every slide, and the ones I've made for you.",
        hint: "Press Show me the map and I'll open it for you.",
        done: "Tap any slide on the map to go there. The button with the branches closes it again.",
      },
      import: {
        home: "Tap this box to choose a file. Then press Create course.",
        course: "Tap the Add slides box to choose your .pptx or .html files.",
      },
    },
  },
} as const;

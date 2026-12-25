// COPY: everything he says and asks in here is read and heard by students. "VLAs in one sitting" (samples/vla-deck.html), for people
// who know a bit about machine learning. The facts are the deck's own; what isn't on its slides is in `beyond` and comes from the
// papers it names: RT-2, FAST, π0, π0.5, π*0.6 and DreamZero.
import type { NotedQuestion } from "../types";
import type { Kept } from "./index";
import { asks, finds, says } from "./write";

/* ---------- 1 A VLA is a vision-language model that also writes motor commands ---------- */

const web: NotedQuestion = {
  use: "first",
  ask: "The model inside this robot learned from web pages and pictures. There are hardly any robot movements in those. What good are they to it?",
  working: "The order names things: dishes, a sink. To follow it, the robot has to recognise them and know that dishes go into the sink. The web is full of that knowledge. How to move an arm isn't in there and has to come from robot data.",
  right: { label: "It knows what things are", reply: "Yes. Dishes, sinks and what goes where: all of that is in there. Only the moving is missing." },
  wrong: [
    { label: "It has copied moves from videos", belief: "Somebody who has seen a movement can do it.", nudge: "Seeing an arm move doesn't tell you the angle of a single joint. What else is in all those pages?" },
    { label: "It makes the model faster", belief: "More training means a quicker model.", nudge: "The model stays the same size, so it takes just as long. What does it know now that helps in a kitchen?" },
  ],
};
const movedPlate: NotedQuestion = {
  use: "fresh",
  ask: "The robot has just decoded a chunk. A moment later somebody moves the plate it's reaching for. What does it take to still get the plate?",
  working: "The chunk is a list of joint angles. They were worked out from a picture in which the plate was in its old place, and nothing in the list knows about plates. So the arm goes on to the old place until the robot takes a new picture and decodes a new chunk.",
  right: { label: "A new look and a new chunk", reply: "Yes. The old chunk is only a list of angles, and they lead to where the plate was." },
  wrong: [
    { label: "Nothing, the targets follow the plate", belief: "A target is a thing in the room.", nudge: "Each target is an angle of a joint. Does an angle know that the plate has moved?" },
    { label: "A chunk with more steps in it", belief: "A longer plan can deal with more.", nudge: "More steps from the same old picture still lead to the same old place. What's out of date here?" },
  ],
};

/* ---------- 2 Robot control became next-token prediction once actions had a tokenizer ---------- */

const neighbours: NotedQuestion = {
  use: "first",
  ask: "The joint's angle is written down 50 times a second, each time as one token. How will two tokens next to each other usually compare?",
  working: "A fiftieth of a second is 20 milliseconds. A joint hardly turns in that time, so the angle falls into the same bin, or the one next to it. Two neighbouring tokens are nearly always the same.",
  right: { label: "They're nearly always the same", reply: "Yes. In a fiftieth of a second a joint hardly moves." },
  wrong: [
    { label: "They're far apart, because the arm moves", belief: "A moving arm changes a lot from one reading to the next.", nudge: "It does move. But how far does it get in a fiftieth of a second?" },
    { label: "They have nothing to do with each other", belief: "Tokens are like words, each one its own thing.", nudge: "They're readings of the same joint, taken right after each other. How much can change in between?" },
  ],
};
const shaking: NotedQuestion = {
  use: "fresh",
  ask: "Now the joint has to shake fast and unevenly, as you do when you sift flour. What happens to FAST's short list of numbers?",
  working: "The list says how much of each swing, from slow to fast, is in the curve. A smooth curve only has slow ones, so the rest are zero. Uneven, fast shaking has many different fast swings in it, and each needs a number that isn't zero. So the list gets longer.",
  right: { label: "It gets longer", reply: "Yes. Every fast swing in the movement needs a number of its own, so there are fewer zeros." },
  wrong: [
    { label: "It stays at six", belief: "FAST always writes six numbers.", nudge: "Six was enough for this smooth curve. What's in a shaky one that isn't in a smooth one?" },
    { label: "It gets shorter", belief: "The numbers measure how big the movement is.", nudge: "The movement is small, that's true. But the numbers stand for how many different swings are in it." },
  ],
};

/* ---------- 3 Three shifts in four years ---------- */

const copying: NotedQuestion = {
  use: "first",
  ask: "Take a robot that has only learned from recordings of people steering it. What can't it get from those?",
  working: "It learns to do what the people did. Its movements, its speed and also its mistakes are theirs. Nothing in the recordings shows a better way than the people knew. For that it has to try things and find out what works.",
  right: { label: "A way that's better than theirs", reply: "Yes. It copies them, so their speed and their mistakes are as good as it gets." },
  wrong: [
    { label: "How to move smoothly", belief: "Only a machine can teach smooth movements.", nudge: "People steer it quite smoothly, and it can copy that. What isn't in any of the recordings?" },
    { label: "What the things look like", belief: "Recordings only hold the arm's angles.", nudge: "The cameras are recorded as well, so it sees all of that. Could it ever get better than the people?" },
  ],
};
const mixed: NotedQuestion = {
  use: "fresh",
  ask: "Somebody builds a robot that still writes its actions as tokens and learns from its own mistakes every night. Can that work?",
  working: "How actions are written is one question, and what the robot learns from is another. A model that writes tokens can be told which of its tries went well, as language models are. So the two can be combined, and a new shift doesn't undo the one before.",
  right: { label: "Yes, those are two separate things", reply: "Right. How it writes an action and what it learns from can be chosen one by one." },
  wrong: [
    { label: "No, tokens belong to 2023", belief: "Each shift replaced the one before.", nudge: "The years say when an idea arrived. Does the third idea need the second one to work?" },
    { label: "No, only flows can learn from mistakes", belief: "Learning on the job is something that flows can do.", nudge: "Language models write tokens, and they are trained on how good their answers were. So what follows?" },
  ],
};

/* ---------- 4 π0.5 thinks in words, then moves in flows ---------- */

const subtask: NotedQuestion = {
  use: "first",
  ask: "It's told to clean the bedroom. Before it moves, it writes itself a smaller order: pick up the pillow. What does it need that for?",
  working: "Cleaning a bedroom takes many movements, and which one comes first depends on what is lying around. The part that moves only plans about a second ahead. So something has to turn the big order into one that can be done right now with what the cameras see.",
  right: { label: "It can act on that right away", reply: "Yes. A pillow is something it can see and reach for. A clean bedroom isn't." },
  wrong: [
    { label: "So that people can read along", belief: "The words are only there for us.", nudge: "It's handy for us, but the robot would write it with nobody watching. Which part of the model reads it next?" },
    { label: "The motors only take short orders", belief: "The words themselves go to the motors.", nudge: "No words ever get to the motors, they get joint angles. So who is it that needs a clear, small job?" },
  ],
};
const bigOnly: NotedQuestion = {
  use: "fresh",
  ask: "Suppose you take the small action expert out and let the big model do all ten steps of every chunk. What would you notice first?",
  working: "The big model has about 2 billion parameters and the action expert 300 million, so one step costs about seven times as much. Every chunk takes ten steps. The arm would wait much longer for each chunk.",
  right: { label: "The arm waits longer for each chunk", reply: "Yes. Each of the ten steps would cost about seven times as much." },
  wrong: [
    { label: "It would forget the order", belief: "The small part is there to remember the task.", nudge: "The order is read by the big one anyway. Think of what ten steps cost in a model that's seven times bigger." },
    { label: "Nothing, ten steps are ten steps", belief: "The size of a model doesn't matter for its speed.", nudge: "The number of steps stays the same. But how much work is one step in a model with 2 billion parameters?" },
  ],
};

/* ---------- 5 π0.5 learns in tokens, then acts in flows ---------- */

const twoWays: NotedQuestion = {
  use: "first",
  ask: "First it's trained to write its actions as tokens. Later it gets a part that makes them with flows. Why not use the same way for both?",
  working: "Two slides ago: training with FAST tokens goes up to five times faster, and flows need no token-by-token decoding. So tokens are better while it learns, and flows are better while it moves.",
  right: { label: "Tokens train fast, flows run fast", reply: "Yes. Each is used where it's the quicker one." },
  wrong: [
    { label: "Tokens are for text, flows for moving", belief: "In the first stage it only learns words.", nudge: "Look at the first stage again: it writes action tokens too. What was good about those, two slides ago?" },
    { label: "Flows are only there to fix mistakes", belief: "The second stage corrects what the first got wrong.", nudge: "The flow part makes the whole movement by itself. What takes long when you write token by token?" },
  ],
};
const ownKitchen: NotedQuestion = {
  use: "fresh",
  ask: "You leave out all the other robots and the web, and train only on your own robot in your own flat. Where does it go wrong first?",
  working: "In your own flat it has seen everything, many times. It moves with its own arm, which it has practised. What it has never seen is another flat with other furniture and other cups. The other data was there for that.",
  right: { label: "In somebody else's flat", reply: "Yes. It has never seen another sofa or another sink, and nothing told it that they exist." },
  wrong: [
    { label: "At moving its own arm", belief: "It learns to move from the other robots.", nudge: "Its own arm is what it has practised most. What has it never seen?" },
    { label: "In your own flat", belief: "Less data is worse everywhere.", nudge: "It knows every corner of that one. Where would things look different from all it has seen?" },
  ],
};

/* ---------- 6 In 2026 the question moved ---------- */

const faster: NotedQuestion = {
  use: "first",
  ask: "Your robot folds boxes without a mistake, but slowly. It has learned from people who steered it. You want it to get faster. What do you give it?",
  working: "It copies the people who steered it, and steering a robot is slow. More of the same recordings teach the same speed. To get faster than they were it has to try for itself and be told which tries went well.",
  right: { label: "Its own tries, with marks for good ones", reply: "Yes. Then it can find a quicker way than the one it was shown." },
  wrong: [
    { label: "More recordings of the same people", belief: "More data always helps.", nudge: "How fast are the people in those recordings? It'll learn to be just as fast as they are." },
    { label: "A better description of a box", belief: "It's slow because it doesn't understand the job.", nudge: "It never makes a mistake, so it knows what a box is. What it lacks is a quicker way of moving." },
  ],
};
const pile: NotedQuestion = {
  use: "fresh",
  ask: "DreamZero imagines the next moments as a video while it picks its movement. Which new job does that help with most?",
  working: "A video of the next moments shows how things move: what falls, slides or bends. That matters where one movement sets off others. Words in another language or a list of where things belong need knowledge about meaning, and a film of the next second doesn't add that.",
  right: { label: "Pulling a box out of a pile", reply: "Yes. It has to see coming what will slide once that box is gone." },
  wrong: [
    { label: "Taking an order in another language", belief: "A newer model is better at everything.", nudge: "That is about words, and a language model is good at it already. When does it help to see what comes next?" },
    { label: "Knowing which bin the glass goes in", belief: "Imagining a scene means knowing what things are for.", nudge: "That's a rule you know or don't. Which job depends on how things fall and slide?" },
  ],
};

/* ---------- 7 The tradeoff ---------- */

const twoJobs: NotedQuestion = {
  use: "first",
  ask: "One robot is to tidy a stranger's living room. The other pushes the same plug into the same socket all day, with half a millimetre to spare. Which job is for a VLA?",
  working: "In the living room everything is new, and the robot has to know what is rubbish and what isn't. A VLA brings that from the web. The plug is always the same, so there's nothing to recognise, but it needs an exact hand, and a VLA doesn't guarantee that.",
  right: { label: "The living room", reply: "Yes. Everything there is new, and that is what a VLA is good at." },
  wrong: [
    { label: "The plug, it needs more skill", belief: "The cleverest model gets the most difficult movement.", nudge: "It needs a very exact hand, but it's the same every time. In which job is there something to understand?" },
    { label: "Both, it's the newest kind of robot", belief: "A VLA replaces every other way to steer a robot.", nudge: "One of these jobs never changes. What would it do there with all it knows about the world?" },
  ],
};
const bumped = {
  right: "Yes. It's still playing the chunk from before the bump, because the next one takes time to work out.",
  wrong: "Its hand is exact enough and it knows what a table is. It just reacts too late. Which line on the slide is about time?",
};

export const vlas: Kept[] = [
  {
    title: "A VLA is a vision-language model that also writes motor commands",
    notes: {
      why: "Robot data is slow and expensive to collect, because somebody has to steer a real robot for hours. Knowing what things are and what people mean is already in models that learned from the web. So you take one of those and only teach it the part that's missing: moving.",
      everyday: "Somebody who has cooked all their life moves into a new kitchen. They know what a sink and a pan are for, and only have to get used to where to reach.",
      mistake: { mistake: "They think a joint target is a thing, such as the plate.", belief: "A target is what you aim for.", shows: "Move the plate after the chunk was decoded, and the arm still goes to the old place." },
      terms: [{ term: "token", means: "a small piece of text, picture or movement, written as a number" }, { term: "backbone", means: "the big model that was trained before, on which the rest is built" }, { term: "joint state", means: "the angle of every joint right now" }, { term: "chunk", means: "the joint angles for the next short while, written in one go" }],
      before: ["A language model writes one token after the other", "A robot moves by setting the angles of its joints"],
      questions: [web, movedPlate],
      beyond: ["robot data is slow and expensive to collect", "why it writes a whole chunk at once"],
    },
    lesson: [
      says("Say this to a robot that has never been in your kitchen.", "8 “put the dishes in the sink”", { face: "curious", auto: true }),
      asks(web),
      says("It brings along what a dish is, what a sink looks like and that one goes into the other. Teaching it that with a real robot would take somebody years of steering.", "10 VLA VLM backbone", { added: "teaching that with a robot takes years" }),
      says("What's left to learn is the moving. For that, words, pictures and the angles of its joints are all cut into tokens, small pieces that each get a number. Then one model can read them in a row.", "9 tokenize"),
      says("Out comes a chunk: the angles of every joint for the next short while. It's written in one go, because the model is too slow to be asked before each tiny movement.", "14 next H joint targets", { added: "why it writes a whole chunk" }),
      asks(movedPlate, null, "Your turn. The robot has just decoded a chunk, and then somebody moves the plate it's reaching for. What does it take to still get the plate?"),
      says("A language model only ever writes tokens, though. How do you write down the bend of an elbow with those?", null, { face: "curious" }),
    ],
  },
  {
    title: "Robot control became next-token prediction once actions had a tokenizer",
    notes: {
      why: "A model learns from what it can't guess yet. With one token for every tiny step the next token is nearly always the same as the last, so copying is a good guess and there's little left to learn from. FAST writes down the shape of the whole curve, so every number says something new.",
      everyday: "Describing a hill: you could give its height at every step, or say that it goes up gently, has one dip and comes down. The second is shorter, and every word counts.",
      mistake: { mistake: "They think fewer numbers must mean a rougher movement.", belief: "50 numbers say more than 6.", shows: "The six numbers give back nearly the same curve, because the other 44 would have been close to zero." },
      terms: [{ term: "bins", means: "a range of values cut into boxes, and you only write down which box" }, { term: "DCT", means: "a sum that splits a curve into slow and fast swings" }, { term: "flow", means: "a way to turn random numbers into a good movement, in small steps" }, { term: "high-frequency", means: "read or changing many times a second" }],
      before: ["A language model predicts the next token", "A chunk is the joint angles for the next short while"],
      questions: [neighbours, shaking],
      beyond: ["why bins are poor at 50 steps a second: copying the last token is a good guess", "how a flow starts from random numbers"],
    },
    lesson: [
      says("This is one joint, moving through 50 tiny steps. You could write down each of them.", "6 one joint · 50 steps", { face: "curious", auto: true }),
      asks(neighbours, "9 bins"),
      says("They're nearly always the same. So the model can guess the next one by copying the last, and while it does that it learns next to nothing about moving.", "13 poor on high-frequency data", { added: "why bins do poorly", face: "puzzled" }),
      says("FAST looks at the whole curve and asks how much slow swing and how much fast swing is in it. That's the DCT. In a smooth movement most of the answers are zero, so there's little to write.", "15 FAST"),
      says("The third way leaves tokens out. The model starts with 50 random numbers and pushes them, a little at a time, until they are a movement. Those pushes are the flow.", "21 flow", { added: "it starts with random numbers" }),
      asks(shaking, "17 6"),
      says("So there were three ways to write a movement, and each had its time. What did people work on once that was solved?", null, { face: "curious" }),
    ],
  },
  {
    title: "Three shifts in four years: actions as text, actions as flows, policies that learn on the job",
    notes: {
      why: "Each shift took away what held robots back just then. First they couldn't make sense of an order, so a model that had read the web was put in charge. Then their movements were clumsy, so actions became smooth numbers. Then they were only as good as the people they copied, so they began to learn from their own tries.",
      everyday: "Learning to drive: first you understand the signs, then you stop jerking the wheel, and then you get better by driving, long after the lessons are over.",
      mistake: { mistake: "They read the timeline as if every new model replaced the one before.", belief: "Newer means the old idea is gone.", shows: "The next slides: π0.5 uses tokens and flows in the same model." },
      terms: [{ term: "policy", means: "the program that turns what a robot sees into what it does" }, { term: "RL", means: "learning by trying, with a score for how well it went" }, { term: "cross-embodied", means: "from many robots with different bodies" }, { term: "world action model", means: "a model that predicts what will happen next together with the movement" }],
      before: ["Actions can be written as bins, as FAST tokens or as flows"],
      questions: [copying, mixed],
      beyond: ["a robot that copies people can't get better than they are"],
    },
    lesson: [
      says("There are nine names in here, and you don't have to learn any of them.", "4 Timeline of VLA milestones", { face: "curious", auto: true }),
      asks(copying, null, "Start at the end instead. Take a robot that has only learned from recordings of people steering it. What can't it get from those?"),
      says("It can never get better than they are. That's what the last stretch is about: a policy, the program that decides what the robot does, now goes on learning from its own tries.", "10 policies that improve", { added: "why copying has a limit" }),
      says("The two shifts before it had simpler reasons. In 2023 robots didn't understand what you wanted, so people took a model that had read the web and let it write the actions as text.", "6 actions as text"),
      says("Then they understood, but text is a clumsy way to write a movement. So the actions turned into plain numbers that can change as smoothly as an arm does.", "8 actions as flows"),
      asks(mixed, null, "Now one for you. Somebody builds a robot that still writes its actions as tokens, and it learns from its own mistakes every night. Can that work?"),
      says("One of the nine puts two of these ideas into a single model: it thinks in words and moves in flows. How do they get along in there?", "24 π0.5", { face: "curious" }),
    ],
  },
  {
    title: "π0.5 thinks in words, then moves in flows — inside one 3.3B-parameter model",
    notes: {
      why: "Understanding a room and moving an arm have different needs. Understanding takes a big model, but once per picture is enough. Moving takes ten rounds for every chunk, so each round has to be cheap. That's why a big model reads once and keeps its notes, and a small one uses those notes ten times.",
      everyday: "A head chef reads the order once and calls out one small job. The cook at the stove makes a hundred quick movements for it and never reads the order.",
      mistake: { mistake: "They think the words of the subtask are sent to the arm.", belief: "The robot obeys sentences.", shows: "What goes to the motors at the end is a list of joint angles, 50 times a second." },
      terms: [{ term: "Gemma 2B", means: "the big part, a language model with 2 billion parameters" }, { term: "KV", means: "what the big model worked out while reading, kept to be looked up" }, { term: "action expert", means: "the small part that makes the movement" }, { term: "PD control", means: "a simple rule that pulls each joint towards its target" }],
      before: ["A flow turns random numbers into a movement in ten steps", "A chunk is the joint angles for the next short while"],
      questions: [subtask, bigOnly],
      beyond: ["the big model reads once and the small one looks its results up in every step"],
    },
    lesson: [
      says("No motor in the world knows what to do with this.", "17 “clean the bedroom”", { face: "curious", auto: true }),
      asks(subtask, "28 subtask"),
      says("There are a hundred movements hidden in a clean bedroom. A pillow is one thing that it sees and can reach for now, so the part that moves gets a job it can do.", "27 pillow"),
      says("KV is the big model's notes. It reads the pictures and the order once and keeps what it worked out, so that the small model can look it up without reading everything again.", "29 KV", { added: "what KV is for" }),
      says("The small one makes the movement. It begins with noise, which is random numbers, and improves it ten times. It's about seven times smaller, so ten rounds don't take long.", "31 action expert 300M", { added: "about seven times smaller" }),
      asks(bigOnly, null, "Now you. Suppose you take the small one out and let the big model do all ten steps of every chunk. What would you notice first?"),
      says("The arm follows the chunk 50 times a second, the cameras look again, and it all starts over. But who taught the model to do this, and on which robot?", "36 next observation", { face: "curious" }),
    ],
  },
  {
    title: "π0.5 learns in tokens, then acts in flows — and most of its data is not its own robot",
    notes: {
      why: "What makes a robot fail in a new home is everything it has never seen there. One robot can't be driven through thousands of homes, but other robots, web pictures and labelled videos already cover them. So a little of the training is about its own arm, and most of it is about the world.",
      everyday: "You learn your own car in a few hours. What makes you a safe driver is all the streets you've seen, also from the passenger seat and in other cars.",
      mistake: { mistake: "They think data from other robots is no use, because their arms are different.", belief: "You can only learn from a body like your own.", shows: "The cups, doors and beds in those recordings look the same, whichever arm reaches for them." },
      terms: [{ term: "α", means: "how much the mistakes of the flow part count in the training" }, { term: "FAST", means: "the short way to write a movement as tokens" }, { term: "random init", means: "it starts out knowing nothing" }, { term: "OXE", means: "a shared collection of recordings from 22 kinds of robots" }],
      before: ["FAST tokens train up to five times faster", "Flows need no token-by-token decoding"],
      questions: [twoWays, ownKitchen],
      beyond: [],
    },
    lesson: [
      says("This model learns in one language and works in another.", "1 π0.5 learns in tokens", { face: "curious", auto: true }),
      asks(twoWays, "11 next-token on text"),
      says("Tokens are what a language model knows best, so it learns up to five times faster with them. But an arm that's moving can't wait while they're written out one by one. Flows work on the whole chunk at once.", "11 next-token on text"),
      says("So the flow part joins in the second stage, and it starts out knowing nothing. α says how much its mistakes count: 0 while it isn't there yet, and then 10.", "31 next-token + α"),
      says("Here's the odd one. Only about one example in forty comes from the robot it's for. The rest shows it other homes and other arms, because it can't have seen your kitchen before.", "12 2.4% target robot", { face: "puzzled" }),
      asks(ownKitchen, null, "Now turn it round. You leave all of that out, and train only on your own robot in your own flat. Where does it go wrong first?"),
      says("After all these steps the robot goes to work. Does it get any better there, or is it done learning?", null, { face: "curious" }),
    ],
  },
  {
    title: "In 2026 the question moved from “does it generalize” to “can it improve, be steered, and model physics”",
    notes: {
      why: "Once a robot can do a new job at all, other things bother you: it's slow, you can't tell it how to do it, and it doesn't see coming what will fall over. Each of the three answers one of these, and each does it by giving the model something recordings of people don't have.",
      everyday: "A new colleague who has understood the job: now you want them to get quicker by themselves, to listen when you ask for care, and to see that the stack is about to fall.",
      mistake: { mistake: "They compare the numbers on the cards with each other.", belief: "Twice as good is twice as good.", shows: "One counts finished jobs per hour, another counts new tasks that worked, and each team measured on its own robots." },
      terms: [{ term: "rollouts", means: "the robot's own tries, each from start to end" }, { term: "throughput", means: "how many jobs it finishes in an hour" }, { term: "subgoal images", means: "pictures of how it should look in between" }, { term: "world action model", means: "a model that imagines the next moments and picks a movement to go with them" }],
      before: ["A robot that copies people can't get better than they are"],
      questions: [faster, pile],
      beyond: ["the teams measured these results themselves, on tasks they chose"],
    },
    lesson: [
      says("Your robot folds boxes and never makes a mistake, but it's slow.", "5 improve", { face: "curious", auto: true }),
      asks(faster, null, "It has learned from people who steered it, and you want it to get faster than that. What do you give it?"),
      says("It has to practise. Each try of its own, from start to end, is a rollout. It's told which ones went well, and a person takes over when it gets stuck, so it can find a quicker way than theirs.", "8 RL on its own rollouts"),
      says("The second question is how you talk to it. So far you said what you want. Now you can also say how, such as quickly or with care, or show it a picture of the step in between.", "13 prompts say how"),
      says("The third kind imagines the next moments as a short film and picks its movement to go with it. It learned that from ordinary videos, in which things fall and slide all the time.", "17 model physics", { added: "what it learned from videos" }),
      says("Be careful with the big numbers. The teams measured them on their own robots, with tasks they chose. So they show what's possible, and others still have to repeat it.", "19 >2× on unseen", { face: "puzzled", added: "who measured the numbers" }),
      asks(pile, null, "One for you alone. DreamZero is the one that imagines the film. Which new job does that help with most?"),
      says("That's a lot of progress in one year. When would you still leave a VLA out of your robot?", null, { face: "curious" }),
    ],
  },
  {
    title: "A VLA buys semantic generalization and pays for it in latency and precision",
    notes: {
      why: "What makes a VLA good at new things is its size, and its size is what makes it slow. And it learned by copying many people on many robots, which gives it a feeling for what to do but no guarantee that the hand ends up within half a millimetre.",
      everyday: "Asking a very well-read friend for help with a move: they know where everything belongs, but you wouldn't let them thread a needle against the clock.",
      mistake: { mistake: "They think the biggest model is the best choice for every robot.", belief: "More knowledge helps with everything.", shows: "Pushing the same plug into the same socket all day: there's nothing to know, and a simple controller is faster and more exact." },
      terms: [{ term: "semantic", means: "about what things mean and what they're for" }, { term: "latency", means: "the wait between seeing something and moving" }, { term: "contact precision", means: "how exactly the hand meets the thing it touches" }, { term: "chunking", means: "writing many steps of the movement at once" }],
      before: ["A VLA is trained on the web and on many robots", "It writes its movements in chunks"],
      questions: [twoJobs],
      beyond: ["a simple controller is better where nothing ever changes"],
    },
    lesson: [
      says("Two robot jobs are waiting, and only one of them is for a VLA.", null, { face: "curious", auto: true }),
      asks(twoJobs, null, "One is to tidy a stranger's living room. The other is to push the same plug into the same socket all day, with half a millimetre to spare. Which one is it?"),
      says("Tidying is full of questions about meaning. Is this rubbish or a toy, and where does it go? Nobody can program all of that, and a VLA has read about it.", "8 inherited from web"),
      says("With the plug there is nothing to find out. It only takes a very exact hand, and that's the one thing nobody can promise you with a VLA. A simple controller does it better.", "13 contact precision", { added: "a simple controller is better there" }),
      finds("Now you. Somebody bumps the table, and the robot carries on for a moment as if nothing had happened. Which of the two prices is it paying? Tap it.", "11 latency — billions", bumped.right, bumped.wrong),
      says("So before you choose a robot's brain, ask what is missing: knowing what things are, or a quick and exact hand. You can now answer that for any job somebody describes to you.", "16 Use a VLA when", { face: "pleased" }),
    ],
  },
];

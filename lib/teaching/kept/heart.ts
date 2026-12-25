// COPY: everything he says and asks in here is read and heard by students. "The heart and circulation" (samples/heart-deck.html),
// biology for Year 10. The facts are the deck's own, from the sources on its last slide; what isn't on its slides is in `beyond`,
// and OpenStax Anatomy and Physiology 2e, chapters 18 to 20, has it.
import type { NotedQuestion } from "../types";
import type { Kept } from "./index";
import { asks, finds, rings, says } from "./write";

/* ---------- 1 The heart and circulation ---------- */

const twoPumps: NotedQuestion = {
  use: "first",
  ask: "You have one heart, and it's made of two pumps. What do you think the second one is for?",
  working: "Blood has to fetch oxygen in the lungs and then bring it to the rest of the body. Those are two different trips, and each needs a push of its own. Both pumps work with every beat.",
  right: { label: "It sends blood somewhere else", reply: "Yes. Each pump has its own trip to look after." },
  wrong: [
    { label: "It's a spare, in case one stops", belief: "The two pumps do the same job, like a pair of kidneys.", nudge: "Both of them work with every single beat, so neither is waiting. What could they be sharing out?" },
    { label: "It pulls in the air we breathe", belief: "The heart has a hand in breathing itself.", nudge: "Your chest muscles do that. Both pumps only ever move blood. Where might it have to go?" },
  ],
};
const legDrop: NotedQuestion = {
  use: "fresh",
  ask: "A drop of blood has just left a hard-working leg muscle and is on its way back to the heart. Which colour would the plates give it?",
  working: "A working muscle takes oxygen out of the blood. So the blood that leaves it is poor in oxygen, and the key paints that blue.",
  right: { label: "Blue", reply: "Yes. The muscle has taken oxygen out of it, so it counts as blue here." },
  wrong: [{ label: "Red, like all blood", belief: "The colours show what blood looks like.", nudge: "It does look red. But the colours here stand for oxygen, and it has just been in a hungry muscle." }],
};

/* ---------- 2 Four chambers ---------- */

const mirrored: NotedQuestion = {
  use: "first",
  ask: "The right side of this heart is on the left of the picture. Has somebody mixed up the labels?",
  working: "The picture shows the heart from the front. Whoever looks at it is facing the patient, and the right hand of a person who faces you is across from your left hand. So the patient's right is on the picture's left, and the labels are correct.",
  right: { label: "No, we're facing the patient", reply: "Exactly. It's like the person across the table from you." },
  wrong: [
    { label: "Yes, they should be swapped", belief: "Left and right are always the reader's.", nudge: "Imagine somebody standing in front of you. On which side of you is their right hand?" },
    { label: "No, we see the heart from behind", belief: "Left and right only change over when you look at a back.", nudge: "From behind, their right hand would be on your right. So where must you be standing?" },
  ],
};
const thickWall: NotedQuestion = {
  use: "first",
  ask: "Both ventricles push out the same amount of blood with each beat. So what does the left one do with all that extra muscle?",
  working: "The amount is the same on both sides, so the muscle isn't there to move more blood. The way round the whole body holds blood back far more than the short way through the lungs. To get the same amount through, the left side has to push harder, and that takes more muscle.",
  right: { label: "It pushes harder", reply: "Yes. It's the same amount of blood, and a much harder way to go." },
  wrong: [
    { label: "It holds more blood", belief: "A bigger job means more blood.", nudge: "Both send out the same amount. What is different about the way that the blood has to go?" },
    { label: "It beats more often", belief: "The two sides keep their own time.", nudge: "Both ventricles squeeze at the same moment. So what else can a stronger muscle do?" },
  ],
};
const thickRight: NotedQuestion = {
  use: "fresh",
  ask: "On another patient's scan the right ventricle's wall is nearly as thick as the left one's. Where would you look for the reason?",
  working: "A wall gets thicker when it has to push harder for a long time. The right ventricle pushes blood through the lungs and nowhere else. So something in the lungs must be holding the blood back, such as narrow or stiff vessels.",
  right: { label: "In the vessels of the lungs", reply: "Yes. That's the only way the right side pushes, so something there must be holding the blood back." },
  wrong: [
    { label: "In the vessels of the legs", belief: "Any narrow vessel makes the whole heart work harder.", nudge: "The legs are on the left side's way. Where does the right ventricle send its blood?" },
    { label: "Nowhere, that's how it should be", belief: "Two sides of one heart should look the same.", nudge: "In a healthy heart the left wall is about three times as thick. So what could be making the right side work so hard?" },
  ],
};

/* ---------- 3 Two loops ---------- */

const backAgain: NotedQuestion = {
  use: "first",
  ask: "The muscles are waiting for it. So why does the blood go back to the heart first?",
  working: "In the lungs the blood goes through a huge number of very narrow vessels. That uses up nearly all the pressure that the right ventricle gave it. Without a new push it would hardly move on. So it returns to the heart, and the left ventricle sends it out again.",
  right: { label: "It has lost its push", reply: "Yes. Getting through the lungs has used up the push from the right side." },
  wrong: [
    { label: "It has to be cleaned there", belief: "The heart does something to the blood, like a filter.", nudge: "The heart only moves blood, it doesn't change it. What does blood need to get as far as your feet?" },
    { label: "It has to mix with the other blood", belief: "All the blood meets in the middle of the heart.", nudge: "There's a wall between the two sides, so they never mix. What can the heart give the blood?" },
  ],
};
const oddArtery: NotedQuestion = {
  use: "fresh",
  ask: "Which artery in this drawing carries blood that is poor in oxygen?",
  working: "An artery leads away from the heart. Two of them do here: the aorta to the body and the pulmonary artery to the lungs. The blood on its way to the lungs hasn't fetched its oxygen yet, so it's the pulmonary artery.",
  right: { label: "The pulmonary artery", reply: "Yes. It leads away from the heart, so it's an artery, and its blood is only on the way to fetch oxygen." },
  wrong: [
    { label: "None, arteries are always rich in oxygen", belief: "An artery is a vessel with oxygen-rich blood.", nudge: "The name only says that it leads away from the heart. Which way out goes to fetch oxygen?" },
    { label: "The aorta", belief: "Blood that leaves the heart has given up its oxygen there.", nudge: "Follow it back. The blood in the aorta was in the lungs a moment ago." },
  ],
};

/* ---------- 4 Valves and heart sounds ---------- */

const longGap: NotedQuestion = {
  use: "first",
  ask: "What is going on in the long gap, after dub and before the next lub?",
  working: "Dub comes when the ventricles stop squeezing and relax. The next lub comes when they squeeze again. In between they have to take in the blood for the next beat, which runs down from the atria.",
  right: { label: "The ventricles are filling up", reply: "Yes. They've just relaxed, so blood can run in for the next beat." },
  wrong: [
    { label: "Nothing, the heart is resting", belief: "Without a sound, nothing moves.", nudge: "The muscle does relax then. But the next beat needs something to push out. Where does it come from?" },
    { label: "It's waiting for the blood to come round", belief: "One portion of blood goes round the body and is back for the next beat.", nudge: "A trip round takes about a minute, and there's always blood waiting in the atria. Where does it go now?" },
  ],
};
const murmur: NotedQuestion = {
  use: "fresh",
  ask: "A doctor listens to a heart and hears a whoosh between lub and dub, where it's usually quiet. What could be the reason?",
  working: "Between lub and dub the ventricles are squeezing. The two valves to the atria should be shut then. If one of them doesn't close all the way, blood is pushed back through the gap, and that makes a noise.",
  right: { label: "One of the valves is leaking", reply: "Yes. Blood is pushed back through the gap that's left, and you can hear that." },
  wrong: [
    { label: "The ventricles are filling up", belief: "Blood runs into the ventricles all the time.", nudge: "They fill after dub. Between lub and dub they're squeezing. Which valves should be shut then?" },
    { label: "The blood has too little oxygen", belief: "You can hear how much oxygen blood has.", nudge: "Oxygen makes no sound. Heart sounds come from the valves, so think of what a valve could do wrong." },
  ],
};

/* ---------- 5 Heart rate and exercise ---------- */

const whichMore: NotedQuestion = {
  use: "first",
  ask: "The heart has two ways to send more blood. Look at the bars. Which of the two does more of the work when you run hard?",
  working: "Heart rate goes from about 70 to about 200 beats, which is 200 / 70, nearly 3 times as many. Stroke volume goes from about 70 to about 100 mL, which is 100 / 70, about 1.4 times as much. So most of the extra blood comes from beating faster.",
  right: { label: "Beating faster", reply: "Yes. That one nearly triples, and the other doesn't even double." },
  wrong: [
    { label: "Pushing out more with each beat", belief: "A hard-working heart mostly makes bigger beats.", nudge: "Compare how much each one grows. How many times does 70 go into 200, and how many times into 100?" },
    { label: "Both about the same", belief: "Both bars grow, so both count the same.", nudge: "Both grow, that's right. Now work out how many times bigger each one gets." },
  ],
};
const athlete: NotedQuestion = {
  use: "fresh",
  ask: "Somebody who has trained for years has a resting pulse of 45. At rest they need about 5 litres a minute, like you. About how much does each of their beats push out?",
  working: "Their 5 litres a minute come in only 45 beats, and yours in about 70. So each of theirs has to bring more than your 70 mL: 5,000 mL / 45 is about 110 mL. Training makes the ventricle bigger and stronger.",
  right: { label: "About 110 millilitres", reply: "Yes. Fewer beats have to bring the same 5 litres, and all that training has made the ventricle bigger." },
  wrong: [
    { label: "About 70 millilitres, like yours", belief: "How much a beat brings is the same in everybody.", nudge: "Then 45 beats would bring only about 3 litres. What has to change to get to 5?" },
    { label: "About 45 millilitres", belief: "A slow heart also pumps less each time.", nudge: "That would bring about 2 litres a minute, and they need 5. So should a beat bring more than yours, or less?" },
  ],
};

/* ---------- 6 Cardiac output ---------- */

const rounds: NotedQuestion = {
  use: "first",
  ask: "At rest, all your blood goes through your heart about once a minute. How often is it when you run flat out?",
  working: "Running hard, the heart pumps about 20 litres a minute. An adult has about 5 litres of blood. 20 / 5 = 4, so all of it goes through about four times a minute.",
  right: { label: "About four times", reply: "Yes. That's 20 litres a minute, and you only have about 5." },
  wrong: [
    { label: "Still once", belief: "A trip round the body always takes about a minute.", nudge: "Once a minute is for sitting still. How many litres are pumped when you run, and how many do you have?" },
    { label: "About three times", belief: "Only the faster beat counts.", nudge: "The beat does nearly triple. But each beat also pushes out more, so go by the litres." },
    { label: "About twenty times", belief: "The litres a minute are the rounds.", nudge: "Twenty is the litres. How many litres make one full round?" },
  ],
};
const child: NotedQuestion = {
  use: "fresh",
  ask: "A small child's heart beats 100 times a minute and pushes out 30 millilitres each time. How much is that in a minute?",
  working: "100 beats × 30 mL = 3,000 mL. 1,000 mL are a litre, so that is 3 litres a minute.",
  right: { label: "3 litres", reply: "Yes. A hundred times 30 is 3,000 millilitres." },
  wrong: [
    { label: "130 millilitres", belief: "The two numbers are added.", nudge: "That's the two added up. If one beat brings 30, how much do two beats bring?" },
    { label: "300 millilitres", belief: "The right sum, with a zero lost on the way.", nudge: "Ten beats would bring that much. This heart beats 100 times." },
  ],
};

/* ---------- 7 How we know blood goes round ---------- */

const newBlood: NotedQuestion = {
  use: "first",
  ask: "Take the 5 litres a minute from the slide before. If blood were used up and never came back, how much new blood would you need in a day?",
  working: "5 litres a minute × 60 minutes = 300 litres an hour. 300 × 24 hours = 7,200 litres a day.",
  right: { label: "About 7,000 litres", reply: "Yes. That's 5 litres, times 60 minutes, times 24 hours." },
  wrong: [
    { label: "About 5 litres", belief: "The body makes its blood anew once a day.", nudge: "That's gone after one minute. How many minutes are there in a day?" },
    { label: "About 300 litres", belief: "The sum stops after an hour.", nudge: "That's how much you'd need in one hour. And for the whole day?" },
  ],
};
const elbow: NotedQuestion = {
  use: "fresh",
  ask: "Now press one finger on a vein near your elbow and just leave it there. What does the vein do between that finger and your hand?",
  working: "Blood in the veins of the arm flows from the hand towards the heart. At the finger it can't go on, but more keeps coming from the hand. So the piece between hand and finger fills and stands out, as it does below Harvey's band.",
  right: { label: "It fills up and stands out", reply: "Yes. Blood keeps coming from the hand and can't get past your finger." },
  wrong: [
    { label: "It goes flat", belief: "Blood in a vein comes down from the heart.", nudge: "It would if the blood came down from the elbow. From which side did Harvey's vein fill up again?" },
    { label: "Nothing changes", belief: "Blood in the veins stands still.", nudge: "It's on the move all the time. So what happens when the way on is blocked?" },
  ],
};

export const heart: Kept[] = [
  {
    title: "The heart and circulation",
    notes: {
      why: "Blood has two different jobs one after the other: fetch oxygen in the lungs, then hand it out everywhere else. Each of those trips needs its own push, so there are two pumps, and they share one muscle that squeezes them together.",
      everyday: "A one-way street with two bus lines: one line only goes to the depot to fill up and comes back, the other goes round the whole town. They leave from the same station at the same time.",
      mistake: { mistake: "They say that blood without oxygen is blue.", belief: "The drawings are blue, and the veins on my wrist look blue.", shows: "When blood is taken from a vein in your arm, what runs into the tube is dark red." },
      terms: [],
      before: ["Blood carries oxygen round the body", "Oxygen gets into the blood in the lungs"],
      questions: [twoPumps, legDrop],
      beyond: ["blood poor in oxygen is dark red, not blue", "the heart beats about 100,000 times a day (70 a minute × 1,440)"],
    },
    lesson: [
      says("Your heart will beat about a hundred thousand times today, and you'll hardly notice.", "2 An engraving of the human heart", { face: "curious", auto: true, added: "a hundred thousand beats a day" }),
      asks(twoPumps),
      says("One pump sends blood to your lungs, where it fills up with oxygen. The other sends that blood on to everything else, from your brain down to your toes.", "4 Your heart is two pumps"),
      says("The colours on these plates tell you how much oxygen the blood has with it. Real blood is always red. It only gets darker when it has given its oxygen away.", "5 Red: blood rich", { added: "blood is never blue", face: "puzzled" }),
      finds("One for you. A drop of blood has just left a hard-working leg muscle and is on its way back to the heart. Tap the colour the plates would give it.", "6 Blue: blood poor", "Yes. The muscle has taken oxygen out of it, so it counts as blue here.", "It does look red. But the colours stand for oxygen, and this drop has just been in a hungry muscle."),
      says("So that's two pumps in one muscle. What would you find if you cut it open?", null, { face: "curious" }),
    ],
  },
  {
    title: "Four chambers",
    notes: {
      why: "Both sides push out the same amount of blood with every beat, but the way round the body holds blood back about five times as much as the way through the lungs. So the left ventricle has to make about five times the pressure, and a muscle that pushes harder for years is a thicker one.",
      everyday: "Push the same water through a short, wide pipe and then through a long garden hose with your thumb over the end. It's the same amount of water, but you have to press much harder for the second.",
      mistake: { mistake: "They label the left of the picture as the left side of the heart.", belief: "Left on the page is left in the body.", shows: "Somebody sitting across from you: their right hand is on your left." },
      terms: [{ term: "atria", means: "the two upper rooms of the heart, where blood arrives" }, { term: "ventricles", means: "the two lower rooms of the heart, which push the blood out" }, { term: "Aorta", means: "the big vessel that takes blood from the heart to the body" }],
      before: ["The heart is two pumps", "One pump is for the lungs and one for the rest of the body"],
      questions: [mirrored, thickWall, thickRight],
      beyond: ["both ventricles push out the same amount with each beat", "the left side needs about five times the pressure of the right", "a right ventricle that has to push harder for long gets a thicker wall"],
    },
    lesson: [
      asks(mirrored, "38 ← Patient's right"),
      says("Nobody has mixed them up. You're facing this patient, as if you were about to shake hands, so their right side is across from your left.", "43 Left and right are"),
      rings("Blood arrives in the two rooms at the top, the atria. They only have to pass it down one floor, to the ventricles, and those push it out of the heart.", [["11 Right atrium", "in"], ["12 Left atrium", "in"], ["13 Right ventricle", "out"], ["14 Left ventricle", "out"]]),
      asks(thickWall, "5 Heart muscle", "The left ventricle's wall is about three times as thick as the right one's. Both push out the same amount with each beat. So what is all that muscle for?", { added: "both push out the same amount" }),
      says("It has to push harder. Getting blood round the whole body takes about five times the pressure it takes to get it through the lungs, which are right next door.", "14 Left ventricle", { move: "ring", added: "about five times the pressure" }),
      asks(thickRight, null, "One for you alone. On another patient's scan the right ventricle's wall is nearly as thick as the left one's. Where would you look for the reason?"),
      says("The blood comes in on the right side and leaves from the left. But there's a wall between the two. So how does it get across?", null, { face: "curious" }),
    ],
  },
  {
    title: "Two loops",
    notes: {
      why: "To pick up oxygen the blood has to spread out through millions of very narrow vessels in the lungs, and that uses up nearly all of its pressure. It couldn't get round the body with what is left. So it goes back to the heart for a second push, and that makes two loops.",
      everyday: "A letter that goes through a sorting office: it doesn't fly on from there by itself, another van has to take it further.",
      mistake: { mistake: "They say that arteries carry oxygen-rich blood and veins carry blood that is poor in oxygen.", belief: "Red vessels are arteries and blue ones are veins.", shows: "The pulmonary veins: they lead to the heart, so they're veins, and they carry the freshest blood there is." },
      terms: [{ term: "pulmonary", means: "having to do with the lungs" }, { term: "systemic", means: "having to do with the whole body" }, { term: "Vena cava", means: "the big vein that brings blood back from the body" }],
      before: ["Atria take blood in and ventricles push it out", "The right side serves the lungs, the left side the body"],
      questions: [backAgain, oddArtery],
      beyond: ["the lungs use up nearly all of the pressure from the right ventricle", "arteries lead away from the heart and veins lead to it, whatever they carry"],
    },
    lesson: [
      says("A drop of blood has just filled up with oxygen in here, and your legs are waiting for it.", "9 Lungs, where the blood", { face: "curious", auto: true }),
      asks(backAgain, null, "It could go straight there. So why does it go back to the heart first?"),
      says("It has run out of push. The vessels in the lungs are thinner than a hair, and squeezing through them uses up nearly all the pressure that the right side gave it.", "8 Pulmonary veins", { added: "the lungs use up the pressure" }),
      says("So the left side gives it a second push, and that one has to last all the way to your toes and back.", "14 Left ventricle", { move: "ring" }),
      says("Watch out for the names. An artery leads away from the heart and a vein leads back to it. That's all the word tells you, and it says nothing about the oxygen.", "24 Pulmonary veins", { face: "puzzled", added: "what makes a vessel an artery or a vein" }),
      asks(oddArtery, null, "Now you. Which artery in this drawing carries blood that is poor in oxygen?"),
      says("All the arrows point one way. The heart squeezes from every side, though. What keeps the blood from shooting back where it came from?", null, { face: "curious" }),
    ],
  },
  {
    title: "Valves and heart sounds",
    notes: {
      why: "A valve has no muscle that shuts it. The blood does that: pushed from behind it swings the flaps open, and as soon as the pressure in front is higher it catches them and presses them shut. When a pair shuts, the blood stops with a jolt, and that jolt is the sound.",
      everyday: "A door that only opens outwards. Lean on it from inside and it swings open; a gust of wind from outside slams it, and you hear the slam.",
      mistake: { mistake: "They say lub dub is the sound of the heart muscle squeezing.", belief: "The heart makes the noise when it works.", shows: "The second sound comes just when the muscle lets go. So it can't be the muscle's work that you hear." },
      terms: [{ term: "Tricuspid valve", means: "the flaps between the right atrium and the right ventricle" }, { term: "Mitral valve", means: "the flaps between the left atrium and the left ventricle" }],
      before: ["Blood goes from an atrium to a ventricle and then out of the heart", "The ventricles squeeze and relax with every beat"],
      questions: [longGap, murmur],
      beyond: ["the ventricles fill in the gap after dub", "no muscle shuts a valve", "a valve that leaks can be heard as a whoosh"],
    },
    lesson: [
      says("Tap it on the table: lub dub, pause, lub dub. One of the two gaps is longer.", "34 A heart-sound trace", { face: "curious", auto: true }),
      asks(longGap),
      says("The ventricles have just let go, so blood runs down into them from the atria, ready for the next beat. That takes longer than the squeeze does.", "11 Right atrium", { added: "why the gap after dub is longer" }),
      says("Then they squeeze. The blood is pushed up against the two valves it came in by, the tricuspid and the mitral, and that slams them shut. There's your lub.", "43 Lub The tricuspid"),
      says("Nothing in the valve pulls it closed. It's like a door that only opens outwards: lean on it from inside and it swings open, and a gust from outside slams it.", "33 Valves are flaps", { added: "the door" }),
      says("Dub is the same thing at the way out. The ventricles let go, the blood that has just left tries to fall back in, and it slams the two valves behind it.", "46 Dub The pulmonary"),
      asks(murmur, null, "One for you alone. A doctor listens and hears a whoosh between lub and dub, where it's usually quiet. What could be the reason?"),
      says("So every beat is one lub dub. How many of them can your heart fit into a minute when you run as fast as you can?", null, { face: "curious" }),
    ],
  },
  {
    title: "Heart rate and exercise",
    notes: {
      why: "A beat can only push out what has run into the ventricle, and the ventricle has a size. It can fill a bit more and empty itself a bit better, and that's all. How often it beats has far more room to grow, so that is where most of the extra blood comes from.",
      everyday: "Emptying a flooded cellar with a bucket: the bucket is only so big, and you can fill it a little fuller, but mostly you go faster.",
      mistake: { mistake: "They think a high pulse means a strong heart.", belief: "The more it beats, the fitter it is.", shows: "Trained runners often have a resting pulse near 45, because each of their beats pushes out more." },
      terms: [{ term: "Stroke volume", means: "how much blood one beat pushes out" }, { term: "Heart rate", means: "how many times the heart beats in a minute" }],
      before: ["The ventricles fill between the beats", "Muscles need oxygen, and blood brings it"],
      questions: [whichMore, athlete],
      beyond: ["the ventricle's size limits how much a beat can push out", "a trained person's resting pulse can be about 45, with about 110 mL a beat"],
    },
    lesson: [
      says("You run for the bus, and all of a sudden your legs want far more oxygen.", "4 An engraving of a young person", { face: "curious", auto: true }),
      asks(whichMore, "6 Bar chart: heart rate", "Your heart answers in two ways, and the bars show both. Which of the two brings more of the extra blood?"),
      says("It's the speed. From 70 to 200 beats is nearly three times as many. Each beat grows too, but only from 70 to 100 millilitres, and that's less than one and a half times.", "8 Heart rate when running hard"),
      says("That's because a beat can only push out what has run into the ventricle, and the ventricle is only so big. It's like a bucket: you can't fill it much fuller, but you can carry it faster.", "10 Stroke volume when running", { added: "why a beat can't grow much" }),
      asks(athlete, null, "Now one for you. Somebody has trained for years and has a resting pulse of 45. They need 5 litres a minute, like you. About how much does each of their beats push out?", { added: "a trained person's pulse" }),
      says("So there are two numbers: how often it beats and how much comes out each time. What do they come to in a minute?", null, { face: "curious" }),
    ],
  },
  {
    title: "Cardiac output",
    notes: {
      why: "One beat brings one portion. So the blood pumped in a minute is the portion times the number of portions, and that is all the formula says. Because the body only has about 5 litres, anything above 5 litres a minute means the same blood comes by again.",
      everyday: "Filling a paddling pool with a bucket: litres in the bucket times trips in a minute gives litres in a minute.",
      mistake: { mistake: "They think that pumping 20 litres a minute means having 20 litres of blood.", belief: "What is pumped must be there all at once.", shows: "A fountain pumps hundreds of litres an hour out of a small basin, because it's always the same water." },
      terms: [{ term: "Cardiac output", means: "how much blood the heart pumps in a minute" }, { term: "Stroke volume", means: "how much blood one beat pushes out" }],
      before: ["Heart rate and stroke volume", "1,000 mL are a litre"],
      questions: [rounds, child],
      beyond: [],
    },
    lesson: [
      says("There are only about five of these in you. Now you start to run.", "16 Five one-litre flasks", { face: "curious", auto: true }),
      asks(rounds),
      says("Four times. Your heart pumps about 20 litres a minute then, and you only have about 5. So on average a drop of blood is back after 15 seconds.", "13 Running hard about 200"),
      says("The sum behind it is one you know from carrying water. One beat is one bucket. Count the buckets in a minute, and you know how many litres you've moved.", "8 Stroke volume", { added: "the buckets" }),
      asks(child, null, "Now do one yourself. A small child's heart beats 100 times a minute and pushes out 30 millilitres each time. How much is that in a minute?"),
      says("Four hundred years ago a doctor did a sum like this one, and it showed that most doctors were wrong about blood. What had they believed?", null, { face: "curious" }),
    ],
  },
  {
    title: "How we know blood goes round",
    notes: {
      why: "It's an argument from amounts. Whatever flows out has to come from somewhere, and no body can make thousands of litres a day. So it must be the same blood each time. Harvey used numbers that were clearly too small, so that nobody could say he had exaggerated, and they were still far too big for the old idea.",
      everyday: "A fountain that runs all day from a small basin. Nobody brings it water, so it has to be the same water going round.",
      mistake: { mistake: "They think Harvey saw the blood go round.", belief: "Something is only known once somebody has seen it.", shows: "He never saw how blood gets from the arteries to the veins, because those vessels are too small to see. He worked it out from a sum and a finger on a vein." },
      terms: [{ term: "valve", means: "a flap that lets blood through one way only" }],
      before: ["The heart pumps about 5 litres a minute", "Valves let blood through one way only"],
      questions: [newBlood, elbow],
      beyond: ["with today's numbers the old idea would need about 7,000 litres a day", "why Harvey guessed low"],
    },
    lesson: [
      says("Doctors used to think that blood gets used up like petrol, and that food makes more of it.", "6 In 1628 the English", { face: "curious", auto: true }),
      asks(newBlood),
      says("You'd need about 7,000 litres, which is some fifty bathtubs, every day. Nobody can eat that much. So it has to be the same blood, coming back again and again.", "7 His sum", { added: "7,000 litres, with today's numbers" }),
      says("Harvey didn't have our numbers, so he guessed, and he guessed low on purpose. That way nobody could say he'd exaggerated, and even his small numbers were too much for the old idea.", "8 Harvey made his guesses", { added: "why he guessed low" }),
      says("The sum shows that blood comes back, but it doesn't show which way. For that he only needed an arm, a band and a finger.", "4 Two engraved figures"),
      asks(elbow, null, "You can try that on yourself. Press a finger on a vein near your elbow and leave it there. What does the vein do between that finger and your hand?"),
      says("Harvey had to trust his own sum and his own arm. Whom do you have to trust for all the numbers in this course?", null, { face: "curious" }),
    ],
  },
  {
    title: "Sources and credits",
    notes: {
      why: "", everyday: null, mistake: null, terms: [], before: [], questions: [],
      beyond: ["a resting pulse between 60 and 100 is usual for an adult"],
    },
    lesson: [
      says("Somebody measured every number you've seen here, and these are the people who did.", "4 Facts", { face: "attentive" }),
      says("Most of these numbers are averages over healthy adults. So if your own pulse at rest is 60 or 85, there's nothing wrong with you.", "8 About 70 beats", { added: "what is usual for a resting pulse" }),
      says("You can now follow a drop of blood all the way round and say at every place why it goes there. Try it on somebody at home, and start at their big toe.", null, { face: "pleased" }),
    ],
  },
];

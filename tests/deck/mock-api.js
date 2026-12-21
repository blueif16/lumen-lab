// A stand-in for the session API, injected into the page with Playwright's addInitScript (see drive.ts).
// It replaces window.fetch for /api/sessions, /api/nodes, /api/answers and /api/prefs and replays an ask or a lesson as real
// SSE bytes, cut in awkward places. Nothing in the app imports it.
//   teaching  the companion teaches. Without it the deck only does what the student asks for.
//   lessons   "slow" (the first step takes 2.5 s), "never" (it's never written), "broken" (the connection breaks after two
//             steps, every time), "failed", "missing" (404). One word for all slides, or one per slide: { n2: "never" }
//   fail      what goes wrong with a question: "tooMany" (429), "refused" (500), "error" (said in the stream), "lost" (the connection
//             breaks after the first step, the answer is finished on the server), "slide" (the slide it makes fails), "render"
//             (the slide it makes throws when it's shown), "repair" (a repair is refused)
//   game      slide 3.a is this game: { title, template, html }
//   keep      lessons, places and settings survive a reload
//   course    a real course instead of the sample one: the URL of a file made by scripts/showcase-course.ts. Its slides, the
//             lessons and the game the model made for them, and its answers are replayed as they were recorded.
(() => {
  const real = window.fetch.bind(window);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const opts = { pace: 1, fail: null, update: false, teaching: false, lessons: null, ...(window.__mock ?? {}) };

  const page = (title, body, extra = "") => `<section data-slide style="position:relative;width:1920px;height:1080px;padding:88px;box-sizing:border-box;font:30px/1.45 system-ui;background:#fff;color:#1d2521">
    <h1 style="font-size:64px;margin:0 0 40px">${title}</h1>${body}${extra}</section>`;
  const bullets = (...items) => `<ul style="font-size:34px;line-height:1.7">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
  const trunk = (n, title, html, answers = []) => ({
    id: `n${n}`, sessionId: "demo", parentId: null, kind: "trunk", slideId: `sl${n}`, label: String(n), order: n, title, status: "ready",
    html, summary: "", eventId: null, template: null, repairs: 0, fallback: false, error: null, answers,
  });
  const branch = (id, parentId, label, order, title, patch = {}) => ({
    id, sessionId: "demo", parentId, kind: "branch", slideId: null, label, order, title, status: "pending", html: "", summary: "",
    eventId: null, template: "concept_bullets", repairs: 0, fallback: false, error: null, answers: [], ...patch,
  });
  const ready = (n, html) => ({ ...n, status: "ready", html });

  const old = {
    id: "a0", nodeId: "n2", eventId: "e0", source: "popover", preset: "simpler", question: null,
    selection: { kind: "region", bbox: [0.04, 0.2, 0.5, 0.36], text: "Each layer multiplies the gradient by its own slope" },
    text: "Think of a whisper passed down a line. Each person repeats it a little more quietly, so the last one hears almost nothing.\n\nFrom slide 2",
    status: "ready", createdAt: 1000, promotedNodeId: null,
  };
  const state = {
    id: "demo", courseId: "c1", courseTitle: "Neural networks", packVersion: 1, updateAvailable: opts.update,
    tokens: {
      colors: { bg: "#ffffff", surface: "#f5f5f0", text: "#1d2521", muted: "#5c6b63", primary: "#1f6f54", accent: "#c8592b", border: "#dcdccf" },
      fonts: { heading: "system-ui", body: "system-ui", mono: "ui-monospace" },
      type: { title: 64, heading: 40, body: 30, small: 22 }, spacing: { margin: 88, gap: 32, radius: 16 }, tone: "Plain",
    },
    nodes: [
      trunk(1, "What a network learns", page("What a network learns", bullets("Weights start out random", "Training nudges them to lower the loss", "The nudge is the gradient"))),
      trunk(2, "Why gradients vanish", page("Why gradients vanish", `${bullets("Each layer multiplies the gradient by its own slope", "A sigmoid's slope is never above 0.25", "Ten layers: at most 0.25¹⁰, about one millionth")}
        <div style="position:absolute;right:88px;bottom:88px;width:520px;height:300px;background:#e7efe9;border-radius:16px;display:grid;place-items:center">Figure: slope of a sigmoid</div>
        <p style="position:absolute;left:88px;bottom:60px;margin:0;font-size:24px">Source: lecture notes, week 3</p>`), [old]),
      trunk(3, "Three ways out", page("Three ways out", opts.dense
        ? `<div style="font-size:30px;line-height:1.4;width:1100px">${"A sigmoid squeezes every input into a narrow range, so its slope is small almost everywhere. ReLU keeps a slope of one for every positive input. Residual connections give the gradient a path around the layer, and normalization keeps the inputs of each layer in the range where the slope is useful. ".repeat(2)}</div>`
        : bullets("ReLU", "Residual connections", "Normalization"))),
      branch("b1", "n1", "1.a", 1, "Random weights, drawn", { eventId: "e9", status: "ready", html: page("Random weights, drawn", bullets("An earlier branch")) }),
      branch("b2", "n1", "1.b", 2, "A slide that didn't work", { eventId: "e9", status: "failed", error: "timeout" }),
      branch("b3", "n1", "1.c", 3, "What a loss is", { eventId: "e8", status: "ready", fallback: true, repairs: 1, html: page("What a loss is", "<p>A number that says how wrong the network was.</p>") }),
    ],
    asks: [
      { eventId: "e9", nodeId: "n1", source: "popover", preset: "visual", question: "what does random look like?", selection: { kind: "slide", bbox: null, text: "" }, createdAt: 800 },
      { eventId: "e8", nodeId: "n1", source: "chat", preset: null, question: "what is a loss?", selection: { kind: "slide", bbox: null, text: "" }, createdAt: 900 },
      { eventId: "e0", nodeId: "n2", source: "popover", preset: "simpler", question: null, selection: old.selection, createdAt: 990 },
    ],
  };
  // Questions from earlier on slide 3: [bbox, what came of it].
  (opts.marks ?? []).forEach(([bbox, came], i) => {
    const on = state.nodes[2];
    const ask = { eventId: `m${i}`, nodeId: "n3", source: "popover", preset: came === "slides" ? "visual" : null, question: `question ${i + 1}`,
      selection: { kind: "region", bbox, text: `spot ${i + 1}` }, createdAt: 2000 + i };
    state.asks.push(ask);
    if (came === "answer") on.answers.push({ ...ask, id: `ma${i}`, text: `The answer to question ${i + 1}.`, status: "ready", promotedNodeId: null });
    if (came === "slides") for (const k of [1, 2]) {
      const n = state.nodes.filter((x) => x.parentId === "n3").length;
      const title = `Slide ${k} about question ${i + 1}`;
      state.nodes.push(branch(`mb${i}${k}`, "n3", `3.${"abcdefgh"[n]}`, n + 1, title, { eventId: ask.eventId, status: "ready", html: page(title, bullets("One", "Two")) }));
    }
  });
  if (opts.pendingOnLoad) {
    const n = branch("b4", "n1", "1.d", 4, "Still being built when the page was opened", { eventId: "e7" });
    state.nodes.push(n);
    state.asks.push({ ...state.asks[1], eventId: "e7", question: "and the slope?", createdAt: 980 });
    setTimeout(() => Object.assign(n, ready(n, page(n.title, bullets("Finished on the server")))), opts.pendingOnLoad);
  }

  if (opts.game) {
    state.nodes.push(branch("game", "n3", "3.a", 1, opts.game.title, { ...opts.game, eventId: "e6", status: "ready" }));
    state.asks.push({ ...state.asks[1], eventId: "e6", nodeId: "n3", question: "can I try it myself?", createdAt: 970 });
  }

  /* ---------- a recorded course ---------- */

  let heart = null;
  const recorded = opts.course ? real(opts.course).then((r) => r.json()).then(useCourse) : null;
  function useCourse(file) {
    heart = JSON.parse(JSON.stringify(file).replace(/blob:showcase\/(\d+)/g, (_, i) => file.blobs[i]));
    const { game } = heart;
    Object.assign(state, { courseId: heart.id, courseTitle: heart.title, tokens: heart.tokens,
      nodes: [...heart.slides.map((s, i) => trunk(i + 1, s.title, s.html)),
        branch("game", game.parentId, game.label, 1, game.title, { template: game.template, html: game.html, eventId: "e6", status: "ready" })],
      asks: [{ eventId: "e6", nodeId: game.parentId, source: "popover", preset: null, question: game.question, selection: { kind: "slide", bbox: null, text: "" }, createdAt: 970 }] });
  }
  /** Games where something was put in the wrong place. */
  const missed = new Set();
  // A recorded step, pointing at the same things on the slide as it's shown now: the same kind and the same words.
  const plainText = (text) => text.replace(/\s+/g, " ").trim().toLowerCase();
  function fit(step, targets) {
    const off = (t, a) => Math.abs(t.bbox[0] - a.bbox[0]) + Math.abs(t.bbox[1] - a.bbox[1]);
    const now = new Map(step.anchors.map((a) => [a.n, targets.filter((t) => t.kind === a.kind && plainText(t.text) === plainText(a.text)).sort((x, y) => off(x, a) - off(y, a))[0] ?? null]));
    const n = (k) => (k === null || k === undefined ? null : now.get(k)?.n ?? null);
    const [at, check] = [n(step.at), step.check && n(step.check.n) !== null ? { ...step.check, n: n(step.check.n) } : null];
    const act = step.act?.type === "draw" ? { ...step.act, marks: step.act.marks.map((m) => ({ ...m, at: n(m.at), to: n(m.to) })) } : step.act;
    return { ...step, at, to: n(step.to), move: at === null ? "none" : step.move, check, pace: step.check && !check ? "press" : step.pace,
      anchors: [...now.values()].filter(Boolean), ...(act && { act }) };
  }

  /* ---------- teaching ---------- */

  const kept = opts.keep ? JSON.parse(sessionStorage.getItem("mock") ?? "{}") : {};
  Object.assign(state, { lessons: kept.lessons ?? [], places: kept.places ?? [], prefs: kept.prefs ?? { teaching: opts.teaching, off: opts.off ?? [], ...(opts.look && { look: opts.look }) } });
  const keep = () => opts.keep && sessionStorage.setItem("mock", JSON.stringify({ lessons: state.lessons, places: state.places, prefs: state.prefs }));

  // [sentence, move, the words it points at, more]
  const SCRIPTS = {
    n1: [
      ["Every weight in this network is a random number at first, so its first guesses are useless.", "underline", "Weights start out random"],
      ["Training changes each one a little at a time, so that the **loss** goes down.", "ring", "Training nudges", { pace: "auto" }],
      ["And this tells it which way to change them.", "point", "The nudge is", { face: "curious" }],
      ["Next we look at what happens to the gradient in a deep network.", "none", null, { face: "pleased" }],
    ],
    n2: [
      ["In a deep network the first layers often learn very slowly. This slide shows why.", "point", "Why gradients vanish", { face: "curious" }],
      ["On its way back, the gradient is multiplied once in every layer it passes.", "underline", "Each layer multiplies"],
      ["And this number is small: for a sigmoid it's $0.25$ at most.", "ring", "A sigmoid's slope", { pace: "auto" }],
      ["You can see it in this curve. Its steepest point is in the middle, and that is the $0.25$.", "trace", "A sigmoid's slope", { to: "Figure: slope" }],
      ["Can you find the line that says what is left after ten layers? Tap it.", "none", null, { pace: "click", face: "curious", check: ["Ten layers", "Yes. A millionth of the signal is as good as nothing.", "Not that one. Look for the line with the number of layers in it."] }],
      ["So the first layer hardly gets told what to change. The next slide has three ways out.", "spotlight", "Figure: slope", { face: "pleased" }],
    ],
    n3: [
      ["The first way out is to use another function, one whose slope is $1$ for everything above zero.", "ring", "ReLU"],
      ["The second one gives the gradient a path around the layer.", "point", "Residual connections"],
      ["And the third keeps the numbers in the range where the slope is useful.", "underline", "Normalization"],
    ],
  };
  const GAME = [["Put each card where it belongs. Tap a card and then its place, or drag it there.", "none", null, { face: "curious" }]];
  const stepFrom = ([say, move, words, more = {}], i, targets) => {
    const find = (text) => (text ? targets.find((t) => t.text.startsWith(text)) ?? null : null);
    const [at, to, check] = [find(words), find(more.to), more.check && find(more.check[0])];
    return {
      id: `s${i + 1}`, say, move: at ? move : "none", at: at?.n ?? null, to: to?.n ?? null, face: more.face ?? "attentive", pace: more.check && !check ? "press" : more.pace ?? "press",
      check: check ? { n: check.n, right: more.check[1], wrong: more.check[2] } : null, detour: !!more.detour, anchors: [at, to, check].filter(Boolean),
    };
  };
  const how = (nodeId) => (typeof opts.lessons === "object" ? opts.lessons?.[nodeId] : opts.lessons) ?? null;
  const copyOf = (value) => JSON.parse(JSON.stringify(value));

  async function lesson({ nodeId, targets, reason }) {
    const node = state.nodes.find((n) => n.id === nodeId);
    if (how(nodeId) === "missing") return json({ error: "x" }, 404);
    const rec = heart?.lessons[nodeId];
    const script = rec ?? (node.template?.startsWith("game_") || node.template === "pop_quiz" ? GAME
      : SCRIPTS[nodeId] ?? [[`This slide is about one thing: ${node.title}.`, "ring", node.title], ["Take your time with it.", "none", null, { face: "pleased" }]]);
    return sse(async (send, broken) => {
      let mine = state.lessons.find((l) => l.nodeId === nodeId && !l.aside);
      // The lesson the model wrote after the game was played without a mistake. There is none for a game with mistakes.
      if (reason === "played" && mine && heart) {
        await wait(600 * opts.pace);
        if (nodeId === "game" && heart.game.played && !missed.has(nodeId)) Object.assign(mine, { version: mine.version + 1, steps: heart.game.played.map((s) => fit(s, targets)) });
        keep();
        return send({ type: "lesson.ready", lesson: copyOf(mine) });
      }
      if (reason === "played" && mine) {
        await wait(600 * opts.pace);
        mine.version++;
        mine.steps.push({ ...stepFrom(["You had that one wrong at first: look at what comes before it, and you'll get it right next time.", "none", null, { face: "pleased" }], mine.steps.length, targets) });
        keep();
        return send({ type: "lesson.ready", lesson: copyOf(mine) });
      }
      if (mine?.status === "ready") return send({ type: "lesson.ready", lesson: copyOf(mine) });
      mine = { id: `l-${nodeId}`, nodeId, version: 1, status: "writing", steps: [] };
      state.lessons = [...state.lessons.filter((l) => l.nodeId !== nodeId || l.aside), mine];
      send({ type: "lesson.started", lesson: copyOf(mine) });
      if (how(nodeId) === "never") return new Promise(() => {});
      await wait((how(nodeId) === "slow" ? 2500 : 450) * opts.pace);
      if (how(nodeId) === "failed") { mine.status = "failed"; return send({ type: "lesson.failed", nodeId }); }
      for (const [i, line] of script.entries()) {
        if (i) await wait(250 * opts.pace);
        if (how(nodeId) === "broken" && i === 2) return broken();
        const step = rec ? fit(line, targets) : stepFrom(line, i, targets);
        mine.steps.push(step);
        send({ type: "lesson.step", lessonId: mine.id, step });
      }
      mine.status = "ready";
      keep();
      send({ type: "lesson.ready", lesson: copyOf(mine) });
    });
  }

  const cut = (s) => { const b = new TextEncoder().encode(s); const at = Math.floor(b.length / 3); return [b.slice(0, at), b.slice(at)]; };
  /** `work` gets a function that sends an event, and one that breaks the connection. */
  const sse = (work) => new Response(new ReadableStream({
    async start(c) {
      let open = true;
      const send = (e) => { if (open) try { for (const part of cut(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)) c.enqueue(part); } catch { open = false; } };
      await work(send, () => { open = false; c.error(new TypeError("network error")); });
      if (open) try { c.close(); } catch { /* the page has stopped listening */ }
    },
  }), { headers: { "content-type": "text/event-stream" } });

  /* ---------- questions: the answer as a stream of steps beside the lesson ---------- */

  // Typed, spoken, picked or dropped: the same question gets the same stream. The first sample with one of its words in the
  // question is the answer. Steps are written as in SCRIPTS, with `act` for what they do.
  const SAMPLES = [
    { words: ["(dropped)"], steps: [["What would you like to know about this?", "ring", "@", { face: "curious", act: { type: "offer", options: [
      { label: "Why is this so?", question: "Why is this so? Explain it in steps.", format: null }, { label: "Give me a short version", question: "Say it short.", format: null }, { label: "Draw it", question: "Draw this for me.", format: "drawing" }] } }]] },
    { words: ["long", "why", "steps", "explain"], steps: [
      ["Good question. Start at the output, where the gradient is still whole.", "none", null, { pace: "auto", face: "curious" }],
      ["Going back one layer, it's multiplied by the slope there. That is a quarter at best.", "ring", "@"],
      ["The next layer takes a quarter of that quarter, so a sixteenth is left.", "point", "@"],
      ["After ten layers you have a millionth. That's why the first layer hardly learns.", "none", null, { face: "pleased" }]] },
    // As long as the real model writes them: eight words on a button, four at a mark, eight marks, and a place of his own beside them.
    { words: ["everything"], steps: [
      ["Look at the whole slide once more. Each of these has its own part in it, and the first line is where it all starts.", "ring", "@", { act: { type: "draw", marks: "all" } }],
      ["Which of these would keep the gradient alive through fifty layers?", "none", null, { face: "curious", act: { type: "choose", options: [
        { label: "A slope of exactly one for positive inputs", right: true, reply: "Yes. One times one stays one, so the first layer still hears what the last one has to say. That's the idea behind ReLU." },
        { label: "Starting with much larger weights in every layer", right: false, reply: "That only moves the problem. Think about what fifty numbers above one do when you multiply them." },
        { label: "Training the same network for ten times longer", right: false, reply: "The first layer would get ten times almost nothing. What has to change in each layer?" },
        { label: "Leaving out the first layers while it's learning", right: false, reply: "Then they never learn. What would let the signal reach them?" }] } }],
      ["Where would you like to go from here?", "none", null, { face: "attentive", act: { type: "offer", options: [
        { label: "Just go on", question: null, format: null }, { label: "Work through one with numbers", question: "Explain it in steps.", format: null },
        { label: "Compare sigmoid and ReLU directly", question: null, format: "comparison" }, { label: "Let me sort some cards", question: null, format: "sort" }] } }]] },
    { words: ["mark", "parts"], steps: [["These are the three things to keep apart. Read them in this order.", "none", null, { act: { type: "draw", marks: "each" } }]] },
    { words: ["what i think", "my words"], steps: [["Then tell me first. What do you think happens to the gradient on its way back?", "ring", "@", { face: "curious", act: { type: "reply" } }]] },
    { words: ["slower", "remember", "tired"], steps: [["All right, I'll take smaller steps from now on. There's no hurry.", "none", null, { face: "pleased", act: { type: "remember", text: "Wants to go slowly, in small steps." } }]] },
    { words: ["quiz", "test", "ask me"], steps: [["Suppose every slope were exactly one. What would happen to the gradient?", "none", null, { face: "curious", act: { type: "choose", options: [
      { label: "It would stay the same", right: true, reply: "Right. Multiplying by one changes nothing, however many layers there are." },
      { label: "It would vanish faster", right: false, reply: "Think of what multiplying by one does to a number." },
      { label: "It would explode", right: false, reply: "That takes slopes above one. What does exactly one do?" }] } }]] },
    { words: ["draw", "slide", "picture", "game"], make: "The gradient, layer by layer", steps: [["I'm making you a slide for that. Go on here, I'll tell you when it's there.", "none", null, { face: "pleased", act: { type: "make" } }]] },
    { words: ["go to", "where"], steps: [["That comes up on slide 3, so let's look there.", "none", null, { act: { type: "go", nodeId: "n3", stepId: null } }]] },
    { words: ["stuck", "help", "practise"], steps: [
      ["Then take one idea at a time. The gradient tells each weight which way to change.", "ring", "@"],
      ["What would help you most now?", "none", null, { face: "curious", act: { type: "offer", options: [
        { label: "Take me through it", question: "Explain it in steps.", format: null }, { label: "Draw it", question: "Draw this for me.", format: "drawing" }, { label: "Test me", question: "Ask me something, as a test.", format: null }] } }]] },
    { words: [""], steps: [["It's how steep the curve is at that point.", "ring", "@", { face: "pleased" }]] }, // short: everything else
  ];
  // The words he says when nothing was recorded for a question. Written for the demo, not by the model.
  const UNRECORDED = ["There's no model behind this demo, so I can only play answers I recorded earlier. Here's what I can answer on this slide.",
    "There's no model behind this demo, so I can only play answers I recorded earlier, and I have none for this slide."];
  /** In the same place: as in findTarget (lib/lesson/loop.ts). */
  const sameSpot = (a, b) => {
    const size = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0);
    const both = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    return both > 0 && both >= Math.min(size(a), size(b)) * 0.5 && both >= Math.max(size(a), size(b)) * 0.2;
  };
  /** The answer recorded for the same question on the same slide, or for a drop on the same thing. Else he says what he has. */
  function askRecorded(body, eventId) {
    const pace = (ms) => wait(ms * opts.pace);
    const targets = body.targets ?? [];
    const here = heart.answers.filter((a) => a.on === body.nodeId);
    const asked = plainText(body.question ?? "");
    const found = body.source === "drop"
      ? here.find((a) => a.bbox && body.selection.bbox && sameSpot(a.bbox, body.selection.bbox))
      : here.find((a) => a.question && (plainText(a.question) === asked || a.words.some((all) => all.every((w) => asked.includes(w)))));
    const questions = here.filter((a) => a.question);
    const steps = found ? found.steps.map((s) => fit(s, targets)) : [{
      say: UNRECORDED[questions.length ? 0 : 1], move: "none", at: null, to: null, face: "attentive", pace: "press", check: null, detour: false, anchors: [],
      ...(questions.length && { act: { type: "offer", options: questions.map((a) => ({ label: a.question, question: a.question, format: null })) } }),
    }];
    return sse(async (send) => {
      send({ type: "accepted", eventId });
      await pace(900);
      const mine = { id: `l-${eventId}`, nodeId: body.nodeId, aside: { eventId, after: body.lesson?.stepId ?? null }, version: 1, status: "writing", steps: [] };
      state.lessons.push(mine);
      const answer = { id: `a${eventId}`, nodeId: body.nodeId, eventId, source: body.source, preset: body.preset, question: body.question, selection: body.selection, text: "", status: "streaming", createdAt: Date.now(), promotedNodeId: null };
      state.nodes.find((n) => n.id === body.nodeId).answers.push(answer);
      for (const [i, s] of steps.entries()) {
        if (i) await pace(500);
        const step = { ...s, id: `${mine.id}.${i + 1}` };
        mine.steps.push(step);
        if (!i) send({ type: "lesson.started", lesson: copyOf({ ...mine, steps: [] }) });
        send({ type: "lesson.step", lessonId: mine.id, step });
        if (!i) send({ type: "answer.started", answer: { ...answer } });
        answer.text += `${i ? "\n\n" : ""}${step.say}`;
        send({ type: "answer.delta", answerId: answer.id, text: `${i ? "\n\n" : ""}${step.say}` });
      }
      mine.status = answer.status = "ready";
      send({ type: "lesson.ready", lesson: copyOf(mine) });
      send({ type: "answer.done", answer: { ...answer } });
      // The slide's own lesson as the model wrote it again after this question, when it was asked at the same step.
      const own = state.lessons.find((l) => l.nodeId === body.nodeId && !l.aside);
      if (found?.then && own?.status === "ready" && mine.aside.after === found.then.after) {
        Object.assign(own, { version: own.version + 1, steps: found.then.steps.map((s) => fit(s, targets)) });
        send({ type: "lesson.changed", lesson: copyOf(own), after: found.then.after });
      }
      keep();
      send({ type: "done", eventId });
    });
  }

  function askAside(body, eventId) {
    if (heart) return askRecorded(body, eventId);
    const pace = (ms) => wait(ms * opts.pace);
    const about = body.source === "drop" ? "(dropped)" : `${body.question ?? ""} ${body.preset ?? ""} ${body.format ?? ""}`.toLowerCase();
    const sample = SAMPLES.find((x) => x.words.some((w) => about.includes(w)));
    const node = state.nodes.find((n) => n.id === body.nodeId);
    const targets = body.targets ?? [];
    // "@": what the question is about, or else the first line of the slide's text.
    const [spot] = body.selection.bbox ? targets.filter((t) => t.text && (body.selection.text.includes(t.text) || t.text.includes(body.selection.text))) : [];
    const thing = (spot ?? targets.find((t) => t.kind === "text") ?? targets[0])?.text;
    return sse(async (send, broken) => {
      send({ type: "accepted", eventId });
      await pace(900);
      if (opts.fail === "error") return send({ type: "error", message: "x" });
      const mine = { id: `l-${eventId}`, nodeId: body.nodeId, aside: { eventId, after: body.lesson?.stepId ?? null }, version: 1, status: "writing", steps: [] };
      state.lessons.push(mine);
      const answer = { id: `a${eventId}`, nodeId: body.nodeId, eventId, source: body.source, preset: body.preset, question: body.question, selection: body.selection, text: "", status: "streaming", createdAt: Date.now(), promotedNodeId: null };
      node.answers.push(answer);
      let slide = null;
      for (const [i, [say, move, words, more = {}]] of sample.steps.entries()) {
        if (i) await pace(500);
        const { act, ...rest } = more;
        const step = { ...stepFrom([say, move, words === "@" ? thing : words, rest], i, targets), id: `${mine.id}.${i + 1}` };
        if (act?.type === "make") {
          const kids = state.nodes.filter((x) => x.parentId === node.id).length;
          slide = branch(`g${eventId}`, node.id, `${node.label}.${node.kind === "trunk" ? "abcdefghijklmnop"[kids] : kids + 1}`, kids + 1, sample.make, { eventId, template: "concept_bullets" });
          state.nodes.push(slide);
          send({ type: "slide.started", node: { ...slide, answers: [] } });
        }
        if (act?.marks === "all") {
          const all = targets.slice(0, 8), says = ["where it all starts", "1", "2", "3", "steepest in the middle", "taken from the lecture", "4", "5"];
          step.act = { type: "draw", marks: all.map((t, n) => ({ move: ["ring", "underline", "point", "ring"][n % 4], at: t.n, to: null, text: says[n] })) };
          step.anchors = all;
        } else if (act?.type === "draw") {
          // The first three lines of the slide, with a number each, and the path from the last one to the figure if there is one.
          const lines = targets.filter((t) => t.kind === "text").slice(0, 3), figure = targets.find((t) => t.text.startsWith("Figure"));
          step.act = { type: "draw", marks: [...lines.map((t, n) => ({ move: ["ring", "underline", "point"][n % 3], at: t.n, to: null, text: String(n + 1) })),
            ...(figure ? [{ move: "ring", at: figure.n, to: null, text: "steepest in the middle" }, { move: "trace", at: lines[2].n, to: figure.n, text: null }] : [])] };
          step.anchors = [figure, ...lines].filter(Boolean);
        } else if (act) step.act = act.type === "make" ? { ...act, nodeId: slide.id } : act;
        if (act?.type === "remember") state.prefs = { ...state.prefs, wishes: [state.prefs.wishes, act.text].filter(Boolean).join("\n") };
        mine.steps.push(step);
        if (!i) send({ type: "lesson.started", lesson: copyOf({ ...mine, steps: [] }) });
        send({ type: "lesson.step", lessonId: mine.id, step });
        if (!i) send({ type: "answer.started", answer: { ...answer } });
        answer.text += `${i ? "\n\n" : ""}${say}`;
        send({ type: "answer.delta", answerId: answer.id, text: `${i ? "\n\n" : ""}${say}` });
        if (opts.fail === "lost" && !i) {
          // The server goes on without the page, which finds the rest in the session.
          const rest = sample.steps.slice(1).map((line, k) => ({ ...stepFrom(line, k + 1, targets), id: `${mine.id}.${k + 2}` }));
          setTimeout(() => { mine.steps.push(...rest); mine.status = answer.status = "ready"; answer.text = [answer.text, ...rest.map((x) => x.say)].join("\n\n"); }, 1500);
          return broken();
        }
      }
      mine.status = answer.status = "ready";
      keep();
      send({ type: "lesson.ready", lesson: copyOf(mine) });
      send({ type: "answer.done", answer: { ...answer } });
      if (slide) {
        await pace(3000);
        if (opts.fail === "slide") {
          Object.assign(slide, { status: "failed", error: "x" });
          send({ type: "slide.failed", node: { ...slide, answers: [] } });
        } else {
          const thrown = opts.fail === "render" ? "<script>throw new Error('boom')</" + "script>" : "";
          Object.assign(slide, ready(slide, page(slide.title, bullets("Start with a gradient of 1", "Multiply by 0.25 at each layer", "After ten layers: 0.00000095"), thrown)));
          send({ type: "slide.ready", node: { ...slide, answers: [] } });
        }
      }
      send({ type: "done", eventId });
    });
  }

  const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
  let asks = 0;

  function ask(body) {
    const eventId = `e1${++asks}`;
    const { nodeId, source, preset, question, selection } = body;
    state.asks.push({ eventId, nodeId, source, preset, question, selection, createdAt: Date.now() });
    return askAside(body, eventId);
  }

  window.__calls = [];
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url ?? String(input);
    if (!/^\/api\/(prefs$|(sessions|nodes|answers)\/)/.test(url)) return real(input, init);
    const body = init?.body ? JSON.parse(init.body) : null;
    window.__calls.push({ url, body });
    if (recorded) await recorded;
    if (url.endsWith("/tree")) return json(state);
    if (url === "/api/prefs") { state.prefs = body ?? state.prefs; keep(); return json(state.prefs); }
    if (url.endsWith("/trail")) {
      for (const e of body.events ?? []) if (e.type === "played" && !e.play.right) missed.add(e.nodeId);
      if (body.place) state.places = [...state.places.filter((p) => p.nodeId !== body.place.nodeId), body.place];
      keep();
      return new Response(null, { status: 204 });
    }
    if (url.endsWith("/lessons")) { await wait(60); return lesson(body); }
    if (url.endsWith("/refresh")) {
      await wait(300);
      state.updateAvailable = false; state.packVersion++;
      state.nodes.push(trunk(4, "A slide added later", page("A slide added later", bullets("New"))));
      return json(state);
    }
    if (url.endsWith("/ask")) {
      await wait(120);
      if (opts.fail === "tooMany") return json({ error: "x" }, 429);
      if (opts.fail === "refused") return json({ error: "x" }, 500);
      return ask(body);
    }
    const id = url.split("/")[3];
    if (url.endsWith("/repair")) {
      const n = state.nodes.find((x) => x.id === id);
      await wait(1200 * opts.pace);
      if (opts.fail === "repair") return json({ error: "x" }, 500);
      const html = page(n.title, bullets(body.reason === "retry" ? "Made again" : "Repaired"));
      return json(Object.assign(n, { status: "ready", html, repairs: body.reason === "retry" ? 0 : n.repairs + 1, fallback: false, error: null }));
    }
    if (url.endsWith("/promote")) {
      await wait(1200 * opts.pace);
      const parent = state.nodes.find((x) => x.answers.some((a) => a.id === id));
      const a = parent.answers.find((x) => x.id === id);
      const k = state.nodes.filter((x) => x.parentId === parent.id).length;
      const b = branch(`p${id}`, parent.id, `${parent.label}.${"abcdefgh"[k]}`, k + 1, "The whisper, slide by slide", { eventId: a.eventId, status: "ready", html: page("The whisper, slide by slide", bullets("Made from the answer")) });
      a.promotedNodeId = b.id;
      state.nodes.push(b);
      return json(b);
    }
    return json({ error: "not found" }, 404);
  };
})();

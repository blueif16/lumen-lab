// A stand-in for the session API, injected into the page with Playwright's addInitScript (see drive.ts).
// It replaces window.fetch for /api/sessions, /api/nodes and /api/answers and replays an ask as real SSE bytes,
// cut in awkward places. Nothing in the app imports it.
(() => {
  const real = window.fetch.bind(window);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const opts = { pace: 1, fail: null, update: false, ...(window.__mock ?? {}) };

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

  const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
  let asks = 0;

  function ask(body) {
    const n = ++asks;
    const eventId = `e1${n}`;
    const { nodeId, source, preset, question, selection } = body;
    state.asks.push({ eventId, nodeId, source, preset, question, selection, createdAt: Date.now() });
    const parent = state.nodes.find((x) => x.id === body.nodeId);
    const kids = state.nodes.filter((x) => x.parentId === parent.id).length;
    const letter = (i) => `${parent.label}.${parent.kind === "trunk" ? "abcdefghijklmnop"[kids + i] : kids + i + 1}`;
    // Like the server: a chip on its own has one fixed result and starts at once. Typed words get planned first.
    const direct = body.preset && !body.question ? opts.output[body.preset].kind : null;
    const slidesOnly = direct === "slide";
    const answerOnly = direct === "text";
    const text = opts.answer ?? "The slope of a sigmoid is at most **0.25**, and the gradient is multiplied by that slope once per layer:\n\n$$\\frac{\\partial L}{\\partial w_1} = \\prod_{i=2}^{n} \\sigma'(z_i)\\, w_i \\cdot \\frac{\\partial L}{\\partial a_n}$$\n\nSo after ten layers almost nothing is left for $w_1$:\n\n- layer 10 gets about a quarter of the signal\n- layer 5 gets about a thousandth\n- layer 1 gets about a millionth\n\nThat's why the first layers learn so slowly.\n\nFrom slide 2";
    const titles = ["Ten layers, number by number", "Picture it: gradient size per layer"];
    const planned = (direct ? [`Chip: ${parent.title}`] : titles).map((title, i) => ({ key: "ab"[i], title, template: "concept_bullets", brief: "", dependsOn: null }));
    const statusLine = answerOnly ? "Answering" : slidesOnly ? "Drawing it" : "Answering + building 2 slides";
    const plan = { statusLine, actions: [
      ...(slidesOnly ? [] : [{ type: "answer", brief: "", maxWords: 120 }]),
      ...(answerOnly ? [] : [{ type: "slides", slides: planned }]),
    ] };
    const cut = (s) => { const b = new TextEncoder().encode(s); const at = Math.floor(b.length / 3); return [b.slice(0, at), b.slice(at)]; };

    return new Response(new ReadableStream({
      async start(c) {
        const send = (e) => { for (const part of cut(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)) c.enqueue(part); };
        const pace = (ms) => wait(ms * opts.pace);
        send({ type: "accepted", eventId });
        if (!direct) await pace(400);
        if (opts.fail === "error") { send({ type: "error", message: "x" }); send({ type: "done", eventId }); return c.close(); }
        send({ type: "status", statusLine });
        const jobs = [];
        if (!slidesOnly) jobs.push((async () => {
          const a = { id: `a${n}`, nodeId: parent.id, eventId, source: body.source, preset: body.preset, question: body.question, selection: body.selection, text: "", status: "streaming", createdAt: Date.now(), promotedNodeId: null };
          parent.answers.push(a);
          send({ type: "answer.started", answer: { ...a } });
          for (let i = 0; i < text.length; i += 5) {
            await pace(18);
            send({ type: "answer.delta", answerId: a.id, text: text.slice(i, i + 5) });
            if (opts.fail === "lost" && i > 150) { setTimeout(() => Object.assign(a, { text, status: "ready" }), 1500); c.error(new TypeError("network error")); return; }
          }
          Object.assign(a, { text, status: "ready" });
          send({ type: "answer.done", answer: { ...a } });
        })());
        if (!answerOnly) jobs.push(...planned.map(async (p, i) => {
          if (!direct) await pace(150 * (i + 1));
          const b = branch(`g${n}${p.key}`, parent.id, letter(i), kids + i + 1, p.title, { eventId });
          state.nodes.push(b);
          send({ type: "slide.started", node: { ...b, answers: [] } });
          await pace(2200 + 900 * i);
          if (opts.fail === "slide" && i === 0) { Object.assign(b, { status: "failed", error: "x" }); return send({ type: "slide.failed", node: { ...b, answers: [] } }); }
          const broken = opts.fail === "render" && i === 0 ? "<script>throw new Error('boom')</" + "script>" : "";
          b.title = titles[i];
          Object.assign(b, ready(b, page(b.title, bullets("Start with a gradient of 1", "Multiply by 0.25 at each layer", "After ten layers: 0.00000095"), broken)));
          send({ type: "slide.ready", node: { ...b, answers: [] } });
        }));
        if (!direct) await pace(260);
        send({ type: "plan", plan });
        await Promise.all(jobs);
        send({ type: "done", eventId });
        c.close();
      },
    }), { headers: { "content-type": "text/event-stream" } });
  }

  window.__calls = [];
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url ?? String(input);
    if (!/^\/api\/(sessions|nodes|answers)\//.test(url)) return real(input, init);
    const body = init?.body ? JSON.parse(init.body) : null;
    window.__calls.push({ url, body });
    if (url.endsWith("/tree")) return json(state);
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

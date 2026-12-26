<p align="center">
  <img src=".github/readme/banner.webp" width="100%" alt="The name Lumen Lab with its companion, a purple cursor with a small smiling face, and colourful round shapes that fall into a pile on both sides.">
</p>

<h3 align="center">A teacher who goes through your slides with you and stops whenever you have a question</h3>

<p align="center">
  <a href="https://lumen.infinityopus.com"><b>lumen.infinityopus.com</b></a>
</p>

<p align="center">
  <a href="#what-its-like">What it's like</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="#whats-in-the-folders">What's in the folders</a> ·
  <a href="#credits">Credits</a>
</p>

Lumen Lab is for students, and for anyone learning something new, who would rather see an idea than read another page about it.

Most learning material is a wall of text. When one part of a slide doesn't make sense, you're on your own. You search, and what you find is another wall of text, written for somebody else. It's easy to give up before it clicks.

In Lumen Lab a small companion teaches you. He goes through your course slides out loud and points at each part as he explains it. When you're stuck, you ask in your own words, and he answers right there on the slide. Then he goes back to where he was.

<p align="center">
  <img src=".github/readme/lesson.webp" width="100%" alt="Recording of a lesson about the heart. The companion explains the slide, a student types “Why is the left on the right?”, he answers beside the drawing, and after Resume he goes on with the lesson.">
</p>
<p align="center"><sub>He's in the middle of a sentence when the question comes. After the answer, Resume takes him back to the start of that sentence.</sub></p>

## What it's like

### You can ask about anything you can point at

Pick him up and drop him on a part of a drawing, and he tells you what it is. You can also select some text, draw a ring around something with the pen, type a question, or hold `V` and say it. All of these are the same thing to him, so you never have to find the right button first.

<p align="center">
  <img src=".github/readme/point.webp" width="80%" alt="Recording: a student drags the companion onto the left side of the heart. He answers “This is the left atrium. It takes in blood coming back from the lungs, already rich in oxygen.”">
</p>

### He opens a board when a slide isn't enough

Some ideas need more room. Then he opens a board and builds the explanation while he talks, the way a teacher writes on a blackboard. He can write out a formula line by line, sketch by hand, put up a picture, or give you a lab to play with. This is the 3D heart. You can turn it, watch the blood flow, cut it open, or take it apart and tap the pieces.

<p align="center">
  <img src=".github/readme/lab.webp" width="80%" alt="Recording of the 3D heart lab: blood flows through it, the student turns it round, then takes it apart so that every chamber, valve and vessel floats on its own with its name.">
</p>

He has 17 models like this one, among them an eye, a plant cell, a jet engine and the Earth. When none of them fits, he writes the lab himself. These are some of the other things that can stand on a board:

<p align="center">
  <img src=".github/readme/board.webp" width="100%" alt="Nine things from a board: a graph with a slope to drag, an equation worked out line by line, a quiz question on a drawing, a timeline of the Moon landing, a map of ideas, a wave with sliders, flashcards, a photo with places to tap, and a launch-angle lab.">
</p>

### He turns a slide into a game

Ask for a quiz or a game and he makes one from the slide you're on. There are eight kinds, from sorting cards to finding the one wrong line in a calculation. A card in the wrong place bounces out, and you read why it doesn't belong there. There are no points and no timers.

<p align="center">
  <img src=".github/readme/game.webp" width="80%" alt="Recording of the sorting game. The first card goes into the wrong bin and bounces out with a reason, then goes into the right one, and three more follow.">
</p>

### You bring your own material

Drop in a PowerPoint or an HTML deck and he teaches from those slides as they are. A PDF, a Word file, a text or a link has no slides yet, so he splits it into units and makes the slides for the first one. You can also just name a topic. He looks for Wikipedia articles about it and plans a course from them.

<p align="center">
  <img src=".github/readme/courses.webp" width="80%" alt="The courses page: a big yellow box that says “Learn from your own slides”, with a button to choose files and three ready courses below it.">
</p>

### He remembers what you got wrong

A question you missed comes back the next day, before anything new. Once you get it right on your own, it comes back after longer and longer gaps, up to 60 days. The page `/recall` shows everything he thinks you know, and you can correct it.

You can also tell him how you like to learn. If you write "quiz me a lot" or "go slower" in the settings, his lessons change, because your words count more than our defaults.

<details>
<summary><b>The keys in a lesson</b></summary>

| Key | What it does |
| --- | --- |
| `P` | He starts reading the lesson to you, pauses, or goes on. While he's reading, `Space` does the same |
| `→` `←` | The next step, or one step back |
| `↓` `↑` | The next slide, or the one before |
| `/` | Ask about this slide |
| `V` | Talk to him |
| `D` | Draw on the slide |
| `C` | The chat, where everything he said can be read again |
| `T` | The map of the course |
| `F` | Full screen |

</details>

## How it works

### Everything he does is a list of small steps

A lesson, an answer and a review all have the same form. Each step says one or two sentences, points at one thing and has a face. This is the step you see in the first recording when the rest of the slide goes dark:

```json
{
  "say": "The right side only has to push blood to the lungs, which are close by. The left side has to push blood round the whole body, so its ventricle needs a thicker wall.",
  "move": "spotlight",
  "at": 42,
  "face": "attentive",
  "pace": "press"
}
```

`at` is a number because the page numbers everything on a slide that can be pointed at, and only the page knows exactly where number 42 is. The model picks what to talk about, and the page works out the position. If the slide has changed since then, the page looks for the same words. When they're gone, he says his sentence without pointing.

A step can also do something, such as ask a question, offer a few answers to pick from, make a new slide or open a board.

### Code keeps the place, and the model only writes

No model call decides where you are in a course. The lesson loop (`lib/lesson/loop.ts`) is plain code. It knows which step is showing, which ones you've heard and where to go back to. Your question opens a second list of steps beside the lesson, so the lesson never has to wait for it.

```mermaid
sequenceDiagram
    actor You
    participant Page as The page
    participant Server as The server
    participant Claude
    participant Deepgram

    You->>Page: type, talk, draw, or drop him on something
    Note over Page: he stops within 0.1 s and<br/>remembers his sentence
    Page->>Server: your question and what you pointed at
    Server->>Claude: the rules, the course, the slide, the question
    loop for every step, as soon as it is written
        Claude-->>Server: a step
        Server-->>Page: the step
        Page->>Server: say this
        Server->>Deepgram: the sentence
        Deepgram-->>Server: his voice, while it is still being made
        Server-->>Page: his voice
    end
    You->>Page: Resume
    Note over Page: he starts that sentence again
```

### Every slide has one lesson, and everyone hears the same one

The first time a slide is taught, its lesson is written, checked and kept, together with the recordings of his voice. After that it starts at once and costs nothing. What's made for you comes on top: your answers, your boards, and a step about whatever you got wrong last time.

When a course has been read in, he also makes notes on each slide. They say why the thing is so, give an everyday example, and name the mistakes people usually make with it. That's how a lesson can begin with a question and explain afterwards. It also means a wrong answer gets a hint about that particular mistake.

### The board waits for his voice

The model writes a whole board turn within seconds, much faster than anyone can say it. So the page plays it in order. What he announces in a sentence appears once he has said it, and his handwriting starts while he's still talking. If you interrupt him, his next turn is told how many of his words you heard, so he doesn't count on something you missed.

Everything on a board follows the same rules, whether it's a line of text or a 3D engine. You can drag it, make it bigger, open it alone or save it to your library, and he can do the same. He also sees what you did with it, for example where you left a slider. Labs, quizzes and slides run in sandboxed frames, so code the model wrote can't reach the rest of the page.

### We check what he makes

We went through 34 questions from his early lessons, and 4 of them had a wrong key or two right answers. A student who was right was told they were wrong. So now:

- A second model call answers each question without seeing the key. If it comes to a different answer, the question is written again, and if that doesn't help, it's left out.
- A new slide is looked at as a picture, because a drawing can have perfect code and still show the wrong thing.
- If you press "I think this is wrong", he works it out again from the slide. Then he corrects it, or shows you why it holds.

### From a file to a course

```mermaid
flowchart LR
    deck["PowerPoint or HTML"]:::you --> draw["Every slide is opened in<br/>a real browser and measured"]:::him
    doc["PDF, Word, text or link"]:::you --> cut["Cut into passages that<br/>keep their page numbers"]:::him
    topic["Just a topic"]:::you --> wiki["Wikipedia articles<br/>about it"]:::him
    cut --> plan["A plan with units"]:::him
    wiki --> plan
    plan --> make["Slides for one unit,<br/>checked before they are kept"]:::him
    make --> draw
    draw --> notes["Notes for each slide"]:::him
    notes --> lesson["The lesson"]:::done

    classDef you fill:#ffcc3d,stroke:#15183a,color:#15183a
    classDef him fill:#d9ccfb,stroke:#15183a,color:#15183a
    classDef done fill:#5fcf72,stroke:#15183a,color:#15183a
```

This runs as a durable workflow with the [Workflow SDK](https://workflow-sdk.dev). Each finished step is saved, so after a crash it goes on from there. When you study a document, he has the fitting passages at hand and can tell you which page something is on.

### The models

Claude does the thinking, and one table in `lib/providers/claude.ts` says which model gets which job. Sonnet writes everything a student hears or sees. Haiku works behind it, for example on reading slides and checking questions. Deepgram is his voice and his ears, and he can speak 15 languages.

Two things keep it quick and cheap:

- **The prompt is ordered by how many people share it.** The rules come first, then the course, then the board's manual, and what's about you comes last. Claude's cache can reuse the shared parts. On our own site, 94% of what the model read came from there (measured on December 25, 2026).
- **He starts before he's finished.** Steps are shown as they're written, and his voice plays while the rest of the sentence is still being recorded.

In a test on the same day, the model's first sentence came 1.9 seconds after a question, 3 seconds after asking for a new lesson and 1.5 seconds on a board. Those are averages over 12 recorded requests, and his voice needs about half a second more for a new line.

### Strangers, children and bills

Every route that costs money asks one function first (`lib/budget.ts`). It counts per person, per address and for the whole app, and the limits are one line in the environment. By default that's $3 a day for one person and $50 a day for everyone. A lesson you've started can still be finished when the limit is reached, out of a small reserve.

He also knows what to do when somebody tells him they're in danger. He answers with help first, and that works even when the model can't be reached.

### How he looks

He's a cursor with a face, because a teacher at a blackboard mostly points. His tip touches the thing he's talking about, and his body stays off it. The model picks a face for every step, and "thinking" only shows while something is being worked on.

| <img src=".github/readme/face-attentive.svg" width="72" alt="His attentive face"> | <img src=".github/readme/face-curious.svg" width="72" alt="His curious face"> | <img src=".github/readme/face-pleased.svg" width="72" alt="His pleased face"> | <img src=".github/readme/face-puzzled.svg" width="72" alt="His puzzled face"> | <img src=".github/readme/face-thinking.svg" width="72" alt="His thinking face"> |
| :---: | :---: | :---: | :---: | :---: |
| attentive | curious | pleased | puzzled | thinking |

Colours mean the same thing all through a lesson. Yellow is you: your question, and the place you pointed at. Blue is a written answer, green is a new slide or the way on, coral means something didn't work, and purple is him. You can give him another colour in the settings, but never one of those four.

## Run it

You need Node 24, pnpm, and a Postgres database. The quickest way to get the database is Docker.

```sh
pnpm install
pnpm exec playwright install chromium   # the browser that reads and draws slides

docker run -d --name lumen-db -p 127.0.0.1:5432:5432 \
  -e POSTGRES_USER=lumen -e POSTGRES_PASSWORD=lumen -e POSTGRES_DB=lumen postgres:18

cp .env.example .env.local
```

Then open `.env.local`, fill in the keys and set the database:

```sh
DATABASE_URL=postgres://lumen:lumen@localhost:5432/lumen
```

| Key | What it's for | Without it |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | Claude, for everything he writes | He can't teach, but the pages under "Look around without a key" work |
| `DEEPGRAM_API_KEY` | His voice, and hearing yours | He teaches in writing |
| `EXA_API_KEY` | Web search, for looking things up and finding pictures | He answers from the course and what he knows |
| `SHYFAI_API_KEY` | An image service that works like OpenAI's. `SHYFAI_API_BASE` is its address | He has no generated pictures |

```sh
pnpm dev     # http://localhost:3000, and the tables are made on the first visit
pnpm smoke   # makes a few small calls to Claude and says whether they work, for about 3 cents
```

With your own keys, an answer costs about 1.4 cents, the lesson for a new slide about 2, a new lab about 12, and a new course with its first five slides about 30. His voice comes on top of that. Uploads, pictures and recordings are kept in `./data`, or in the folder that `LEARNEASE_DATA_DIR` names.

### Look around without a key

These pages play recorded lessons and ready-made examples, so they never call a model:

| Page | What's there |
| --- | --- |
| `/showcase` | The heart lesson from the first recording |
| `/design/games` | All eight kinds of game and quiz, two of each |
| `/dev/lab3d` | The 3D models and labs |
| `/dev/widgets` | Everything else that can stand on a board |
| `/design` | The colours, the buttons and his three shapes |

## What's in the folders

| Folder | What's in it |
| --- | --- |
| `app/` | The pages and the API routes |
| `components/guide/` | Him: his body, his faces, how he moves, and his bubble |
| `components/deck/`, `components/board/`, `components/widget/` | The lesson, the board, and what stands on it |
| `lib/lesson/` | The lesson loop, which knows where you are |
| `lib/teaching/` | Notes and lessons for each slide, and the lessons we wrote by hand |
| `lib/agents/` | The model's jobs: lessons, answers, slides, boards and checks |
| `lib/prompts/` | What he's told. `p0.md` has the rules he teaches by |
| `lib/providers/` | Claude, and Fireworks as the other way to run it |
| `lib/widgets/`, `public/widget-frame/` | The rules every widget follows, and the code that runs in its frame |
| `public/slide-frame/` | What runs inside a slide: pointing, marks and games |
| `lib/ingest/`, `lib/passages/`, `lib/roadmap/` | Reading decks and documents, and planning courses |
| `lib/recall/` | What you got wrong, and when it comes back |
| `samples/` | The three courses everyone gets |
| `scripts/`, `tools/` | Reports, checks, deploying, and how the pictures were made |

It's built with Next.js 16, React 19, Tailwind 4, Postgres with Drizzle, three.js, and Playwright for drawing slides on the server.

### Before you change something

```sh
pnpm typecheck
pnpm lint
pnpm test
```

The tests bring their own database and need no keys. If you change how the app looks, start it and make the pictures on this page again:

```sh
BASE=http://localhost:3000 node tools/readme/assets.mjs   # needs ffmpeg
pnpm tsx tools/readme/faces.tsx
```

## Credits

The 3D heart in the recording is made from [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html), © The Database Center for Life Science, licensed under CC Attribution 4.0 International. We cut it open, coloured it and named its parts. The brain comes from there too. The Earth and the Moon use maps from NASA, and the molecules come from PubChem. The photo of Buzz Aldrin on the Moon was taken by Neil Armstrong for NASA. A lab shows the source of its model, and the full list is in `lib/assets/shared.ts`.

The slides in the recordings are from our own sample course, "The heart and circulation".

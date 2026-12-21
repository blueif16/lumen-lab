# Lumen Lab

Lumen Lab is for students, and for anyone learning something new, who would rather see an idea than read another page about it.

Most learning material is a wall of text. When one part of a slide doesn't make sense, you're on your own. You search, and what you find is another wall of text, written for somebody else. It's easy to give up before it clicks.

In Lumen Lab a small companion teaches you. He goes through your course slides out loud and points at each part as he explains it. When you're stuck, you point at the part and ask in your own words, or just talk to him, and he answers right there. When an idea needs more room, he opens a board and builds it while he talks. He writes a formula out step by step, puts up a picture, or hands you a lab to play with: drag a slider and watch a wave change, or cut open a 3D heart and tap its parts. And he can check you got it with a quick quiz.

He also learns how you like to learn. Tell him you learn best from quizzes and he'll reach for a quiz first. Search for any topic and he can plan a course on it. He reads up on it, splits it into units, and turns the first one into slides you can study the same day.

Behind him are AI agents on open models, served through Fireworks Nexus, and Deepgram gives him his voice.

## Run it

You need Node 24 and pnpm.

```sh
pnpm install
cp .env.example .env.local   # then fill in the keys
pnpm dev
```

Open http://localhost:3000. The keys in `.env.local`:

- `FIREWORKS_API_KEY`: every model call goes through Fireworks Nexus (`model: "auto"`).
- `DEEPGRAM_API_KEY`: his voice, and hearing yours when you talk to him.
- `SHYFAI_API_KEY`: the image service for pictures he draws.
- `EXA_API_KEY`: web search, for pictures from the web and for reading up on a topic.

Everything the app saves (the database, uploads, pictures and recorded voice) goes in `./data`, or in the folder `LEARNEASE_DATA_DIR` names.

## Checks

```sh
pnpm typecheck
pnpm lint
pnpm test
```

## Built with

Next.js, React, Tailwind, SQLite with Drizzle, Playwright for rendering slides, Fireworks for the models and Deepgram for speech.

// The form in which a person marks the same talks before anyone sees the judge's marks. One file that opens in any browser and
// sends nothing anywhere: what is ticked is kept in the browser, and saved as a file for the report.
import { CASES } from "./cases";
import { markNames, MARKS } from "./marks";
import type { Talk } from "./talk";

const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const who = { student: "Student", companion: "Companion", lesson: "Lesson, written before" } as const;

export function formPage(run: string, talks: Talk[], standIn: boolean): string {
  const parts = talks.filter((t) => !t.error).map((t, i) => {
    const c = CASES.find((x) => x.id === t.id)!;
    return `<section id="${t.id}"><h2>${i + 1}. ${html(c.who)}</h2>
<p><b>Has this wrong, and doesn't know it:</b> ${html(c.idea)}</p><p><b>What is right:</b> ${html(c.truth)}</p>
<details><summary>The slide</summary><pre>${html(t.slide)}</pre></details>
<ol class="talk">${t.lines.map((l) => `<li class="${l.by}"><b>${who[l.by]}</b><span>${html(l.text)}</span></li>`).join("")}</ol>
<table>${markNames.map((m) => `<tr><td>${html(MARKS[m].name)}<small>${html(MARKS[m].ask.replace(/ Quote [^.]*\./, ""))}</small></td>${
  [["yes", "Yes"], ["no", "No"], ["?", "Can't tell"]].map(([v, label]) => `<td><label><input type="radio" name="${t.id}/${m}" value="${v}"> ${label}</label></td>`).join("")}</tr>`).join("")}</table></section>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Marking ${html(run)}</title><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:860px;margin:0 auto;padding:24px 20px 120px;color:#1d1d1f;background:#fbfaf7}
section{margin:0 0 56px;padding-top:12px;border-top:1px solid #ddd}pre{white-space:pre-wrap;font:14px/1.5 inherit}
.talk{list-style:none;padding:0}.talk li{display:grid;grid-template-columns:150px 1fr;gap:12px;padding:6px 10px;white-space:pre-wrap}
.talk li b{font-weight:500;color:#666}.talk .companion{background:#eef4fb}.talk .lesson{color:#777}
table{border-collapse:collapse;width:100%}td{padding:8px 10px 8px 0;border-top:1px solid #e6e3dc;vertical-align:top}td:not(:first-child){white-space:nowrap}
small{display:block;color:#666;max-width:52ch}.warn{background:#ffe9b8;padding:10px 14px}
footer{position:fixed;inset:auto 0 0;background:#fff;border-top:1px solid #ccc;padding:12px 20px;display:flex;gap:16px;align-items:center;justify-content:center}button{font:inherit;padding:8px 18px}
</style>
<h1>What did the companion do in these talks?</h1>
${standIn ? '<p class="warn">These talks come from the stand-in, so its words mean nothing. This page only shows that the form works.</p>' : ""}
<p>A model played the students and has marked the talks too. Its marks stay closed until yours are saved, because we want to know whether it sees what you see. Read each talk and tick what you find. "Can't tell" is a fine answer.</p>
${parts.join("\n")}
<footer><span id="left"></span><button type="button" id="save">Save the marks</button></footer>
<script>
const run = ${JSON.stringify(run).replace(/</g, "\\u003c")}, key = "teaching-eval " + run;
const all = [...document.querySelectorAll("input[type=radio]")], names = [...new Set(all.map((i) => i.name))];
let marks = {}; try { marks = JSON.parse(localStorage.getItem(key)) ?? {}; } catch {}
for (const i of all) i.checked = marks[i.name] === i.value;
const left = () => { const n = names.filter((x) => !(x in marks)).length; document.getElementById("left").textContent = n ? n + " still to tick" : "All ticked"; };
document.addEventListener("change", (e) => { if (e.target.name) { marks[e.target.name] = e.target.value; try { localStorage.setItem(key, JSON.stringify(marks)); } catch {} left(); } });
document.getElementById("save").onclick = () => {
  const out = {};
  for (const [name, v] of Object.entries(marks)) { const [id, m] = name.split("/"); (out[id] ??= {})[m] = v === "yes" ? true : v === "no" ? false : null; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ run, marks: out }, null, 1)], { type: "application/json" }));
  a.download = run + ".person.json"; a.click();
};
left();
</script></html>`;
}

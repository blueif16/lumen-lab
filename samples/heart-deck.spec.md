# The heart and circulation: the showcase deck

`heart-deck.html` is the deck the front-page demo runs on. It is a Year 10 biology lesson of 8 slides, made as one
self-contained HTML file (0.85 MB: fonts, pictures and diagrams are embedded). It goes through the normal import box
like any teacher's deck, with no `data-le-*` hints.

## Look

An engraved anatomical plate. Fine ink lines on warm paper, Cormorant Garamond for titles and Crimson Pro for text.
Besides ink, only two colours are used, and only for blood: red is blood rich in oxygen, blue is blood poor in
oxygen. They are never used as decoration, so the page stays calm and his rings and underlines stand out. The stage is
1920×1080 and scales to fit. Keys: → / Space / PageDown / ↓ next, ← / PageUp / ↑ back, Home, End. Click and swipe also
work. Nothing animates on its own, because the import compares screenshots.

**How it stays pointable.** The import turns each `<svg>` into one shape named by its `aria-label`, plus one shape per
`<text>`. Its inner parts are not shapes. So every chamber, vessel, valve and arrow is its own small
`<svg role="img" aria-label="…">`, placed absolutely over the drawing. The labels are HTML text. Slide 2 imports as 45
shapes, slide 3 as 47 and slide 4 as 47.

## Slides

| # | Title | What it teaches | Demo role |
|---|---|---|---|
| 1 | The heart and circulation | The heart is two pumps side by side, and blood goes all the way round in about a minute. The red/blue key. | Opening. Engraved heart picture. |
| 2 | Four chambers | Atria take blood in, ventricles pump it out. The right side pumps to the lungs and the left to the body, so the left ventricle wall is thicker (about 1 cm against about 3 mm). The note "Left and right are the patient's left and right." | **The main demo slide.** He teaches it in steps: rings, underlines and pointing at any chamber, vessel, valve or arrow. The visitor boxes the drawing and asks why the left is on the right. |
| 3 | Two loops | The lung loop and the body loop. One drop's trip in 7 numbered stops, with matching badges 1-7 on the diagram. Pulmonary veins are the only adult veins with oxygen-rich blood. | The visitor types "let me practise the steps in order" and he makes an order game. |
| 4 | Valves and heart sounds | Valves let blood through one way only. Lub is the tricuspid and mitral (AV) valves closing, dub is the pulmonary and aortic (semilunar) valves closing. A drawn sound trace. | A good place for sound later. The four valves are separate shapes. |
| 5 | Heart rate and exercise | Muscles need more blood when running. The heart sends more in two ways: more beats, more blood per beat. Bars: about 70 to about 200 beats a minute, about 70 to about 100 mL. Find your pulse. | The visitor asks for a new board: "Why does my heart beat faster when I run?" |
| 6 | Cardiac output | Cardiac output = heart rate × stroke volume. At rest 70 × 70 mL = 4,900 mL, about 5 L a minute; running hard about 20 L. Five 1 L flasks: about all your blood goes round every minute. | Numbers to ask about or to build a calculator on. |
| 7 | How we know blood goes round | Harvey, De motu cordis (1628): his sum (small guesses that still add up to more blood than the body holds) and his arm experiment with the vein valves. | History and evidence. A real 1628 figure. |
| 8 | Sources and credits | Facts, pictures and type, with sources. | Credits. |

## Facts and where each was checked (2026-12-20)

| Fact on the slides | Source |
|---|---|
| Four chambers; atria receive, ventricles pump; pulmonary and systemic circuits; the pulmonary veins are "the only post-natal veins in the body that carry highly oxygenated blood" | OpenStax, *Anatomy and Physiology 2e*, 19.1 Heart Anatomy (2022). https://openstax.org/books/anatomy-and-physiology-2e/pages/19-1-heart-anatomy |
| Left ventricle wall 0.6-1.0 cm in men (0.6-0.9 in women), so "about 1 cm"; right ventricle wall 3 ± 1 mm | Lang et al., "Recommendations for cardiac chamber quantification by echocardiography in adults", *J Am Soc Echocardiogr* 28:1-39 (2015). https://doi.org/10.1016/j.echo.2014.10.003 |
| "The S1 heart sound is produced as the mitral and tricuspid valves close in systole"; "The S2 heart sound is produced with the closing of the aortic and pulmonic valves in diastole" | Dornbush and Turnquest, "Physiology, Heart Sounds", StatPearls (updated 2023-07-17). https://www.ncbi.nlm.nih.gov/books/NBK541010/ |
| Stroke volume about 70 mL ("The average stroke volume of a 70 kg male is 70 mL"); CO = SV × HR | StatPearls, "Physiology, Stroke Volume". https://www.ncbi.nlm.nih.gov/books/NBK547686/ ; OpenStax A&P 2e 19.4 |
| Rest: about 70 beats × about 70 mL, about 5 L/min. Hard exercise: heart rate about 200, stroke volume about 100 mL, cardiac output about 20 L/min | Joyner and Casey, "Regulation of increased blood flow (hyperemia) to muscles during exercise", *Physiol Rev* 95:549-601 (2015). https://pmc.ncbi.nlm.nih.gov/articles/PMC4551211/ |
| An adult has about 5 L of blood ("nearly 5 liters of circulating blood") | Sharma and Sharma, "Physiology, Blood Volume", StatPearls (2023). https://www.ncbi.nlm.nih.gov/books/NBK526077/ ; OpenStax A&P 2e 18.1 (men 5-6 L, women 4-5 L) |
| Harvey: "The heart makes more than a thousand beats in a half hour"; each beat sends out a small part of what the ventricle holds, which still adds up to "a greater quantity than is present in the whole" body; the belief then was that food makes new blood; the vein-valve experiment on the arm | Kilgour, "William Harvey's use of the quantitative method", *Yale J Biol Med* 26(5):410-421 (1954), quoting Leake's translation. https://pmc.ncbi.nlm.nih.gov/articles/PMC2599557/ |

The slide gives no ounce figure for the ventricle. Kilgour's quote has "two ounces or three ounces or an ounce and a half"
and "more than two ounces" in a cadaver, and translations differ, so the slide says only that each beat pushes out "a
little blood".

## Pictures

- **Title heart** (slide 1) and **runner** (slide 5): drawn for this deck by `gpt-image-2.6` through the local image
  service (`qingming/tools/shyfai_image.py`, 2k), black ink only, then the paper was evened to white so it multiplies
  onto the deck's paper. They are decoration, not anatomical references. Both prompts are below.
- **Harvey's forearm figures** (slide 7): "W. Harvey; Exercitatio anatomica... valves in forearm", Wellcome
  Collection L0019696, CC BY 4.0, via Wikimedia Commons:
  https://commons.wikimedia.org/wiki/File:W._Harvey;_Exercitatio_anatomica..._valves_in_forearm._Wellcome_L0019696.jpg
- **Diagrams** (slides 2-6): SVG drawn for this deck. Simplified and not to scale: the pulmonary artery is drawn as a
  T-bar in front of the aorta, only 2 of the 4 pulmonary veins are drawn, and the chambers are cut open in one plane.
- **Type**: Cormorant Garamond and Crimson Pro (latin subsets, embedded), SIL Open Font License 1.1.

<details><summary>Title heart prompt</summary>

```
A plate from a nineteenth-century anatomy atlas: a human heart seen from the front, printed as a copperplate engraving.

WHAT IS IN THE PICTURE
- One human heart, whole and unopened, seen from the front, tilted slightly with its point down and to the right of the picture.
- At its top, the great vessels cut short: the arch of the aorta curving up and over, the pulmonary trunk in front of it, and the superior vena cava beside them.
- The coronary vessels run over its surface in the grooves between the chambers.
- Nothing else: no body, no hands, no table, no instruments.

LAYOUT
- The heart fills the right third of a wide 16:9 sheet, about four fifths of the sheet's height, centred on the right third.
- The left two thirds of the sheet are empty paper, with nothing drawn on them.

STYLE
- Fine black ink lines only, as engraved on copper: cross-hatching and curved hatching that follow the form, stipple in the soft areas, a thin clean outline.
- Shading from one soft light at the upper left, with a small hatched shadow under the heart.
- Plain warm white paper, evenly lit, with no stains, no fold marks, no border and no frame line.
- No colour at all: black ink on paper.

Do not add any text, letters, numbers, labels, leader lines, captions or signature.
```
</details>

<details><summary>Runner prompt (3:4)</summary>

```
A plate from a nineteenth-century anatomy atlas, printed as a copperplate engraving: a young person running.

WHAT IS IN THE PICTURE
- One young adult runner seen from the side, mid-stride, running towards the left of the picture: one foot pushing off behind, the other knee lifted in front, the arms bent and swinging.
- Plain modern running clothes: a short-sleeved T-shirt, running shorts and running shoes. Short hair.
- A short hatched shadow on the ground under the feet. No ground line beyond it, no scenery, no track, no other people.

LAYOUT
- A tall 3:4 sheet. The runner stands in the middle and fills about four fifths of the sheet's height, with an even margin of empty paper all round.

STYLE
- Fine black ink lines only, as engraved on copper: hatching and cross-hatching that follow the muscles and the folds of the clothes, stipple on the skin, a thin clean outline.
- Shading from one soft light at the upper left.
- Plain warm white paper, evenly lit, with no stains, no fold marks, no border and no frame line.
- No colour at all: black ink on paper.

Do not add any text, letters, numbers, labels, leader lines, captions or signature.
```
</details>

## Checked through the real app (2026-12-20, dev server, live model)

- Import box: all 8 slides ready in about 16 s, every slide kept live (no warnings), pack built.
- Slide 2, his lesson (7 steps): he ringed the patient's-left-and-right note, spotlit the wall paragraph, pointed at the
  heart muscle and at the pulmonary-vein arrow, and asked a choice question (which ventricle has the thicker wall).
  Every mark landed on the shape it named. In this run he did not pick the right atrium; it is there as its own shape.
- Slide 2, box the drawing and ask "why is the left on the right?": two steps. He pointed at "← Patient's right", then
  at "Patient's left →", and the words were right.
- Slide 3, "let me practise the steps in order": he made slide 3.a "One drop's trip in order", an order game in the
  deck's own type and paper. It had 6 stops, not 7: the vena cava was left out, though he said "seven stops".
- Not checked here: the new board on slide 5 (board code belongs to another worktree).

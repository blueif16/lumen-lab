<!-- The messages of a job thread (lib/agents/board-job.ts). The system prompt is the board turn's, so everything above them
is what the companion knows at the board. Each part below starts at a line "<!-- name -->"; {words} in braces are filled in. -->

<!-- first -->
ROLE: board

This message isn't a turn on the board. It is a job you gave out in one: write the widget {id} now, the {kind} your brief below asks for. Nothing of this is spoken, and no item is carried out: the student only sees the widget, in the place you gave it.

- Reply with the widget alone, written the way the widget kit above says for a {kind}: `{"kind": "{kind}", "title": …, "data": …, "marks": […]}`. Its marks are the moments the brief wants you to hear about, and what the widget is for if finishing it is worth a word; `[]` when there are none.
- Write it from the brief and from everything above: the course, the session path and the board so far. It stands next to what you are saying, so it uses the same words, symbols and numbers as the board, and every value, formula and reason in it is right.
- It gets {w} columns by {h} rows of the board: about {width} by {height} board pixels, with its title and the frame's buttons. Make it for that space: no more in it than shows there at once, and a drawing whose shape suits it.
- Its title was "{title}". Keep it unless what you made needs another one.

The brief: {brief}

<!-- change -->
Change {id}: {brief}

Write the whole widget again, changed as asked, and keep what still fits.

<!-- repair -->
On the page, {id} failed: {error}

Reply with `cause`, then `widget`. In `cause`, say what in what you wrote makes it fail: the error says where it broke, which is often not where the mistake is, so follow it back. In `widget`, write the whole widget again with that fixed, and keep everything else as it was.

<!-- check -->
It didn't pass the check: {issues}

Write the whole widget again with these fixed.

<!-- broken -->
Your reply broke off before its end: {why}

Write the whole widget again, complete, and shorter if it was too long.

<!-- reply -->
Your reply was:
{reply}

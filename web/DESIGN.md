---
name: Aegis
colors:
  green: "#10211a"
  wall: "#1d3f32"
  wall-lit: "#2a5646"
  ink: "#101814"
  quiet: "#52605a"
  paper: "#f4f6f3"
  sheet: "#ffffff"
  line: "#d5dbd6"
  on-green: "#a9b8b0"
  red: "#a3121b"
  amber: "#f0c75e"
  gray: "#d3dad6"
  pale: "#e6efe9"
typography:
  display:
    fontFamily: Schibsted Grotesk
    fontWeight: 500
    letterSpacing: -0.035em
  body:
    fontFamily: Schibsted Grotesk
    fontWeight: 400
  code:
    fontFamily: SF Mono
---

# Aegis: two cases

## The idea
Two plain metal cases stand in a green room. They carry the same name and look the same, open or shut. One has a
hidden floor, and under it is the key to your cloud account. That is a bad package update: nothing you can see is
different.

Everything the page shows follows from it. The plate that hides the key has the eight lines of code etched on it.
Taking the plate out is removing the lines.

## Keep it simple
One idea per screen, said once. A section earns its place by showing the product, proving something or answering a
question. If a sentence can go, it goes. Every section has one thing to play with, and what you learn from it is the point
of the section. The game, for one, can't be won by looking, and that is the reason to use Aegis.

## Color
- **Green** is the room, the product section and the side of the app. Buttons are a lighter green.
- **White and near-white** are where you read.
- **Red** only ever means harm: Block, a new unwanted behavior, the compartment under the hidden floor.
- Verdicts: Block is red, Review is amber, Inconclusive is gray, Pass is very pale. Pass is never a strong green,
  because green would say "safe".
- No gradients, glow or glass. The exceptions are the shadows at the left and top of the film, which keep words
  legible.

## Type
Schibsted Grotesk for everything: medium weight when large, regular for reading, semibold for a short label. Sentence
case. Code uses the computer's own code font.

## Photographs
Every picture is of the same two cases in the same room and the same light. They are rendered in Blender with real
light paths, not taken with a camera, and the page never claims otherwise. A new picture is a new view in
`tools/film/stills.json`. The cases in the pile and in the app are drawn by the page itself, in the same metal and light.
Don't mix in stock photos or drawings.

## Shape and layout
Wide margins. Thin lines only between rows. Controls have small rounded corners, like the edges of the cases. Content
isn't put in cards. Words sit in the shadow on the left of the film, the object on the right.

## Motion
Scrolling moves the camera and takes the two cases apart, and a caption's words come up one after another. It never
stops and never jumps: every bit of scroll moves something. The film has four effects, and each one explains
something: a line of light goes down both versions to compare them, a light reads the eight lines, a marker goes over
the one that gives it away, and red comes down over the update with the verdict. Three more things follow the scroll:
the product comes up to full size, red comes down over the real incidents one by one, and a lamp comes on at the end.
The cases in the last picture carry whatever package name is typed in the form.

Things can be touched, and they answer the way the real thing would. A lid lifts when you point at its case. Hanging
parts can be pulled and spring back. A pulled part stays exactly under the pointer, goes over the others and never
through them, and takes its shadow with it. Each one is drawn from a photograph of that part alone. Threads can be plucked, and each one is a recorded run. Pulling the plate out is
the same as pressing the button that takes the lines out. The three real cases open on what was inside: a key, a
miner's pick, some coins. The pointer carries a small lamp that lights the metal, not a glow around the cursor.
On the first screen it also opens a round window into the shut cases. At the end of the page it carries the lamp of the
whole room, and the shadows swing round. Point at a line on the plate and the page says what that line does. The threads
ring, but only once sound is on. A case can be slid left or right to decide on an update. A pile of packages can be thrown
about, and it holds exactly what one real install brings. Each question has an object on a turntable.
Everything that can be dragged can also be done, or read, without dragging. With less motion the thread board is
finished at once and the lids open without moving.

In the app, a verdict in the list grows into the banner of its report, but only for the mouse and touch; keys are instant. The graph can tell its own story, one step after another. While a check runs, every finished run drops a case on
its stack, so waiting is something to watch. Buttons press in slightly. Only small
things move by themselves: leaf shadows in the opening, a slight float while the parts hang in the air, and the window and
the turntable while no hand is near. Sections don't fade in.

## Don't
- Use red or amber for decoration.
- Add ornament to the cases or the room: no mouldings, handles, crests, shields or padlocks.
- Set one word of a headline in italics or color, add small labels above headings, or number things that aren't
  steps.
- Call a result safe.

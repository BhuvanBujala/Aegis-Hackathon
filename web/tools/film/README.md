# Making the film

The two metal cases, the room, the light and the camera are all code. Blender's Cycles renderer turns them into
pictures, with real reflections and depth of field. Nothing here runs on the site: the results are already in
`public/film/`.

The page then moves those pictures in three dimensions. It knows the shape of the scene (`public/film/shape.bin`)
and where everything is at any moment (`src/film/moves.ts`, the same file Blender uses), so between two rendered
frames it can work out every step exactly. That is why 220 frames are enough for a scroll that never stutters.

You need Node, Google Chrome and Python 3.13. A graphics chip helps a lot. The numbers below are from an 8 GB M1.

```sh
cd tools/film
npm install
python3.13 -m venv env && env/bin/pip install bpy==5.3.1 pillow

npm run export                          # the models, labels and page shapes, into in/   (10 seconds)
env/bin/python paint.py                 # leaves and the window, into in/
env/bin/python look.py 960 540 24 80 dusk   # a quick look at one moment, or one photograph, in look/

env/bin/python render.py film           # every frame, about an hour. Stop and start it as you like
env/bin/python render.py stills         # the large photographs, about 7 minutes
env/bin/python incidents.py             # the three cases for the real incidents, about 2 minutes
env/bin/python incidents.py open        # the same three opening, one at a time, about 7 minutes
env/bin/python board.py                 # the wall of pins behind the threads, wide and tall, about 2 minutes
env/bin/python loose.py                 # every part that can be pulled, by itself, and the room without them, about 3 minutes
env/bin/python play.py inside           # the opening with the fronts of the cases cut away, a minute
env/bin/python play.py gate             # the four cases of the game opening, and the empty table, about 25 minutes
env/bin/python play.py asks             # the five things beside the questions, turning, about 25 minutes
env/bin/python play.py asks deep        # how far away everything on that turntable is, half a minute
env/bin/python play.py lamp             # the last picture with the lamp in 24 places, about 5 minutes

env/bin/python pack.py tape   ../../public/film     # the film as two small H.264 tapes
env/bin/python pack.py stills ../../public/film     # the photographs as webp, large and small
env/bin/python pack.py lids   ../../public/film     # the three cases opening and shutting, as short clips
env/bin/python pack.py gate   ../../public/film     # the four cases of the game, as short clips
env/bin/python pack.py asks   ../../public/film     # the turntable: one tape, five photographs and the distances
env/bin/python pack.py lamp   ../../public/film     # the lamp, as one tape
env/bin/python pack.py loose  ../../public/film     # the cut-out parts on one sheet, and where each one is (src/film/loose.json)
```

| File | What to change there |
| --- | --- |
| `../../src/film/moves.ts` | Where the camera, the lids, the plate, the key and the light are at every moment. |
| `stills.json` | The photographs. Each starts from a moment of the film and changes a few things. |
| `incidents.py` | The three cases above the real incidents. Their labels are drawn in `export.js`. |
| `loose.py` | The parts that hang in the air, cut out one by one. The page puts them together again when one is pulled. |
| `play.py` | Everything people play with: the window, the game, the turntable, the lamp. |
| `board.json` | The camera and the pins for the thread board. The page reads it too, so the threads end on the pins. |
| `scene.py` | Metals, wall and table, the window, the lens. |
| `set.js` | The shape of the cases, the key and the room. |
| `code.json` | The eight lines on the plate. A test checks that they match the sample report. |

If you move a part or the camera in a new way, run `env/bin/python where.py` and copy `where.json` here. A test compares
it with the page's own maths, to a third of a pixel.

`render.py` spreads the frames by how much moves, not by time, so slow moments use few and fast ones use many.

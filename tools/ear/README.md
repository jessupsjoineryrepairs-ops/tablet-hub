# Nova's own ear

`public/ear/` hears "Hey Nova", on the tablet itself, and nothing else. This folder is how it was made. None of it runs on the tablet.

## What it does

1. The microphone, 16,000 numbers a second, lifted when the room is quiet (`ear.c`, `step`), becomes 80 bands every 10 ms.
2. A small speech network that has listened to 10,000 hours of real people (a streaming "zipformer", made for finding key words) turns every 320 ms of
   that into eight frames of 320 numbers. It is used as it is, only written differently: `tape.py` turns the published ONNX file into a list of
   plain steps, and `ear.c` works through the list.
3. From each frame the network's own idea of which part of a word comes next is worked out for the places in "HE Y NO V A" (`extra.py`; `parts` in `ear.c`).
4. A few small layers of our own ("judges", the average of a few of them) look at the last second and say how sure they are that somebody has just said
   her name: above 0 is likelier than not. That is all `worker.js` sends to the page. When it hears something like "hey no…" it looks every 80 ms.
5. `public/voice.js` (`earSays`) decides. `nova.bin` holds the lines for each setting under "How easily it wakes": from `clear` she wakes at once, from `sure` as
   soon as the online speech service doesn't say otherwise (or doesn't answer), from
   `maybe` the online speech service must have heard her name too, from `faint` it must have written exactly that.

## Files

| | |
|---|---|
| `ear.c` | the sums; how to make `ear.wasm` is on its fourth line |
| `tape.py` | the network as a list of steps: `python3 tape.py $EAR/e` |
| `pack.py` | `net.bin` (the network) and `nova.bin` (our own layers and the lines) |
| `layers.py`, `judge.py` | our own layers, and teaching them |
| `hear.js` | plays test sounds to the finished ear and writes down how sure it was, and when |
| `get.sh`, `texts.py`, `gen.py`, `noise.py`, `rirs.py`, `mswc.py`, `words.py` | the raw material: made-up voices saying it and things like it, real words, real rooms, noises |
| `aug.py`, `build.py`, `lots.py` | hours of everything that isn't her name: a TV, music, people reading, single words, look-alikes |
| `scenes.py` | half-minute evenings at home in which she is called now and then |
| `fairtest.py`, `fair.py` | evenings in ordinary furnished rooms, with voices she has never heard: how many calls she catches, and what fools her |
| `zf.py`, `zpca.py`, `extra.py`, `ex2.py` | all of that through the network |

## Making it again

Python with numpy, soundfile, onnx, onnxruntime, jax, pyroomacoustics and sherpa-onnx; clang for the wasm. About 40 GB, and on four processors half a day.
Everything lives in one folder: `export EAR=/some/folder`. The names that are often called at home can go in `$EAR/names.txt`, one on a line: then she also learns
that "Hey Mia!" isn't her.

```bash
bash get.sh && python3 words.py && python3 rirs.py && python3 noise.py esc snsd sc voices && python3 gen.py 4
python3 zpca.py && python3 lots.py 4 && python3 scenes.py 4 36 && python3 ex2.py
LINES='{"1":{"clear":3,"sure":1.5,"maybe":0,"faint":-0.6},"2":{"clear":2,"sure":0.5,"maybe":-0.5,"faint":-0.9},"3":{"clear":1.2,"sure":0,"maybe":-0.7,"faint":-0.95}}'
python3 judge.py a.npz 0 3000 0                                             # from nothing (the one in use went on from an earlier try)
python3 judge.py b.npz 0 3000 1 a.npz on                                    # then half of what isn't a call is what fooled her before
WNEG=4 CAP=3 LINE=-.4 python3 judge.py c.npz 1 3000 1 b.npz on              # and again, stricter
python3 tape.py $EAR/e && python3 pack.py a.npz,b.npz,c.npz "$LINES" ../../public/ear    # the average of the three
python3 fairtest.py && node hear.js ../../public/ear $EAR/out.json tsco-0 && python3 fair.py tsco-0 out.json
```

The lines are chosen by listening: `judge.py` prints for every line how many calls are caught, and how often each kind of sound that isn't one fools her,
`fair.py` the same for ordinary rooms. `test/ear.test.js` checks the result on a few recordings.

## How good it is

Half an hour of evenings in furnished rooms (echo .25 to .75 s, half a metre to 5 m away, a TV or music on half the time), 228 calls in voices she has never heard and 206
other things said, most of them made to sound like her name. "Before" is the speech recogniser that listened for "Hey Nova" until now.

| | calls caught | after the end of her name | look-alikes that fooled it | of the "hey, no…" kind | other talk |
|---|---|---|---|---|---|
| before, sure enough to wake by itself | 73% | 0.87 s | 24% | 34% | 5% |
| before, enough to ask online | 93% | 0.88 s | 48% | 72% | 7% |
| `sure` 0.5 | 85% | 0.16 s | 1% | 0% | 0% |
| `faint` -0.9 | 96% | 0.14 s | 3% | 0% | 0% |

Another 90 minutes of such evenings (683 calls, 484 look-alikes) gave the new ear 83% and 2% at `sure`, 95% and 6% at `faint`.

In 16 hours of TV, music and people reading: twice above 0.5, 134 times above -0.9. With empty, echoing rooms among them it is harder: 68% at 0.5.
What still fools her: "hangover" (with many accents these are the very same sounds), and "hey, no way!" now and then. That's why the online service looks over
her shoulder.

Tried, and no better: judges twice the size, an average with one of those, and another 24 lots of evenings, all in furnished rooms. What she still misses, the
small network underneath doesn't hear either. A better ear needs a better network, not more teaching.

## Three things that went wrong the first time

- **"Hey, no!"** is rare in ordinary talk but not in a house with children, and nearly every one woke her. `CRIT` in `texts.py` has these: they get lots of
  their own, and are half of what isn't a call in the scenes.
- **Calls must come the way everything else comes.** At first she learned from four-second clips with a call in them and half-minute stretches without. She
  caught 86 in 100 calls in such clips, and 33 in 100 on a wall where she had been listening all evening: she had learned what the start of a clip sounds like.
  In a scene both come at any moment, after a long silence or in the middle of talk, so only the words tell them apart.
- **A test must be like the home.** The first one had real recordings of rooms in it, but of empty ones that echo for one to two seconds, and it only counted a
  call when she reacted after her name was out. She is often sure a moment before that. Both ears looked worse than they are, the new one most.

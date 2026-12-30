# The hub's eye for a hand

Turning the music up and down with a hand in front of the wall tablet's camera (Settings → Cameras). It runs on the tablet itself: `public/hand/worker.js` finds the
hand, `public/hand/turn.js` says what counts as a turn, `public/hands.js` has the camera, the dial and the setting.

| File | What it is |
| --- | --- |
| `hand.c` | the sums; how to make `hand.wasm` and `hand-fast.wasm` is at its top |
| `pack.py` | writes `public/hand/net.bin` from Google's two networks |

To make `net.bin` again (Python with numpy and `tflite`):

    pip download mediapipe==0.10.21 --python-version 312 --platform manylinux_2_28_x86_64 --only-binary=:all: --no-deps
    unzip -j mediapipe-0.10.21-*.whl '*palm_detection_lite.tflite' '*hand_landmark_lite.tflite'
    python pack.py palm_detection_lite.tflite hand_landmark_lite.tflite ../../public/hand/net.bin

Checked against Google's own runtime (LiteRT) on the same input: the largest difference in any of the 38,000 answers was 0.0001. Looking for a palm takes about 280
million multiplications, following the joints about 145 million.

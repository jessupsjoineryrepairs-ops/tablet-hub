# The hub's eye for a face

Fits a photo note into a shape with everybody's head inside. It runs on the tablet itself: `public/face/worker.js` finds the heads, `public/photoshape.js` works out where
the photo goes. The sums are the hand's (`tools/hand/hand.c`, `public/hand/hand.wasm`).

To make `public/face/net.bin` again (Python with numpy and `tflite`):

    pip download mediapipe==0.10.21 --python-version 312 --platform manylinux_2_28_x86_64 --only-binary=:all: --no-deps
    unzip -j mediapipe-0.10.21-*.whl '*face_detection_short_range.tflite'
    python pack.py face_detection_short_range.tflite ../../public/face/net.bin

Checked against Google's own runtime (LiteRT) on the same input: the largest difference in any of the 15,232 answers was 0.00006.

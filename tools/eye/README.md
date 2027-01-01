# The hub's eye for people, cars, trucks and animals

`eye.c` runs the network in `core/eye/net.bin` (it includes `../hand/hand.c`, which has most of the steps). `pack.py` writes the network out of Google's `efficientdet_lite0.tflite` (see `core/eye/NOTICE.txt`).

```bash
cd tools/eye
F="--target=wasm32 -O3 -msimd128 -mbulk-memory -nostdlib -fno-builtin -Wall -Wl,--no-entry -Wl,--export-dynamic -Wl,-z,stack-size=65536"
clang $F -mrelaxed-simd -o ../../core/eye/eye-fast.wasm eye.c
clang $F -o ../../core/eye/eye.wasm eye.c
```

```bash
python3 tools/eye/pack.py efficientdet_lite0.tflite core/eye/net.bin
```

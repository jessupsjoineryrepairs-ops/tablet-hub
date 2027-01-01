// The hub's own eye for people, cars and animals in the cameras' pictures (core/eye). It works through its network with the same steps as the eye for a hand, and two more.
//   clang --target=wasm32 -O3 -msimd128 -mrelaxed-simd -mbulk-memory -nostdlib -fno-builtin -Wall -Wl,--no-entry -Wl,--export-dynamic -Wl,-z,stack-size=65536 -o ../../core/eye/eye-fast.wasm eye.c
// and once more without -mrelaxed-simd -o ../../core/eye/eye.wasm, for an older Node.
#include "../hand/hand.c"

static void largest(const float *x, float *o, const int *p) { // the largest of every k x k, s apart
  int H = p[5], W = p[6], C = p[7], oh = p[8], ow = p[9], k = p[11], s = p[12], pt = p[13], pl = p[14];
  for (int y = 0; y < oh; y++) for (int i = 0; i < ow; i++, o += C) for (int j = 0; j < C; j += 4) {
    V m = sp(-1e30f); for (int r = 0; r < k; r++) { int Y = y * s + r - pt; if (Y < 0 || Y >= H) continue; for (int q = 0; q < k; q++) { int X = i * s + q - pl; if (X >= 0 && X < W) m = hi(m, ld(x + (Y * W + X) * C + j)); } }
    st(o + j, m);
  }
}
static void nearest(const float *x, float *o, const int *p) {
  int H = p[5], W = p[6], C = p[7], oh = p[8], ow = p[9], half = p[11];
  for (int y = 0; y < oh; y++) for (int i = 0; i < ow; i++, o += C) { int Y = half ? (2 * y + 1) * H / (2 * oh) : y * H / oh, X = half ? (2 * i + 1) * W / (2 * ow) : i * W / ow; __builtin_memcpy(o, x + (Y * W + X) * C, 4u * C); }
}
static void kept(float *o, int n) { for (int i = 0; i < n; i += 4) st(o + i, lo(sp(6), hi(sp(0), ld(o + i)))); } // (from nought to six)
EXPORT void see(float *M, const int *T, int steps, float *t) {
  for (const int *p = T; p < T + steps * 16; p += 16) { if (p[0] == 10) largest(M + p[2], M + p[1], p); else if (p[0] == 11) nearest(M + p[2], M + p[1], p); else { run(M, p, 1, t); if (p[0] == 3 && p[15]) kept(M + p[1], p[5] * p[6] * p[7]); } }
}

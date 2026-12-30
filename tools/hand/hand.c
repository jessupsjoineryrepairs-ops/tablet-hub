// The hub's own eye for a hand: finds one in a picture and says where its 21 joints are, on the tablet itself (public/hand).
// The two networks are Google's (MediaPipe Hands, the light ones). Each is a list of plain steps ("tape", made by pack.py) worked through on one block of numbers.
//   clang --target=wasm32 -O3 -msimd128 -mbulk-memory -nostdlib -fno-builtin -Wall -Wl,--no-entry -Wl,--export-dynamic -Wl,-z,stack-size=65536 -o hand.wasm hand.c
// and once more with -mrelaxed-simd -o hand-fast.wasm: browsers since 2023 can multiply and add in one go, which is about half the work for a tablet's processor.
#include <wasm_simd128.h>

#define EXPORT __attribute__((visibility("default")))
typedef v128_t V;
#define ld wasm_v128_load
#define st wasm_v128_store
#define sp wasm_f32x4_splat
#define add wasm_f32x4_add
#define mul wasm_f32x4_mul
#ifdef __wasm_relaxed_simd__
#define more(a, x, y) wasm_f32x4_relaxed_madd(x, y, a)
#else
#define more(a, x, y) add(a, mul(x, y))
#endif
#define lo wasm_f32x4_pmin
#define hi wasm_f32x4_pmax
extern unsigned char __heap_base;
EXPORT int place(int bytes) { // room for so many; 0 if the tablet hasn't got it
  unsigned a = ((unsigned)&__heap_base + 15) & ~15u, end = a + bytes, have = __builtin_wasm_memory_size(0) * 65536u;
  if (end > have && __builtin_wasm_memory_grow(0, (end - have + 65535) >> 16) == (unsigned long)-1) return 0;
  return a;
}

// n points of ic numbers each, stride apart -> n points of oc numbers. The weights lie in strips of 8 outputs: ic x 8.
static void dense(const float *x, int stride, int n, int ic, const float *w, const float *b, float *o, int oc, int ostride, int act) {
  const V zero = sp(0), six = sp(6);
  for (int i = 0; i < n; i += 4) {
    int m = n - i < 4 ? n - i : 4; const float *p[4]; for (int k = 0; k < 4; k++) p[k] = x + (i + (k < m ? k : m - 1)) * stride;
    const float *W = w;
    for (int c = 0; c < oc; c += 8, W += ic * 8) {
      V a0 = ld(b + c), a1 = ld(b + c + 4), b0 = a0, b1 = a1, c0 = a0, c1 = a1, d0 = a0, d1 = a1; const float *q = W;
      if (m == 1) for (int j = 0; j < ic; j++, q += 8) { V v = sp(p[0][j]); a0 = more(a0, v, ld(q)); a1 = more(a1, v, ld(q + 4)); }
      else for (int j = 0; j < ic; j++, q += 8) {
        V u = ld(q), v = ld(q + 4), s;
        s = wasm_v128_load32_splat(p[0] + j); a0 = more(a0, s, u); a1 = more(a1, s, v);
        s = wasm_v128_load32_splat(p[1] + j); b0 = more(b0, s, u); b1 = more(b1, s, v);
        s = wasm_v128_load32_splat(p[2] + j); c0 = more(c0, s, u); c1 = more(c1, s, v);
        s = wasm_v128_load32_splat(p[3] + j); d0 = more(d0, s, u); d1 = more(d1, s, v);
      }
      V r[8] = { a0, a1, b0, b1, c0, c1, d0, d1 };
      if (act) for (int k = 0; k < 2 * m; k++) r[k] = lo(six, hi(zero, r[k]));
      for (int k = 0; k < m; k++) { float *y = o + (i + k) * ostride + c; if (c + 8 <= oc) { st(y, r[2 * k]); st(y + 4, r[2 * k + 1]); } else for (int j = 0; c + j < oc; j++) y[j] = ((float *)&r[2 * k])[j]; }
    }
  }
}
// The picture with a border of nothing, so the filters can look over its edge.
static const float *framed(const float *x, float *t, int H, int W, int C, int pt, int pl, int h, int w) {
  if (h == H && w == W) return x;
  int row = w * C; __builtin_memset(t, 0, 4u * h * row);
  for (int y = 0; y < H && y + pt < h; y++) __builtin_memcpy(t + (y + pt) * row + pl * C, x + y * W * C, 4u * (W < w - pl ? W : w - pl) * C);
  return t;
}
static float patch[4 * 3 * 25 + 4]; // four small squares of the picture itself, side by side
static void conv(const float *x, const float *w, const float *b, float *o, const int *p, float *t) {
  int H = p[5], W = p[6], C = p[7], oh = p[8], ow = p[9], oc = p[10], k = p[11], s = p[12], pt = p[13], pl = p[14], act = p[15];
  if (k == 1) return dense(x, C, H * W, C, w, b, o, oc, oc, act);
  int h = (oh - 1) * s + k, wd = (ow - 1) * s + k; if (h < H + pt) h = H + pt; if (wd < W + pl) wd = W + pl;
  x = framed(x, t, H, W, C, pt, pl, h, wd);
  int len = k * k * C;
  for (int y = 0; y < oh; y++) for (int i = 0; i < ow; i += 4) {
    int m = ow - i < 4 ? ow - i : 4;
    for (int q = 0; q < m; q++) for (int r = 0; r < k; r++) __builtin_memcpy(patch + q * len + r * k * C, x + ((y * s + r) * wd + (i + q) * s) * C, 4u * k * C);
    dense(patch, len, m, len, w, b, o + (y * ow + i) * oc, oc, oc, act);
  }
}
static void own(const float *x, const float *w, const float *b, float *o, const int *p, float *t) { // every channel its own filter
  int H = p[5], W = p[6], C = p[7], oh = p[8], ow = p[9], k = p[11], s = p[12], pt = p[13], pl = p[14], act = p[15];
  int h = (oh - 1) * s + k, wd = (ow - 1) * s + k; if (h < H + pt) h = H + pt; if (wd < W + pl) wd = W + pl;
  x = framed(x, t, H, W, C, pt, pl, h, wd);
  const V zero = sp(0), six = sp(6);
  for (int y = 0; y < oh; y++) for (int i = 0; i < ow; i++, o += C) {
    const float *a = x + (y * s * wd + i * s) * C;
    int c = 0;
    for (; c + 16 <= C; c += 16) {
      V r0 = ld(b + c), r1 = ld(b + c + 4), r2 = ld(b + c + 8), r3 = ld(b + c + 12); const float *q = w + c;
      for (int r = 0; r < k; r++) { const float *z = a + r * wd * C + c; for (int j = 0; j < k; j++, z += C, q += C) {
        r0 = more(r0, ld(z), ld(q)); r1 = more(r1, ld(z + 4), ld(q + 4)); r2 = more(r2, ld(z + 8), ld(q + 8)); r3 = more(r3, ld(z + 12), ld(q + 12)); } }
      if (act) { r0 = lo(six, hi(zero, r0)); r1 = lo(six, hi(zero, r1)); r2 = lo(six, hi(zero, r2)); r3 = lo(six, hi(zero, r3)); }
      st(o + c, r0); st(o + c + 4, r1); st(o + c + 8, r2); st(o + c + 12, r3);
    }
    for (; c < C; c += 4) {
      V u = ld(b + c); const float *q = w + c;
      for (int r = 0; r < k; r++) { const float *z = a + r * wd * C + c; for (int j = 0; j < k; j++, z += C, q += C) u = more(u, ld(z), ld(q)); }
      st(o + c, act ? lo(six, hi(zero, u)) : u);
    }
  }
}
static void twice(const float *x, float *o, int H, int W, int C) { // twice as large, smoothly
  for (int y = 0; y < 2 * H; y++) {
    float fy = (y + 0.5f) / 2 - 0.5f; int y0 = fy < 0 ? 0 : (int)fy, y1 = y0 + 1 < H ? y0 + 1 : H - 1; fy = fy < 0 ? 0 : fy - y0;
    for (int i = 0; i < 2 * W; i++, o += C) {
      float fx = (i + 0.5f) / 2 - 0.5f; int x0 = fx < 0 ? 0 : (int)fx, x1 = x0 + 1 < W ? x0 + 1 : W - 1; fx = fx < 0 ? 0 : fx - x0;
      const float *a = x + (y0 * W + x0) * C, *b = x + (y0 * W + x1) * C, *c = x + (y1 * W + x0) * C, *d = x + (y1 * W + x1) * C;
      V ka = sp((1 - fy) * (1 - fx)), kb = sp((1 - fy) * fx), kc = sp(fy * (1 - fx)), kd = sp(fy * fx);
      for (int j = 0; j < C; j += 4) st(o + j, add(add(mul(ka, ld(a + j)), mul(kb, ld(b + j))), add(mul(kc, ld(c + j)), mul(kd, ld(d + j)))));
    }
  }
}
// Works through one network. M: its numbers; T: its steps, 16 whole numbers each: what, to, from, from (or weights), added, then the sizes.
EXPORT void run(float *M, const int *T, int steps, float *t) {
  for (const int *p = T; p < T + steps * 16; p += 16) {
    float *o = M + p[1]; const float *x = M + p[2], *w = M + p[3], *b = M + p[4]; int H = p[5], W = p[6], C = p[7], n = H * W * C;
    if (p[0] == 1) conv(x, w, b, o, p, t);
    else if (p[0] == 2) own(x, w, b, o, p, t);
    else if (p[0] == 3) for (int i = 0; i < n; i += 4) st(o + i, add(ld(x + i), ld(w + i)));
    else if (p[0] == 4) for (int y = 0; y < H / 2; y++) for (int i = 0; i < W / 2; i++, o += C) { // the largest of every four
      const float *a = x + (2 * y * W + 2 * i) * C, *c = a + W * C;
      for (int j = 0; j < C; j += 4) st(o + j, hi(hi(ld(a + j), ld(a + C + j)), hi(ld(c + j), ld(c + C + j))));
    }
    else if (p[0] == 5) for (int i = 0; i < H * W; i++, o += p[10], x += C) { __builtin_memcpy(o, x, 4u * C); __builtin_memset(o + C, 0, 4u * (p[10] - C)); }
    else if (p[0] == 6) for (int i = 0; i < H * W; i++, o += C, x += C) for (int j = 0; j < C; j += 4) { V v = ld(x + j); st(o + j, wasm_v128_bitselect(mul(v, ld(w + j)), v, wasm_f32x4_lt(v, sp(0)))); }
    else if (p[0] == 7) twice(x, o, H, W, C);
    else if (p[0] == 8) { for (int j = 0; j < C; j++) o[j] = 0; for (int i = 0; i < H * W; i++, x += C) for (int j = 0; j < C; j += 4) st(o + j, add(ld(o + j), ld(x + j))); for (int j = 0; j < C; j++) o[j] /= H * W; }
    else if (p[0] == 9) __builtin_memcpy(o, x, 4u * n);
  }
}
// A turned square out of the camera's picture (four bytes a dot, w x h), size x size dots, three numbers 0 to 1 each. (cx, cy) is its middle, side how long its
// sides are, c and s how it is turned. When the square is much larger than what comes out, several dots go into one, so small things don't flicker.
EXPORT void cut(const unsigned char *px, int w, int h, float cx, float cy, float side, float c, float s, float *o, int size) {
  float k = side / size; int many = k > 2.2f ? 3 : k > 1.3f ? 2 : 1; float f = 1.0f / (255 * many * many);
  for (int y = 0; y < size; y++) for (int x = 0; x < size; x++, o += 3) {
    float r = 0, g = 0, b = 0;
    for (int q = 0; q < many * many; q++) {
      float u = (x + (q % many + 0.5f) / many) * k - side / 2, v = (y + (q / many + 0.5f) / many) * k - side / 2;
      float X = cx + u * c - v * s - 0.5f, Y = cy + u * s + v * c - 0.5f; if (X <= -1 || Y <= -1 || X >= w || Y >= h) continue;
      int x0 = (int)(X + 1) - 1, y0 = (int)(Y + 1) - 1; float fx = X - x0, fy = Y - y0;
      for (int j = 0; j < 4; j++) { int xx = x0 + (j & 1), yy = y0 + (j >> 1); if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        float e = (j & 1 ? fx : 1 - fx) * (j >> 1 ? fy : 1 - fy); const unsigned char *d = px + (yy * w + xx) * 4; r += e * d[0]; g += e * d[1]; b += e * d[2]; }
    }
    o[0] = r * f; o[1] = g * f; o[2] = b * f;
  }
}

// Nova's own ear: hears "Hey Nova" and nothing else, on the tablet itself.
// Sound -> 80 bands every 10 ms -> a small speech network that has listened to 10,000 hours of real people (a streaming "zipformer") -> a few layers of our own.
// The network is a list of plain steps ("tape", made by tape.py from the published model) worked through on one block of numbers.
//   clang --target=wasm32 -O3 -msimd128 -mbulk-memory -nostdlib -fno-builtin -Wall -Wl,--no-entry -Wl,--export-dynamic -Wl,-z,stack-size=131072 -o ear.wasm ear.c
#include <wasm_simd128.h>

#define EXPORT __attribute__((visibility("default")))
typedef v128_t V;
#define ld wasm_v128_load
#define st wasm_v128_store
#define sp wasm_f32x4_splat
#define add wasm_f32x4_add
#define sub wasm_f32x4_sub
#define mul wasm_f32x4_mul
extern unsigned char __heap_base;
static float *M; static int *T; // all the numbers (what it has learned, what it remembers, what it is working on), and the list of steps
EXPORT float *place(int numbers, int tape) { // room for so many of them; 0 if the tablet hasn't got it
  unsigned a = ((unsigned)&__heap_base + 15) & ~15u, end = a + 4u * (numbers + tape + 1), have = __builtin_wasm_memory_size(0) * 65536u;
  if (end > have && __builtin_wasm_memory_grow(0, (end - have + 65535) >> 16) == (unsigned long)-1) return 0;
  M = (float *)a; T = (int *)(M + numbers); T[tape] = 0; return M;
}
EXPORT int *steps(void) { return T; }

// ---- e^x, ln x, four at a time ----
static inline V vexp(V x) {
  x = wasm_f32x4_pmin(sp(88), wasm_f32x4_pmax(sp(-87), x));
  V n = wasm_f32x4_nearest(mul(x, sp(1.44269504088896341f))); V r = sub(sub(x, mul(n, sp(0.693359375f))), mul(n, sp(-2.12194440e-4f)));
  V p = add(mul(sp(1.9875691500E-4f), r), sp(1.3981999507E-3f)); p = add(mul(p, r), sp(8.3334519073E-3f)); p = add(mul(p, r), sp(4.1665795894E-2f)); p = add(mul(p, r), sp(1.6666665459E-1f)); p = add(mul(p, r), sp(5.0000001201E-1f));
  p = add(add(mul(mul(p, r), r), r), sp(1));
  return wasm_i32x4_add(p, wasm_i32x4_shl(wasm_i32x4_trunc_sat_f32x4(n), 23));
}
static inline V vln(V x) { // of a number above 0
  V i = wasm_i32x4_sub(x, wasm_i32x4_splat(0x3f3504f3)); V e = wasm_i32x4_shr(i, 23); V m = wasm_i32x4_sub(x, wasm_i32x4_shl(e, 23));
  V f = sub(m, sp(1)), z = wasm_f32x4_div(f, add(f, sp(2))), q = mul(z, z);
  V p = add(mul(sp(0.2222222222f), q), sp(0.2857142857f)); p = add(mul(p, q), sp(0.4f)); p = add(mul(p, q), sp(0.6666666667f)); p = add(mul(p, q), sp(2));
  return add(mul(wasm_f32x4_convert_i32x4(e), sp(0.69314718056f)), mul(z, p));
}
static inline float one(V v) { return wasm_f32x4_extract_lane(v, 0); }
static inline float ln(float x) { return one(vln(sp(x))); }

// ---- the steps ----
static void matmul(const float *a, const float *b, float *o, int m, int k, int n) { // o += a (m x k) * b (k x n)
  for (int K = 0; K < k; K += 64) { int kk = k - K < 64 ? k - K : 64;
    for (int i = 0; i < m; i++) { const float *ar = a + i * k + K; float *y = o + i * n; const float *br = b + K * n; int j = 0;
      for (; j + 4 <= kk; j += 4, br += 4 * n) {
        V a0 = sp(ar[j]), a1 = sp(ar[j + 1]), a2 = sp(ar[j + 2]), a3 = sp(ar[j + 3]); const float *b0 = br, *b1 = br + n, *b2 = b1 + n, *b3 = b2 + n; int x = 0;
        for (; x + 8 <= n; x += 8) {
          V u = ld(y + x), v = ld(y + x + 4);
          u = add(u, mul(a0, ld(b0 + x))); v = add(v, mul(a0, ld(b0 + x + 4))); u = add(u, mul(a1, ld(b1 + x))); v = add(v, mul(a1, ld(b1 + x + 4)));
          u = add(u, mul(a2, ld(b2 + x))); v = add(v, mul(a2, ld(b2 + x + 4))); u = add(u, mul(a3, ld(b3 + x))); v = add(v, mul(a3, ld(b3 + x + 4)));
          st(y + x, u); st(y + x + 4, v);
        }
        for (; x + 4 <= n; x += 4) st(y + x, add(add(ld(y + x), add(mul(a0, ld(b0 + x)), mul(a1, ld(b1 + x)))), add(mul(a2, ld(b2 + x)), mul(a3, ld(b3 + x)))));
        for (; x < n; x++) y[x] += ar[j] * b0[x] + ar[j + 1] * b1[x] + ar[j + 2] * b2[x] + ar[j + 3] * b3[x];
      }
      for (; j < kk; j++, br += n) { V a0 = sp(ar[j]); int x = 0; for (; x + 4 <= n; x += 4) st(y + x, add(ld(y + x), mul(a0, ld(br + x)))); for (; x < n; x++) y[x] += ar[j] * br[x]; }
    } }
}
static void dwconv(const float *x, const float *w, float *o, const float *b, const int *p) { // every channel its own filter
  int C = p[0], H = p[1], Wd = p[2], kh = p[3], kw = p[4], sh = p[5], sw = p[6], pt = p[7], pl = p[8], oh = p[9], ow = p[10];
  for (int c = 0; c < C; c++, x += H * Wd, w += kh * kw, o += oh * ow) {
    float z = b ? b[c] : 0; for (int i = 0; i < oh * ow; i++) o[i] = z;
    for (int i = 0; i < oh; i++) for (int a = 0; a < kh; a++) { int y = i * sh + a - pt; if (y < 0 || y >= H) continue;
      for (int q = 0; q < kw; q++) { float v = w[a * kw + q]; int d = q - pl, s = 0, e = ow; while (s < e && s * sw + d < 0) s++; while (e > s && (e - 1) * sw + d >= Wd) e--;
        const float *r = x + y * Wd + d; float *t = o + i * ow; int j = s;
        if (sw == 1) { V vv = sp(v); for (; j + 4 <= e; j += 4) st(t + j, add(ld(t + j), mul(vv, ld(r + j)))); }
        for (; j < e; j++) t[j] += v * r[j * sw]; } }
  }
}
static void im2col(const float *x, float *o, const int *p) { // the patches a filter looks at, side by side
  int C = p[0], H = p[1], Wd = p[2], kh = p[3], kw = p[4], sh = p[5], sw = p[6], pt = p[7], pl = p[8], oh = p[9], ow = p[10];
  for (int c = 0; c < C; c++) for (int a = 0; a < kh; a++) for (int b = 0; b < kw; b++) for (int i = 0; i < oh; i++) { int y = i * sh + a - pt;
    for (int j = 0; j < ow; j++) { int z = j * sw + b - pl; *o++ = y < 0 || y >= H || z < 0 || z >= Wd ? 0 : x[(c * H + y) * Wd + z]; } }
}
static void bin(int k, const float *a, const float *b, float *o, int n, int p, int q) {
  int i = 0;
  if (p <= 1 && q <= 1) for (; i + 4 <= n; i += 4) { V x = p ? ld(a + i) : sp(*a), y = q ? ld(b + i) : sp(*b); st(o + i, k == 0 ? add(x, y) : k == 1 ? sub(x, y) : k == 2 ? mul(x, y) : wasm_f32x4_div(x, y)); }
  for (; i < n; i++) { float x = a[i * p], y = b[i * q]; o[i] = k == 0 ? x + y : k == 1 ? x - y : k == 2 ? x * y : x / y; }
}
static void un(int k, const float *x, float *o, int n) {
  float z[4], y[4];
  for (int i = 0; i < n; i += 4) {
    int m = n - i < 4 ? n - i : 4; V v; if (m == 4) v = ld(x + i); else { for (int j = 0; j < 4; j++) z[j] = j < m ? x[i + j] : 1; v = ld(z); }
    if (k == 0) v = vexp(v);
    else if (k == 1) { V e = vexp(mul(v, sp(-2))); v = wasm_f32x4_div(sub(sp(1), e), add(sp(1), e)); }
    else if (k == 2) v = wasm_f32x4_div(sp(1), add(sp(1), vexp(wasm_f32x4_neg(v))));
    else if (k == 3) v = wasm_f32x4_neg(v);
    else if (k == 4) v = mul(v, v);
    else if (k == 5) v = wasm_f32x4_div(sp(1), wasm_f32x4_sqrt(v));
    else v = wasm_f32x4_sqrt(v);
    if (m == 4) st(o + i, v); else { st(y, v); for (int j = 0; j < m; j++) o[i + j] = y[j]; }
  }
}
static void swoosh(const float *x, float *o, int n, float off, float c) { // ln(1 + e^(x - off)) - 0.08 x - c
  float z[4], y[4];
  for (int i = 0; i < n; i += 4) {
    int m = n - i < 4 ? n - i : 4; V v; if (m == 4) v = ld(x + i); else { for (int j = 0; j < 4; j++) z[j] = j < m ? x[i + j] : 0; v = ld(z); }
    V d = sub(v, sp(off)), e = add(wasm_f32x4_pmax(sp(0), d), vln(add(sp(1), vexp(wasm_f32x4_neg(wasm_f32x4_abs(d)))))); e = sub(sub(e, mul(v, sp(0.08f))), sp(c));
    if (m == 4) st(o + i, e); else { st(y, e); for (int j = 0; j < m; j++) o[i + j] = y[j]; }
  }
}
static void softmax(const float *x, float *o, int m, int n) {
  for (int i = 0; i < m; i++, x += n, o += n) {
    float t = x[0]; for (int j = 1; j < n; j++) if (x[j] > t) t = x[j];
    for (int j = 0; j < n; j++) o[j] = x[j] - t;
    un(0, o, o, n); float s = 0; for (int j = 0; j < n; j++) s += o[j]; s = 1 / s; for (int j = 0; j < n; j++) o[j] *= s;
  }
}
static void copy(const float *x, float *o, const int *d, const int *s, const int *t) {
  for (int a = 0; a < d[0]; a++) for (int b = 0; b < d[1]; b++) for (int c = 0; c < d[2]; c++) {
    const float *p = x + a * s[0] + b * s[1] + c * s[2]; float *q = o + a * t[0] + b * t[1] + c * t[2]; int n = d[3], i = 0;
    if (s[3] == 1 && t[3] == 1) { for (; i + 4 <= n; i += 4) st(q + i, ld(p + i)); for (; i < n; i++) q[i] = p[i]; }
    else for (; i < n; i++) q[i * t[3]] = p[i * s[3]];
  }
}
static void run(int to) { // the first so many steps of the tape
  const int *t = T;
  for (int k = 0; *t && k < to; k++) {
    int c = t[0]; const int *p = t + 2; t = p + t[1];
    if (c == 1) copy(M + p[0], M + p[1], p + 2, p + 6, p + 10);
    else if (c == 2) { const int *d = p + 4, *s = p + 8, *u = p + 12; float *o = M + p[2];
      for (int a = 0; a < d[0]; a++) for (int b = 0; b < d[1]; b++) for (int e = 0; e < d[2]; e++, o += d[3]) bin(p[3], M + p[0] + a * s[0] + b * s[1] + e * s[2], M + p[1] + a * u[0] + b * u[1] + e * u[2], o, d[3], s[3], u[3]); }
    else if (c == 3) un(p[2], M + p[0], M + p[1], p[3]);
    else if (c == 4) swoosh(M + p[0], M + p[1], p[2], p[3] / 1e6f, p[4] / 1e6f);
    else if (c == 5) softmax(M + p[0], M + p[1], p[2], p[3]);
    else if (c == 6) { int B = p[4], m = p[5], kk = p[6], n = p[7]; const float *bias = p[3] >= 0 ? M + p[3] : 0; float *o = M + p[2];
      for (int i = 0; i < B * m; i++) for (int j = 0; j < n; j++) o[i * n + j] = !bias ? 0 : p[10] == 1 ? bias[j] : bias[i];
      for (int b = 0; b < B; b++) matmul(M + p[0] + b * p[8], M + p[1] + b * p[9], o + b * m * n, m, kk, n); }
    else if (c == 7) dwconv(M + p[0], M + p[1], M + p[2], p[3] >= 0 ? M + p[3] : 0, p + 4);
    else if (c == 8) { const float *x = M + p[0]; float *o = M + p[1]; int A = p[2], K = p[3], P = p[4]; for (int a = 0; a < A; a++) for (int j = 0; j < P; j++) { float s = 0; for (int i = 0; i < K; i++) s += x[(a * K + i) * P + j]; o[a * P + j] = p[5] ? s / K : s; } }
    else if (c == 9) im2col(M + p[0], M + p[1], p + 2);
  }
}

// ---- sound to bands ----
#define HOP 1280 // 80 ms at a time
#define KEEP 280
#define FR 45 // the network looks at 45 frames of 10 ms, and then moves on by 32
#define ON 32
#define BANDS 80
static float in[KEEP + HOP], fr[(FR + 8) * BANDS]; static int nf;
static float cosT[256], sinT[256], win[400], mel[BANDS][256]; static short rev[512], from[BANDS], to_[BANDS];
#define PI 3.14159265358979323846
static double sine(double x) { while (x > PI) x -= 2 * PI; double t = x, s = x; for (int i = 1; i < 14; i++) { t *= -x * x / ((2 * i) * (2 * i + 1)); s += t; } return s; } // -pi..
static float power(float a, float b) { return a <= 0 ? 0 : one(vexp(sp(b * ln(a)))); }
static void bands(const float *x, float *out) {
  static float re[512], im[512], p[256]; float av = 0; for (int i = 0; i < 400; i++) av += x[i]; av /= 400;
  for (int i = 0; i < 512; i++) re[i] = im[i] = 0;
  for (int i = 0; i < 400; i++) re[rev[i]] = ((x[i] - av) - 0.97f * (x[i ? i - 1 : 0] - av)) * win[i];
  for (int len = 2; len <= 512; len <<= 1) { int h = len >> 1, q = 512 / len;
    for (int i = 0; i < 512; i += len) for (int k = 0; k < h; k++) { float c = cosT[k * q], s = -sinT[k * q], ar = re[i + k + h] * c - im[i + k + h] * s, ai = re[i + k + h] * s + im[i + k + h] * c;
      re[i + k + h] = re[i + k] - ar; im[i + k + h] = im[i + k] - ai; re[i + k] += ar; im[i + k] += ai; } }
  for (int i = 0; i < 256; i++) p[i] = re[i] * re[i] + im[i] * im[i];
  for (int b = 0; b < BANDS; b++) { float s = 0; for (int i = from[b]; i < to_[b]; i++) s += p[i] * mel[b][i]; out[b] = ln(s < 1.1920929e-07f ? 1.1920929e-07f : s); }
}

// ---- what the network's own word parts make of it ----
// It was made to write down speech in 500 parts of words. "Hey Nova" is HE Y NO V A there. For six places in it (nothing yet, HE, HE Y, Y NO, NO V, and NO by itself)
// it says how likely every next part is. From that: the likeliest next parts, and how well the sound of just now fits HE Y NO V A, NO V A and HE Y NO as a whole.
#define PLACES 6
#define PARTS 500
#define MORE 24
static const short NEXT[5][7] = {{0, 49, 206, 397, 6, 130, -1}, {0, 17, -1}, {0, 130, 136, -1}, {0, 97, 126, -1}, {0, 25, -1}}; // (0: nothing new)
static const short WHERE[3][5] = {{0, 1, 2, 3, 4}, {0, 5, 4}, {0, 1, 2}}, PART[3][5] = {{49, 17, 130, 97, 25}, {130, 97, 25}, {49, 17, 130}}, LONG[3] = {5, 3, 3};
static int WORDS; // where these numbers are: PLACES x 320, 320 x PARTS, PARTS
static struct { float seen[8][40 * 64], way[3][4], hot; } J; // what our own layers remember: each judge's shortened version of the last frames; how far along each phrase is; how well "hey no" fitted just now
static void parts(const float *x, float *out) { // x: a frame of 320 numbers
  static float t[PLACES * 320], p[PLACES * PARTS]; const float *d = M + WORDS, *w = d + PLACES * 320, *b = w + 320 * PARTS;
  for (int k = 0; k < PLACES; k++) for (int i = 0; i < 320; i++) t[k * 320 + i] = x[i] + d[k * 320 + i];
  un(1, t, t, PLACES * 320);
  for (int k = 0; k < PLACES; k++) for (int i = 0; i < PARTS; i++) p[k * PARTS + i] = b[i];
  matmul(t, w, p, PLACES, 320, PARTS);
  for (int k = 0; k < PLACES; k++) { float *q = p + k * PARTS, e[PARTS], top = q[0], s = 0; for (int i = 1; i < PARTS; i++) if (q[i] > top) top = q[i];
    for (int i = 0; i < PARTS; i++) e[i] = q[i] - top;
    un(0, e, e, PARTS); for (int i = 0; i < PARTS; i++) s += e[i];
    top += ln(s); for (int i = 0; i < PARTS; i++) q[i] -= top; }
  float *o = out; J.hot -= .5f; // (forgotten within a second or so)
  for (int g = 0; g < 3; g++) { int n = LONG[g]; float *s = J.way[g], last = 0, now[5];
    for (int i = 0; i < n; i++) now[i] = (i ? s[i - 1] : 0) + p[WHERE[g][i] * PARTS + PART[g][i]];
    for (int i = 0; i < n - 1; i++) { float stay = s[i] + p[WHERE[g][i + 1] * PARTS]; if (!g && i > 1 && now[i] > stay && now[i] > J.hot) J.hot = now[i]; s[i] = now[i] > stay ? now[i] : stay; }
    last = now[n - 1]; out[MORE - 3 + g] = (last < -50 ? -50 : last) / 10; }
  for (int k = 0; k < 5; k++) { float *q = p + k * PARTS, top = -1e9f; const short *n = NEXT[k];
    for (; *n >= 0; n++) { float v = q[*n]; *o++ = (v < -12 ? -12 : v) / 4; q[*n] = -1e9f; }
    for (int i = 0; i < PARTS; i++) if (q[i] > top) top = q[i];
    *o++ = (top < -12 ? -12 : top) / 4; }
}

// ---- our own layers: several small judges of the last second or so, and their average ----
#define E (320 + MORE)
static int X, OUT, CORE, OWN, JUDGES, LOOK, C0, H1, H2; // where things are, and how big our layers are
static float soft(float v) { return v < 0 ? v * 0.05f : v; }
static float dot(const float *a, const float *b, int n) { V s = sp(0), u = s; int i = 0; for (; i + 8 <= n; i += 8) { s = add(s, mul(ld(a + i), ld(b + i))); u = add(u, mul(ld(a + i + 4), ld(b + i + 4))); } s = add(s, u);
  float r = wasm_f32x4_extract_lane(s, 0) + wasm_f32x4_extract_lane(s, 1) + wasm_f32x4_extract_lane(s, 2) + wasm_f32x4_extract_lane(s, 3); for (; i < n; i++) r += a[i] * b[i]; return r; }
static float judge(const float *frame) { // one more frame of 40 ms
  const float *p = M + OWN; float sum = 0, x[E]; for (int i = 0; i < 320; i++) x[i] = frame[i]; parts(frame, x + 320);
  for (int j = 0; j < JUDGES; j++) {
    float *q = J.seen[j], a[128], b[64]; int n = LOOK * C0;
    for (int i = 0; i < n - C0; i++) q[i] = q[i + C0];
    for (int c = 0; c < C0; c++, p += E) q[n - C0 + c] = dot(x, p, E);
    for (int c = 0; c < C0; c++) q[n - C0 + c] = soft(q[n - C0 + c] + *p++);
    for (int c = 0; c < H1; c++, p += n) a[c] = dot(q, p, n);
    for (int c = 0; c < H1; c++) a[c] = soft(a[c] + *p++);
    for (int c = 0; c < H2; c++, p += H1) b[c] = dot(a, p, H1);
    for (int c = 0; c < H2; c++) b[c] = soft(b[c] + *p++);
    sum += dot(b, p, H2) + p[H2]; p += H2 + 1;
  }
  return sum / JUDGES;
}
static float hold, gain, score[8]; static int S0, S1; static float *kept;
EXPORT float *sound(void) { return in + KEEP; }
EXPORT float *scores(void) { return score; }
EXPORT float lift(void) { return gain; }
EXPORT float *heard(void) { return M + OUT; }
// s0..s1: what it remembers from before; x: where the bands go in; out: where its answer is; core: how many steps there are before it writes down what to remember;
// words: where the numbers for the word parts are; own: where our own layers are; after: a free place as big as what it remembers
EXPORT void start(int s0, int s1, int x, int out, int core, int words, int own, int after, int judges, int look, int c0, int h1, int h2) {
  S0 = s0; S1 = s1; X = x; OUT = out; CORE = core; WORDS = words; OWN = own; kept = M + after; JUDGES = judges; LOOK = look; C0 = c0; H1 = h1; H2 = h2; hold = 0.004f; gain = 1;
  for (int i = s0; i < s1; i++) M[i] = 0;
  for (int i = 0; i < 256; i++) { double a = 2 * PI * i / 512; cosT[i] = (float)sine(a + PI / 2); sinT[i] = (float)sine(a); }
  for (int i = 0; i < 512; i++) { int r = 0; for (int b = 0; b < 9; b++) if (i >> b & 1) r |= 256 >> b; rev[i] = r; }
  for (int i = 0; i < 400; i++) win[i] = power((float)(0.5 - 0.5 * sine(2 * PI * i / 399 + PI / 2)), 0.85f);
  float lo = 1127 * ln(1 + 20 / 700.f), hi = 1127 * ln(1 + 7600 / 700.f), d = (hi - lo) / (BANDS + 1);
  for (int b = 0; b < BANDS; b++) { float l = lo + b * d, c = l + d, r = c + d; from[b] = 256; to_[b] = 0;
    for (int i = 0; i < 256; i++) { float m = 1127 * ln(1 + i * 31.25f / 700), v = m <= l || m >= r ? 0 : m <= c ? (m - l) / (c - l) : (r - m) / (r - c); mel[b][i] = v; if (v > 0) { if (i < from[b]) from[b] = i; to_[b] = i + 1; } } }
  for (int i = 0; i < 8 * 40 * 64; i++) ((float *)J.seen)[i] = 0;
  for (int i = 0; i < 12; i++) ((float *)J.way)[i] = -1e9f;
  J.hot = -1e9f;
  for (int i = 0; i < KEEP + HOP; i++) in[i] = 0;
  nf = FR - 5 * 8; bands(in, fr); for (int i = 1; i < nf; i++) for (int b = 0; b < BANDS; b++) fr[i * BANDS + b] = fr[b];
}
EXPORT int step(void) { // the 1280 new samples (-1 to 1) are in sound(). Gives how many new scores there are: 0, or 8 (every 320 ms), above 0 is likelier than not
  // A quiet room is lifted, a loud voice is not. It drops at once and comes back slowly.
  float pk = 0; for (int i = 0; i < HOP; i++) { float v = in[KEEP + i]; if (v < 0) v = -v; if (v > pk) pk = v; }
  hold *= 0.98f; if (pk > hold) hold = pk; if (hold < 0.004f) hold = 0.004f;
  gain = 0.35f / hold; if (gain > 40) gain = 40; if (gain < 1) gain = 1;
  for (int i = 0; i < HOP; i++) { float v = in[KEEP + i] * gain; in[KEEP + i] = v > 1 ? 1 : v < -1 ? -1 : v; }
  for (int i = 0; i < 8; i++) bands(in + i * 160, fr + (nf + i) * BANDS);
  nf += 8; for (int i = 0; i < KEEP; i++) in[i] = in[HOP + i];
  if (nf < FR) return 0;
  for (int i = 0; i < FR * BANDS; i++) M[X + i] = fr[i];
  run(1 << 30);
  nf -= ON; for (int i = 0; i < nf * BANDS; i++) fr[i] = fr[ON * BANDS + i];
  for (int i = 0; i < 8; i++) score[i] = judge(M + OUT + i * 320);
  return 8;
}

// How well the last look fits "hey no" or "hey nov" with the rest still to come: above -16 or so it may be her name, and early looks are worth it.
EXPORT float warm(void) { return J.hot; }
// A look before all of the next 320 ms is there: the rest is taken to be as quiet as it has been. Nothing of it is remembered.
EXPORT int early(void) {
  float low[BANDS]; if (nf < 14 || nf >= FR) return 0;
  for (int b = 0; b < BANDS; b++) { low[b] = fr[b]; for (int i = 1; i < nf; i++) if (fr[i * BANDS + b] < low[b]) low[b] = fr[i * BANDS + b]; }
  for (int i = 0; i < FR; i++) for (int b = 0; b < BANDS; b++) M[X + i * BANDS + b] = i < nf ? fr[i * BANDS + b] : low[b];
  run(CORE); static __typeof__(J) was; was = J;
  for (int i = 0; i < 8; i++) score[i] = judge(M + OUT + i * 320);
  J = was; return 8;
}

// How things are after a while of silence is kept once, and gone back to when what came before is to be forgotten.
static float in0[KEEP], fr0[(FR + 8) * BANDS], hold0; static int nf0; static __typeof__(J) J0;
EXPORT void keep(void) {
  for (int i = S0; i < S1; i++) kept[i - S0] = M[i];
  for (int i = 0; i < KEEP; i++) in0[i] = in[i];
  for (int i = 0; i < (FR + 8) * BANDS; i++) fr0[i] = fr[i];
  J0 = J;
  nf0 = nf; hold0 = hold;
}
EXPORT void forget(void) {
  for (int i = S0; i < S1; i++) M[i] = kept[i - S0];
  for (int i = 0; i < KEEP; i++) in[i] = in0[i];
  for (int i = 0; i < (FR + 8) * BANDS; i++) fr[i] = fr0[i];
  J = J0;
  nf = nf0; if (hold0 > hold) hold = hold0; // (how loud the room is, isn't forgotten)
}

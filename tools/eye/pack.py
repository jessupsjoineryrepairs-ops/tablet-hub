"""Writes core/eye/net.bin from EfficientDet-Lite, Google's small network that finds people, cars and animals. How to run it is in README.md. (Grown out of ../hand/pack.py.)

net.bin: how long its settings are (4 bytes), the settings (JSON), its steps (whole numbers) and its numbers at half precision."""
import json, sys
import numpy as np, tflite

OPS = {v: k for k, v in vars(tflite.BuiltinOperator).items() if isinstance(v, int)}
ACT = {0: 0, 3: 1}  # none, 0 to 6
TYPES = {0: np.float32, 1: np.float16, 2: np.int32}

def read(path, wants, tmp):
    m = tflite.Model.GetRootAsModel(open(path, 'rb').read(), 0); g = m.Subgraphs(0)
    shape = lambda i: [int(v) for v in g.Tensors(i).ShapeAsNumpy()]
    const, alias = {}, {}
    def number(i):
        t = g.Tensors(i); b = m.Buffers(t.Buffer())
        return np.frombuffer(b.DataAsNumpy().tobytes(), TYPES[t.Type()]).reshape(shape(i)) if b.DataLength() else None
    def opt(o, C): x = C(); t = o.BuiltinOptions(); x.Init(t.Bytes, t.Pos); return x
    of = lambda i: of(alias[i]) if i in alias else i
    for i in range(g.TensorsLength()):
        if g.Tensors(i).Type() in TYPES and m.Buffers(g.Tensors(i).Buffer()).DataLength(): const[i] = number(i)
    steps = []  # (what, out, [in], weights, added, sizes)
    for n in range(g.OperatorsLength()):
        o = g.Operators(n); c = m.OperatorCodes(o.OpcodeIndex()); op = OPS[max(c.BuiltinCode(), c.DeprecatedBuiltinCode())]
        i = [int(v) for v in o.InputsAsNumpy()]; out = int(o.Outputs(0))
        if op == 'DEQUANTIZE': const[out] = number(i[0]); assert const[out] is not None; continue
        if op in ('RESHAPE', 'LOGISTIC'): alias[out] = i[0]; continue  # (the hub squashes the few answers it uses)
        a = of(i[0]); s, z = shape(i[0]), shape(out)
        if op in ('CONV_2D', 'DEPTHWISE_CONV_2D'):
            x = opt(o, tflite.Conv2DOptions if op == 'CONV_2D' else tflite.DepthwiseConv2DOptions); w = const[i[1]]; k, st = w.shape[1], x.StrideW()
            assert w.shape[1] == w.shape[2] and x.StrideH() == st and x.DilationWFactor() == 1
            pad = [max(0, (z[d] - 1) * st + k - s[d]) // 2 if x.Padding() == 0 else 0 for d in (1, 2)]
            steps.append((1 if op == 'CONV_2D' else 2, out, [a], w if op == 'CONV_2D' else w[0], const[i[2]], s[1:] + z[1:] + [k, st] + pad + [ACT[x.FusedActivationFunction()]]))
        elif op == 'FULLY_CONNECTED': steps.append((1, out, [a], const[i[1]][:, None, None, :], const[i[2]], [1, 1, s[-1], 1, 1, z[-1], 1, 1, 0, 0, 0]))
        elif op == 'ADD': assert s == shape(i[1]); steps.append((3, out, [a, of(i[1])], None, None, s[1:] + [0] * 7 + [ACT[opt(o, tflite.AddOptions).FusedActivationFunction()]]))
        elif op == 'MAX_POOL_2D':
            x = opt(o, tflite.Pool2DOptions); k, st = x.FilterWidth(), x.StrideW(); pad = [max(0, (z[d] - 1) * st + k - s[d]) // 2 if x.Padding() == 0 else 0 for d in (1, 2)]; steps.append((10, out, [a], None, None, s[1:] + z[1:] + [k, st] + pad))
        elif op == 'RESIZE_NEAREST_NEIGHBOR':
            x = opt(o, tflite.ResizeNearestNeighborOptions); assert not x.AlignCorners(); steps.append((11, out, [a], None, None, s[1:] + z[1:] + [1 if x.HalfPixelCenters() else 0]))
        elif op == 'PAD': steps.append((5, out, [a], None, None, s[1:] + z[1:]))
        elif op == 'PRELU': steps.append((6, out, [a], const[i[1]].reshape(-1), None, s[1:]))
        elif op == 'RELU': steps.append((6, out, [a], np.zeros(s[-1]), None, s[1:]))  # the same step as the one above, with nothing left below nought
        elif op == 'RESIZE_BILINEAR': assert z[1] == 2 * s[1]; steps.append((7, out, [a], None, None, s[1:]))
        elif op == 'MEAN': steps.append((8, out, [a], None, None, s[1:]))
        elif op == 'CONCATENATION': steps.append((9, out, [of(v) for v in i], None, None, [shape(v) for v in i]))
        else: raise SystemExit('a step this can\'t do: ' + op)
    # What it has learned comes first. Weights lie in strips of eight outputs, as hand.c wants them.
    nums, at = [], 0
    def keep(v):
        nonlocal at
        v = np.asarray(v, np.float32).reshape(-1); v = np.concatenate([v, np.zeros(-len(v) % 4, np.float32)]); nums.append(v); at += len(v); return at - len(v)
    def strips(w):  # out x k x k x in -> strips of (k k in) x 8
        n = w.shape[0]; w = w.reshape(n, -1); w = np.concatenate([w, np.zeros((-n % 8, w.shape[1]), w.dtype)]); return w.reshape(-1, 8, w.shape[1]).transpose(0, 2, 1)
    up = lambda b: np.concatenate([b, np.zeros(-len(b) % 8, b.dtype)])
    held = [(None if w is None else keep(strips(w) if k == 1 else w), None if b is None else keep(up(b))) for k, _, _, w, b, _ in steps]
    # What it works on takes turns in the same room. The picture stays put for as long as it is needed.
    size = lambda i: (int(np.prod(shape(i))) + 3) // 4 * 4 + 8
    first = int(g.Inputs(0)); ends = [of(w) for w in wants]; last = {}
    for n, (_, out, ins, *_r) in enumerate(steps):
        for i in ins: last[i] = n
    for e in ends: last[e] = 10 ** 9
    live, spot, top = [], {}, 0
    def room(i):
        nonlocal top
        p, n = at, size(i)
        for q, m2, _ in sorted(live):
            if p + n <= q: break
            p = max(p, q + m2)
        live.append((p, n, i)); spot[i] = p; top = max(top, p + n)
    room(first); tape = []; most = 0
    for n, (k, out, ins, w, b, z) in enumerate(steps):
        room(out)
        if k == 9:
            to = spot[out]
            for i, s in zip(ins, z): c = int(np.prod(s)); tape += [9, to, spot[i], 0, 0, 1, 1, c] + [0] * 8; to += c
        else:
            t = [k, spot[out], spot[ins[0]], held[n][0] or 0, held[n][1] or 0] + z
            if k == 3: t[3] = spot[ins[1]]
            if k in (1, 2) and z[6] > 1: most = max(most, (z[0] + 6) * (z[1] + 6) * z[2])
            tape += t + [0] * (16 - len(t))
        live[:] = [l for l in live if last.get(l[2], -1) > n]
    tmp[0] = max(tmp[0], most)
    return dict(learned=at, need=top, steps=len(tape) // 16, look=spot[first], size=shape(first)[1], out=[spot[e] for e in ends]), np.array(tape, np.int32), np.concatenate(nums)

if __name__ == '__main__':
    tmp = [0]; m = tflite.Model.GetRootAsModel(open(sys.argv[1], 'rb').read(), 0).Subgraphs(0); outs = {int(m.Tensors(int(i)).ShapeAsNumpy()[-1]): int(i) for i in m.OutputsAsNumpy()}
    h, tape, nums = read(sys.argv[1], [outs[90], outs[4]], tmp)  # how sure it is of each of 90 sorts of things at each place, and where its edges are
    head = json.dumps(dict(h, tmp=tmp[0])).encode(); head += b' ' * (-len(head) % 4)
    with open(sys.argv[2], 'wb') as f: f.write(np.uint32(len(head)).tobytes() + head + tape.tobytes() + nums.astype(np.float16).tobytes())
    mul = sum(t[8] * t[9] * (t[11] ** 2) * t[7] * (t[10] if t[0] == 1 else 1) for t in tape.reshape(-1, 16).tolist() if t[0] in (1, 2)); print(head.decode(), round(mul / 1e6), 'million multiplications')

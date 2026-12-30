"""Writes net.bin (public/hand) from the two light networks of MediaPipe Hands. How to run it is in README.md.

net.bin: how long its settings are (4 bytes), the settings (JSON), then for each network its steps (whole numbers) and its numbers at half precision."""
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
    steps = []  # (what, out, [in], weights, added, sizes)
    for n in range(g.OperatorsLength()):
        o = g.Operators(n); c = m.OperatorCodes(o.OpcodeIndex()); op = OPS[max(c.BuiltinCode(), c.DeprecatedBuiltinCode())]
        i = [int(v) for v in o.InputsAsNumpy()]; out = int(o.Outputs(0))
        if op == 'DEQUANTIZE': const[out] = number(i[0]); assert const[out] is not None; continue
        if op in ('RESHAPE', 'LOGISTIC'): alias[out] = i[0]; continue  # (the page squashes the few answers it uses)
        a = of(i[0]); s, z = shape(i[0]), shape(out)
        if op in ('CONV_2D', 'DEPTHWISE_CONV_2D'):
            x = opt(o, tflite.Conv2DOptions if op == 'CONV_2D' else tflite.DepthwiseConv2DOptions); w = const[i[1]]; k, st = w.shape[1], x.StrideW()
            assert w.shape[1] == w.shape[2] and x.StrideH() == st and x.DilationWFactor() == 1
            pad = [max(0, (z[d] - 1) * st + k - s[d]) // 2 if x.Padding() == 0 else 0 for d in (1, 2)]
            steps.append((1 if op == 'CONV_2D' else 2, out, [a], w if op == 'CONV_2D' else w[0], const[i[2]], s[1:] + z[1:] + [k, st] + pad + [ACT[x.FusedActivationFunction()]]))
        elif op == 'FULLY_CONNECTED': steps.append((1, out, [a], const[i[1]][:, None, None, :], const[i[2]], [1, 1, s[-1], 1, 1, z[-1], 1, 1, 0, 0, 0]))
        elif op == 'ADD': assert s == shape(i[1]); steps.append((3, out, [a, of(i[1])], None, None, s[1:]))
        elif op == 'MAX_POOL_2D': steps.append((4, out, [a], None, None, s[1:]))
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
    tmp = [0]
    palm = read(sys.argv[1], [239, 236], tmp)       # where each square on a grid thinks the palm is, and how sure
    joints = read(sys.argv[2], [167, 166, 164], tmp)  # 21 joints, is it a hand, is it a right hand
    head = json.dumps(dict(tmp=tmp[0], nets=[palm[0], joints[0]])).encode(); head += b' ' * (-len(head) % 4)
    with open(sys.argv[3], 'wb') as f:
        f.write(np.uint32(len(head)).tobytes() + head)
        for h, tape, nums in (palm, joints): f.write(tape.tobytes())
        for h, tape, nums in (palm, joints): f.write(nums.astype(np.float16).tobytes())
    print(head.decode())

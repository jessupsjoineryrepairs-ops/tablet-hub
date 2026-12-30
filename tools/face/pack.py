"""Writes net.bin (public/face) from the face finder of MediaPipe, in the same form as the hand's (tools/hand/pack.py). How to run it is in README.md."""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'hand'))
from pack import read

tmp = [0]
head, tape, nums = read(sys.argv[1], [175, 174], tmp)  # for each of 896 places: where the face is, and how sure
told = json.dumps(dict(tmp=tmp[0], nets=[head])).encode(); told += b' ' * (-len(told) % 4)
with open(sys.argv[2], 'wb') as f: f.write(np.uint32(len(told)).tobytes() + told + tape.tobytes() + nums.astype(np.float16).tobytes())
print(told.decode())

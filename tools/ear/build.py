import sys, os, json, time, re; import numpy as np
from aug import *

import soundfile as sf
SR=16000; N=64000 # a "Hey Nova" track: 4 s
CLOSE='no no no know now now not nor noah nobody over over nowhere nothing never another nine none note north nose home go so oh old own open hold hello nope mover lover cover rover clover november normal known knows nor nora nola noel noble notes novel number nana nah mama mover'.split()
def fade(x,n=80): x=x.copy(); k=min(n,len(x)//2); x[:k]*=np.linspace(0,1,k); x[-k:]*=np.linspace(1,0,k); return x
class Maker:
    def __init__(s,test,seed,new=False):
        s.t=test; s.r=np.random.default_rng(seed); s.p=Pool(test); s.c=Clips(['pos','cmd','near','name','talk','crit'],test,new); s.w=None; s.new=new
        if os.path.exists(S+'words.npz.json'): s.w=json.load(open(S+'words.npz.json')); s.wp=np.memmap(S+'words.i16',dtype='<i2',mode='r'); s.wl={k:[c for c in v if bool(c[2])==test] for k,v in s.w.items()}; s.wl={k:v for k,v in s.wl.items() if v}; s.wk=sorted(s.wl); near=set(json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'words.json')))['near']); s.nk=[w for w in s.wk if w in near and not w.startswith('nova') and w not in('hey','hay','nover')]; s.nh=[w for w in s.wk if not re.search('(ay|ey|eigh|ai|aye|a|e)$',w)]
    def sp(s,n): # real people reading aloud in real rooms, mostly with a TV, music or a crowd playing
        if not hasattr(s,'sf'): s.sf=sorted(os.path.relpath(f,S+'dl/voices/VOiCES_devkit/distant-16k/speech') for f in __import__('glob').glob(S+'dl/voices/VOiCES_devkit/distant-16k/speech/%s/**/*.wav'%('test' if s.t else 'train'),recursive=True))
        out=[]; k=0
        while k<n: x,_=sf.read(S+'dl/voices/VOiCES_devkit/distant-16k/speech/'+s.sf[s.r.integers(len(s.sf))],dtype='float32'); x=fade(x/(loud(x))*.1); out.append(x); k+=len(x)
        return np.concatenate(out)[:n]
    def word(s,w): c=s.wl[w][s.r.integers(len(s.wl[w]))]; return np.array(s.wp[c[0]:c[0]+c[1]],dtype=np.float32)/32768
    def back(s,n,talky=True):
        r=s.r; q=r.random(); k='tele' if q<.3 else 'musi' if q<.52 else 'babb' if q<.62 else 'none' if q<.72 else 'esc' if q<.84 else 'snsd' if q<.97 else 'scbg'
        return s.p.get(r,n,k)
    def mixin(s,x,snr): # background under the talk
        b=s.back(len(x));
        if s.r.random()<.25: b=b+.7*s.back(len(x))
        return x+b*(loud(x)/rms(b))*10**(-snr/20)
    def speak(s,c): # one made-up voice, another speed and pitch
        x=s.c.wav(c); r=s.r; q=r.random(); return fade(rate(x,r.uniform(.9,1.13) if q<.6 else r.uniform(1.13,1.38) if q<.78 else 1.))
    def positive(s,snr=None,kind=None):
        r=s.r; k=kind or ('cmd' if r.random()<.3 else 'pos'); x=np.zeros(N,np.float32)
        if k=='real': s.who='real'
        if k=='real': # real people, "hey" and "nova" put together
            a,b=s.word('hey'),s.word('nova'); a=a/loud(a); b=b/loud(b)*r.uniform(.7,1.3); g=int(r.integers(0,1600)); v=np.concatenate([fade(a),np.zeros(g,np.float32),fade(b)]); v=rate(v,r.uniform(.92,1.1))*.2
        else: c=s.c.any(r,k); s.who='%s:%s'%(c[3],c[4]); v=s.speak(c)
        if k=='cmd': at=int(r.integers(12000,20000)); n=min(len(v),N-at); x[at:at+n]+=v[:n]; e=-at # (where the name ends is looked up later)
        else:
            e=int(r.integers(int(1.9*SR),int(3.2*SR))); at=e-len(v)
            if at<0: v=v[-at:]; at=0
            x[at:e]+=v
            if r.random()<.35: # and straight on with something else
                w=s.speak(s.c.any(r,'talk')); g=int(r.integers(800,9000)); a=e+g; n=min(len(w),N-a)
                if n>0: x[a:a+n]+=w[:n]*r.uniform(.6,1.2)
        if r.random()<.2: # somebody was talking just before
            w=s.speak(s.c.any(r,'talk')); st=(at if k!='cmd' else -e)-int(r.integers(1600,9000)); n=min(st,len(w));
            if n>800: x[st-n:st]+=w[-n:]*r.uniform(.4,1.1)
        if r.random()<.82: x=room(r,x,s.t)
        q=r.random(); x=s.mixin(x,snr if snr is not None else (r.uniform(-3,8) if q<.4 else r.uniform(8,30)))
        return finish(r,x),e
    def negative(s,kind,secs=30):
        r=s.r; n=int(secs*SR); x=np.zeros(n,np.float32)
        if kind in('tele','musi','babb','none','esc','snsd','scbg'):
            x=s.p.get(r,n,kind)
            if r.random()<.35: x=rate(np.concatenate([x,x[:n//4]]),r.uniform(.9,1.15))[:n]; x=np.pad(x,(0,n-len(x)))
            if r.random()<.25: x=x+s.back(n)*(rms(x)/rms(x))*r.uniform(.2,1)
            if r.random()<.2: x=room(r,x,s.t)
        elif kind=='speech': x=s.sp(n)
        else:
            i=int(r.integers(0,8000))
            while i<n:
                m=int(r.integers(2,7)); g0=np.exp(r.uniform(np.log(.4),np.log(1.4))); seg=[]
                for _ in range(m):
                    if kind=='cwords': # real people again, with the words that come closest
                        if not hasattr(s,'ck'): s.ck=[w for w in CLOSE if w in s.wl]
                        a=s.word('hey'); b=s.word(s.ck[r.integers(len(s.ck))]); v=np.concatenate([fade(a/loud(a)*.2),np.zeros(int(r.integers(0,1600)),np.float32),fade(b/loud(b)*.2*r.uniform(.7,1.3))])
                        if r.random()<.3: b=s.word(s.wk[r.integers(len(s.wk))]); v=np.concatenate([v,np.zeros(int(r.integers(0,1600)),np.float32),fade(b/loud(b)*.2)])
                        v=rate(v,r.uniform(.9,1.15))
                    elif kind=='words':
                        q=r.random();
                        if q<.45: a=s.word('hey'); b=s.word(s.near(r)); a=a/loud(a)*.2; b=b/loud(b)*.2*r.uniform(.7,1.3); v=np.concatenate([fade(a),np.zeros(int(r.integers(0,1600)),np.float32),fade(b)])
                        elif q<.6 and 'nova' in s.wl: b=s.word('nova'); a=s.word(s.nh[r.integers(len(s.nh))]); v=np.concatenate([fade(a/loud(a)*.2),np.zeros(int(r.integers(0,3000)),np.float32),fade(b/loud(b)*.2)]) if a is not None and r.random()<.6 else fade(b/loud(b)*.2)
                        else: v=np.concatenate([fade((lambda z:z/loud(z)*.2)(s.word(s.wk[r.integers(len(s.wk))]))) for _ in range(int(r.integers(2,6)))])
                        v=rate(v,r.uniform(.9,1.15))
                    else: v=s.speak(s.c.any(r,kind if kind!='mix' else ['near','name','talk'][r.integers(3)]))
                    seg+=[v*g0*r.uniform(.7,1.2),np.zeros(int(r.integers(400,30000 if kind in('crit','cwords') else 14000)),np.float32)]
                y=np.concatenate(seg)
                if r.random()<.8: y=room(r,y,s.t)
                y=y[:n-i]; x[i:i+len(y)]+=y; i+=len(y)+int(r.integers(0,6000))
            x=s.mixin(x,r.uniform(3,45) if kind in('crit','cwords') else r.uniform(0,30))
        return finish(r,x)
    def near(s,r):
        return s.nk[r.integers(len(s.nk))]

B=np.zeros(0)
def seqs(m,what,n,secs):
    if secs!=4: return [(m.negative(what,secs),0,what) for _ in range(n)]
    k=what.split(':'); out=[]
    for _ in range(n): x,e=m.positive(None if len(k)<3 else m.r.uniform(float(k[1]),float(k[2])),None if k[0]=='any' else k[0]); out.append((x,e,m.who))
    return out

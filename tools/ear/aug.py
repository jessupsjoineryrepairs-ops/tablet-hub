import numpy as np, os, json, glob
S=os.environ['EAR']+'/'
from numpy.fft import rfft, irfft
RS=np.load(S+'rir_sim.npy',mmap_mode='r'); RR=np.load(S+'rir_real.npy',mmap_mode='r'); RN=open(S+'rir_real.txt').read().split('\n')
R_TR=[i for i,n in enumerate(RN) if 'rm4' not in n]; R_TE=[i for i,n in enumerate(RN) if 'rm4' in n]; NS=len(RS); S_TR=range(0,int(NS*.85)); S_TE=range(int(NS*.85),NS)
class Pool: # kinds of background, one long piece of 16-bit sound each
    def __init__(s,test):
        s.k={};
        for f in glob.glob(S+'noise/*.i16'):
            n=os.path.basename(f)[:-4]; a=np.memmap(f,dtype='<i2',mode='r')
            c=json.load(open(f[:-4]+'.json'))['cut']; s.k[n]=a[c:] if test else a[:c]
    def get(s,r,n,kind=None):
        ks=[k for k in s.k if kind is None or k.startswith(kind)]; a=s.k[ks[r.integers(len(ks))]]; i=r.integers(0,max(1,len(a)-n)); x=np.array(a[i:i+n],dtype=np.float32)/32768
        return np.pad(x,(0,n-len(x)))
def conv(x,h):
    n=len(x)+len(h); m=1<<int(np.ceil(np.log2(n))); return irfft(rfft(x,m)*rfft(h,m),m)[:len(x)].astype(np.float32)
def eq(r,x): # another microphone, another speaker: a gentle tilt and a few bumps, sometimes dull
    X=rfft(x); f=np.linspace(0,8000,len(X)); g=r.uniform(-6,6)*np.log2(np.maximum(f,60)/1000)/3
    for _ in range(r.integers(0,4)): c=np.exp(r.uniform(np.log(120),np.log(6000))); g=g+r.uniform(-8,6)*np.exp(-(np.log2(np.maximum(f,20)/c)/r.uniform(.25,.9))**2)
    if r.random()<.35: c=r.uniform(2800,7000); g=g-np.maximum(0,np.log2(np.maximum(f,1)/c))*r.uniform(6,18)
    if r.random()<.35: c=r.uniform(90,350); g=g-np.maximum(0,np.log2(c/np.maximum(f,10)))*r.uniform(6,12)
    return irfft(X*10**(np.clip(g,-40,12)/20),len(x)).astype(np.float32)
def rate(x,k): # quicker and higher (k>1), or slower and lower
    n=int(len(x)/k); return np.interp(np.arange(n)*k,np.arange(len(x)),x).astype(np.float32)
def rms(x): return float(np.sqrt((x**2).mean())+1e-9)
def loud(x): # as loud as the loud part
    n=len(x)//400; return float(np.sqrt(np.sort((x[:n*400].reshape(n,400)**2).mean(1))[int(n*.6):].mean())+1e-9) if n>3 else rms(x)
def room(r,x,test):
    h=RR[r.choice(R_TE if test else R_TR)] if r.random()<.4 else RS[r.choice(S_TE if test else S_TR)]; return conv(x,np.array(h))
def level(r,x):
    p=np.sort(np.abs(x))[int(len(x)*.9985)]+1e-9; x=x/p*np.exp(r.uniform(np.log(.04),np.log(.95)));
    if r.random()<.15: q=2.0**r.integers(9,13); x=np.round(x*q)/q
    return np.clip(x,-1,1)*32767
def leveler(r,x): # what the tablet does (ear.c): a quiet room is lifted, a loud voice is not
    B=1280; o=int(r.integers(0,B)); hold=float(np.exp(r.uniform(np.log(.004),np.log(.5)))); y=x.copy(); i=-o
    while i<len(x):
        a,b=max(0,i),min(len(x),i+B); pk=float(np.abs(x[a:b]).max()) if b>a else 0.; hold=max(pk,hold*.98,.004); y[a:b]=x[a:b]*min(40.,max(1.,.35/hold)); i+=B
    return y
def finish(r,x): # the last bit of the chain, for a whole track: microphone, level
    x=eq(r,x); p=np.sort(np.abs(x))[int(len(x)*.999)]+1e-9; x=x/p*np.exp(r.uniform(np.log(.006),np.log(.9)))
    if r.random()<.1: x=np.clip(x*r.uniform(1,3),-1,1)
    if r.random()<.5: x=x+r.normal(0,np.exp(r.uniform(np.log(2e-5),np.log(8e-4))),len(x)).astype(np.float32)
    if r.random()<.7: x=leveler(r,x)
    else: q=np.sort(np.abs(x))[int(len(x)*.999)]+1e-9; x=x/q*np.exp(r.uniform(np.log(.03),np.log(.9)))
    return np.clip(x,-1,1)*32767
class Clips: # the made-up voices: kind -> list of (file, start, length, engine, speaker, text)
    def __init__(s,kinds,test,new=False):
        s.m={}; s.l={}
        for k in kinds:
            L=[]
            for f in sorted(glob.glob(S+'gen/%s-*.json'%k)):
                p=f[:-5]+'.pcm'; e=os.path.basename(f).split('-')[1]
                for (kind,eng,sid,text,speed,at,n,held) in json.load(open(f)):
                    if eng.startswith('new_')!=new or (bool(held)!=test): continue
                    L.append((p,at,n,eng,sid,text))
            s.l[k]=L
    def wav(s,c):
        p=c[0]
        if p not in s.m: s.m[p]=np.memmap(p,dtype='<i2',mode='r')
        return np.array(s.m[p][c[1]:c[1]+c[2]],dtype=np.float32)/32768
    def any(s,r,k):
        L=s.l[k] or s.l['near'] or s.l['pos'] or s.l['cmd']; return L[r.integers(len(L))]

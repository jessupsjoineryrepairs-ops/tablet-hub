import sys, os; S=os.environ['EAR']+'/'
import numpy as np, soundfile as sf, io, json, hashlib
from multiprocessing import Pool
idx=json.load(open(S+'dl/mswc.idx.json')); pk=np.memmap(S+'dl/mswc.pack',dtype=np.uint8,mode='r')
def one(a):
    w,f,at,n=a
    try: x,r=sf.read(io.BytesIO(pk[at:at+n].tobytes()),dtype='float32')
    except Exception as e: return None
    if x.ndim>1: x=x[:,0]
    if r!=16000:
        m=int(len(x)*16000/r); k=np.fft.rfft(x)[:m//2+1]; x=np.fft.irfft(k,m)*m/len(x)
    p=np.abs(x).max()
    if p<.004: return None
    c=np.cumsum(np.concatenate([np.zeros(161),x**2,np.zeros(160)])); e=np.sqrt(np.maximum(0,c[320:]-c[:-320])/320)[:len(x)]; t=np.where(e>.08*e.max())[0]; a_,b_=max(0,t[0]-240),min(len(x),t[-1]+240); y=x[a_:b_]
    if len(y)<1600: return None
    h=int(hashlib.md5(f.encode()).hexdigest()[:6],16)%100
    return w,h,(y/p*.8*32767).astype('<i2').tobytes(),len(x),a_,b_
if __name__=='__main__':
    import collections,random; near=set(json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'words.json')))['near']); n=collections.Counter(); want=[]; random.Random(2).shuffle(idx)
    for a in idx:
        n[a[0]]+=1
        if n[a[0]]<=(9999 if a[0] in('hey','nova') else 150 if a[0] in('noah','nana','nora','lava','over','never','no','now','know') else 40 if a[0] in near else 4): want.append(a)
    out={}; bl=[]; at=0; st=[]
    with Pool(4) as p:
        for r in p.imap(one,want,chunksize=200):
            if r is None: continue
            w,h,b,L,a_,b_=r; out.setdefault(w,[]).append([at,len(b)//2,int(h<(30 if w=='nova' else 15))]); bl.append(b); at+=len(b)//2
            if w in('nova','hey') and len(st)<14: st.append((w,L,a_,b_))
    open(S+'words.i16','wb').write(b''.join(bl)); json.dump(out,open(S+'words.npz.json','w'))
    print(len(want),'->',sum(map(len,out.values())),'words',len(out),round(at/16000/60),'min'); print({w:len(out.get(w,[])) for w in ['hey','nova','noah','nana','nora','casanova','supernova','over','never','no','now','hanover','another','moreover','renovate','innovation','lava','java','rover','clover','jehovah']}); print(st)

# Whole stretches of an evening at home, half a minute each: her name called now and then, just as often something like it, or just talk, with
# short and long silences between, over a TV, music, a crowd, or nothing. python3 scenes.py P : feat2/sc-<n>.npz with where every call is and everything that isn't one.
# (Calls and look-alikes must come in the same way, or she learns the way they come instead of the words.)
import sys, os, json, time; from build import *; import zf
Z=dict(np.load(S+'zpca.npz')); CALL=[('pos',.55),('cmd',.25),('real',.20)]; NOT=[('crit',.42),('near',.16),('cwords',.12),('words',.08),('talk',.12),('name',.10)]
class Scenes(Maker):
    def pick(s,l): return l[int(s.r.choice(len(l),p=[p for _,p in l]))][0]
    def said(s,k): # one thing said: the sound, where her name ends in it (-1: somewhere, for a call with more after it), what it is
        r=s.r; two=lambda a,b,g:np.concatenate([fade(a/loud(a)),np.zeros(int(r.integers(0,g)),np.float32),fade(b/loud(b)*r.uniform(.7,1.3))])
        if k=='real': v=rate(two(s.word('hey'),s.word('nova'),1600),r.uniform(.92,1.1)); return v,len(v),'real'
        if k=='cwords':
            if not hasattr(s,'ck'): s.ck=[w for w in CLOSE if w in s.wl]
            w=s.ck[r.integers(len(s.ck))]; return rate(two(s.word('hey'),s.word(w),1600),r.uniform(.92,1.1)),0,'hey '+w
        if k=='words': w=s.near(r); return rate(two(s.word('hey'),s.word(w),1600),r.uniform(.92,1.1)),0,'hey '+w
        c=s.c.any(r,k); v=s.speak(c); return v,(len(v) if k=='pos' else -1 if k=='cmd' else 0),'%s:%s'%(c[3],c[4]) if k in('pos','cmd') else c[5]
    def scene(s,secs=30):
        r=s.r; n=int(secs*SR); x=np.zeros(n,np.float32); ev=[]; busy=r.random()<.35; i=int(r.uniform(.3,3.5)*SR)
        while True:
            call=r.random()<.5; k=s.pick(CALL if call else NOT); v,e,w=s.said(k); v=v/loud(v)*.2; a=0; seg=v
            if r.random()<.18: t=s.speak(s.c.any(r,'talk')); t=t/loud(t)*.2*r.uniform(.4,1.1); g=int(r.integers(1600,9000)); a=len(t)+g; seg=np.concatenate([t,np.zeros(g,np.float32),seg]) # somebody was talking just before
            if k!='cmd' and r.random()<.3: t=s.speak(s.c.any(r,'talk')); t=t/loud(t)*.2*r.uniform(.6,1.2); seg=np.concatenate([seg,np.zeros(int(r.integers(800,9000)),np.float32),t]) # and straight on with something else
            if i+a+len(v)+SR>n: break
            seg=np.concatenate([seg,np.zeros(4000,np.float32)])*np.exp(r.uniform(np.log(.35),np.log(1.5)))
            if r.random()<.85: seg=room(r,seg,s.t)
            seg=seg[:n-i]; x[i:i+len(seg)]+=seg; ev.append((k,i+a,i+a+len(v),(i+a+e if e>0 else -(i+a)) if call else 0,w)); i+=len(seg)+int(SR*np.exp(r.uniform(np.log(.2),np.log(1.5)) if busy else r.uniform(np.log(.5),np.log(7))))
        q=r.random(); x=s.mixin(x,r.uniform(-2,8) if q<.3 else r.uniform(8,30) if q<.8 else r.uniform(30,50)); return finish(r,x),ev
def work3(a):
    name,test,seed,n,new=a; f=S+'feat2/%s.npz'%name
    if os.path.exists(f): return name,0
    m=Scenes(test,seed,new); F=[]; EV=[]; A=[]
    for i in range(0,n,6):
        l=[m.scene() for _ in range(min(6,n-i))]; x=np.stack([np.round(a[0]).astype(np.int16) for a in l]); A.append(x) if test else 0; x=np.concatenate([x.astype(np.float32)/32768,np.zeros((len(x),4800),np.float32)],1)
        F.append(((zf.enc(zf.fbank(x))-Z['mu'])@Z['V']).astype(np.float16)); EV+=[(i+j,)+e for j,a in enumerate(l) for e in a[1]]
    np.savez(f,x=np.concatenate(F),row=np.array([e[0] for e in EV]),kind=np.array([e[1] for e in EV]),a=np.array([e[2] for e in EV]),b=np.array([e[3] for e in EV]),e=np.array([e[4] for e in EV]),w=np.array([e[5] for e in EV]))
    if test: np.save(S+'tst/%s.npy'%name,np.concatenate(A))
    return name,n*30
if __name__=='__main__':
    from multiprocessing import Pool as MP; J=[('tsc-0',True,140000,120,False),('tscnew-0',True,140001,120,True)]+[('sc-%d'%i,False,141000+i,120,False) for i in range(int(sys.argv[2]) if len(sys.argv)>2 else 30)]; t=time.time(); k=0
    with MP(int(sys.argv[1])) as p:
        for nm,sec in p.imap(work3,J,chunksize=1):
            k+=1; print(nm,k,len(J),int(time.time()-t),'s',flush=True)
    print('built')

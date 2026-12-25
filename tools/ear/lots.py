# python3 lots.py P : every lot of sound in lots.json, through the network: feat2/<name>.npz { x: (n, frames, 128) half precision, e, w }
import sys, os, json, time; from build import *; import zf
Z=dict(np.load(S+'zpca.npz'))
def work2(a):
    name,test,seed,what,n,secs,new=a; f=S+'feat2/%s.npz'%name
    if os.path.exists(f): return name,0
    m=Maker(test,seed,new); F=[]; E=[]; W=[]; step=40 if secs==4 else 6
    for i in range(0,n,step):
        l=seqs(m,what,min(step,n-i),secs); x=np.stack([np.round(a[0]).astype(np.int16) for a in l]).astype(np.float32)/32768; x=np.concatenate([x,np.zeros((len(x),4800),np.float32)],1)
        z=zf.enc(zf.fbank(x)); F.append(((z-Z['mu'])@Z['V']).astype(np.float16)); E+=[a[1] for a in l]; W+=[a[2] for a in l]
    np.savez(f,x=np.concatenate(F),e=np.array(E),w=np.array(W)); return name,n*secs
if __name__=='__main__':
    os.makedirs(S+'feat2',exist_ok=True); from multiprocessing import Pool as MP
    jobs=[tuple(x) for x in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'lots.json')))]
    r=np.random.default_rng(3); r.shuffle(jobs); jobs=[tuple([a[0],a[1]=='True' or a[1] is True,int(a[2]),a[3],int(a[4]),int(a[5]),a[6]=='True' or a[6] is True]) for a in jobs]
    k=0; h=0; t=time.time()
    with MP(int(sys.argv[1])) as p:
        for nm,sec in p.imap_unordered(work2,jobs):
            k+=1; h+=sec/3600
            if k%8==0: print(k,len(jobs),round(h,1),'h in',int(time.time()-t),'s',flush=True)
    print('built',k,round(h,1),int(time.time()-t),flush=True)

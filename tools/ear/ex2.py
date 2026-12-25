# extras for every lot that is ready: feat3/<name>.npy (n,T,24)
import os; os.environ['PH']='p0,p4,p6'
from extra import *; import glob, time, sys
def go():
    k=0
    for f in sorted(glob.glob(S+'feat2/*.npz')):
        n=os.path.basename(f)[:-4]; o=S+'feat3/%s.npy'%n
        if os.path.exists(o): continue
        try: x=np.load(f)['x']
        except Exception: continue
        B=40 if x.shape[1]<200 else 6; r=[]
        for i in range(0,len(x),B):
            b=x[i:i+B].astype(np.float32); m=len(b)
            if m<B: b=np.concatenate([b,np.zeros((B-m,)+b.shape[1:],np.float32)])
            r.append(np.asarray(feats(b))[:m].astype(np.float16))
        np.save(o+'.tmp.npy',np.concatenate(r)); os.rename(o+'.tmp.npy',o); k+=1
    return k
if __name__=='__main__': t=time.time(); print(go(),'lots',int(time.time()-t),'s; numbers',NR,len(PH),'places',len(CT),CT)

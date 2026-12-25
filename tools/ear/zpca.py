from zf import *; import glob
r=np.random.default_rng(0); X=[]
for f in glob.glob(S+'zt/*.npy'): a=np.load(f,mmap_mode='r'); a=a.reshape(-1,320); X.append(np.array(a[np.sort(r.integers(0,len(a),6000))],dtype=np.float32))
X=np.concatenate(X); mu=X.mean(0); C=np.cov((X-mu).T); w,V=np.linalg.eigh(C); w=w[::-1]; V=V[:,::-1]
for k in (16,24,32,48,64,96,127,128,129,160): print(k,round(float(w[:k].sum()/w.sum()),5))
np.savez(S+'zpca.npz',mu=mu.astype(np.float32),V=V[:,:128].astype(np.float32),w=w[:128].astype(np.float32))

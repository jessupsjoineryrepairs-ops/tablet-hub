# What the big network's own word parts say about "Hey Nova", as extra numbers for our judge: x (n,T,128) -> (n,T,K)
import sys, os; S=os.environ['EAR']+'/'
import numpy as np, onnx, jax, jax.numpy as jnp
from onnx import numpy_helper as nh
D=S+'asr/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01/'; Q='-epoch-12-avg-2-chunk-16-left-64.onnx'
def _w(f): return {i.name:nh.to_array(i).astype(np.float32) for i in onnx.load(D+f+Q).graph.initializer}
_j=_w('joiner'); _d=_w('decoder'); W=_j['output_linear.weight']; B=_j['output_linear.bias']
BL,HE,Y,NO,V,A,VER,HA,HI,A_,KNOW,ER,VE,OH=0,49,17,130,97,25,126,206,397,6,136,38,57,432
def dec(a,b): # what the word-part memory says after a, b
    e=_d['decoder.embedding.weight'][[a,b]]; w=_d['decoder.conv.weight']; o=np.zeros(320,np.float32)
    for g in range(80): o[g*4:g*4+4]=np.einsum('oit,ti->o',w[g*4:g*4+4],e[:,g*4:g*4+4])
    return np.maximum(o,0)@_d['decoder_proj.weight'].T+_d['decoder_proj.bias']
PH=dict(p0=[HE,Y,NO,V,A],p1=[HE,Y,NO,VER],p2=[HA,Y,NO,V,A],p3=[A_,NO,V,A],p4=[NO,V,A],p5=[HI,NO,V,A],p6=[HE,Y,NO])
if os.environ.get('PH'): PH={k:PH[k] for k in os.environ['PH'].split(',')}
def ctx(t,i): return (0,0) if i==0 else (0,t[0]) if i==1 else (t[i-2],t[i-1])
CT=[]; [CT.append(ctx(t,i)) for t in PH.values() for i in range(len(t)) if ctx(t,i) not in CT]; DC=np.stack([dec(*c) for c in CT])
RAW=[((0,0),[BL,HE,HA,HI,A_,NO]),((0,HE),[BL,Y]),((HE,Y),[BL,NO,KNOW]),((Y,NO),[BL,V,VER]),((NO,V),[BL,A])]
Z=np.load(S+'zpca.npz')
@jax.jit
def feats(x):
    E=x@Z['V'].T+Z['mu']; n,T,_=E.shape; LP=[]
    for k in range(len(CT)): z=jnp.tanh(E+DC[k])@W.T+B; LP.append(z-jax.scipy.special.logsumexp(z,-1,keepdims=True))
    L=dict(zip(CT,LP)); out=[]
    for c,t in RAW:
        z=L[c]; out+=[z[...,k] for k in t]; out.append(z.at[...,jnp.array(t)].set(-99).max(-1))
    raw=jnp.maximum(jnp.stack(out,-1),-12)/4
    dp=[]
    for t in PH.values():
        K=len(t); em=jnp.stack([L[ctx(t,i)][...,t[i]] for i in range(K)],0).transpose(2,0,1); bl=jnp.stack([L[ctx(t,i)][...,0] for i in range(1,K)],0).transpose(2,0,1) # T,K,n
        def f(s,z):
            e,b=z; prev=jnp.concatenate([jnp.zeros((1,s.shape[1])),s],0)+e; new=jnp.maximum(prev[:-1],s+b); return new,prev[-1]
        dp.append(jax.lax.scan(f,jnp.full((K-1,n),-1e9),(em,bl))[1].T)
    return jnp.concatenate([raw,jnp.maximum(jnp.stack(dp,-1),-50)/10],-1)
NR=sum(len(t)+1 for _,t in RAW)
if __name__=='__main__':
    import onnxruntime as ort, glob, time; s=ort.InferenceSession(D+'decoder'+Q); print('memory right:',max(np.abs(s.run(None,{'y':np.array([c],np.int64)})[0][0]-dec(*c)).max() for c in CT))
    R={}; t0=time.time()
    for f in sorted(glob.glob(S+'feat2/t[pn]-*.npz')): z=np.load(f); R[os.path.basename(f)[:-4]]=np.concatenate([np.asarray(feats(z['x'][i:i+40].astype(np.float32)))[...,NR:]*10 for i in range(0,len(z['x']),40)])
    print(int(time.time()-t0),'s'); old=np.load(S+'zt-dp.npz'); print('as before:',np.abs(np.maximum(old['a_tp-pos-easy-0'],-50)-R['tp-pos-easy-0'][...,0]).max())
    np.savez(S+'zx-dp.npz',**R)

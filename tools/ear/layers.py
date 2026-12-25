# Our own layers on what the network makes of the sound (152 numbers per 40 ms): the sums, and keeping them.
import sys, os, json, time, glob; S=os.environ['EAR']+'/'
import numpy as np, jax, jax.numpy as jnp
D0=152; FRM=.04
def te(j): return (4*j+5)*.01 # the middle of frame j, in seconds
def group(names): return np.array([n.lstrip('e').rsplit('-',1)[0] for n in names])
def init(key,L,C0,H1,H2):
    ks=jax.random.split(key,4); g=lambda k,a,b: jax.random.normal(k,(a,b))*np.sqrt(2/a)
    return dict(w0=g(ks[0],D0,C0),b0=jnp.zeros(C0),w1=g(ks[1],L*C0,H1),b1=jnp.zeros(H1),w2=g(ks[2],H1,H2),b2=jnp.zeros(H2),w3=g(ks[3],H2,1)*.3,b3=jnp.zeros(1)-2.)
def fwd(p,x,L,key=None,drop=0.):
    act=lambda v: jnp.maximum(v,.05*v); h=act(x@p['w0']+p['b0']); B,T,C=h.shape
    if key is not None and drop>0: k1,k2=jax.random.split(key); h=h*jax.random.bernoulli(k1,1-drop,(B,1,C))/(1-drop)
    # (a sliding window, as a convolution)
    h=jax.lax.conv_general_dilated(h,p['w1'].reshape(L,C,-1),(1,),'VALID',dimension_numbers=('NWC','WIO','NWC'))+p['b1']; h=act(h)
    if key is not None and drop>0: h=h*jax.random.bernoulli(k2,1-drop,h.shape)/(1-drop)
    h=act(h@p['w2']+p['b2']); return (h@p['w3']+p['b3'])[...,0]
def events(sc,thr,gap=50):
    n=0
    for r in sc:
        last=-999
        for k in np.nonzero(r>thr)[0]:
            if k-last>=gap: n+=1; last=k
    return n
class Net:
    def __init__(s,L=25,C0=48,H1=96,H2=48,seed=0): s.L=L; s.p=init(jax.random.PRNGKey(seed),L,C0,H1,H2); s.f=jax.jit(lambda p,x: fwd(p,x,L))
    def score(s,X,mu,sd,bs=64):
        out=[]
        for i in range(0,len(X),bs):
            b=X[i:i+bs].astype(np.float32); n=len(b)
            if n<bs: b=np.concatenate([b,np.zeros((bs-n,)+b.shape[1:],np.float32)])
            out.append(np.asarray(s.f(s.p,(b-mu)/sd))[:n])
        return np.concatenate(out)
TALK=('tn-tele','tn-speech','tn-babb','tn-musi','tn-esc','tn-snsd','tn-none')
def save(nets,D,f): np.savez(f,mu=D.mu,sd=D.sd,n=len(nets),L=nets[0].L,**{'%d_%s'%(i,k):np.asarray(a) for i,n in enumerate(nets) for k,a in n.p.items()})
def restore(f):
    z=np.load(f); nets=[]
    for i in range(int(z['n'])): q={k.split('_',1)[1]:jnp.asarray(z[k]) for k in z.files if k.startswith('%d_'%i)}; n=Net(int(z['L']),q['w0'].shape[1],q['w1'].shape[1],q['w2'].shape[1]); n.p=q; nets.append(n)
    return nets,z['mu'],z['sd']

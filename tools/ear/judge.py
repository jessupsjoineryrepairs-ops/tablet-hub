# Teaches our own layers ("judges") from scenes: python3 judge.py out.npz seed steps rounds [from.npz [on: no first round]]
import sys, os; from layers import *
NEG=lambda n:n.lstrip('e').startswith('n-'); TS=(4,)
def whole(n): z=np.load(S+'feat2/%s.npz'%n); return np.concatenate([z['x'],np.load(S+'feat3/%s.npy'%n)],-1),z
def lots(want):
    X=[];G=[]
    for f in sorted(glob.glob(S+'feat3/*.npy')):
        n=os.path.basename(f)[:-4]
        if want(n):
            try: x,_=whole(n); X.append(x); G+=[n]*len(x)
            except Exception as e: print('not whole yet',n)
    return np.concatenate(X),group(G)
class Scn: # scenes: x, and for every place the judge can look from: which call it belongs to (P), and whether nothing of a call is near (N)
    def __init__(s,want,L):
        X=[];s.ev=[];n0=0;s.lot=[]
        for f in sorted(glob.glob(S+'feat3/*.npy')):
            n=os.path.basename(f)[:-4]
            if not want(n): continue
            x,z=whole(n); X.append(x); s.ev+=[(n0+int(r),str(k),int(a),int(b),int(e),str(w),n) for r,k,a,b,e,w in zip(z['row'],z['kind'],z['a'],z['b'],z['e'],z['w'])]; n0+=len(x)
        s.X=np.concatenate(X); T=s.X.shape[1]; t=te(np.arange(L-1,T)); s.P=np.full((n0,len(t)),-1,np.int32); s.N=np.ones((n0,len(t)),bool); s.Q=np.full((n0,len(t)),-1,np.int32); s.calls=[]; s.decoys=[]
        for i,(r,k,a,b,e,w,n) in enumerate(s.ev):
            if e>0: c=e/16000; s.P[r,(t>=c-.06)&(t<=c+.30)]=i; s.N[r,(t>=c-.30)&(t<=c+1.0)]=False; s.Q[r,(t>=c-.15)&(t<=c+.7)]=i; s.calls.append(i)
            elif e<0: c=-e/16000; s.P[r,(t>=c+.42)&(t<=c+1.30)]=i; s.N[r,(t>=c+.2)&(t<=c+2.4)]=False; s.Q[r,(t>=c+.35)&(t<=c+1.8)]=i; s.calls.append(i)
            else: s.decoys.append(i)
        s.t=t; s.calls=np.array(s.calls); s.decoys=np.array(s.decoys)
class D3:
    def __init__(s,L=25,train=True):
        a=time.time(); s.V=Scn(lambda n:n.startswith('tsc'),L); s.Vn,s.vn=lots(lambda n:n.lstrip('e').startswith('tn-'))
        if train: s.C=Scn(lambda n:n.startswith('sc-'),L); s.Xn,s.gn=lots(NEG); f=np.concatenate([s.Xn.reshape(-1,D0)[::41],s.C.X.reshape(-1,D0)[::41]]).astype(np.float32); s.mu=f.mean(0); s.sd=f.std(0)+1e-3; print('scenes',len(s.C.X),'calls',len(s.C.calls),'others',len(s.C.decoys),'; more talk',round(len(s.Xn)/120,1),'h',end=' ')
        print('test: scenes',len(s.V.X),'calls',len(s.V.calls),'others',len(s.V.decoys),'talk',round(len(s.Vn)/120,1),'h; read in',int(time.time()-a),'s',flush=True)
def train3(net,D,steps,lr,hard=None,seed=0,bp=192,bn=96,drop=.15,wd=1e-4,NW=75,cap=99.,wneg=1.):
    L=net.L; r=np.random.default_rng(seed); C=D.C; p=net.p; mu,sd=D.mu,D.sd; K=len(D.Xn); W=L-1+NW; T=C.X.shape[1]; J=C.P.shape[1]; TP=104; JP=TP-L+1
    mid=np.array([int(np.mean(np.nonzero(C.P[C.ev[i][0]]==i)[0])) if (C.P[C.ev[i][0]]==i).any() else -1 for i in C.calls]); calls=C.calls[mid>=0]; mid=mid[mid>=0]; dm=np.array([min(J-1,max(0,int(((C.ev[i][2]+C.ev[i][3])/32000-.05)/FRM)-L+8)) for i in C.decoys])
    m=jax.tree_util.tree_map(jnp.zeros_like,p); v=jax.tree_util.tree_map(jnp.zeros_like,p)
    def loss(p,xp,P,N,xn,M,key):
        k1,k2,k3,k4=jax.random.split(key,4); xp=xp+.1*jax.random.normal(k3,xp.shape); xn=xn+.1*jax.random.normal(k4,xn.shape)
        a=fwd(p,xp,L,k1,drop); b=fwd(p,xn,L,k2,drop); top=jax.lax.top_k(jnp.where(P,a,-1e9),2)[0]; lp=jnp.minimum(jax.nn.softplus(-top),cap).mean()
        ln1=(jax.nn.softplus(a)*N).sum()/N.sum(); q=jax.nn.softplus(b)*M; ln2=q.sum()/M.sum(); h=jax.lax.top_k(q.max(1),bn//4)[0].mean()
        return lp+wneg*(2*ln1+2*ln2+.5*h),(lp,ln2,h)
    @jax.jit
    def step(p,m,v,xp,P,N,xn,M,key,t,lr):
        (l,aux),g=jax.value_and_grad(loss,has_aux=True)(p,xp,P,N,xn,M,key); m=jax.tree_util.tree_map(lambda m,g:.9*m+.1*g,m,g); v=jax.tree_util.tree_map(lambda v,g:.999*v+.001*g*g,v,g)
        p=jax.tree_util.tree_map(lambda p,m,v:p-lr*(m/(1-.9**t)/(jnp.sqrt(v/(1-.999**t))+1e-8)+wd*p),p,m,v); return p,m,v,aux
    key=jax.random.PRNGKey(seed); t0=time.time(); av=None
    for t in range(1,steps+1):
        i=r.integers(0,len(calls),bp); rows=np.array([C.ev[calls[q]][0] for q in i]); o=np.clip(mid[i]-r.integers(12,JP-12,bp),0,T-TP); xp=(np.stack([C.X[a,b:b+TP] for a,b in zip(rows,o)]).astype(np.float32)-mu)/sd; P=np.stack([C.P[a,b:b+JP]==calls[q] for a,b,q in zip(rows,o,i)]); N=np.stack([C.N[a,b:b+JP] for a,b in zip(rows,o)]).astype(np.float32)
        # not a call: a quarter look-alikes from the scenes, the rest from everything else; later half of it places that fooled her
        dq=r.integers(0,len(C.decoys),bn//3); j=np.concatenate([K+np.array([C.ev[C.decoys[q]][0] for q in dq]),r.integers(0,K,bn-bn//3)]); o2=np.concatenate([np.clip(dm[dq]-r.integers(5,NW-5,bn//3),0,T-W),r.integers(0,T-W+1,bn-bn//3)])
        if hard is not None and len(hard): h=hard[r.integers(0,len(hard),bn//2)]; j[-(bn//2):]=h[:,0]; o2[-(bn//2):]=np.clip(h[:,1]-r.integers(0,NW,bn//2),0,T-W)
        xn=(np.stack([(D.Xn[a] if a<K else C.X[a-K])[b:b+W] for a,b in zip(j,o2)]).astype(np.float32)-mu)/sd; M=np.stack([np.ones(NW,bool) if a<K else C.N[a-K,b:b+NW] for a,b in zip(j,o2)]).astype(np.float32)
        key,k=jax.random.split(key); f=lr*min(1,t/200)*(.5+.5*np.cos(np.pi*t/steps))+1e-6; p,m,v,aux=step(p,m,v,xp,P,N,xn,M,k,float(t),f); av=np.array([float(x) for x in aux]) if av is None else av*.98+.02*np.array([float(x) for x in aux])
    net.p=p; print(steps,'steps',int(time.time()-t0),'s',av.round(3),flush=True); return net
TH=[-3,-2,-1.5,-1,-.5,-.25,0,.5,1,1.5,2,3,4,5,6,8]
def judge3(sc,sn,D,tag=''):
    V=D.V; print('==',tag); print('%-12s'%'line'+' '.join('%5.1f'%x for x in TH)); row=lambda n,v,k='':print('%-12s'%n+' '.join('%5s'%v(x) for x in TH),k); out={}
    c=np.array([sc[V.ev[i][0]][V.Q[V.ev[i][0]]==i].max(initial=-99) for i in V.calls]); kd=np.array([V.ev[i][1] for i in V.calls]); lt=np.array([V.ev[i][6] for i in V.calls])
    for n,k in [('calls',np.ones(len(c),bool))]+[(g,kd==g) for g in('pos','cmd','real')]+[('new voices',(lt=='tscnew-0')&(kd!='real'))]: row(n,lambda x:'%.0f%%'%(100*(c[k]>x).mean()),k.sum())
    t=V.t; d=np.array([np.where((t>V.ev[i][2]/16000)&(t<V.ev[i][3]/16000+.6)&V.N[V.ev[i][0]],sc[V.ev[i][0]],-99).max() for i in V.decoys]); dk=np.array([V.ev[i][1] for i in V.decoys]); tx=np.array([V.ev[i][5].lower().replace(',','').replace('!','').replace('.','').replace('?','') for i in V.decoys]); hn=np.array([x.startswith(('hey no ','hey noah','hey noel','hang over','hangover','hey not','hey now')) or x=='hey no' for x in tx])
    for n,k in [('look-alikes',np.isin(dk,('crit','near','cwords','words'))),('"hey no…"',hn)]+[(g,dk==g) for g in('crit','near','cwords','words','name','talk')]: row(n,lambda x:'%.1f%%'%(100*(d[k]>x).mean()),k.sum())
    for n,g in (('talk/h',TALK),('near lots/h',('tn-near','tn-newnear','tn-words')),('crit lots/h',('tn-crit','tn-newcrit','tn-cwords'))):
        k=np.isin(D.vn,g); row(n,lambda x:'%.2f'%(events(sn[k],x)/(k.sum()/120)),'%.0f h'%(k.sum()/120))
    sys.stdout.flush(); return c,d,tx
def look(net,D,tag): return judge3(net.score(D.V.X,D.mu,D.sd),net.score(D.Vn,D.mu,D.sd),D,tag)
LINE=float(os.environ.get('LINE','-.5'))
if __name__=='__main__':
    out=sys.argv[1]; seed,steps,rounds=[int(x) for x in sys.argv[2:5]]; D=D3(); net=Net(25,48,int(os.environ.get('H1','96')),int(os.environ.get('H2','48')),seed)
    if len(sys.argv)>5: (net,),D.mu,D.sd=restore(S+sys.argv[5]); look(net,D,'before')
    if len(sys.argv)<7: train3(net,D,steps,2e-3,seed=seed,cap=6.,wneg=float(os.environ.get('WNEG','1'))); save([net],D,S+out); look(net,D,'first')
    for q in range(rounds):
        s1=net.score(D.Xn,D.mu,D.sd); s2=np.where(D.C.N,net.score(D.C.X,D.mu,D.sd),-99); a,b=np.nonzero(s1>LINE); c,d=np.nonzero(s2>LINE); print('fooled in',len(set(a)),'stretches and',len(set(c)),'scenes')
        # as many places from the scenes as from everything else
        rr=np.random.default_rng(seed+q); n=min(200000,max(len(a),1)); hs=np.stack([a,b],1); hc=np.stack([c+len(D.Xn),d],1); hc=hc[rr.integers(0,len(hc),max(len(hs)//2,1))] if len(hc) else hc
        train3(net,D,steps,1.2e-3/(q+1),hard=np.concatenate([hs,hc]),seed=seed*10+q+1,cap=float(os.environ.get('CAP','4')),wneg=float(os.environ.get('WNEG','1'))); save([net],D,S+out); look(net,D,'round %d'%q)
    print('done')

# From the network's encoder (ONNX) to a short list of plain steps on one block of numbers, for ear.c. python3 tape.py $EAR/e [debug]
import sys, os, collections; S=os.environ['EAR']+'/'
import onnx, onnxruntime as ort, numpy as np
from onnx import numpy_helper as nh
D=S+'asr/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01/'
def load():
    m=onnx.load(D+'encoder-epoch-12-avg-2-chunk-16-left-64.onnx'); g=m.graph
    I={i.name:[1 if d.dim_param else d.dim_value for d in i.type.tensor_type.shape.dim] for i in g.input}; r=np.random.default_rng(0)
    feed={k:(np.array([100000],np.int64) if k=='processed_lens' else r.normal(size=s).astype(np.float32)*.3) for k,s in I.items()}
    outs=[o.name for o in g.output]; seen=set(outs)
    for n in g.node:
        for o in n.output:
            if o and o not in seen: g.output.append(onnx.ValueInfoProto(name=o)); seen.add(o)
    o=ort.SessionOptions(); o.graph_optimization_level=ort.GraphOptimizationLevel.ORT_DISABLE_ALL; s=ort.InferenceSession(m.SerializeToString(),o,providers=['CPUExecutionProvider'])
    names=[x.name for x in s.get_outputs()]; V=dict(zip(names,s.run(None,feed))); V.update(feed)
    for i in g.initializer: V[i.name]=nh.to_array(i)
    return m,g,I,outs,V
m,g,I,outs,V=load()
const=set(i.name for i in g.initializer)|{'processed_lens',''}
live=[]
for n in g.node:
    if n.op_type in('Shape','Constant','ConstantOfShape') or all(i in const for i in n.input): const|=set(n.output)
    else: live.append(n)
# only what the outputs need
need=set(o for o in outs if o not in const); keep=[]
for n in reversed(live):
    if any(o in need for o in n.output): keep.append(n); need|=set(i for i in n.input if i not in const)
keep.reverse()
import struct, json; ARG=sys.argv
DEBUG=len(ARG)>2; prod=lambda s:int(np.prod(s)) if len(s) else 1
by={o:n for n in keep for o in n.output}; uses=collections.Counter(i for n in keep for i in n.input); [uses.update([o]) for o in outs]
# ---- where every tensor lives: ('w', offset) a weight, ('t', id, offset) part of a buffer
W=[]; wat={}; wlen=0; bufs={}; loc={}; ops=[]
def weight(a,key=None):
    global wlen
    a=np.ascontiguousarray(a,dtype=np.float32); k=key or (a.shape,a.tobytes())
    if k not in wat: wat[k]=wlen; W.append(a.ravel()); wlen+=a.size
    return ('w',wat[k])
def new(name,size): bufs[name]=max(1,size); return ('t',name,0)
def L(i): # where an input is
    if i in loc: return loc[i]
    if i in const: return weight(V[i])
    raise KeyError(i)
for i in I:
    if i!='processed_lens': loc[i]=new(i,prod(I[i]))
def shape(i): return V[i].shape
def strides(sh): s=[1]*len(sh); [s.__setitem__(k,s[k+1]*sh[k+1]) for k in range(len(sh)-2,-1,-1)]; return s
def shift(l,o): return (l[0],l[1]+o) if l[0]=='w' else (l[0],l[1],l[2]+o)
def linear(m): # an index map as base + strides, or None
    b=int(m.ravel()[0]); st=[]
    for k in range(m.ndim):
        if m.shape[k]==1: st.append(0); continue
        ix=[0]*m.ndim; ix[k]=1; st.append(int(m[tuple(ix)])-b)
    g=b+sum((np.arange(m.shape[k])*st[k]).reshape([-1 if q==k else 1 for q in range(m.ndim)]) for k in range(m.ndim)) if m.ndim else np.array(b)
    return (b,st) if np.array_equal(np.broadcast_to(g,m.shape),m) else None
def squeeze(dims,*sts): # leave out ones, and put together what lies in one piece
    d=[];ss=[[] for _ in sts]
    for k in range(len(dims)):
        if dims[k]==1: continue
        if d and all(s2[-1]==st[k]*dims[k] for s2,st in zip(ss,sts)): d[-1]*=dims[k]; [s2.__setitem__(-1,st[k]) for s2,st in zip(ss,sts)]
        else: d.append(dims[k]); [s2.append(st[k]) for s2,st in zip(ss,sts)]
    return d,ss
def copy(src,b,st,dst,dims,db=0,dst_st=None):
    d,(s,t)=squeeze(list(dims),st,dst_st or strides(dims));
    if len(d)>4: raise Exception(('copy',d))
    while len(d)<4: d.insert(0,1); s.insert(0,0); t.insert(0,0)
    ops.append(('COPY',[shift(src,b),shift(dst,db)],d+s+t,[0],[1]))
def attr(n): return {a.name:(list(a.ints) if a.ints else a.i if a.type==2 else a.f if a.type==1 else a.s) for a in n.attribute}
done=set()
def swoosh(n): # the whole family of steps that makes "log(1+e^(x-off)) - .08x - c": from its last Sub
    if n.op_type!='Sub' or n.input[1] not in const or V[n.input[1]].size!=1: return None
    a=by.get(n.input[0]);
    if a is None or a.op_type!='Sub' or a.input[0] not in by or a.input[1] not in by: return None
    m=by[a.input[1]]
    if m.op_type!='Mul' or m.input[1] not in const or abs(float(V[m.input[1]].ravel()[0])-.08)>1e-5: return None
    x=m.input[0]; seen=[n,a,m]; st=[a.input[0]]; off=None
    while st:
        o=st.pop()
        if o==x or o in const or o not in by: continue
        k=by[o]; seen.append(k);
        if k.op_type=='Sub' and k.input[0]==x: off=float(V[k.input[1]].ravel()[0])
        st+=list(k.input)
    return x,off,float(V[n.input[1]].ravel()[0]),seen
skip={}
for n in keep:
    r=swoosh(n)
    if r: skip[id(n)]=r; done|=set(id(k) for k in r[3] if k is not n)
def broadcast(sh,to): s=[0]*(len(to)-len(sh))+strides(sh); return [0 if (k<len(to)-len(sh) or sh[k-(len(to)-len(sh))]==1) else s[k] for k in range(len(to))]
fused=set()
for n in keep:
    if id(n) in done or id(n) in fused: continue
    o=n.output[0]; sh=shape(o); t=n.op_type; ins=[i for i in n.input if i]
    if prod(sh)==0: loc[o]=('t',new('empty%d'%len(bufs),1)[1],0); continue
    if id(n) in skip: x,off,c,_=skip[id(n)]; loc[o]=new(o,prod(sh)); ops.append(('SWOOSH',[L(x),loc[o]],[prod(sh)],[0],[1],[off,c])); continue
    if t in('Reshape','Unsqueeze','Squeeze','Cast','Identity'): loc[o]=L(ins[0]); continue
    if t=='Where' and ins[0] in const:
        c=V[ins[0]]
        if not c.any(): loc[o]=L(ins[2]); assert shape(ins[2])==sh; continue
        if c.all(): loc[o]=L(ins[1]); assert shape(ins[1])==sh; continue
        raise Exception('Where')
    if t in('Slice','Transpose','GatherElements','Expand','Tile','Gather'):
        x=ins[0]; m=np.arange(prod(shape(x))).reshape(shape(x)); a=attr(n)
        if t=='Transpose': r=m.transpose(a['perm'])
        elif t=='Expand': r=np.broadcast_to(m,sh)
        elif t=='Tile': r=np.tile(m,V[ins[1]])
        elif t=='Gather': r=np.take(m,V[ins[1]],axis=a.get('axis',0))
        elif t=='GatherElements': r=np.take_along_axis(m,V[ins[1]],a.get('axis',0))
        else:
            q=[V[i] for i in n.input[1:]]; ax=q[2] if len(q)>2 else range(len(q[0])); sp=q[3] if len(q)>3 else [1]*len(q[0]); ix=[slice(None)]*m.ndim
            for s0,e0,k,p in zip(q[0],q[1],ax,sp): ix[int(k)]=slice(int(s0),(None if p<0 and e0<-m.shape[int(k)] else int(e0)),int(p))
            r=m[tuple(ix)]
        assert r.shape==sh,(t,r.shape,sh); l=linear(r); dims=sh
        if not l: # the first side may be two in one (heads, places)
            for d in range(2,sh[0]):
                if sh[0]%d==0 and not l: dims=(d,sh[0]//d)+tuple(sh[1:]); l=linear(r.reshape(dims))
        assert l,(t,sh)
        if [s for s,d in zip(l[1],dims) if d>1]==[s for s,d in zip(strides(dims),dims) if d>1]: loc[o]=shift(L(x),l[0]); continue
        loc[o]=new(o,prod(sh)); copy(L(x),l[0],l[1],loc[o],dims); continue
    if t=='Concat':
        ax=attr(n)['axis']%len(sh); loc[o]=new(o,prod(sh)); at=0
        for i in ins:
            s=shape(i)
            if prod(s): copy(L(i),0,strides(s),loc[o],s,at*strides(sh)[ax],strides(sh))
            at+=s[ax]
        continue
    if t in('Add','Sub','Mul','Div'):
        a,b=ins; d,(p,q)=squeeze(list(sh),broadcast(shape(a),sh),broadcast(shape(b),sh)); assert len(d)<=4,(t,d)
        while len(d)<4: d.insert(0,1); p.insert(0,0); q.insert(0,0)
        loc[o]=new(o,prod(sh)); ops.append(('BIN',[L(a),L(b),loc[o]],['Add','Sub','Mul','Div'].index(t),d,p,q)); ops[-1]=('BIN',ops[-1][1],[ops[-1][2]]+d+p+q,[0,1],[2]); continue
    if t in('Exp','Tanh','Sigmoid','Neg','Pow'):
        k={'Exp':0,'Tanh':1,'Sigmoid':2,'Neg':3}.get(t)
        if t=='Pow': e=float(V[ins[1]]); k={2.0:4,-.5:5,.5:6}[e]
        loc[o]=new(o,prod(sh)); ops.append(('UN',[L(ins[0]),loc[o]],[k,prod(sh)],[0],[1])); continue
    if t=='Softmax': assert attr(n)['axis'] in(-1,len(sh)-1); loc[o]=new(o,prod(sh)); ops.append(('SOFTMAX',[L(ins[0]),loc[o]],[prod(sh[:-1]),sh[-1]],[0],[1])); continue
    if t in('ReduceMean','ReduceSum'):
        x=shape(ins[0]); ax=attr(n).get('axes') or [int(v) for v in V[ins[1]].ravel()]; assert len(ax)==1; k=ax[0]%len(x); loc[o]=new(o,prod(sh)); ops.append(('REDUCE',[L(ins[0]),loc[o]],[prod(x[:k]),x[k],prod(x[k+1:]),1 if t=='ReduceMean' else 0],[0],[1])); continue
    if t=='MatMul':
        a,b=ins; A=shape(a); B=shape(b); m,k=A[-2:]; nn=B[-1]; assert B[-2]==k; bt=prod(sh[:-2]); sa=0 if prod(A[:-2])==1 else m*k; sb=0 if prod(B[:-2])==1 else k*nn; assert prod(A[:-2]) in(1,bt) and prod(B[:-2]) in(1,bt)
        if sb==0 and sa: m,bt,sa=m*bt,1,0 # one matrix for all of them
        bias=None; nx=[q for q in keep if o in q.input]
        if len(nx)==1 and nx[0].op_type=='Add' and uses[o]==1: # a Linear: with its bias in one go
            z=[i for i in nx[0].input if i!=o][0]
            if z in const and shape(z)==(nn,): bias=weight(V[z]); fused.add(id(nx[0])); o=nx[0].output[0]
        loc[o]=new(o,prod(sh)); ops.append(('MATMUL',[L(a),L(b),loc[o]]+([bias] if bias else []),[bt,m,k,nn,sa,sb,1 if bias else 0],[0,1],[2])); continue
    if t=='Conv':
        a=attr(n); x=shape(ins[0]); w=V[ins[1]]; g=a.get('group',1); b=V[ins[2]] if len(ins)>2 else None; one=len(x)==3
        kh,kw=(1,w.shape[2]) if one else w.shape[2:]; sh_,sw=(1,a.get('strides',[1])[0]) if one else a.get('strides',[1,1]); pd=a.get('pads') or [0]*(2 if one else 4); pt,pl,pb,pr=(0,pd[0],0,pd[1]) if one else pd
        assert set(a.get('dilations',[1]))=={1}; H,Wd=(1,x[2]) if one else x[2:]; oh,ow=(1,sh[2]) if one else sh[2:]; assert g in(1,x[1]),g; assert g==1 or w.shape[0]==g
        loc[o]=new(o,prod(sh)); wl=weight(w); bl=weight(b) if b is not None else None
        if g==1 and kh==kw==1: ops.append(('MATMUL',[wl,L(ins[0]),loc[o]]+([bl] if bl else []),[1,sh[1],x[1],oh*ow,0,0,2 if bl else 0],[1],[2]))
        elif g==1: tmp=new('tmp%d'%len(ops),x[1]*kh*kw*oh*ow); ops.append(('IM2COL',[L(ins[0]),tmp],[x[1],H,Wd,kh,kw,sh_,sw,pt,pl,oh,ow],[0],[1])); ops.append(('MATMUL',[wl,tmp,loc[o]]+([bl] if bl else []),[1,sh[1],x[1]*kh*kw,oh*ow,0,0,2 if bl else 0],[1],[2]))
        else: ops.append(('DWCONV',[L(ins[0]),wl,loc[o]]+([bl] if bl else []),[x[1],H,Wd,kh,kw,sh_,sw,pt,pl,oh,ow,1 if bl else 0],[0],[2]))
        continue
    raise Exception((t,sh))
enc_out=outs[0]; main=len(ops)
for o in outs[1:]:
    if o=='new_processed_lens' or o in const: continue
    i=o.replace('new_',''); assert shape(o)==tuple(I[i]),(o,shape(o),I[i]); copy(L(o),0,strides(shape(o)),loc[i],shape(o))
# ---- memory: a buffer is given back after the last step that uses it (not in debug: there everything stays)
state=set(loc[i][1] for i in I if i!='processed_lens' and i!='x'); last={}; first={}
for k,p in enumerate(ops):
    for l in p[1]:
        if l[0]=='t': last[l[1]]=k; first.setdefault(l[1],k)
last[loc[enc_out][1]]=len(ops)+1; first[loc['x'][1]]=-1
base=wlen; pos={}; top=base
al=lambda n:(n+7)//8*8
base=top=al(top)
for s in sorted(state): pos[s]=top; top+=al(bufs[s])
free=[]; end=top; birth=collections.defaultdict(list); death=collections.defaultdict(list)
for b in first:
    if b not in state: birth[first[b]].append(b); death[last[b]].append(b)
live=[]
def place(n):
    global end
    live.sort(); at=top
    for a,l in live:
        if at+n<=a: break
        at=max(at,a+l)
    end=max(end,at+n); return at
for k in range(-1,len(ops)+2):
    for b in sorted(birth.get(k,[]),key=lambda b:-bufs[b]): n=al(bufs[b]); pos[b]=place(n); live.append((pos[b],n))
    if not DEBUG:
        for b in death.get(k,[]): live.remove((pos[b],al(bufs[b])))
addr=lambda l:l[1] if l[0]=='w' else pos[l[1]]+l[2]
CODE={'COPY':1,'BIN':2,'UN':3,'SWOOSH':4,'SOFTMAX':5,'MATMUL':6,'DWCONV':7,'REDUCE':8,'IM2COL':9}; NL={'COPY':2,'BIN':3,'UN':2,'SWOOSH':2,'SOFTMAX':2,'MATMUL':4,'DWCONV':4,'REDUCE':2,'IM2COL':2}
tape=[]; starts=[]
for p in ops:
    ls=[addr(l) for l in p[1]]; ls+=[-1]*(NL[p[0]]-len(ls)); extra=[int(round(v*1e6)) for v in p[5]] if len(p)>5 else []; body=ls+[int(v) for v in p[2]]+extra; starts.append(len(tape)); tape+=[CODE[p[0]],len(body)]+body
tape+=[0]
print('steps',len(ops),dict(collections.Counter(p[0] for p in ops)),'weights',wlen,'memory',end-base,'numbers; tape',len(tape))
allw=np.concatenate(W); assert len(allw)==wlen
info=dict(weights=wlen,base=base,end=end,x=addr(loc['x']),out=addr(loc[enc_out]),state=[top-sum(al(bufs[s]) for s in state),top],tape=len(tape)-1,core=main)
if __name__=='__main__':
    mac=sum(p[2][0]*p[2][1]*p[2][2]*p[2][3] for p in ops if p[0]=='MATMUL')+sum(p[2][0]*p[2][3]*p[2][4]*p[2][9]*p[2][10] for p in ops if p[0]=='DWCONV'); print('million multiplications a chunk',round(mac/1e6,1)); print(info)
    np.array(tape,np.int32).tofile(ARG[1]+'.tape'); allw.astype(np.float32).tofile(ARG[1]+'.f32'); json.dump(info,open(ARG[1]+'.json','w'))
    if DEBUG: # what every step should give
        chk=[]
        for k,p in enumerate(ops[:main]): pass
        names=[(o,addr(loc[o]),prod(shape(o))) for o in loc if o in V and loc[o][0]=='t' and prod(shape(o)) and not o in I]; ref=np.concatenate([V[o].astype(np.float32).ravel() for o,_,_ in names]); ref.tofile(ARG[1]+'.ref'); json.dump(names,open(ARG[1]+'.names','w'))
        for i in I:
            if i!='processed_lens': V[i].astype(np.float32).tofile(ARG[1]+'.in.'+i)
        json.dump({i:[addr(loc[i]),prod(I[i])] for i in I if i!='processed_lens'},open(ARG[1]+'.inputs','w'))

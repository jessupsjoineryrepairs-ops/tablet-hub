# The stronger ear: features (80 mel bands every 10 ms, as Kaldi makes them) and a small streaming zipformer trained on 10,000 hours of real speech.
import sys, os; S=os.environ['EAR']+'/'
import numpy as np, onnxruntime as ort
D=S+'asr/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01/'
_s={}
def ses(n):
    if n not in _s:
        o=ort.SessionOptions(); o.intra_op_num_threads=int(os.environ.get('TH','1')); o.inter_op_num_threads=1; _s[n]=ort.InferenceSession(D+n,o,providers=['CPUExecutionProvider'])
    return _s[n]
def _mel(n=80,lo=20.,hi=7600.,sr=16000,N=512):
    m=lambda f:1127*np.log(1+f/700.); a,b=m(lo),m(hi); d=(b-a)/(n+1); W=np.zeros((n,N//2),np.float64); f=m(np.arange(N//2)*sr/N)
    for i in range(n): l,c,r=a+i*d,a+(i+1)*d,a+(i+2)*d; up=(f-l)/(c-l); dn=(r-f)/(r-c); W[i]=np.where((f>l)&(f<r),np.where(f<=c,up,dn),0)
    return W
MEL=_mel().astype(np.float32); WIN=((.5-.5*np.cos(2*np.pi*np.arange(400)/399))**.85).astype(np.float32)
def fbank(x): # (n, samples) of -1..1 -> (n, frames, 80); frames are centred, the ends mirrored
    n,L=x.shape; F=(L+80)//160; idx=np.arange(F)[:,None]*160+80-200+np.arange(400)[None]; idx=np.where(idx<0,-idx-1,idx); idx=np.where(idx>=L,2*L-1-idx,idx)
    y=x[:,idx].astype(np.float32); y=y-y.mean(-1,keepdims=True); y=np.concatenate([y[...,:1]*(1-.97),y[...,1:]-.97*y[...,:-1]],-1)*WIN
    p=np.abs(np.fft.rfft(y,512,axis=-1))[...,:256].astype(np.float32)**2; return np.log(np.maximum(p@MEL.T,1.1920929e-07))
Q='-epoch-12-avg-2-chunk-16-left-64'
def enc(f,int8=False): # (n, frames, 80) -> (n, 40 ms frames, 320)
    e=ses('encoder'+Q+('.int8' if int8 else '')+'.onnx'); n=len(f); st={}
    for i in e.get_inputs()[1:]: st[i.name]=np.zeros([n if d=='N' else d for d in i.shape],np.float32 if 'float' in i.type else np.int64)
    names=[i.name for i in e.get_inputs()[1:]]; out=[]
    for a in range(0,f.shape[1]-45+1,32):
        r=e.run(None,dict(st,x=f[:,a:a+45])); out.append(r[0]); st=dict(zip(names,r[1:]))
    return np.concatenate(out,1)

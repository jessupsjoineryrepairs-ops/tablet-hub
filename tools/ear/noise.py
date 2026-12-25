import sys, os; S=os.environ['EAR']+'/'
import numpy as np, soundfile as sf, glob, json, os, io, zipfile
os.makedirs(S+'noise',exist_ok=True)
def rd(f):
    x,r=sf.read(f,dtype='float32'); x=x if x.ndim==1 else x[:,0]
    if r!=16000:
        n=int(len(x)*16000/r); k=np.fft.rfft(x); q=np.fft.rfftfreq(len(x),1/r); k[q>7800]=0; x=np.fft.irfft(k,len(x)); x=np.interp(np.arange(n)*r/16000,np.arange(len(x)),x)
    return x.astype(np.float32)
def put(name,xs,cut): # cut: what comes after it is only for testing
    a=np.concatenate(xs); (np.clip(a,-1,1)*32767).astype('<i2').tofile(S+'noise/%s.i16'%name); json.dump(dict(cut=int(cut)),open(S+'noise/%s.json'%name,'w')); print(name,round(len(a)/16000/60,1),'min, test from',round(cut/16000/60,1),flush=True)
def norm(x,p=.35): return x/(np.sort(np.abs(x))[int(len(x)*.999)]+1e-6)*p
what=sys.argv[1:]
if 'esc' in what:
    tr,te=[],[]
    for f in sorted(glob.glob(S+'dl/esc/ESC-50-master/audio/*.wav')): (te if os.path.basename(f)[0]=='5' else tr).append(norm(rd(f)))
    put('esc',tr+te,sum(map(len,tr)))
if 'snsd' in what:
    tr=[norm(rd(f)) for f in sorted(glob.glob(S+'dl/snsd/noise_train/*.wav'))]; te=[norm(rd(f)) for f in sorted(glob.glob(S+'dl/snsd/noise_test/*.wav'))]; put('snsd',tr+te,sum(map(len,tr)))
if 'sc' in what: tr=[norm(rd(f)) for f in sorted(glob.glob(S+'dl/sc/_background_noise_/*.wav'))]; put('scbg',tr,sum(map(len,tr))*.8)
if 'voices' in what:
    for f in sorted(glob.glob(S+'dl/voices/**/distractors/**/*.wav',recursive=True)):
        n=os.path.basename(f)[:-4].split('-')[3:6]; n='%s-%s-%s'%(n[1],n[0],n[2])
        if os.path.exists(S+'noise/%s.json'%n): continue
        x=norm(rd(f)); put(n,[x],len(x)*.72)

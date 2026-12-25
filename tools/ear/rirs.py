import sys, os; S=os.environ['EAR']+'/'
import numpy as np, pyroomacoustics as pra, glob, soundfile as sf
rng=np.random.default_rng(4); out=[]
while len(out)<420:
    dim=[rng.uniform(2.8,8),rng.uniform(2.6,7),rng.uniform(2.3,3.2)]; t60=rng.uniform(.15,.85)
    try: a,o=pra.inverse_sabine(t60,dim)
    except Exception: continue
    r=pra.ShoeBox(dim,fs=16000,materials=pra.Material(min(.95,a)),max_order=min(o,22))
    m=[rng.uniform(.3,dim[0]-.3),rng.uniform(.06,.35),rng.uniform(.7,1.7)]; d=rng.uniform(.4,5.5); th=rng.uniform(.15,np.pi-.15); s=[m[0]+d*np.cos(th),m[1]+d*np.sin(th),rng.uniform(.9,1.85)]
    if not(.2<s[0]<dim[0]-.2 and .2<s[1]<dim[1]-.2): continue
    r.add_source(s); r.add_microphone(m); r.compute_rir(); h=np.array(r.rir[0][0],dtype=np.float32); k=int(np.argmax(np.abs(h)>.3*np.abs(h).max())); h=h[max(0,k-16):][:16000]; out.append(h/np.sqrt((h**2).sum()))
np.save(S+'rir_sim.npy',np.array([np.pad(h,(0,16000-len(h))) for h in out],dtype=np.float32)); print('sim',len(out))
real=[];name=[]
for f in sorted(glob.glob(S+'dl/voices/**/impulse/*.wav',recursive=True)):
    x,r=sf.read(f,dtype='float32'); x=x if x.ndim==1 else x[:,0]; k=int(np.argmax(np.abs(x))); h=x[max(0,k-16):k+14000].copy(); h*=np.concatenate([np.ones(min(len(h),9000)),np.linspace(1,0,max(0,len(h)-9000))]); real.append(np.pad(h/np.sqrt((h**2).sum()),(0,16000-len(h)))); name.append(f.split('/')[-1]);
    if len(real)<3: print(f,len(x),r,k)
np.save(S+'rir_real.npy',np.array(real,dtype=np.float32)); print('real',len(real)); open(S+'rir_real.txt','w').write('\n'.join(name))

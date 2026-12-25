# the fair test: evenings in ordinary furnished rooms (echo .25 to .75 s, 1 to 5 m), voices she has never heard: tst/tsco-0. python3 fairtest.py
import sys, os, re; import scenes as scene; from scenes import *
def mild_eq(r,x):
    X=np.fft.rfft(x); f=np.linspace(0,8000,len(X)); g=r.uniform(-3,3)*np.log2(np.maximum(f,60)/1000)/3
    for _ in range(r.integers(0,3)): c=np.exp(r.uniform(np.log(150),np.log(6000))); g=g+r.uniform(-4,4)*np.exp(-(np.log2(np.maximum(f,20)/c)/r.uniform(.25,.9))**2)
    if r.random()<.5: c=r.uniform(80,200); g=g-np.maximum(0,np.log2(c/np.maximum(f,10)))*r.uniform(6,12)
    return np.fft.irfft(X*10**(np.clip(g,-40,12)/20),len(x)).astype(np.float32)
def mild_finish(r,x): x=mild_eq(r,x); p=np.sort(np.abs(x))[int(len(x)*.999)]+1e-9; x=x/p*np.exp(r.uniform(np.log(.01),np.log(.5))); x=x+r.normal(0,np.exp(r.uniform(np.log(2e-5),np.log(3e-4))),len(x)).astype(np.float32); return np.clip(x,-1,1)*32767
def drr(h):
    h=np.asarray(h,np.float64); p=int(np.argmax(np.abs(h))); d=(h[max(0,p-16):p+40]**2).sum(); r=(h[p+40:]**2).sum(); e=np.cumsum(h[::-1]**2)[::-1]; e=10*np.log10(e/e[0]+1e-12); i5=np.argmax(e<-5); i25=np.argmax(e<-25); return 10*np.log10(d/(r+1e-12)),(i25-i5)/16000*3
OK=[i for i in S_TE if .22<drr(RS[i])[1]<.78]; print(len(OK),'rooms of',len(S_TE)); CNT=[]
def room2(r,x,test): i=OK[int(r.integers(len(OK)))]; return conv(x,np.array(RS[i]))
scene.finish=mild_finish; scene.room=room2; scene.CALL[:]=[('pos',1.)]; scene.NOT[:]=[('crit',.45),('near',.12),('cwords',.10),('words',.05),('talk',.18),('name',.10)]
# (clear.json, if it is there: the clips in which a big recogniser wrote down "hey nova" by itself, so nobody mumbles.)
good=[tuple(k) for new,k,t in json.load(open(S+'clear.json')) if re.search(r'\b(HEY|HAY|A|HE) NOVA\b',t)] if os.path.exists(S+'clear.json') else None
class Home(Scenes):
    def back(s,n,talky=True): q=s.r.random(); return s.p.get(s.r,n,'none' if q<.45 else 'tele' if q<.75 else 'musi' if q<.92 else 'snsd')
    def mixin(s,x,snr): b=s.back(len(x)); return x+b*(loud(x)/rms(b))*10**(-s.r.uniform(12,35)/20)
m=Home(True,778,True); m.c.l['pos']=good or m.c.l['pos']; A=[];EV=[]
for i in range(60): x,ev=m.scene(); A.append(np.round(x).astype(np.int16)); EV+=[(i,)+e for e in ev]
np.save(S+'tst/tsco-0.npy',np.stack(A)); json.dump([[int(e[0]),e[1],int(e[2]),int(e[3]),int(e[4]),e[5]] for e in EV],open(S+'tst/tsco-0.json','w')); print(sum(e[4]!=0 for e in EV),'calls',sum(e[4]==0 for e in EV),'others')

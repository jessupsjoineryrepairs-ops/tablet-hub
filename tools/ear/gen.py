import sys, os, json, random, time, re
S=os.environ['EAR']+'/'
import numpy as np
from texts import *
T=S+'tts/'
ENG={'libri':(T+'vits-piper-en_US-libritts_r-medium',904),'vctk':(S+'tts/vits-piper-en_GB-vctk-medium',109),'arctic':(T+'vits-piper-en_US-arctic-medium',18),'l2':(T+'vits-piper-en_US-l2arctic-medium',24),'sem':(T+'vits-piper-en_GB-semaine-medium',4),'kokoro':(T+'kokoro-en-v0_19',11),'kitten':(T+'kitten-nano-en-v0_2-fp16',8)}
NEW='en_US-lessac en_US-amy en_US-ryan en_US-joe en_US-john en_US-norman en_US-kristin en_US-hfc_male en_US-hfc_female en_US-bryce en_US-kusal en_GB-alan en_GB-alba en_GB-cori en_GB-jenny_dioco en_GB-northern_english_male'.split()
for v in NEW: ENG['new_'+v]=(T+'vits-piper-%s-medium'%v,1)
HELD={'libri':set(range(0,904,9)),'arctic':{1,7,11,14},'l2':{2,8,13,16,19},'sem':{3},'kokoro':{2,6,9},'kitten':{1,6}}
ACC=dict(us='p294 p297 p299 p300 p301 p305 p306 p308 p310 p311 p318 p329 p330 p333 p334 p339 p341 p345 p360 p361 p362'.split(),nz=['p335'],au=['p326','p374'])
import glob
vm=json.load(open(glob.glob(ENG['vctk'][0]+'/*.json')[0]))['speaker_id_map']
HELD['vctk']={vm[p] for p in ['p294','p301','p311','p334','p345','p360','p326','p303','p248','p351','p225','p241','p262','p270','p281','p253','p285']}
for v in NEW: HELD['new_'+v]={0}
def load(eng,ns,nw):
    import sherpa_onnx as so
    d=ENG[eng][0]+'/'; f=[x for x in os.listdir(d) if x.endswith('.onnx')][0]
    if eng=='kokoro': m=so.OfflineTtsModelConfig(kokoro=so.OfflineTtsKokoroModelConfig(model=d+f,voices=d+'voices.bin',tokens=d+'tokens.txt',data_dir=d+'espeak-ng-data'),num_threads=1)
    elif eng=='kitten': m=so.OfflineTtsModelConfig(kitten=so.OfflineTtsKittenModelConfig(model=d+f,voices=d+'voices.bin',tokens=d+'tokens.txt',data_dir=d+'espeak-ng-data'),num_threads=1)
    else: m=so.OfflineTtsModelConfig(vits=so.OfflineTtsVitsModelConfig(model=d+f,tokens=d+'tokens.txt',data_dir=d+'espeak-ng-data',noise_scale=ns,noise_scale_w=nw),num_threads=1)
    return so.OfflineTts(so.OfflineTtsConfig(model=m))
def to16(x,r):
    n=int(len(x)*16000/r); k=np.fft.rfft(x); f=np.fft.rfftfreq(len(x),1/r); k[f>7800]=0; x=np.fft.irfft(k,len(x)); return np.interp(np.arange(n)*r/16000,np.arange(len(x)),x)
def job(a):
    n,eng,ns,nw,tasks=a; t=load(eng,ns,nw); out=[]; bl=[]; at=0
    for (kind,sid,text,speed) in tasks:
        try: g=t.generate(text,sid=sid,speed=speed)
        except Exception as e: print('ERR',eng,text,e,flush=True); continue
        x=np.array(g.samples,dtype=np.float32)
        if len(x)<2000: continue
        x=to16(x,g.sample_rate); p=np.abs(x).max()
        if p<1e-3: continue
        w=np.where(np.abs(x)>.02*p)[0]; x=x[max(0,w[0]-160):w[-1]+160]/p*.8; y=(x*32767).astype('<i2'); bl.append(y.tobytes()); out.append((kind,eng,sid,text,speed,at,len(y),1 if sid in HELD[eng] else 0)); at+=len(y)
    open(S+'gen/%s.pcm'%n,'wb').write(b''.join(bl)); json.dump(out,open(S+'gen/%s.json'%n,'w')); return n,len(out),at/16000
def plan(what,seed):
    r=random.Random(seed); T0=[]; L=lines()
    per=dict(pos={'libri':5,'vctk':20,'arctic':36,'l2':24,'sem':70,'kokoro':24,'kitten':16},near={'libri':4,'vctk':12,'arctic':20,'l2':12,'sem':30,'kokoro':0,'kitten':0},cmd={'libri':2,'vctk':6,'arctic':12,'l2':8,'sem':20,'kokoro':0,'kitten':0},talk={'libri':1,'vctk':4,'arctic':6,'l2':5,'sem':10,'kokoro':0,'kitten':0},name={'libri':2,'vctk':6,'arctic':10,'l2':8,'sem':16,'kokoro':0,'kitten':0},crit={'libri':2,'vctk':14,'arctic':14,'l2':10,'sem':24,'kokoro':0,'kitten':0})[what]
    for eng,(d,n) in ENG.items():
        for s in range(n):
            for k in range(per.get(eng) if eng in per else dict(pos=40,near=40,cmd=30,talk=40,name=20,crit=30)[what]):
                sp=r.uniform(.8,1.3) if what in('pos','near','crit') else r.uniform(.85,1.2)
                if what=='pos': tx=r.choice(ALONE)
                elif what=='cmd': tx=r.choice(['Hey Nova, ','Hey Nova, ','Hey Nova! ','Hey Nova ','Hey, Nova, '])+r.choice(CMD)
                elif what=='near': tx=r.choice(['Hey ','Hey ','Hey, ','Hey ','Okay ','Hi ','Hello '])+r.choice(r.choice([OTHER,WORDS]))+r.choice(['.','.','!','?'])
                elif what=='name': tx=r.choice(NAME)
                elif what=='crit': tx=crit(r)
                else: tx=r.choice(r.choice([TALK,CMD]+[L]*8))
                T0.append((eng,(what,s,tx,sp)))
    by={};
    for e,t in T0: by.setdefault(e,[]).append(t)
    jobs=[]
    for e,l in by.items():
        r.shuffle(l); c=120
        for i in range(0,len(l),c): jobs.append(('%s-%s-b%d'%(what,e,i//c),e,r.uniform(.4,1.0),r.uniform(.5,1.1),l[i:i+c]))
    r.shuffle(jobs); return jobs
if __name__=='__main__':
    from multiprocessing import Pool
    P=int(sys.argv[1]); t0=time.time(); J=[]
    for what,share in [('pos',1.),('near',1.),('cmd',1.),('talk',1.),('name',1.),('crit',1.)]:
        l=plan(what,sum(map(ord,what))); J+=[((i+.5)/len(l),j) for i,j in enumerate(l)]
    J=[j for _,j in sorted(J,key=lambda x:x[0]) if not os.path.exists(S+'gen/%s.json'%j[0])]
    # the new voices first (they are only for the test), then all kinds in turn
    print(len(J),'jobs',sum(len(j[4]) for j in J),flush=True); n=0; k=0
    with Pool(P) as p:
        for q,c,s_ in p.imap_unordered(job,J):
            n+=c; k+=1
            if k%8==0: print(k,n,int(time.time()-t0),flush=True)
    print('done',n,int(time.time()-t0),flush=True)

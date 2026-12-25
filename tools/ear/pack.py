# Two files for the page. net.bin: the speech network (its steps and numbers) and its word parts: always the same. nova.bin: our own layers, what they have learned, and the lines.
# python3 pack.py judges.npz[,more.npz] '{"1":{"sure":..,"maybe":..,"faint":..},..}' [folder]
import os, sys, json, struct; os.environ['PH']='p0,p4,p6'; import numpy as np; S=os.environ['EAR']+'/'; import extra as X
P=np.load(S+'zpca.npz'); mu,V=P['mu'],P['V']; info=json.load(open(S+'e.json')); own=[]; k=0; out=(sys.argv[3] if len(sys.argv)>3 else S)+'/'
for f in sys.argv[1].split(','):
    z=np.load(f); L=int(z['L']); n=int(z['n']); k+=n; sd=z['sd'].astype(np.float64); m=z['mu'].astype(np.float64)
    for i in range(n):
        g=lambda k:z['%d_%s'%(i,k)].astype(np.float64); w=g('w0')/sd[:,None]; w0=np.concatenate([V@w[:128],w[128:]]); b0=g('b0')-mu@V@w[:128]-m@w; own+=[w0.T.ravel(),b0,g('w1').T.ravel(),g('b1'),g('w2').T.ravel(),g('b2'),g('w3').ravel(),g('b3')]; C0,H1,H2=w0.shape[1],g('w1').shape[1],g('w2').shape[1]
assert k<=8; own=np.concatenate(own); words=np.concatenate([X.DC.ravel(),X.W.T.ravel(),X.B]); assert X.CT==[(0,0),(0,49),(49,17),(17,130),(130,97),(0,130)]; w=np.fromfile(S+'e.f32','<f4'); t=np.fromfile(S+'e.tape','<i4')[:-1]; al=lambda v:(v+7)//8*8
q=al(info['end']); o=al(q+len(words)); a=al(o+len(own)); need=a+info['state'][1]-info['state'][0]
def put(name,h,tape,*nums):
    h=json.dumps(h).encode(); h+=b' '*((-len(h))%4); x=np.concatenate(nums).astype('<f2'); assert np.isfinite(x).all(); x=np.concatenate([x,np.zeros(len(x)%2,'<f2')]); open(out+name,'wb').write(struct.pack('<I',len(h))+h+tape+x.tobytes()); print(name,4+len(h)+len(tape)+2*len(x),'bytes')
put('net.bin',dict(tape=len(t),parts=[[0,len(w)],[q,len(words)]],state=info['state'],x=info['x'],out=info['out'],core=info['core'],words=q,end=o),t.tobytes(),w,words)
put('nova.bin',dict(parts=[[o,len(own)]],own=o,after=a,need=need,judges=k,look=L,c0=C0,h1=H1,h2=H2,lines=json.loads(sys.argv[2])),b'',own); print('memory',round(need*4/1e6,1),'MB; own layers',len(own))

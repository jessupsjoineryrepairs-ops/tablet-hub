# How many calls each line catches on the fair test, and what fools her: did she react between 0.45 s before and 1.2 s after the end of her name?
# node hear.js ../../public/ear $EAR/out.json tsco-0 && python3 fair.py tsco-0 out.json [lines…]
import json,os,sys,re,collections,numpy as np
S=os.environ['EAR']+'/'; T=sys.argv[1]; EV=json.load(open(S+'tst/%s.json'%T)); HN=re.compile(r'(hey|hi|okay),? no\b|hang ?over|hey,? no(ah|el)|hey,? now|hey,? not')
def table(rows,hit,name): # hit(row,t0,t1) -> first moment, or None
    c=[];late=[];d=collections.defaultdict(list)
    for r,k,a,b,e,w in EV:
        if r not in rows: continue
        if e:
            h=hit(r,e/16000-.45,e/16000+1.2); c.append(h is not None)
            if h is not None: late.append(h-e/16000)
        else:
            h=hit(r,a/16000+.1,b/16000+.8,[q[4]/16000 for q in EV if q[0]==r and q[4]]); g='talk' if k in('talk','name') else 'alike'; d[g].append(h is not None); d['hn'].append(h is not None) if HN.match(w.lower()) else 0
    f=lambda v:'%4.1f%% of %3d'%(100*np.mean(v),len(v)); print('%-24s calls %s, %.2f s after her name (9 in 10 within %.2f) | look-alikes %s, "hey no…" %s, talk %s'%(name,f(c),np.median(late),np.quantile(late,.9),f(d['alike']),f(d['hn']),f(d['talk'])))
ear=[json.load(open(S+f))[T] for f in sys.argv[2].split(',')]
def new(line):
    L=ear[0]
    def hit(r,t0,t1,calls=()):
        for v in L[r]:
            if t0<=v[0]<=t1 and v[1]>line and not any(-.5<=v[0]-c<=1.4 for c in calls): return v[0]
    return hit
for x in sys.argv[3:] or (-1,-.5,0,.5,1,1.5,2,3): table(set(range(len(ear[0]))),new(float(x)),'new, line %s'%x)

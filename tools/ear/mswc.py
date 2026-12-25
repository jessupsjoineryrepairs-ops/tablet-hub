import tarfile, sys, json, random, collections, time
S=os.environ['EAR']+'/'
w=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'words.json'))); near=set(w['near']); rest=set(w['rest'][:3500])
cap=lambda x: 100000 if x in('hey','nova','hello','okay','noah','nana','nora','lava','hay') else 500 if x in near else 12 if x in rest else 0
n=collections.Counter(); idx=[]; out=open(S+'dl/mswc.pack','wb'); at=0; t0=time.time(); k=0
with tarfile.open(fileobj=sys.stdin.buffer,mode='r|gz',bufsize=1<<20) as t:
    for m in t:
        k+=1
        if k<4: print(m.name,flush=True)
        if k%500000==0: print(k,len(idx),at/1e6,int(time.time()-t0),flush=True)
        if not m.isfile(): continue
        p=m.name.split('/'); word=p[-2]
        if n[word]>=cap(word): continue
        n[word]+=1; b=t.extractfile(m).read(); out.write(b); idx.append((word,p[-1],at,len(b))); at+=len(b)
out.close(); json.dump(idx,open(S+'dl/mswc.idx.json','w')); print('done',k,len(idx),at/1e6,int(time.time()-t0),n['nova'],n['hey'])

# Re-pair outline points so the same index is the same body part in every pose.
# Dynamic time warping on position + tangent + curvature, chained through the most similar neighbour.
import json,numpy as np,sys
S=json.load(open(sys.argv[1])); N=240
def dense(p,m=720):
    p=np.asarray(p,float).reshape(-1,2); q=np.vstack([p,p[:1]]); u=np.r_[0,np.cumsum(np.hypot(*np.diff(q,axis=0).T))]; g=np.linspace(0,u[-1],m,endpoint=False)
    return np.c_[np.interp(g,u,q[:,0]),np.interp(g,u,q[:,1])]
def feat(p,w=7):
    a,b=np.roll(p,w,0),np.roll(p,-w,0); t=b-a; ang=np.arctan2(t[:,1],t[:,0]); f,k=p-a,b-p
    c=np.arctan2(f[:,0]*k[:,1]-f[:,1]*k[:,0],(f*k).sum(1)); return np.c_[np.cos(ang),np.sin(ang)],c
def match(ref,p,wp=1.0,wt=14,wc=16):
    """ref: N points; p: dense outline starting at the same landmark. Returns ref-indexed points on p."""
    R=dense(ref,N) if len(ref)!=N else ref; Rd=ref
    # features of ref measured on its own dense curve, at the ref's points
    D=dense(ref); idx=np.array([np.argmin(((D-r)**2).sum(1)) for r in ref]); tr,cr=feat(D); tr,cr=tr[idx],cr[idx]
    tp,cp=feat(p); M=len(p)
    r0=ref-ref.mean(0); p0=p-p.mean(0)
    C=wp*np.hypot(r0[:,None,0]-p0[None,:,0],r0[:,None,1]-p0[None,:,1])+wt*np.hypot(tr[:,None,0]-tp[None,:,0],tr[:,None,1]-tp[None,:,1])+wc*abs(cr[:,None]-cp[None,:])
    # monotone path: each ref point advances 1..12 dense samples (uniform is 3)
    steps=np.arange(1,13); pen=np.array([1.2*abs(np.log(s/3)) *2 for s in steps]); INF=1e12
    best=None
    for start in range(-30,31,3):
        q=np.roll(C,-start,1); cost=np.full(M+1,INF); cost[0]=q[0,0]; back=[]
        for i in range(1,N):
            cand=np.full((len(steps),M+1),INF)
            for k,s in enumerate(steps): cand[k,s:]=cost[:-s]+pen[k]
            b=cand.argmin(0); cost=cand[b,np.arange(M+1)]+np.r_[q[i],INF]; back.append(b)
        # close the ring: last sample must leave 1..12 before the start
        tail=cost[M-12:M]; j=int(tail.argmin())+M-12; tot=tail.min()
        if best is None or tot<best[0]:
            path=[j]
            for b in back[::-1]: j-=steps[b[j]]; path.append(j)
            best=(tot,(np.array(path[::-1])+start)%M)
    ix=best[1].astype(float)
    # light smoothing along the path so spacing stays even
    un=np.unwrap(ix/M*2*np.pi)/(2*np.pi)*M
    for _ in range(3):
        e=np.r_[un[-1]-M,un,un[0]+M]; un=(e[:-2]+2*e[1:-1]+e[2:])/4
    g=np.r_[p,p[:1]]; k=un%M; i=k.astype(int); f=(k-i)[:,None]; return g[i]*(1-f)+g[i+1]*f, best[0]/N
P=lambda o:np.array(o['p'],float).reshape(-1,2); out={}
idle=P(S['idle']); out['idle']=idle
def put(o,p): o['p']=[round(float(v),2) for v in p.ravel()]
prev=idle
for i,o in enumerate(S['paw']): prev,c=match(prev,dense(P(o))); put(o,prev)
run=[P(o) for o in S['run']]; R=[None]*17
# run 6 is the closest to standing (all four legs down); walk outwards from it both ways
R[6],c=match(idle,dense(run[6])); print('idle>run6',round(c,1))
for i in range(7,17): R[i],c=match(R[i-1],dense(run[i])); print(i,round(c,1),end=' ')
for i in range(5,-1,-1): R[i],c=match(R[i+1],dense(run[i])); print(i,round(c,1),end=' ')
for o,p in zip(S['run'],R): put(o,p)
h,c=match(idle,dense(P(S['held']))); put(S['held'],h); print('held',round(c,1))
# Sitting folds the legs away, so shape matching has nothing to hold on to: pair it by named landmarks.
A=[(0,0),(14,40),(27,45),(37,50),(46,55),(57,60),(67,67),(76,76),(84,86),(97,94),(107,98),(124,123),(134,128),(145,132),(170,168),(181,186),(193,201),(204,210),(213,217),(226,228),(240,240)]
q=P(S['sit']); q=np.r_[q,q[:1]]; k=np.interp(np.arange(240),[a for a,_ in A],[b for _,b in A]); i=k.astype(int); f=(k-i)[:,None]; t=q[i]*(1-f)+q[i+1]*f
put(S['sit'],t)
print('run16>run0 max',np.hypot(*(R[16]-R[0]).T).max().round(1))

# Second pass: lay the standing skull (ears, brow, nose) on every pose first, then share out the remaining points.
SRC=json.load(open(sys.argv[1])); SK=np.r_[180:240,0:2]; M=1440
SCALE={'run':16.55/15.05,'sit':13.53/15.05,'held':15.95/15.05,'paw':1}
def rigid(a,b):
    ma,mb=a.mean(0),b.mean(0); u,v=a-ma,b-mb; t=np.arctan2((u[:,0]*v[:,1]-u[:,1]*v[:,0]).sum(),(u*v).sum()); R_=np.array([[np.cos(t),np.sin(t)],[-np.sin(t),np.cos(t)]]); return lambda q:(q-ma)@R_+mb
def lay(kind,o,src):
    D=dense(P(src),M); cur=P(o); k=SCALE[kind]; F=lambda q:np.array(q['f']).reshape(-1,2)
    near=lambda q:np.argmin(((D[None]-q[:,None])**2).sum(2),1)
    fit=rigid(F(S['idle'])*k,F(src)); sk=idle[SK]*k
    for _ in range(60): fit=rigid(sk,D[near(fit(sk))])
    j=near(fit(sk)); err=np.hypot(*(D[j]-fit(sk)).T)
    t=near(cur).astype(float); t=np.unwrap(t/M*2*np.pi)/(2*np.pi)*M
    t=np.maximum.accumulate(t)
    js=np.unwrap(j/M*2*np.pi)/(2*np.pi)*M; js+=M*round((t[180]-js[0])/M)
    full=np.r_[t,t+M]; n=full.copy(); new=np.maximum.accumulate(js); n[180:242]=new
    if kind=='paw':
        foot=np.where((D[:,0]>-24)&(D[:,0]<-4)&(D[:,1]>-6))[0]; f=float(foot[np.argmax(D[foot,1])]); f+=M*round((full[240+67]-f)/M)
        n[241:240+68]=np.linspace(n[241],f,67); d=f-full[240+67]
        for q in range(68,93): n[240+q]=full[240+q]+d*(1-(q-67)/25)
    else:
        d=n[241]-full[241]
        for q in range(2,30): n[240+q]=full[240+q]+d*(1-(q-1)/29)
    d=n[180]-full[180]
    for q in range(150,180): n[q]=full[q]+d*(q-150)/30
    n[:150]=n[240:390]-M; n[:150]=n[:150]
    r=np.maximum.accumulate(n[:240])
    for _ in range(4):
        e=np.r_[r[-1]-M,r,r[0]+M]; r=(e[:-2]+2*e[1:-1]+e[2:])/4
    k0=r%M; a=k0.astype(int)%M; w=(k0-np.floor(k0))[:,None]; q=D[a]*(1-w)+D[(a+1)%M]*w
    put(o,q); return err.max()
for kind in('sit','held'): print(kind,'skull off by',lay(kind,S[kind],SRC[kind]).round(1))
for kind in('run','paw'): print(kind,[float(lay(kind,o,q).round(1)) for o,q in zip(S[kind],SRC[kind])])
json.dump(S,open(sys.argv[2],'w'),separators=(',',':'))

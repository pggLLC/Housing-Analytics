"""Scores quick-mix-vs-built.js output: error = homes of every 100 that would change size to match built family
tax credit homes (A = per-size count, retired 1 Jan 2027; Bone = each household once, one split; C = renter homes;
D = half Bone, half C). Prints group means and paired bootstrap ranges."""
import json,statistics as st,sys
with open(sys.argv[1] if len(sys.argv) > 1 else '/tmp/quick-mix-bt.json') as fh:
    d = json.load(fh)
S=['1br','2br','3br']
def err(a,b): return None if not a or not b else 50*sum(abs(a[k]-b[k]) for k in S)
M=['A','Bone','B','C','D']
def table(rows,key,label):
    res={}
    for m in M:
        e=[(err(r[m],r['built'][key]['share']),r['built'][key]['units']) for r in rows if key in r['built'] and r[m]]
        e=[x for x in e if x[0] is not None]
        if not e: continue
        res[m]=(len(e),round(st.mean(x[0] for x in e),1),round(st.median(x[0] for x in e),1),round(sum(a*u for a,u in e)/sum(u for a,u in e),1))
    print(label,key,res)
    return res
groups={'all':d,'front':[r for r in d if r['front']],'rest':[r for r in d if not r['front']],
 'rest_small':[r for r in d if not r['front'] and r['band']=='small'],'rest_midlarge':[r for r in d if not r['front'] and r['band']!='small']}
for gname,rows in groups.items():
    for key in ['family_all','family_recent','family_older','senior_all']:
        table(rows,key,gname)
# mean built shares vs method shares (family_all), unit-weighted
def avg(rows,f):
    tot={k:0 for k in S};w=0
    for r in rows:
        v=f(r)
        if v: 
            for k in S: tot[k]+=v[k]
            w+=1
    return {k:round(100*tot[k]/w) for k in S},w
fam=[r for r in d if 'family_all' in r['built'] and r['A'] and r['Bone']]
print('avg shares family places: built',avg(fam,lambda r:r['built']['family_all']['share']),'A',avg(fam,lambda r:r['A']),'Bone',avg(fam,lambda r:r['Bone']),'C',avg(fam,lambda r:r['C']),'D',avg(fam,lambda r:r['D']))
sen=[r for r in d if 'senior_all' in r['built'] and r['A']]
print('avg shares senior places: built',avg(sen,lambda r:r['built']['senior_all']['share']),'A',avg(sen,lambda r:r['A']),'Bone',avg(sen,lambda r:r['Bone']))
# wins
w=[(r['name'],err(r['A'],r['built']['family_all']['share']),err(r['Bone'],r['built']['family_all']['share']),r['built']['family_all']['units'],r['front'],r['band']) for r in fam]
print('Bone better',sum(1 for x in w if x[2]<x[1]-0.5),'worse',sum(1 for x in w if x[2]>x[1]+0.5),'same',sum(1 for x in w if abs(x[2]-x[1])<=0.5))
print('worse by >5pp:',[ (x[0],round(x[1]),round(x[2]),x[3]) for x in w if x[2]>x[1]+5])
print('better by >5pp:',[ (x[0],round(x[1]),round(x[2]),x[3]) for x in w if x[2]<x[1]-5])
import random
random.seed(1)
def paired(m1,m2,key='family_all',rows=d):
    x=[err(r[m1],r['built'][key]['share'])-err(r[m2],r['built'][key]['share']) for r in rows if key in r['built'] and r[m1] and r[m2]]
    bs=sorted(st.mean(random.choice(x) for _ in x) for _ in range(4000))
    return len(x),round(st.mean(x),1),(round(bs[100],1),round(bs[3900],1)),sum(1 for v in x if v>0)
for k in ['family_all','family_recent']:
    print(k,'A-Bone',paired('A','Bone',k),'Bone-D',paired('Bone','D',k),'A-D',paired('A','D',k),'Bone-C',paired('Bone','C',k))
ov=[sum(r['qualified_persize'].values())/sum(r['qualified_once'].values()) for r in d if sum(r['qualified_once'].values())>0]
print('persize/once ratio median',round(st.median(ov),2),'range',round(min(ov),2),round(max(ov),2))
print('thin cells median of 12:',st.median(r['thinCells'] for r in d))
print('areas',sum(1 for r in d if r['area']=='town'),'town',sum(1 for r in d if r['area']=='county'),'county')
print('family props',sum(r['built']['family_all']['props'] for r in d if 'family_all' in r['built']),'units',sum(r['built']['family_all']['units'] for r in d if 'family_all' in r['built']),'senior props',sum(r['built']['senior_all']['props'] for r in d if 'senior_all' in r['built']))
for gname,rows in groups.items():
    print(gname,'A-Bone',paired('A','Bone','family_all',rows),'Bone-D',paired('Bone','D','family_all',rows))

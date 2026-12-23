"""Verify the release files against the two browser runs."""
from pathlib import Path
import re, json, hashlib, struct
project=Path(__file__).resolve().parents[1]
folder=project/'screenshots'/'amg'
report=json.loads((folder/'report.json').read_text())
motion=json.loads((folder/'motion.json').read_text())
name='mercedes-amg-gt3-webgpu'
files=['index.html',name+'.html']
digests={hashlib.sha256((project/path).read_bytes()).hexdigest() for path in files}
assert len(digests)==1
assert report['title']=='Mercedes-AMG GT3 · WebGPU 实时光影展厅'
assert not re.search(r'bmw|4.series|430i|M440i|G22|双肾|Ddiaz|宝马|布鲁克林',' '.join(report['ui']),re.I)
assert not any([report['errors'],report['warnings'],report['network'],motion['errors'],motion['warnings']])
assert report['adapter'][3:]==[False,1920,1080]
assert report['paints']==['livery','selenite','green','yellow','black','blue','red']
assert report['scenes']==['studio','sunset','neon','studio']
assert [state[0] for key,state in report['keys'][:6]]==['hero','front','side','rear','wheel','tour']
assert [state[1] for key,state in report['keys'] if key=='l']==[False,True]
assert float(report['sweep'])>0
rec,size,sig=report['recording']
assert rec.startswith(name+'-') and rec.endswith('.webm') and size>10000 and sig=='1a45dfa3'
for key,s in report['views'].items():
    assert s['webgpu'] and len(s['contacts'])==4 and max(map(abs,s['contacts']))<1e-5
    assert struct.unpack('>II',(folder/(key+'.png')).read_bytes()[16:24])==(1920,1080)
    if 'measuredFPS' in s:print(key,s['measuredFPS'])
for key,s in motion['runs'].items():print('tour',key,s['fps'])
print('Verified',name,digests.pop())

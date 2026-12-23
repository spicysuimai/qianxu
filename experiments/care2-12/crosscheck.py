"""独立分数模型与两组主试验逐项比对。"""
from pathlib import Path
import json
import numpy as np
import independent
from simulate import inputs, HERE

def check():
    independent.run()
    records=[json.loads(s) for s in (HERE/'audit.jsonl').read_text('utf8').splitlines()]
    assert len(records)==600
    checks=0
    for name in ('fixed-12','flow-12'):
        with np.load(HERE/(name+'.npz')) as a:
            ids=a['people']
            ords=a['order']
            state=a['state']
            vals=a['info']
        for rec in records:
            if rec['cohort']!=name: continue
            pair=rec['pair']
            t=rec['t']-1
            assert rec['key']==inputs(name,pair,t+1)[0]
            assert ids[pair,t].tolist()==rec['people']
            for i,rule in enumerate(('equal','care2')):
                ix=pair,t,i
                k=rec[rule]
                D,U,*w=vals[ix].tolist()
                assert [D,U]==[k['D'],k['U']]
                assert [w[x] for x in state[ix]]==k['widths']
                if i==1: assert [('N','R','L1','L2','L3','L4','L4','L4')[x] for x in state[ix]]==k['tier']
                assert ords[ix].tolist()==k['order']
                assert ids[pair,t,ords[ix]-1].tolist()==k['people_order']
                checks+=1
    assert checks==1200
    print('Matched',checks,'full rankings, widths, IDs, denominators, offsets and derived keys')
if __name__=='__main__': check()
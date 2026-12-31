"""Paired uncertainty on retrieval and summary metrics. Cluster QMSum by meeting."""
from pathlib import Path
import json
import sys
from collections import Counter
import numpy as np


def paired(data, fields):
    base, new = data
    assert [(r['i'], r.get('j')) for r in base] == [(r['i'], r.get('j')) for r in new]
    groups, index = np.unique([r['i'] for r in base], return_inverse=True)
    rng = np.random.default_rng(61173)
    weights = rng.multinomial(len(groups), np.ones(len(groups))/len(groups), size=5000)
    sizes = np.bincount(index)
    total = weights @ sizes
    scores = {}
    for metric in fields:
        a, b = (np.array([r[metric] for r in rows], dtype=float) for rows in data)
        assert np.all(np.isfinite([a,b]))
        d = b-a
        samples = weights @ np.bincount(index, weights=d) / total
        scores[metric] = dict(before=a.mean(), after=b.mean(), delta=d.mean(),
            interval=np.percentile(samples,[2.5,97.5]).tolist(),
            improved=int((d>1e-10).sum()), worse=int((d< -1e-10).sum()))
    return dict(scored=len(base), clusters=len(groups), metrics=scores)


def main(root):
    def load(name):
        return json.loads((root/(name+'.json')).read_bytes())
    m = [load('memory-'+p) for p in ('before','after')]
    assert len(m[0]) == len(m[1]) == 500
    out = dict(excluded=Counter(t['excluded'] for t in m[0] if 'excluded' in t))
    memory = [[r for r in rows if 'excluded' not in r] for rows in m]
    out['retrieval'] = paired(memory,['any1','all5','all10','ndcg5'])
    assert out['retrieval']['scored']==419
    out['byKind'] = {kind:paired([[r for r in rows if r['kind']==kind] for rows in memory],['all5'])
                     for kind in sorted(set(r['kind'] for r in memory[0]))}
    for split in ('val','test'):
        rows = [load('rouge-'+split+'-'+p) for p in ('baseline','trained')]
        assert len(rows[0])==dict(val=272,test=281)[split]
        for kind in ('all','general','specific'):
            out[split+'-'+kind] = paired([[r for r in rr if kind=='all' or r['kind']==kind] for rr in rows],
                                         ['rouge1','rouge2','rougeL'])
        out[split+'-blank'] = sum(t['blank'] for t in rows[1])
    with (root/'paired.json').open('x') as f:
        json.dump(out,f,indent=2)
    for key, metric in [('retrieval','all5'),('test-all','rouge1'),('test-all','rouge2'),('test-all','rougeL')]:
        print(key, metric, out[key]['metrics'][metric])


if __name__=='__main__':
    main(Path(sys.argv[1]))

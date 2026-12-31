"""LongMemEval-S, session-level retrieval. Score after predictions are finalized."""
import json, sys, hashlib, importlib.util
from pathlib import Path
import numpy as np

def evaluate(root, name):
    module=root/'eval_utils.py'
    assert hashlib.sha256(module.read_bytes()).hexdigest()=='c98b8d1096877a15aa755c9de44fe33c195298466a2eb6f3c0f9f6bde8c72349'
    if not hasattr(np,'asfarray'):  # NumPy 2 removed this legacy conversion.
        np.asfarray=lambda x: np.asarray(x,dtype=float)
    spec=importlib.util.spec_from_file_location('longmemeval_metrics',module)
    scorer=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(scorer)
    source=root/'memory.json'
    assert hashlib.sha256(source.read_bytes()).hexdigest()=='d6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442'
    data=json.loads(source.read_bytes())
    ranks=list(map(json.loads,(root/f'rank-{name}.jsonl').read_text().splitlines()))
    assert len(data)==len(ranks)==500
    out=[]
    for i,(s,pred) in enumerate(zip(data,ranks)):
        ids=s['haystack_session_ids']
        assert len(ids)==len(s['haystack_sessions'])
        assert i==pred['i'] and sorted(pred['indices'])==list(range(len(ids)))
        if '_abs' in s['question_id']:
            out.append(dict(i=i,excluded='abstention'))
            continue
        # Mirror process_item_flat_index and run_retrieval.py from the pinned revision.
        docs=[]
        for uid,turns in zip(ids,s['haystack_sessions']):
            target=any(m.get('has_answer') for m in turns if m['role']=='user')
            docs.append(uid if target else uid.replace('answer','noans'))
        gold=list(set(uid for uid in docs if 'answer' in uid))
        if not gold:
            out.append(dict(i=i,excluded='no target'))
            continue
        scores=dict(i=i,kind=s['question_type'])
        for k in (1,5,10):
            metrics=scorer.evaluate_retrieval(pred['indices'],gold,docs,k)
            for m,v in zip(('any','all','ndcg'),metrics):
                scores[m+str(k)]=float(v)
        out.append(scores)
    with (root/f'memory-{name}.json').open('x') as f:
        json.dump(out,f)
    scored=[r for r in out if 'excluded' not in r]
    print('Scored',len(scored),'of',len(data))
    print({k:round(float(np.mean([r[k] for r in scored])),4) for k in scored[0] if k not in ('i','kind')})

if __name__=='__main__':
    evaluate(Path(sys.argv[1]),sys.argv[2])

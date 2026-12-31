"""Score the full QMSum ALL split, keeping gold text out of prediction."""
import json, sys, hashlib, statistics
from pathlib import Path
from rouge_score.rouge_scorer import RougeScorer

def evaluate(root,split,variants):
    corpus=(root/(split+'.jsonl')).read_bytes()
    assert hashlib.sha256(corpus).hexdigest()==dict(val='fc7444e241bdbe6997c01720d07f1a58b7357284acb73f909766e5a4700db49f',
        test='6bcd428211260ad2efae3af76cbaf6a7f5ae4bb5e1e59c45a4b8e89539cb9208')[split]
    meetings=list(map(json.loads,corpus.splitlines()))
    refs=[]
    for i,m in enumerate(meetings):
        for j,t in enumerate(m['general_query_list']+m['specific_query_list']):
            refs.append((i,j,'general' if j<len(m['general_query_list']) else 'specific',t['answer']))
    assert len(refs)==dict(val=272,test=281)[split]
    scorer=RougeScorer(['rouge1','rouge2','rougeL'],use_stemmer=True)
    for variant in variants:
        preds=list(map(json.loads,(root/f'{split}-{variant}.jsonl').read_text().splitlines()))
        assert len(preds)==len(refs)
        rows=[]
        for (i,j,kind,target),t in zip(refs,preds):
            assert (i,j)==(t['i'],t['j'])
            scores=scorer.score(target,t['text'])
            rows.append(dict(i=i,j=j,kind=kind,blank=not bool(t['text'].strip()),
                **{k:v.fmeasure*100 for k,v in scores.items()}))
        print(split,variant,len(rows),sum(r['blank'] for r in rows),
              [round(statistics.mean(r[k] for r in rows),3) for k in scores])
        with (root/f'rouge-{split}-{variant}.json').open('x') as f:
            json.dump(rows,f)
if __name__=='__main__':
    evaluate(Path(sys.argv[1]),sys.argv[2],sys.argv[3:])

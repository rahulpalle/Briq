"""Local arithmetic transfer trial. Only error counts choose the practice mix."""
import argparse
from collections import Counter
from pathlib import Path
import random
import json

prompt = ('Read the entire problem. Use the final corrected amounts, distinguish the '
          'original plan from the authorization and check boundary conditions. '
          'Reply with the numeric answer only. No units or explanation.')


def sample(topic, r, evaluation=False):
    a,b,c,d = r.randrange(24,90),r.randrange(3,14),r.randrange(2,8),r.randrange(9,19)
    if topic=='revision':
        if evaluation:
            return f'A pool initially had {a} slots. An audit replaced the official count with {a+d}. {b} have been assigned. How many are free?',a+d-b
        return f'A planner proposed {a} hours. The signed schedule authorizes {a+c} hours instead. After using {b} hours, what remains?',a+c-b
    if topic=='bounds':
        if evaluation:
            return f'From {b} up to and including {a}, how many different integer labels are possible?',a-b+1
        return f'An iterator starts at {b} and stops just before {a}. What is the sum of the first and final values it visits?',a+b-1
    if topic=='affine':
        if evaluation:
            return f'The fee is linear. Two pieces cost {2*b+c} dollars and four cost {4*b+c}. What do {d} pieces cost?',d*b+c
        return f'The first reading is {a}, the third is {a+2*c}. The increment is constant. Reading number {d}?',a+c*(d-1)
    if topic=='correction':
        if evaluation:
            return f'We have {b} teams with {a} employees each. Correction, {c} employees leave each team. How many remain?',(a-c)*b
        return f'A shipment was meant to have {c} boxes of {a}. We dispatched {b} boxes instead. What is the item count?',a*b
    if topic=='deduction':
        if evaluation:
            return f'Start with {a} parcels. Set aside {b} and then set aside another {c}. Count parcels still waiting.',a-b-c
        return f'Expenses are {a} for rent and {b} for fuel. A single reimbursement of {c} applies. Net expense?',a+b-c
    raise ValueError(topic)


def tasks(seed, counts, evaluation):
    rng=random.Random(seed)
    result=[]
    seen=set()
    for topic,n in counts.items():
        while n:
            q,t=sample(topic,rng,evaluation)
            if q in seen:
                continue
            seen.add(q)
            result.append((topic,q,str(t)))
            n-=1
    rng.shuffle(result)
    return result


def practice(log, root):
    rows=[json.loads(line) for line in log.read_text().splitlines()]
    assert len(rows)==57 and len(set((t['mode'],t['i']) for t in rows))==57
    failures=Counter(t['i'] for t in rows if t['pass'] is False)
    groups={'bounds':5,'revision':9,'affine':1,'correction':15,'deduction':6}
    counts={g:8+2*failures[i] for g,i in groups.items()}
    root.mkdir(mode=0o700,exist_ok=False)
    seen=set()
    for split,mix,seed in [('train',counts,947),('valid',{k:2 for k in counts},8712)]:
        with (root/(split+'.jsonl')).open('x') as f:
            for _,q,t in tasks(seed,mix,False):
                assert q not in seen
                seen.add(q)
                print(json.dumps(dict(messages=[dict(role='system',content=prompt),
                    dict(role='user',content=q),dict(role='assistant',content=t)])),file=f)
    print('training samples',sum(counts.values()))


def evaluate(model, target, adapter, numeric, fresh):
    from mlx_lm import load
    from mlx_lm.generate import batch_generate
    rows=tasks(476183,{k:10 for k in ('bounds','revision','affine','correction','deduction')},True)
    if fresh:
        seen=set(q for _,q,_ in rows)
        rows=[]
        for row in tasks(881743,{k:24 for k in ('bounds','revision','affine','correction','deduction')},True):
            topic,q,_=row
            if q not in seen and sum(t==topic for t,_,_ in rows)<10:
                rows.append(row)
        assert len(rows)==50
    weights,tok=load(model,adapter_path=adapter)
    options={}
    if numeric:
        # A separate constrained-output experiment. Same vocabulary for both arms.
        import mlx.core as mx
        tokens=[tok.encode(str(n),add_special_tokens=False) for n in range(10)]
        assert all(len(seq)==1 for seq in tokens)
        valid=mx.array([seq[0] for seq in tokens]+list(tok.eos_token_ids))
        mask=mx.full((weights.args.vocab_size,),-float('inf'))
        mask[valid]=0
        options['logits_processors']=[lambda context, logits: logits+mask]
    inputs=[tok.apply_chat_template([dict(role='system',content=prompt),dict(role='user',content=q)],
                                  tokenize=True,add_generation_prompt=True) for _,q,_ in rows]
    with target.open('x') as f:
        for start in range(0,len(rows),5):
            result=batch_generate(weights,tok,inputs[start:start+5],max_tokens=16,**options)
            for i,v in enumerate(result.texts,start):
                topic,_,t=rows[i]
                print(json.dumps(dict(index=i,topic=topic,pass_check=v.strip()==t)),file=f,flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('output',type=Path)
    parser.add_argument('--practice',type=Path)
    parser.add_argument('--model')
    parser.add_argument('--adapter')
    parser.add_argument('--numeric',action='store_true')
    parser.add_argument('--fresh',action='store_true')
    args=parser.parse_args()
    if args.practice:
        practice(args.practice,args.output)
    else:
        evaluate(args.model,args.output,args.adapter,args.numeric,args.fresh)

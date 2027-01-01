"""Blind paired diagnostics. Do not use a key hit as an official AA score."""
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import csv, json, sys, re
from facts import normalize

local = ['chat','call','meeting']
peers = ['openai/gpt-6.3-astra','anthropic/claude-opus-5.6','google/gemini-4-neon','spacexai/grok-4.7']
modes = local + peers
fields = ['hit','unmatched','abstention','incomplete']

def outcome(r, key):
    text = normalize(r.get('reply') or '')
    if r.get('error') or not text:
        return 'incomplete'
    if text == normalize(key):
        return 'hit'
    if re.match(r"^(?:i (?:do not|don['’]t|cannot|can['’]t|am not|am unsure)|unknown\b|not sure\b|i need more\b|insufficient (?:context|information))", text):
        return 'abstention'
    return 'unmatched'

def breakdown(ids, results, rows, labels):
    groups = {'All': ids}
    for domain in sorted({row['domain'] for row in rows.values()}):
        groups[domain]=[i for i in ids if rows[i]['domain']==domain]
    result={}
    for group, keys in groups.items():
        scores={}
        for mode in labels:
            counts=Counter(results[i][mode] for i in keys)
            scores[mode]=dict(n=len(keys),**{k:counts[k] for k in fields})
        result[group]=scores
    return result

def score(src, root, final=False, snapshot=None):
    def lines(name):
        file=root/(name+'.jsonl')
        return [json.loads(s) for s in file.read_text().splitlines()] if file.exists() else []
    def digest(s):
        return sha256(s.encode()).hexdigest()
    assert sha256((src/'omni.csv').read_bytes()).hexdigest()=='1e04603dafa3bd0d16d8151f07a5eb74c43d90c3a85d2fca120da2359174d02f'
    with (src/'omni.csv').open(newline='') as file:
        data=list(csv.DictReader(file))
    ledger=defaultdict(dict)
    rows={}
    phases=['first','holdout']
    speech={}
    starts=set()
    caps={}
    status=Counter()
    costs={'reported':0.,'unconfirmed_reserve':0.}
    for phase in phases:
        obj=json.loads((root/(phase+'.json')).read_text())
        assert obj['phase']==phase
        clips=lines(phase+'-clips')
        for j,t in enumerate(obj['rows']):
            ident=t['id']
            assert ident not in rows and digest(t['input'])==ident
            assert t['input']==t['prefix']+t['question']
            original=data[t['i']]
            assert all(t[k]==original[k] for k in ('domain','question','subtopic'))
            rows[ident]=dict(phase=phase,**t)
            if j<len(clips):
                clip=clips[j]
                assert clip['prompt']==original['question'] and clip['i']==j
                text=clip['transcript'].strip()
                speech[ident]=digest(t['prefix']+text if text else '')
        for r in lines(phase+'-answers')+lines(phase+'-audio-answers'):
            k,m=r['source'],r['mode']
            assert rows[k]['phase']==phase and r['i']==rows[k]['i']
            assert m in local+['spoken'] and m not in ledger[k]
            assert r['input']==(speech[k] if m=='spoken' else k)
            assert r['profile']=='qwen35-9b-q6'
            ledger[k][m]=outcome(r,data[r['i']]['answer'])
    for r in lines('direct'):
        if 'start' in r:
            k=r['start']
            assert k not in starts and r['phase']==rows[k]['phase']
            starts.add(k)
        else:
            k,m=r['source'],r['model']
            assert k in starts and m in peers and m==r['mode'] and m not in ledger[k]
            assert r['phase']==rows[k]['phase'] and r['i']==rows[k]['i']
            ledger[k][m]=outcome(r,data[r['i']]['answer'])
            cap=r.get('max_tokens',384)
            assert cap in [384,1024] and cap==caps.setdefault(k,cap)
            status[m,cap,r.get('finish') or 'request failure']+=1
            costs['unconfirmed_reserve' if r.get('estimated') else 'reported']+=r['cost']
    for variant in ('replay','retry'):
        for r in lines(variant+'-answers'):
            k=r['source']
            assert k==r['input'] and r['i']==rows[k]['i'] and rows[k]['phase']=='first'
            assert r['profile']=='qwen35-9b-q6'
            m=variant+'_'+r['mode']
            assert m not in ledger[k]
            ledger[k][m]=outcome(r,data[r['i']]['answer'])
    result={}
    for label,labels in [('paired',modes),('local',local),('audio',['call','spoken'])]:
        ids=[i for i in rows if all(m in ledger[i] for m in labels)]
        if final and label=='paired':
            assert set(ids)==starts
        if final and label=='local':
            assert len(ids)==len(rows)
        result[label]=breakdown(ids,ledger,rows,labels)
        for phase in phases:
            result[label+'_'+phase]=breakdown([k for k in ids if rows[k]['phase']==phase],ledger,rows,labels)
        print(label,len(ids),{m:tuple(result[label]['All'][m][f] for f in fields) for m in labels})
    ids=[k for k in rows if all(m in ledger[k] for m in peers)]
    result['peers']=breakdown(ids,ledger,rows,peers)
    result['attempts']={m:breakdown([k for k in rows if m in ledger[k]],ledger,rows,[m])['All'][m] for m in modes}
    for cap in (384,1024):
        ids=[k for k in rows if caps.get(k)==cap and all(m in ledger[k] for m in modes)]
        result['paired_'+str(cap)]=breakdown(ids,ledger,rows,modes)
    for label,labels in [('replay',['meeting','replay_meeting']),('retry',local+['retry_'+m for m in local])]:
        ids=[k for k in rows if all(m in ledger[k] for m in labels)]
        result[label]=breakdown(ids,ledger,rows,labels)
        if final:
            expected={k for k in rows if rows[k]['phase']=='first' and
                      (label=='replay' or any(ledger[k][m]=='incomplete' for m in local))}
            if label=='replay':
                selected=set(json.loads((root/'replay-ids.json').read_text()))
                assert selected and selected<=expected
                expected=selected
            assert set(ids)==expected
            if label=='replay':
                result['changes']=dict(gained=sum(ledger[k]['meeting']!='hit' and ledger[k]['replay_meeting']=='hit' for k in ids),
                                       lost=sum(ledger[k]['meeting']=='hit' and ledger[k]['replay_meeting']!='hit' for k in ids))
    result['costs']=costs
    result['finishes']=[dict(model=m,limit=cap,reason=reason,count=n) for (m,cap,reason),n in sorted(status.items())]
    if final or snapshot:
        dest=root if final else Path(snapshot)
        if snapshot:
            dest.mkdir(parents=True,exist_ok=False)
        result['complete']=final
        with (dest/'categories.json').open('x') as f:
            json.dump(result,f,indent=2)
        with (dest/'questions.csv').open('x',newline='') as f:
            writer=csv.writer(f)
            columns=modes+['spoken','replay_meeting']+['retry_'+m for m in local]
            writer.writerow(['phase','subject','v1_csv_index','prompt_sha256','peer_token_limit',*columns])
            for k,t in rows.items():
                writer.writerow([t['phase'],t['domain'],t['i'],k,caps.get(k,''),*[ledger[k].get(m,'untested') for m in columns]])
    return result

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('run',type=Path)
    group=parser.add_mutually_exclusive_group()
    group.add_argument('--final',action='store_true')
    group.add_argument('--snapshot',type=Path,help='Write a partial audit to a new directory and explicitly mark untested cases')
    args=parser.parse_args()
    score(args.source,args.run,args.final,args.snapshot)

"""Match published HELM predictions to the original Scout exam. No model calls.

Usage: python3 tests/scout-peer-comparison.py CACHE > comparison.json
Set SCOUT_EXAM_DIR and SCOUT_EXTRA_DATA to the exam's existing answer and dataset
directories. Cache is for Stanford's public release only. Missing objects are
downloaded from Stanford's GCS bucket unless --offline is set.
"""
import argparse
import concurrent.futures
import gzip
import hashlib
import json
import os
from pathlib import Path
import statistics
import time
import urllib.request

BASE = 'https://storage.googleapis.com/crfm-helm-public/mmlu/benchmark_output/'
RELEASE = 'releases/v1.13.0/'
PREVIOUS = {'mmlu-history':'high_school_world_history',
            'mmlu-physics':'high_school_physics',
            'mmlu-computer_science':'high_school_computer_science'}
ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return json.loads(path.read_bytes())


def sha(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def key(question, choices, correct):
    # Normalize whitespace only. Choice order and correct answer must agree.
    assert len(choices) == 4 and correct in range(4)
    return (' '.join(question.split()), tuple(' '.join(x.split()) for x in choices), correct)


def public(cache, name, remote, offline):
    file = cache / (name+'.json')
    if not file.is_file() and not offline:
        for delay in (1,2,4,None):
            try:
                with urllib.request.urlopen(BASE+remote,timeout=45) as f:
                    body=f.read()
                if body.startswith(b'\x1f\x8b'):
                    body=gzip.decompress(body)
                json.loads(body)
                file.write_bytes(body)
                break
            except OSError:
                if delay is None:
                    raise
                time.sleep(delay)
    return read(file)


def scout(exam, extra, suite):
    name=suite['name']
    if name in PREVIOUS:
        files=[extra/(name+'-0.json')]
    else:
        files=[exam/'data'/(name+'.json')]
        if name in ('public_relations','high_school_psychology'):
            files.append(exam/'data'/(name+'-more.json'))
    seen=set()
    keys=[]
    hashes=[]
    for file in files:
        for row in read(file)['rows']:
            if len(keys)==100:
                break
            r=row['row']
            if r['question'] in seen and (len(files)>1 or name=='mmlu-physics'):
                continue
            seen.add(r['question'])
            assert r['subject']==PREVIOUS.get(name,name)
            keys.append(key(r['question'],r['choices'],r['answer']))
            prompt=r['question']+'\nOptions:\n'+'\n'.join('('+letter+') '+choice for letter,choice in zip('ABCD',r['choices']))
            hashes.append((sha(prompt),sha('('+'abcd'[r['answer']]+')')))
    assert len(keys)==len(set(keys))==100,(name,len(keys))
    result={'text':{},'voice':{}}
    for raw in (exam/(name+'.jsonl')).read_text().splitlines():
        row=json.loads(raw)
        i=row['i']
        mode=row['mode']
        assert row['name']==name and 0<=i<100 and i not in result[mode]
        assert row['question']==hashes[i][0]
        result[mode][i]=int(not row.get('error') and row['answer']==hashes[i][1])
        assert bool(result[mode][i])==row['pass']
    for mode,values in result.items():
        assert sorted(values)==list(range(100))
        assert sorted(i for i,v in values.items() if not v)==suite[mode]['misses']
    return keys, {m:[vs[i] for i in range(100)] for m,vs in result.items()}


def peer(fetch,lab,subject,path,keys):
    def get(kind):
        return fetch(lab+'_'+subject+'_'+kind,path+'/'+kind+'.json')
    instances=get('instances')
    predictions=get('display_predictions')
    grades={}
    for prediction in predictions:
        assert prediction['train_trial_index']==0
        stats=prediction['stats']
        assert stats['num_train_instances']==5 and stats['exact_match'] in (0,1)
        iid=prediction['instance_id']
        assert iid not in grades
        grades[iid]=int(stats['exact_match'])
    assert len(instances)==len(grades)
    matches={}
    for instance in instances:
        assert instance['split']=='test'
        refs=instance['references']
        correct_ids=[i for i,r in enumerate(refs) if 'correct' in r['tags']]
        if len(correct_ids)!=1:
            # Some archive items mark duplicate choices correct. Never let
            # those through as a match to a single-answer Scout question.
            assert all(key(instance['input']['text'],[r['output']['text'] for r in refs],i) not in keys for i in range(4))
            grades.pop(instance['id'])
            continue
        correct=correct_ids[0]
        k=key(instance['input']['text'],[r['output']['text'] for r in refs],correct)
        value=grades.pop(instance['id'])
        # Never cherry-pick duplicate results.
        assert k not in matches or matches[k]==value
        matches[k]=value
    assert not grades
    return [matches[k] for k in keys]


def pair(a,b):
    assert len(a)==len(b)
    return dict(scoutOnly=sum(x>y for x,y in zip(a,b)),peerOnly=sum(x<y for x,y in zip(a,b)),
                bothRight=sum(x*y for x,y in zip(a,b)),bothWrong=sum(not x and not y for x,y in zip(a,b)))


def build(cache,offline,exam,extra):
    cache.mkdir(exist_ok=True,parents=True)
    def fetch(name,path):
        return public(cache,name,path,offline)
    board=fetch('mmlu',RELEASE+'groups/mmlu.json')[0]['rows']
    runs=fetch('runmap',RELEASE+'runs_to_run_suites.json')
    providers={}
    index={}
    for row in sorted(board,key=lambda r:-r[1]['value']):
        specs=row[1]['run_spec_names']
        if len(specs)!=57:
            continue
        model=specs[0].split('model=')[1].split(',')[0]
        lab=model.split('_')[0]
        if lab in providers:
            continue
        providers[lab]=dict(model=model,label=row[0]['value'],publishedMean=row[1]['value'])
        names={s.split('subject=')[1].split(',')[0]:s for s in specs}
        assert len(names)==57
        for s,n in names.items():
            assert ',model='+model+',' in n and ',eval_split=test,' in n
            index[lab,s]='runs/'+runs[n]+'/'+n
        if len(providers)==10:
            break
    assert len(providers)==10
    report=read(ROOT/'docs/scout-exam80-results.json')
    assert report['complete'] and report['distinctInputs']==8000
    subjects=[suite for suite in report['suites'] if suite['name'] in PREVIOUS or suite['name'] in {k for lab,k in index}]
    assert len(subjects)==17
    data=[]
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        for suite in subjects:
            name=suite['name']
            subject=PREVIOUS.get(name,name)
            keys,grades=scout(exam,extra,suite)
            live={lab:pool.submit(peer,fetch,lab,subject,index[lab,subject],keys) for lab in providers}
            grades.update({lab:job.result() for lab,job in live.items()})
            data.append(dict(name=name,subject=subject,count=len(keys),scores={k:sum(v) for k,v in grades.items()},
                             # Labels are never stored, just binary correctness for each item.
                             correct={k:''.join(map(str,v)) for k,v in grades.items()}))
    masks={k:[int(c) for s in data for c in s['correct'][k]] for k in ('text','voice',*providers)}
    assert all(len(row)==1700 for row in masks.values())
    for lab,model in providers.items():
        model['textPairs']=pair(masks['text'],masks[lab])
        model['voicePairs']=pair(masks['voice'],masks[lab])
    totals={k:sum(v) for k,v in masks.items()}
    return dict(release=BASE+RELEASE+'groups/mmlu.json',providers=providers,subjects=data,totals=totals,count=1700,
                medianCorrect=statistics.median(totals[lab] for lab in providers),
                everyoneRight=sum(all(v) for v in zip(*masks.values())),
                everyoneWrong=sum(not any(v) for v in zip(*masks.values())))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache',type=Path)
    parser.add_argument('--offline',action='store_true')
    args=parser.parse_args()
    if not __debug__:
        raise RuntimeError('Checks must be enabled')
    result=build(args.cache,args.offline,Path(os.environ['SCOUT_EXAM_DIR']),Path(os.environ['SCOUT_EXTRA_DATA']))
    print(json.dumps(result,indent=2))

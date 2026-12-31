"""Prepare a blinded public v1.1 run and separately compute a conservative key-match diagnostic."""
import csv, io, hashlib, json, re, sys, unicodedata
from collections import Counter
from pathlib import Path

def normalize(text):
    return unicodedata.normalize('NFKC',text).strip().casefold().rstrip('.').strip()

def main(root,stage):
    def read(name,digest):
        content=(root/name).read_bytes()
        assert hashlib.sha256(content).hexdigest()==digest
        return content.decode()
    data=list(csv.DictReader(io.StringIO(read('aa.csv','f4fbdd1ddf906d16b39899f7aaf1c96375135ac8f12ab83dd1dd41997b5cc0d7'))))
    assert len(data)==300
    if stage in ('transfer','recheck'):
        import random
        old = list(csv.DictReader(io.StringIO(read('omni.csv','1e04603dafa3bd0d16d8151f07a5eb74c43d90c3a85d2fca120da2359174d02f'))))
    if stage in ('prepare','transfer'):
        info=read('aa.md','9590db711d360aa49c1aa86a71d234a7ae1715441eca5a1c3ad594e0522d954b')
        prompt=info.split('OMNISCIENCE_ANSWER_PROMPT = """')[1].split('"""')[0].strip()
        if stage=='transfer':
            # v1.0 transfer items use the v1.1 answer directions. Exclude earlier public trials.
            seen={normalize(t['question']) for t in data}
            historical=(root/'public.json').read_bytes()
            assert hashlib.sha256(historical).hexdigest()=='2bca8c66b5ac0eb8cab3abe82541d7db1640081e8c8880a1a092714abf8b9737'
            previous=[normalize(t['input']) for t in json.loads(historical)['rows'] if t['i']==7]
            choices=[i for i,t in enumerate(old) if normalize(t['question']) not in seen
                     and not any(normalize(t['question']) in text for text in previous)]
            selected=random.Random(381407).sample(choices,20)
            rows=[dict(i=i,question=prompt.format(domain=old[i]['domain'],subtopic=old[i]['subtopic'])+'\\n\\n'+old[i]['question']) for i in selected]
            with (root/'transfer-facts.json').open('x') as f:
                json.dump(rows,f)
            return
        with (root/'facts.json').open('x') as f:
            json.dump([prompt.format(domain=t['domain'],subtopic=t['subtopic'])+'\n\n'+t['question'] for t in data],f)
    elif stage in ('score','recheck'):
        name='responses' if stage=='score' else 'recheck'
        rows=list(map(json.loads,(root/(name+'.jsonl')).read_text().splitlines()))
        if stage=='score':
            assert sorted(t['i'] for t in rows)==list(range(len(data)))
        else:
            expected={('recovery',r['i']) for r in json.loads((root/'facts-summary.json').read_text()) if r['result']=='incomplete'}
            expected.update(('transfer',r['i']) for r in json.loads((root/'transfer-facts.json').read_text()))
            assert sorted((t['set'],t['i']) for t in rows)==sorted(expected)
        results=[]
        for r in rows:
            original=(old if r.get('set')=='transfer' else data)[r['i']]
            text=normalize(r.get('text',''))
            if r.get('error') or not text:
                result='incomplete'
            elif text==normalize(original['answer']):
                result='matched'
            elif re.match(r"^(?:i (?:do not|don't|cannot|can't|am not|am unsure)|unknown\b|not sure\b|i need more\b|insufficient (?:context|information))",text):
                result='abstention cue'
            else:
                result='other'
            results.append(dict(i=r['i'],group=r.get('set','initial'),domain=original['domain'],result=result))
        with (root/('facts-summary.json' if stage=='score' else 'recheck-summary.json')).open('x') as f:
            json.dump(results,f)
        print(Counter(r['result'] for r in results))

if __name__=='__main__':
    main(Path(sys.argv[1]),sys.argv[2])

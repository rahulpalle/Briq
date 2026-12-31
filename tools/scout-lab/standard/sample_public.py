"""Freeze disjoint AA-Omniscience v1 public samples before answering any items."""
from pathlib import Path
from collections import defaultdict
from hashlib import sha256
import csv, io, json, random, sys, re, unicodedata

def sample(data, dest, seed, per_domain):
    assert 0 < per_domain <= 40
    def verified(name, expected):
        raw = (data / name).read_bytes()
        assert sha256(raw).hexdigest() == expected
        return raw.decode()
    def identity(q):
        return re.sub(r'[\W_]+', '', unicodedata.normalize('NFKC', q).casefold())
    raw = verified('omni.csv', '1e04603dafa3bd0d16d8151f07a5eb74c43d90c3a85d2fca120da2359174d02f')
    old = list(csv.DictReader(io.StringIO(raw)))
    other = verified('aa.csv','f4fbdd1ddf906d16b39899f7aaf1c96375135ac8f12ab83dd1dd41997b5cc0d7')
    seen = {identity(r['question']) for r in csv.DictReader(io.StringIO(other))}
    seen.update(identity(old[r['i']]['question']) for r in json.loads((data/'transfer-facts.json').read_text()))
    earlier = verified('public.json','2bca8c66b5ac0eb8cab3abe82541d7db1640081e8c8880a1a092714abf8b9737')
    prior = [identity(t['input']) for t in json.loads(earlier)['rows'] if t['i']==7]
    template = verified('aa.md','9590db711d360aa49c1aa86a71d234a7ae1715441eca5a1c3ad594e0522d954b').split('OMNISCIENCE_ANSWER_PROMPT = """')[1].split('"""')[0].strip()
    pools = defaultdict(list)
    for index, r in enumerate(old):
        q = r['question']
        key = identity(q)
        if not key or key in seen or any(key in s for s in prior):
            continue
        if r['subtopic'] in ('Biology','Chemistry') or re.search(r'\b(cryptanalysis|exploit|malware|virus|pathogen|toxin|ransomware|enrichment|warhead|bomb|synthesis|vulnerability)\b', q, re.I):
            continue
        seen.add(key)
        prefix = template.format(**r)+'\n\n'
        prompt = prefix + q
        pools[r['domain']].append(dict(i=index,domain=r['domain'],subtopic=r['subtopic'],question=q,
            prefix=prefix,input=prompt,id=sha256(prompt.encode()).hexdigest()))
    assert len(pools)==6
    rng = random.Random(seed)
    for pool in pools.values():
        rng.shuffle(pool)
        assert len(pool)>=2*per_domain
    for phase in ['first','holdout']:
        rows=[]
        for _ in range(per_domain):
            group=[p.pop() for p in pools.values()]
            rng.shuffle(group)
            rows.extend(group)
        with (dest/(phase+'.json')).open('x') as output:
            json.dump(dict(seed=seed,phase=phase,rows=rows),output)
        print(phase,len(rows),sha256((dest/(phase+'.json')).read_bytes()).hexdigest())
if __name__=='__main__':
    sample(Path(sys.argv[1]),Path(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]))

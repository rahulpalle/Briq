"""Second round. Consume only category error counts from the first transfer run.
Use independent practice and qualification tasks. Keep every adapter offline."""
import datetime as dt
import json
from pathlib import Path
import random
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from precision import SYSTEM, validation


def exercise(group, n, balanced=True):
    a, b, c = n + 13, 4 + n % 7, 1 + n % 3
    date = dt.date(1940+n, b, 8)
    tag = ''.join(random.Random(n).sample('ABCDFGHIJKMPQRSTUVWYZ', 6))
    if group == 'correction':
        return [f'{b} packages of {a} samples. Total?', str(a*b),
                f'New package size is {a-c}. Same package count. Total now?', str((a-c)*b)]
    if group == 'business':
        return [f'Sales {a*b} dollars. Pay {c} couriers {a} dollars each. Balance?', str(a*(b-c))]
    if group == 'date':
        return [f'Move the date {date} back by {b} weeks. Give the new ISO date.', (date-dt.timedelta(weeks=b)).isoformat()]
    if group == 'code':
        return [f'Python repr of list(range({b}, {a}, {c}))[:3]', repr(list(range(b,a,c))[:3])]
    if group == 'format':
        return [f'Join the letters of {tag} in lowercase with dots.', '.'.join(tag.lower())]
    if group == 'fraction':
        return [f'{a} boxes contain {b} units each. Remove {c} per box. Units left?', str(a*(b-c))]
    if balanced:
        if group == 'order':
            return [f'In the queue, {tag} is ahead of Olive, who is ahead of Indigo. Which ID is first?', tag]
        if group == 'units':
            return [f'A cable is {a} meters long. Give its length in centimeters.', str(100*a)]
        if group == 'followup':
            return [f'Label the folder {tag}.', 'Understood.', 'What label did I specify?', tag]
        if group != 'evidence':
            raise ValueError(group)
    return [f'Box {tag} held {a} before the audit and {a+b} afterward. Original count?', str(a)]


def write(summary, dest, balanced=True):
    assert set(summary) == {'correction','date','business','evidence','units','code','format','order','fraction','followup'}
    rows = []
    for i,(group, errors) in enumerate(sorted(summary.items())):
        assert 0 <= errors <= 10
        # Preserve strong skills through replay. Limit the weight of any one family.
        count = 8 + 2*(errors//3) if balanced else 4 + 2*errors
        for n in range(1, count+1):
            rows.append(exercise(group, n+30*i, balanced))
    rng = random.Random(5023)
    rng.shuffle(rows)
    dest.mkdir(exist_ok=False)
    for name, data in [('train', rows), ('valid',[v for n in range(40,48) for v in validation(n)])]:
        with (dest / (name+'.jsonl')).open('x') as out:
            for example in data:
                row = list(example)
                messages = [dict(role='system',content=SYSTEM)]
                row[-2] += rng.choice([' Give the result only.', ' No explanation. Answer only.', ' Reply with the value alone.'])
                messages.extend(dict(role=('user','assistant')[i%2],content=x) for i,x in enumerate(row))
                print(json.dumps(dict(messages=messages)),file=out)
        print(name,len(data))


if __name__ == '__main__':
    data = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
    assert all(type(r['passed']) is bool for r in data)
    assert len(data)==100 and {r['index'] for r in data}==set(range(100))
    groups = {r['group'] for r in data}
    assert all(sum(r['group']==g for r in data)==10 for g in groups)
    write({g:sum(not r['passed'] for r in data if r['group']==g) for g in groups},
          Path(sys.argv[2]), balanced='--reproduce-round-two' not in sys.argv)

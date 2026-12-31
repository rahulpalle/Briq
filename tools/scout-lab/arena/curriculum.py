"""Adapt practice volume to category totals on the separate development screen.
Never consume benchmark questions, guesses or answer keys as training data."""
import datetime as dt
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from precision import SYSTEM, validation


def practice(kind, i):
    a, b, c = 23 + i, 3 + i % 9, 1 + i % 3
    if kind == 'corrections':
        return [f'We have {a} teams of {b}. Total people?', str(a*b),
                f'Correction: each team has {b+c}, same number of teams. Total?', str(a*(b+c))]
    if kind == 'word problems':
        return [f'{b} halls each have {a} chairs. Reserve {c} per hall. Seats available?', str(b*(a-c))]
    if kind == 'code output':
        return [f'Python output of sum(t for t in range({a}) if t % {b} == 1)?',
                str(sum(t for t in range(a) if t % b == 1))]
    if kind == 'physics':
        return [f'A machine transfers {a*b} joules in {b} seconds. Average watts?', str(a)]
    if kind == 'dates':
        date = dt.date(1980+i, b, c+15)
        return [f'What is the ISO date {a} days after {date}?', (date+dt.timedelta(days=a)).isoformat()]
    if kind == 'evidence':
        return [f'Changelog: scheduled v{b}, released v{b+c}. Which build actually shipped?', f'v{b+c}']
    if kind == 'history':
        return [f'Ledger entry: first opened in {1900+a}, moved in {1950+a}. Give the earlier year.', str(1900+a)]
    if kind == 'instructions':
        return [f'Return only the second tag in "R{a},P{b},Q{c}".', f'P{b}']
    raise ValueError(kind)


def generate(counts, destination):
    rng = random.Random(82041)
    destination.mkdir(mode=0o700, parents=True, exist_ok=False)
    rows = [practice(group, i) for group, misses in sorted(counts.items())
            for i in range(1, 9 + 4 * misses)]
    rng.shuffle(rows)
    rows = rows[:len(rows)//4*4]
    for split, data in [('train', rows), ('valid', [v for n in range(1,9) for v in validation(n)])]:
        with (destination / (split+'.jsonl')).open('x') as out:
            for row in data:
                messages = [dict(role='system', content=SYSTEM)]
                for i, value in enumerate(row):
                    suffix = rng.choice([' Answer only.', ' Return just the value.', ' No commentary or units.']) if i==len(row)-2 else ''
                    messages.append(dict(role=('user','assistant')[i % 2],content=value+suffix))
                print(json.dumps(dict(messages=messages)),file=out)
        print(split,len(data))


if __name__ == '__main__':
    dev = json.loads(Path(sys.argv[1]).read_text())
    counts = {}
    for case in dev:
        if type(case['passed']) is not bool or case.get('error'):
            raise ValueError('Invalid development record')
        group = case['group']
        counts[group] = counts.get(group,0) + int(not case['passed'])
    if len(counts)!=8 or len(dev)!=48:
        raise ValueError('Expected the complete development screen')
    generate(counts,Path(sys.argv[2]))

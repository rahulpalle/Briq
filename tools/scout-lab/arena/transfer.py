"""Fresh model-only transfer questions. No training module imports this file."""
import argparse
import datetime as dt
import json
from pathlib import Path
import random
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from precision import SYSTEM


def cases(seed):
    rng = random.Random(seed)
    for n in range(10):
        a, b, c = rng.randrange(11, 53), rng.randrange(4, 10), rng.randrange(2, 4)
        ref = ''.join(rng.sample("ABCDEFGHJKLMNPQRSTUVWXYZ", 5))
        date = dt.date(rng.randrange(2015, 2040), rng.randrange(1,13), rng.randrange(1, 27))
        yield 'correction', [f'How many hours in {a} days?', str(a*24),
                             f'I meant {a+c} days. How many hours?'], str((a+c)*24)
        yield 'date', [f'Give the date {a} days before {date} in YYYY-MM-DD format.'], (date-dt.timedelta(days=a)).isoformat()
        yield 'business', [f'A store collected {a*b} dollars and refunded {c} orders at {b} dollars each. Net receipts?'], str((a-c)*b)
        yield 'evidence', [f'Preliminary estimate: {a} boxes. Revised count: {a+c} boxes. How many in the preliminary estimate?'], str(a)
        yield 'units', [f'A motor runs at {a} watts for {b} seconds. Work in joules?'], str(a*b)
        yield 'code', [f'Python repr of list(range({c}, {a}, {b}))[-2:]'], repr(list(range(c,a,b))[-2:])
        yield 'format', [f'Convert ticket ID {ref} into lowercase letters separated by hyphens.'], '-'.join(ref.lower())
        yield 'order', [f'The yellow case is heavier than {ref}. The gray case weighs less than {ref}. Which is the middle case? Use its exact ID.'], ref
        yield 'fraction', [f'A bin has {a*b} tokens. One in {b} is green. How many are not green?'], str(a*(b-1))
        yield 'followup', [f'The old warehouse ID is {ref}.', 'Understood.', f'The new ID is {ref[::-1]}. What was the old ID?'], ref


def alternate(seed):
    rng = random.Random(seed)
    for i in range(10):
        a,b,c = rng.randrange(18,70), rng.randrange(5,11), rng.randrange(1,4)
        day = dt.date(1991+i,rng.randrange(1,13),rng.randrange(2,27))
        tag = ''.join(rng.sample("ABCDEGHJKLMNPQRSTUVWXZ", 5))
        yield 'correction', [f'A bus operates {b} days a week, {a} stops daily. Weekly stops?', str(a*b), f'Wait, remove {c} days. Weekly stops?'], str(a*(b-c))
        yield 'date', [f'{day} is the first day. Which ISO date is day {b}?'], (day+dt.timedelta(days=b-1)).isoformat()
        yield 'business', [f'Pay {b} dollars for each of {a} tickets and a single service charge of {c} dollars. How much total?'], str(a*b+c)
        yield 'units', [f'Travel {a*b} kilometers in {b} hours. Average km/h?'], str(a)
        yield 'evidence', [f'Proposed cost {a} euros. Approved cost {a+b} euros. Actual cost was {a-c}. Give the approved number.'], str(a+b)
        yield 'code', [f'Python repr of list(range({a}, {b}, -{c}))[:2]'], repr(list(range(a,b,-c))[:2])
        yield 'format', [f'Give just the last three letters of {tag}, lowercase.'], tag[-3:].lower()
        yield 'order', [f'{tag} placed after Blue and before Gold. Which team was last?'], 'Gold'
        yield 'fraction', [f'A team uses {c} out of every {b} tickets. How many did it use from {a*b}?'], str(a*c)
        yield 'followup', [f'We moved from the {tag} room to Redwood.', 'Understood.', 'What was our room immediately before Redwood?'], tag


def independent(seed):
    rng = random.Random(seed)
    for i in range(10):
        a,b,c = rng.randrange(20,77),rng.randrange(4,12),rng.randrange(2,4)
        day = dt.date(2010+i,rng.randrange(1,13),rng.randrange(3,25))
        ref = ''.join(rng.sample('BCDEFGHJKLMNPQRSTUVWXZ', 7))
        yield 'correction', [f'A shipment has {a} cases plus {b} samples. Total items?', str(a+b),
                             f'Correction, we have {c} times as many samples. Cases unchanged. New total?'],str(a+b*c)
        yield 'date', [f'The deadline is {day}. We need a reminder exactly {b} days in advance. Give the ISO reminder date.'],(day-dt.timedelta(days=b)).isoformat()
        yield 'business', [f'A shop buys for {b} dollars and sells for {b+c} dollars each. Gross profit on {a} sales?'],str(a*c)
        yield 'units', [f'An event lasts {b} minutes and {a} milliseconds. Total milliseconds?'],str(60000*b+a)
        yield 'evidence', [f'Budget limit {a+b}. Projected spend {a}. Spend to date {a-c}. Return only the limit.'],str(a+b)
        yield 'code', [f'Python repr of sorted([{a}, {b}, -{c}])[1:]'],repr([b,a])
        yield 'format', [f'Return the first two and last two letters of {ref} joined together, all lowercase.'],(ref[:2]+ref[-2:]).lower()
        yield 'order', [f'Copper is later than {ref}, and {ref} is later than Slate. Name the earliest.'], 'Slate'
        yield 'fraction', [f'There are {a*b} files. {c}/{b} are archived. Count just the archived files.'],str(a*c)
        yield 'followup', [f'Jon owns {ref}, Uma owns {ref[::-1]}.', 'Understood.', 'Give only the ID assigned to Uma.'],ref[::-1]


def main():
    from mlx_lm import load
    from mlx_lm.generate import batch_generate
    parser = argparse.ArgumentParser()
    parser.add_argument('model')
    parser.add_argument('dest', type=Path)
    parser.add_argument('--adapter')
    parser.add_argument('--seed', type=int, required=True)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--alternate', action='store_true')
    group.add_argument('--independent', action='store_true')
    args = parser.parse_args()
    items = list((independent if args.independent else alternate if args.alternate else cases)(args.seed))
    assert len(set(tuple(q) for _, q, _ in items)) == 100
    model, tok = load(args.model, adapter_path=args.adapter)
    prompts = []
    for _, turns, _ in items:
        messages = [dict(role='system', content=SYSTEM)]
        messages.extend(dict(role=('user','assistant')[i%2],content=t) for i,t in enumerate(turns))
        messages[-1]['content'] += ' Give only the answer, without explanation or units.'
        prompts.append(tok.apply_chat_template(messages,tokenize=True,add_generation_prompt=True))
    with args.dest.open('x') as out:
        for start in range(0,len(items),8):
            responses = batch_generate(model,tok,prompts[start:start+8],max_tokens=36)
            for index, text in enumerate(responses.texts,start):
                group, _, target = items[index]
                print(json.dumps(dict(index=index,group=group,seed=args.seed,passed=text.strip()==target)),file=out,flush=True)
            print(min(start+8,len(items)),flush=True)


if __name__ == '__main__':
    main()

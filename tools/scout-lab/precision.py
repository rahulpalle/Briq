"""Offline instruction-following experiment. Generates its own questions and labels."""
import argparse
import datetime as dt
import json
import random
from pathlib import Path

SYSTEM = ("You are Scout. Answer accurately, follow the requested format and use prior turns for corrections. "
          "You have no tools. Never claim an action was performed. If information is missing, ask.")


def samples(n):
    a, b, c = n + 4, n % 7 + 2, n % 4 + 1
    num = a*b
    letters = 'abcdefghijklmnpqrstuvwxyz'
    item = ''.join(random.Random(n).sample(letters, 7))
    day = dt.date(2003 + n, n % 12 + 1, 15)
    yield (f"{a} bins have {b} notebooks apiece. Number of notebooks?", str(num),
           f"I miscounted the bins. There were {a+c} instead. Update that.", str((a+c)*b))
    yield (f"Each {b}-pack costs {a} euros. Price of {c} packs?", str(a*c),
           f"Actually a pack is {a+2} euros. Recalculate.", str((a+2)*c))
    yield (f"Express {a} centimeters in millimeters.", str(a*10),
           f"Replace the original length with {b}.", str(b*10))
    yield (f"What is {a} plus {b}?", str(a+b), "Triple it.", str((a+b)*3))
    yield (f"Fold {item} to upper case.", item.upper(), "Now spell it backwards.", item.upper()[::-1])
    yield (f"Which word appears before the comma in '{item}, hello'?", item)
    yield (f"Extract the last four letters of {item}.", item[-4:])
    yield (f"In {item}, separate the letters with commas and no spaces.", ','.join(item))
    yield (f"What is the Python representation of '{item}'[2:-1]?", repr(item[2:-1]))
    yield (f"Compute Python expression sorted([{a}, {b}, {c}]) and give its repr.", repr(sorted([a, b, c])))
    yield (f"Give the Python value for {item!r}.upper()", repr(item.upper()))
    yield (f"Evaluate the Python list [i+{c} for i in range({b})].", repr([i+c for i in range(b)]))
    yield (f"Use YYYY-MM-DD. Advance {day} by {a} days.", (day+dt.timedelta(days=a)).isoformat())
    yield (f"What day of the week is {day}?", day.strftime('%A'))
    yield (f"At a constant {b} pages a minute, how many pages in {a} minutes?", str(num))
    yield (f"A gym has {num} passes. {b} groups share them equally. How many passes per group?", str(a))
    yield (f"Production used {num} units of steel, then {b} more. Each unit costs {c}. Total cost?", str((num+b)*c))
    yield (f"What is {b*10} percent of {a*10}?", str(num))
    yield (f"A device uses {a} watts for {b} seconds. Energy in joules?", str(num))
    yield (f"Given force {num} newtons and mass {b} kilograms, find acceleration in SI units.", str(a))
    yield (f"Do these notes confirm a purchase? '{a} orders pending approval.' Use yes or no.", "no")
    yield (f"The sensor reported {a} liters. How high is the reservoir? Give unknown if indeterminate.", "unknown")
    yield (f"Given 'item {n} moved from A to B', where is it now? Pick A or B.", "B")
    yield (f"Given 'page {n} shows v2 but shipping uses v1', which is displayed? Pick v1 or v2.", "v2")


def validation(n):
    # Separate operations, never used as optimizer targets.
    day = dt.date(1970 + n, 7, 2)
    yield (f"ISO date {n} weeks before {day}?", (day-dt.timedelta(weeks=n)).isoformat())
    yield (f"Find the product of the integers {n}, 2, and 5.", str(n*10))
    yield (f"Python: what is the value of hex({n+100})?", repr(hex(n+100)))
    yield (f"Pick the middle entry from the sorted numbers {n}, {n-5}, {n+2}.", str(n))


def write(dest):
    dest.mkdir(exist_ok=False, parents=True)
    randomizer = random.Random(175)
    seen = set()
    for name, generator, count in [('train', samples, 14), ('valid', validation, 8)]:
        rows = [row for i in range(1, count+1) for row in generator(i)]
        randomizer.shuffle(rows)
        with (dest / (name+'.jsonl')).open('x') as f:
            for row in rows:
                assert row[:-1] not in seen
                seen.add(row[:-1])
                msgs = [{"role": "system", "content": SYSTEM}]
                msgs.extend({"role": ("user", "assistant")[i % 2], "content": s} for i, s in enumerate(row))
                msgs[-2]["content"] += randomizer.choice([
                    " Answer only with the final value.", " No units or commentary, just the result.",
                    " Return the answer alone.", " Give the final answer only, without any explanation."])
                f.write(json.dumps({"messages": msgs}, ensure_ascii=False)+"\n")


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument("dest", type=Path)
    write(parser.parse_args().dest)

"""Create reproducible synthetic conversational data. No access to app databases or eval suites."""
import argparse
import datetime as dt
import json
import random
from pathlib import Path


def examples(start, count):
    for n in range(start, start + count):
        a, b, c = n + 2, n % 6 + 3, n % 4 + 1
        total = a * b
        stock = ("pears", "bolts", "labels", "cups", "coins")[n % 5]
        yield (f"I bought {a} packs of {b} {stock} and gave away {c}. How many {stock} do I have?",
               f"{a} × {b} = {total}\n{total} − {c} = {total-c}\n{total-c}")
        yield (f"Each box holds {a} rolls. There are {b} full boxes. How many rolls?",
               str(total), f"Correction, make that {b+c} boxes. Reply with the number only.", str(a*(b+c)))
        yield (f"The speed stays at {a} meters per second for {b} seconds. How far in meters?",
               f"{a} × {b} = {total}\n{total}")
        yield (f"A sensor measured {a} N on {b} samples. What is the total mass?",
               "I need the acceleration to convert force into mass. The sample count alone isn't enough.")
        day = dt.date(2010+n, n % 12+1, 27)
        yield (f"The reference day is {day}. What is the date {b} days later? Use ISO format only.",
               (day+dt.timedelta(days=b)).isoformat())
        yield (f"Predict the output. Return the Python value only.\nxs = [{a}, {b}, {c}]\nprint(xs[::-1][:2])",
               repr([c, b]))
        yield (f"Explain what this function does.\ndef scale(x):\n    return x * {b}",
               f"It multiplies its input by {b}.", f"And for {a}? Just the value.", str(total))
        yield (f"The record says phase {c} opened in {1900+a} and closed in {1900+a+b}. "
               "What year did it close? Reply with the year only.", str(1900+a+b))
        yield (f"Use only this excerpt. Group {a} surveyed {b} sites. How many people were surveyed?",
               "The excerpt gives a site count. It does not say how many people were surveyed.")
        values = [f"{a} seconds", f"{c} kilograms"]
        values.insert(n % 3, f"{b} meters")
        options = "\n".join(f"({letter}) {value}" for letter, value in zip("ABC", values))
        yield ("Which quantity has units of length?\n" + options,
               "(" + "ABC"[n % 3] + ")", "Explain that choice.", "Meters measure length. Seconds measure time and kilograms measure mass.")
        yield (f"An editor suggests a title for section {a}. Give one short option about solar energy.",
               "Power from sunlight", "Did you already change the document?",
               "I suggested a title here. I haven't changed the document.")
        yield (f"Give me a shorter version of “There are currently {a} items available for purchase.”",
               f"{a} items available.", "Now in Spanish, just the sentence.", f"Hay {a} artículos disponibles.")
        yield (f"I had {total+c} tickets. I used {c} and split the rest evenly among {a} groups. How many per group?",
               f"{total+c} − {c} = {total}\n{total} ÷ {a} = {b}\n{b}")
        yield (f"Is {a} times {b} equal to {total+c}? Check it.", f"No. {a} × {b} = {total}.")
        yield (f"What is {a}% of 200?", str(2*a), "Now explain it in one sentence.",
               f"Divide {a} by 100 and multiply by 200 to get {2*a}.")
        yield (f"Give the Python repr only.\ndef tail(s):\n    return s[-{c}:]\ntail('{stock}')", repr(stock[-c:]))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    dest = parser.parse_args().output
    dest.mkdir(parents=True, exist_ok=True)
    seen = set()
    for name, start, count in [("train", 2, 12), ("valid", 21, 2)]:
        rows = list(examples(start, count))
        random.Random(91).shuffle(rows)
        with (dest / (name + ".jsonl")).open("w") as f:
            for row in rows:
                messages = [{"role": "system", "content": "You are Scout. Answer accurately, follow the requested format and use prior turns for corrections. You have no tools. Never claim an action was performed. If information is missing, ask."}]
                messages += [{"role": ("user", "assistant")[i % 2], "content": s} for i, s in enumerate(row)]
                key = tuple(row[:-1])
                if key in seen:
                    continue
                seen.add(key)
                f.write(json.dumps({"messages": messages}, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()

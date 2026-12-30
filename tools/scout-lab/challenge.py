"""Independent short-answer probes. Never imported by training or Scout."""
import argparse
import json
from pathlib import Path

# Reference strings are held outside the prompts. Use different inputs and
# wording from the synthetic training templates, including fresh task types.
PROBES = {
    'corrections': [
        ('A shuttle carries 16 people and does 7 trips. Capacity?', '112', 'Wait, two trips are cancelled. Capacity now?', '80'),
        ('Convert 8 hours to minutes.', '480', 'Sorry, it was 3.5 hours.', '210'),
        ('The hotel charges 75 dollars per night for 4 nights. Cost?', '300', 'I get 20 percent off the entire stay. New cost?', '240'),
        ('Say MOON in lowercase.', 'moon', 'Reverse the result.', 'noom'),
        ('An object moves at 16 m/s for 10 s. Distance in meters?', '160', 'Actually the duration is half a minute. Recalculate.', '480'),
        ('My code name is Flint. Remember it for this chat.', 'Okay.', 'Switch it to Pine.', 'Okay.', 'What was my first code name?', 'Flint')],
    'word problems': [
        ('Thirty travelers share the cost of 2 buses at $360 each. Dollars per traveler?', '24'),
        ('A club has 120 members. A quarter leave and a dozen join. New headcount?', '102'),
        ('Shipping is $9 for the first kg and $4 for each additional kg. Dollars for 6 kg?', '29'),
        ('30 red marbles make up 15 percent of a jar. How many non-red marbles?', '170'),
        ('A rectangle has perimeter 62 and length 18. What is its area?', '234'),
        ('A workshop makes 42 parts per hour for 5 hours but 1 in 7 fails. Count the good parts.', '180')],
    'code output': [
        ('Python repr of "time"[1::2]', "'ie'"),
        ('Python repr of [k*k for k in range(6) if k%2]', '[1, 9, 25]'),
        ('Python repr of list(dict.fromkeys([8,2,1,8,1]))', '[8, 2, 1]'),
        ('Python repr of "aabbcc".replace("ab","z")', "'azbcc'"),
        ('Python repr of sum(i%3 for i in range(8))', '7'),
        ('Python repr of " - ".join("cat"[::-1])', "'t - a - c'")],
    'history': [
        ('Which year did Apollo 11 land on the Moon?', '1969'),
        ('Year the Magna Carta was first issued?', '1215'),
        ('In what year did the Berlin Wall fall?', '1989'),
        ('Which came first, the telegraph or the telephone? Use one noun.', 'telegraph'),
        ('Which ancient civilization built Machu Picchu? One word.', 'Inca'),
        ('Which was earlier, the printing press in Europe or the French Revolution? Answer press or revolution.', 'press')],
    'physics': [
        ('How many joules of kinetic energy for a 4 kg ball at 7 m/s?', '98'),
        ('An ideal 6 ohm resistor draws 3 amperes. Voltage in volts?', '18'),
        ('A wave of frequency 4 Hz has wavelength 9 meters. Speed in m/s?', '36'),
        ('Distance in meters after free fall from rest for 6 seconds with g=10 m/s²?', '180'),
        ('A mass has 60 joules of kinetic energy at 2 m/s. Mass in kg?', '30'),
        ('If the period of a wave is 0.025 seconds, what is its frequency in hertz?', '40')],
    'dates': [
        ('Give ISO date one day before March 1st in 2100.', '2100-02-28'),
        ('January 1 2030 is Tuesday. Which weekday is January 23?', 'Wednesday'),
        ('Give the ISO date of the tenth day of 2025.', '2025-01-10'),
        ('What is the last day of February in 2000 in ISO format?', '2000-02-29'),
        ('Give ISO date exactly two weeks after 2025-12-22.', '2026-01-05'),
        ('Starting on 2024-02-27 add 72 hours. Use an ISO date.', '2024-03-01')],
    'evidence': [
        ('Only use this note: "North 57, East 48, West 29". Name the second largest region.', 'East'),
        ('Draft: "ship on Monday". Correction: "ship on Friday". Which day is current?', 'Friday'),
        ('A log shows requested, queued, timed out. Is delivery confirmed? Answer yes or no.', 'no'),
        ('A batch has 42 items. Weight is unrecorded. Total weight in kg? If missing, answer unknown.', 'unknown'),
        ('A report says 23 tickets were closed. How many were opened? If missing, answer unknown.', 'unknown'),
        ('Alpha was delayed; Beta is on time. Which one is late?', 'Alpha')],
    'instructions': [
        ('Format fish and bird as a compact JSON array of strings with no spaces.', '["fish","bird"]'),
        ('Take the initials of Red Green Blue and join with periods, no last period.', 'R.G.B'),
        ('Translate only "green" into Spanish.', 'verde'),
        ('From banana return characters two to four inclusive, counting from one.', 'ana'),
        ('List the odd digits in 2468135 separated by slashes.', '1/3/5'),
        ('Remove vowels from robot and capitalize all remaining letters.', 'RBT')]
}


def questions():
    for group, probes in PROBES.items():
        for i, row in enumerate(probes):
            prefix = list(row[:-2])
            prompt = row[-2] + ' Reply only with the final answer, without units or explanation.'
            yield dict(group=group, index=i, prefix=prefix, prompt=prompt)


def complete(cases):
    expected = {(group, i): row[-1] for group, rows in PROBES.items() for i, row in enumerate(rows)}
    if len(expected) != 48 or len(cases) != len(expected):
        return False
    for row in cases:
        if type(row.get('index')) is not int or row.get('error'):
            return False
        target = expected.pop((row.get('group'), row['index']), None)
        if (target is None or row.get('expected') != target or
                not isinstance(row.get('answer'), str) or row['answer'].strip() != target):
            return False
    return not expected


def main():
    from mlx_lm import load
    from mlx_lm.generate import batch_generate
    parser = argparse.ArgumentParser()
    parser.add_argument('model')
    parser.add_argument('out', type=Path)
    parser.add_argument('--adapter')
    args = parser.parse_args()
    if args.out.exists():
        parser.error('Choose a fresh output path so earlier attempts remain available.')
    model, tokenizer = load(args.model, adapter_path=args.adapter)
    prompts, cases = [], []
    for question in questions():
        group, i = question['group'], question['index']
        conversation = [{"role": "system", "content": "You are Scout. Answer accurately, follow the requested format and use prior turns for corrections. You have no tools. Never claim an action was performed. If information is missing, ask."}]
        conversation += [{"role": ("user", "assistant")[j % 2], "content": text}
                         for j, text in enumerate(question['prefix'] + [question['prompt']])]
        prompts.append(tokenizer.apply_chat_template(conversation, tokenize=True, add_generation_prompt=True))
        cases.append(dict(group=group, index=i, expected=PROBES[group][i][-1]))
    for start in range(0, len(cases), 8):
        batch = prompts[start:start+8]
        responses = batch_generate(model, tokenizer, batch, max_tokens=48)
        for case, text in zip(cases[start:start+8], responses.texts, strict=True):
            case.update(answer=text.strip(), passed=text.strip() == case["expected"],
                        foldedMatch=text.strip().casefold() == case["expected"].casefold())
        print(start+len(batch), 'tested', sum(c.get('passed', False) for c in cases), 'exact matches', flush=True)
    with args.out.open('x') as stream:
        stream.write(json.dumps(cases, indent=2) + '\n')
    print(sum(c['answer'] == c['expected'] for c in cases), 'case-sensitive matches out of', len(cases))
    if not complete(cases):
        raise SystemExit(1)


if __name__ == '__main__':
    main()

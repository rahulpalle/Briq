"""Independent application replay of the same 48 items. Does not change MLX scores."""
import argparse
import json
from pathlib import Path
import subprocess
from challenge import PROBES, questions


def grade(rows):
    prompts = list(questions())
    results = {}
    for row in rows:
        mode = row['mode']
        if mode not in ('text', 'voice') or type(row['index']) is not int:
            raise ValueError('Unknown mode or invalid index')
        key = mode, row['group'], row['index']
        if key in results:
            raise ValueError('Duplicate response')
        # Built-in utilities can answer without making a model request.
        if (not isinstance(row.get('statuses'), list)
                or any(type(code) is not int for code in row['statuses'])):
            raise ValueError('Missing or invalid request statuses')
        results[key] = row
    if len(prompts) != 48 or len(results) != 96:
        raise ValueError('Incomplete replay')
    report = {'perMode': len(prompts), 'text': 0, 'voice': 0, 'both': 0, 'misses': [], 'disagreements': []}
    for item in prompts:
        name, index = item['group'], item['index']
        target = PROBES[name][index][-1]
        pair = []
        passed = True
        for mode in ('text', 'voice'):
            row = results[mode, name, index]
            if any(row[k] != v for k, v in item.items()) or not isinstance(row['answer'], str):
                raise ValueError('Changed input or invalid answer')
            actual = row['answer'].strip()
            pair.append(actual)
            if (actual == target and not row.get('error') and
                    all(code == 200 for code in row['statuses'])):
                report[mode] += 1
            else:
                passed = False
                report['misses'].append([name, index, mode])
        if pair[0] != pair[1]:
            report['disagreements'].append([name, index])
        if passed:
            report['both'] += 1
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--report', action='store_true')
    args = parser.parse_args()
    if not args.report:
        with args.out.open('x') as output:
            subprocess.run(['node', str(Path(__file__).with_name('app_screen.cjs'))],
                           input=json.dumps(list(questions())), text=True, stdout=output, check=True)
    report = grade([json.loads(s) for s in args.out.read_text().splitlines()])
    print(json.dumps(report, indent=2))
    raise SystemExit(0 if report['both'] == report['perMode'] else 1)

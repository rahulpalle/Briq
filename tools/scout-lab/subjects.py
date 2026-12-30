"""Grade both original Scout question slices, without double-counting subgroups."""
import argparse
import json
from pathlib import Path

from paired import MODES, paired

SUBJECTS = ('date_understanding', 'gsm8k')
BREADTH = tuple(json.loads((Path(__file__).resolve().parents[2] /
                            'tests/scout-breadth-sources.json').read_text()))


def summarize(public, breadth):
    if len(BREADTH) != 19:
        raise ValueError('The reference requires 19 ten-question samples')
    if public.get('model') != 'local' or breadth.get('subset'):
        raise ValueError('The full local replay is required')
    paired(public, SUBJECTS, start=180, size=20)
    paired(breadth, BREADTH)
    records = public['rows'] + breadth['rows']
    by_key = {(row['mode'], row['name']): row for row in records}
    for row in records:
        if (type(row['total']) is not int or type(row['passed']) is not int
                or type(row['misses']) is not list):
            raise ValueError('Invalid counts')

    def count(names):
        missed = {mode: {(name, i) for name in names for i in by_key[mode, name]['misses']}
                  for mode in MODES}
        total = sum(by_key['text', name]['total'] for name in names)
        return {'perMode': total, **{m: total - len(missed[m]) for m in MODES},
                'both': total - len(missed['text'] | missed['voice']),
                'passDisagreements': sorted(missed['text'] ^ missed['voice'])}

    total = count(SUBJECTS + BREADTH)
    return {'pass': total['both'] == total['perMode'] == 230,
            'uniqueQuestions': total,
            'breadth': count(BREADTH),
            'subjects': {name: count((name,)) for name in SUBJECTS + BREADTH},
            'misses': {mode: {name: by_key[mode, name]['misses']
                              for name in SUBJECTS + BREADTH if by_key[mode, name]['misses']}
                       for mode in MODES},
            'recordedTurnFailures': sum(len(r.get('failures', [])) for r in records)}


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('public', type=Path)
    cli.add_argument('breadth', type=Path)
    args = cli.parse_args()
    report = summarize(json.loads(args.public.read_text()), json.loads(args.breadth.read_text()))
    print(json.dumps(report, indent=2))
    raise SystemExit(0 if report['pass'] else 1)

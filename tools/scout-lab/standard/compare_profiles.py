"""Score paired local profiles only after inference. Never emit keys or answers."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import csv, io, json, sys
from score_public import outcome, local

def compare(rows, data, directions, baseline, candidate, mode):
    if mode not in local or not rows:
        raise ValueError('Choose a nonempty bank and a supported mode.')
    inventory = {}
    for row in rows:
        index = row['i']
        if not 0 <= index < len(data) or index in inventory:
            raise ValueError('Repeated or invalid public row.')
        original = data[index]
        prompt = directions.format(**original) + '\n\n' + original['question']
        if row['input'] != prompt or sha256(prompt.encode()).hexdigest() != row['id']:
            raise ValueError('The prompt differs from the pinned evaluation input.')
        inventory[index] = row['id']

    def score(records, profile):
        results = {}
        for record in records:
            if record['mode'] != mode:
                continue
            index = record['i']
            if (index not in inventory or index in results or record['profile'] != profile
                    or record['source'] != inventory[index] or record['input'] != inventory[index]):
                raise ValueError('Unexpected profile, duplicate or changed input.')
            results[index] = outcome(record, data[index]['answer'])
        if results.keys() != inventory.keys():
            raise ValueError('Incomplete log. Resume the original run before comparing.')
        return results

    before = score(baseline, 'qwen35-9b-q6')
    after = score(candidate, 'qwen36-27b-q3')
    return dict(mode=mode, n=len(rows), baseline=Counter(before.values()), candidate=Counter(after.values()),
                gained=sum(before[i] != 'hit' and after[i] == 'hit' for i in inventory),
                lost=sum(before[i] == 'hit' and after[i] != 'hit' for i in inventory))

def report(source, directory, bank, mode):
    def pinned(name, digest):
        content = (source/name).read_bytes()
        if sha256(content).hexdigest() != digest:
            raise ValueError('Unexpected public dataset revision.')
        return content.decode()
    def log(suffix):
        file = directory/(bank+suffix+'-answers.jsonl')
        return [json.loads(line) for line in file.read_text().splitlines()]
    data = list(csv.DictReader(io.StringIO(pinned('omni.csv',
        '1e04603dafa3bd0d16d8151f07a5eb74c43d90c3a85d2fca120da2359174d02f'))))
    directions = pinned('aa.md','9590db711d360aa49c1aa86a71d234a7ae1715441eca5a1c3ad594e0522d954b')
    directions = directions.split('OMNISCIENCE_ANSWER_PROMPT = """')[1].split('"""')[0].strip()
    rows = json.loads((directory/(bank+'.json')).read_text())['rows']
    return compare(rows, data, directions, log(''), log('-27b'), mode)

if __name__ == '__main__':
    print(json.dumps(report(Path(sys.argv[1]), Path(sys.argv[2]), *sys.argv[3:]), indent=2))

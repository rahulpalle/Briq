"""Reproduce a constrained, non-official reading of public items, with no training data."""
from pathlib import Path
import csv
import hashlib
import json
import sys
import urllib.request

cache = Path(sys.argv[1])
cache.mkdir(mode=0o700, parents=True, exist_ok=True)
sources = {
    "science.json": ("https://datasets-server.huggingface.co/first-rows?dataset=openai%2Ffrontierscience&config=default&split=test","c5913eb331874417c0f7e2a91624fbd9c28595485b104f911149a4e9b7adb350"),
    "gd.json": ("https://datasets-server.huggingface.co/first-rows?dataset=openai%2Fgdpval&config=default&split=train","1ac88828e1c59bd55d029d4b4f2ca635bd2b44783fcac91f059487666e563ee1"),
    "qms.json": ("https://raw.githubusercontent.com/Yale-LILY/QMSum/main/data/ALL/jsonl/test.jsonl","6bcd428211260ad2efae3af76cbaf6a7f5ae4bb5e1e59c45a4b8e89539cb9208"),
    "mem.json": ("https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_oracle.json","821a2034d219ab45846873dd14c14f12cfe7776e73527a483f9dac095d38620c"),
    "tau.json": ("https://raw.githubusercontent.com/sierra-research/tau2-bench/main/data/tau2/domains/airline/tasks.json","ccd8ba737b4cc371415af70151187788f728d6108d0916e73bb4317b40542052"),
    "omni.csv": ("https://huggingface.co/datasets/ArtificialAnalysis/AA-Omniscience-Public/resolve/main/AA-Omniscience_dataset_public.csv","1e04603dafa3bd0d16d8151f07a5eb74c43d90c3a85d2fca120da2359174d02f")
}
def read(file):
    url,expected=sources[file]
    path=cache/file
    if not path.exists():
        with urllib.request.urlopen(url, timeout=90) as res:
            data=res.read(24000000)
        if hashlib.sha256(data).hexdigest()!=expected:
            raise ValueError("Different dataset snapshot for "+file)
        path.write_bytes(data)
    data=path.read_bytes()
    if hashlib.sha256(data).hexdigest()!=expected:
        raise ValueError("Different dataset snapshot for "+file)
    return data.decode()

rows=[]
def add(area, task, prompt, expected=None):
    assert 0 < len(prompt) <= 4000
    rows.append(dict(i=area,source=str(task),input=prompt,id=hashlib.sha256(prompt.encode()).hexdigest(),
                     target=expected,manual=expected is None))

# Select published humanities questions and numeric physics problems.
facts=list(csv.DictReader(read('omni.csv').splitlines()))
for j in (200,201,203,204,205,206,207,208):
    r=facts[j]
    add(7,r['question_id'], r['question']+' Give only the answer. If uncertain reply unknown.',r['answer'])
physics=json.loads(read("science.json"))['rows']
for j in (22,23,45,49):
    r=physics[j]['row']
    assert r['subject']=='physics'
    add(3,r['task_group_id'],r['problem'])
# Oracle context only. Drop annotation keys and supply no reference response.
memory=json.loads(read('mem.json'))
for j in (237,255,263,264,266,234):
    r=memory[j]
    evidence='\n'.join(m['role']+': '+m['content'] for s in r['haystack_sessions'] for m in s)
    add(14,r['question_id'],'Use only this earlier conversation as evidence.\n'+evidence+'\nQuestion: '+r['question']+' Return only the requested value or name.',r['answer'])
meetings=[json.loads(v) for v in read("qms.json").splitlines()]
for j,k in ((0,8),(1,5),(3,0)):
    s=meetings[j]
    q=s['specific_query_list'][k]
    lines=[t['speaker']+': '+t['content'] for a,b in q['relevant_text_span'] for t in s['meeting_transcripts'][int(a):int(b)+1]]
    add(17,f'{j}-{k}','Using this transcript excerpt, answer in at most two sentences.\n'+'\n'.join(lines)+'\n'+q['query'])
# Scenario comprehension, no simulator state mutation or private user data.
air=json.loads(read('tau.json'))
for j in (1,3):
    r=air[j]
    q=r['user_scenario']['instructions']
    add(13,r['id'],'An airline support case is described below. This is a simulation. Identify the first information lookup. Return only the tool name, either get_user_details or get_reservation_details.\n'+q['reason_for_call']+'\n'+q['known_info'],r['evaluation_criteria']['actions'][0]['name'])
# Text-only draft. File creation, expert quality and offline tool use are ungraded.
item=json.loads(read('gd.json'))['rows'][6]['row']
assert not item['reference_files']
add(8,item['task_id'],item['prompt'])
with (cache/"public.json").open('x') as f:
    json.dump(dict(rows=rows),f)
with (cache/"excerpts.json").open('x') as f:
    json.dump(dict(rows=[t for t in rows if t['i']==17]),f)
print('Prepared',len(rows),'public sample tasks')

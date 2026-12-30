"""Export one fixed, non-destructive WorkBench family and its peer results."""
import ast
import csv
import gzip
import hashlib
import json
import re
import sys
from pathlib import Path

src = Path(sys.argv[1])
assert hashlib.sha256(src.read_bytes()).hexdigest() == "6035fb112bbb4fb48cd56d643898cac43c42c2d11bc6d2bb0e595d8d31ea2216"
ids = {f"project_management-{i:03}" for i in range(10, 20)}
tasks, peers = {}, {}
with gzip.open(src, "rt", encoding="utf8") as stream:
    for row in csv.DictReader(stream):
        key = row["task_id"]
        if row["run_group"] != "revisited_2026" or row["tool_selection"] != "all" or key not in ids:
            continue
        assert row["ground_truth_version"] == "v2"
        action, = ast.literal_eval(row["ground_truth_actions"])
        match = re.fullmatch(r'project_management\.create_task\.func\(task_name="([^"]+)", board="([^"]+)", assigned_to_email="([^"]+)", due_date="([0-9-]+)", list_name="Backlog"\)', action)
        title, board, email, due = match.groups()
        # Briq has free-text assignees and a To do column. No address lookup.
        task = dict(id=key, group="backlog", input=row["task"], board=board, title=title,
                    owner=email.split(".")[0], due=due)
        assert tasks.setdefault(key, task) == task
        scores = peers.setdefault(row["model"], {})
        assert key not in scores
        scores[key] = int(row["correct"] == "True" and row["unwanted_side_effects"] == "False")
assert tasks.keys() == ids and len(peers) == 24 and all(p.keys() == ids for p in peers.values())
print(json.dumps(dict(tasks=list(tasks.values()), peers={m:sum(p.values()) for m,p in peers.items()})))

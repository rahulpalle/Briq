"""Score matching Scout application runs. No prompts or model outputs required."""
import argparse
import json
import math
from pathlib import Path

MODES = ("text", "voice")


def paired(run, expected, start=0, size=10):
    if run.get("localReasoning") is not True or run.get("model", "local") != "local":
        raise ValueError("Expected a local reasoning run")
    if run.get("requestDifferences"):
        raise ValueError("Modes sent different local reasoning requests")
    if run.get("start", 0) != start:
        raise ValueError("Mismatched sample offset")
    scores = {}
    for row in run["rows"]:
        key = row["mode"], row["name"]
        errors = row["misses"]
        if not set(row.get("failures", [])).issubset(errors):
            raise ValueError(f"Execution error counted as a pass {key}")
        if (key in scores or row["total"] != size or row.get("calls", 0) or
                any(type(i) is not int or i not in range(start, start + size) for i in errors) or
                len(errors) != len(set(errors)) or row["passed"] != size - len(errors)):
            raise ValueError(f"Invalid row {key}")
        scores[key] = set(errors)
    names = sorted(expected)
    if scores.keys() != {(mode, name) for name in names for mode in MODES}:
        raise ValueError("Missing or unexpected task or mode")
    counts = {mode: sum(size - len(scores[mode, name]) for name in names) for mode in MODES}
    either = sum(len(scores["text", name] | scores["voice", name]) for name in names)
    different = {name: sorted(scores["text", name] ^ scores["voice", name]) for name in names}
    return {"totalPerMode": size * len(names), "passed": counts,
            "bothPassed": size * len(names) - either,
            "passDisagreements": {name: ids for name, ids in different.items() if ids},
            "executionErrors": sum(len(r.get("failures", [])) for r in run["rows"])}


def changes(rows, reference):
    """Compare question ids so new misses cannot hide behind unrelated wins."""
    def misses(data):
        return {(r["mode"], r["name"], i) for r in data for i in r["misses"]}
    after, before = misses(rows), misses(reference)
    return {"newMisses": sorted(after - before), "recovered": sorted(before - after)}


def transfer(run):
    names = {"recall", "correction", "calendar", "calculation", "physics", "code", "history", "evidence"}
    expected = {(mode, name) for mode in MODES for name in names}
    starts = {mode: 0 for mode in MODES}
    complete = 0
    times = []
    if run["externalCalls"] != 0:
        raise ValueError("Expected local execution")
    for row in run["rows"]:
        key = row["firstMode"], row["name"]
        turns = row["turns"]
        if key not in expected or len(turns) != 2 or any(type(t["passed"]) is not bool for t in turns):
            raise ValueError(f"Invalid conversation {key}")
        expected.remove(key)
        complete += all(t["passed"] for t in turns)
        starts[key[0]] += sum(t["passed"] for t in turns)
        times.extend(t["ms"] for t in turns)
    if expected:
        raise ValueError("Incomplete conversation suite")
    times.sort()
    return {"passedByStartingMode": starts, "totalTurns": len(times), "completeConversations": complete,
            "totalConversations": len(run["rows"]), "p50ms": times[math.ceil(len(times)*.5)-1],
            "p95ms": times[math.ceil(len(times)*.95)-1]}


def passed(stats):
    return (stats["transfer"]["completeConversations"] == stats["transfer"]["totalConversations"]
            and all(not stats[key]["executionErrors"] and not stats[key]["passDisagreements"]
                    and stats[key]["bothPassed"] == stats[key]["totalPerMode"]
                    for key in ("breadth", "additional"))
            and not stats["breadth"].get("newMisses"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--reference", type=Path, help="Prior Scout audit JSON with the same breadth samples")
    args = parser.parse_args()
    folder = args.folder
    breadth = json.loads((Path(__file__).resolve().parents[2] / "tests/scout-breadth-sources.json").read_text())
    public = {"boolean_expressions", "multistep_arithmetic_two", "word_sorting",
              "object_counting", "date_understanding", "gsm8k"}
    def read(name):
        return json.loads((folder / (name + ".json")).read_text())
    batch = read("breadth")
    stats = {"transfer": transfer(read("transfer")),
             "breadth": paired(batch, breadth),
             "additional": paired(read("beyond"), public, start=100)}
    if args.reference:
        ref = json.loads(args.reference.read_text())["breadth"]
        # The initial report recorded the local configuration at the document level.
        paired({"localReasoning": True, **ref}, breadth)
        stats["breadth"].update(changes(batch["rows"], ref["rows"]))
    print(json.dumps(stats, indent=2))
    if not passed(stats):
        raise SystemExit(1)

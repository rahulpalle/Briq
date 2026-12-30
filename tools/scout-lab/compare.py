"""Check identical, complete evaluations before comparing candidate adapters."""
import argparse
import json
from pathlib import Path
from challenge import PROBES


def read(path, strict=False):
    expected = {(name, i): row[-1] for name, rows in PROBES.items() for i, row in enumerate(rows)}
    results = {}
    if len(expected) != 48:
        raise ValueError("Changed evaluation size")
    for row in json.loads(path.read_text()):
        if type(row["index"]) is not int or not isinstance(row["answer"], str) or row.get("error"):
            raise ValueError("Invalid index or answer")
        key = row["group"], row["index"]
        if key in results or key not in expected or expected[key] != row["expected"]:
            raise ValueError(f"Duplicate or mismatched case {key}")
        text = row["answer"].strip()
        results[key] = (text == expected[key] if strict else text.casefold() == expected[key].casefold())
    if results.keys() != expected.keys():
        raise ValueError("Incomplete evaluation")
    return results


def compare(base, candidate):
    scores = {}
    for name, items in PROBES.items():
        keys = [(name, i) for i in range(len(items))]
        scores[name] = {"base": sum(base[k] for k in keys), "candidate": sum(candidate[k] for k in keys),
                        "total": len(keys), "regressions": [i for k, i in keys if base[k, i] and not candidate[k, i]],
                        "gains": [i for k, i in keys if not base[k, i] and candidate[k, i]]}
    # This is only a screen for moving to broader evaluation, never a release approval.
    advance = len(candidate) == 48 and all(candidate.values())
    return {"base": sum(base.values()), "candidate": sum(candidate.values()), "total": len(base),
            "advanceToBroaderEvaluation": advance, "groups": scores}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("base", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--case-sensitive", action="store_true", help="Preserve case in all comparisons")
    args = parser.parse_args()
    report = compare(read(args.base, args.case_sensitive), read(args.candidate, args.case_sensitive))
    strict = read(args.candidate, strict=True)
    report["caseSensitiveCorrect"] = sum(strict.values())
    report["advanceToBroaderEvaluation"] = report["advanceToBroaderEvaluation"] and all(strict.values())
    print(json.dumps(report, indent=2))
    raise SystemExit(0 if report["advanceToBroaderEvaluation"] else 1)

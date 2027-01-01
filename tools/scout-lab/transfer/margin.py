"""Train a frozen-feature, pairwise ranking update on the 27B answer head.

Select only on held-out training families. Never fit on evaluation replies.
"""
import json
import sys
from pathlib import Path
import numpy as np
from fit import data, evaluate, metrics


def updates(batch, weights):
    x, labels = batch
    scale = np.linalg.norm(x, axis=1).mean()
    z = x / scale
    logits = x @ weights
    target = np.eye(4)[labels]
    # Penalize only mistakes or uncertain rankings. Keep the base scores on
    # high-confidence correct examples, bounding the residual with L2 decay.
    for margin in (0.5, 1.5):
        delta = np.zeros_like(weights)
        for step in range(1, 81):
            scores = logits + z @ delta
            rival = np.argmax(np.where(target, -np.inf, scores), axis=1)
            direction = target - np.eye(4)[rival]
            gap = np.sum(scores * direction, axis=1)
            loss = np.clip(margin-gap, 0, 1)
            delta = .985*delta + z.T @ (direction * loss[:, None]) / len(x)
            if step in (10, 30, 80):
                yield (margin, step), (delta / scale).astype(np.float32)


def train(folder, out):
    w = np.load(folder / "weights.npy", allow_pickle=False).astype(np.float64)
    x, y = data(folder, "train")
    errors = {}
    for group in range(6):
        keep = np.arange(len(y)) % 6 != group
        for key, delta in updates((x[keep], y[keep]), w):
            loss, correct = evaluate((x[~keep], y[~keep]), w+delta)
            scores = errors.setdefault(key, [0, 0.])
            scores[0] += int((~correct).sum())
            scores[1] += loss
    key = min(errors, key=errors.get)
    best = dict(updates((x, y), w))[key]
    val = metrics(data(folder, "validation"), w, best)
    report = dict(margin=key[0], steps=key[1], training=metrics((x, y), w, best),
                  validation=val, eligible=bool(val["gained"] and not val["lost"]
                  and val["trained_loss"] < val["base_loss"]))
    with (out / "margin_delta.npy").open("xb") as file:
        np.save(file, best, allow_pickle=False)
    with (out / "margin.json").open("x") as file:
        json.dump(report, file, indent=2, allow_nan=False)
    print(json.dumps(report))


if __name__ == "__main__":
    train(Path(sys.argv[1]), Path(sys.argv[2]))

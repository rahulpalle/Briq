"""Train a second residual with centered features and grouped cross-validation.

Do not open the first test partition. Candidate selection uses train folds.
Check the winner on validation and require a new blind test before any use.
"""

import json
import sys
from pathlib import Path

import numpy as np
from fit import data, evaluate, metrics


def centered_updates(batch, weights):
    x, y = batch
    # Remove the common direction shared by all prompts. Fold that projection
    # into the final update so that inference requires no fitted intercept.
    center = x.mean(axis=0)
    center /= np.linalg.norm(center)
    features = x - np.outer(x @ center, center)
    scale = np.linalg.norm(features, axis=1).mean()
    features /= scale
    initial = x @ weights
    targets = np.eye(4)[y]
    kernel = features @ features.T
    for decay in [0.1, 0.01, 0.001]:
        coef = np.zeros_like(targets)
        for step in range(1, 301):
            logits = initial + kernel @ coef
            probs = np.exp(logits - logits.max(axis=1, keepdims=True))
            probs /= probs.sum(axis=1, keepdims=True)
            coef -= 3 * ((probs - targets) / len(y) + decay * coef)
            if step in (5, 25, 100, 300):
                yield (decay, step), (features.T @ coef / scale).astype(np.float32)


def refit(folder):
    weights = np.load(folder / "weights.npy", allow_pickle=False).astype(np.float64)
    train = data(folder, "train")
    x, y = train
    # Training examples cycle through exactly six families.
    groups = np.arange(len(y)) % 6
    losses = {}
    for group in np.unique(groups):
        keep = groups != group
        for key, delta in centered_updates((x[keep], y[keep]), weights):
            loss, correct = evaluate((x[~keep], y[~keep]), weights + delta)
            scores = losses.setdefault(key, [0, 0.0])
            scores[0] += int((~correct).sum())
            scores[1] += loss / len(np.unique(groups))
    best = min(losses, key=losses.get)
    chosen = dict(centered_updates(train, weights))[best]
    with (folder / "centered_delta.npy").open("xb") as f:
        np.save(f, chosen, allow_pickle=False)
    validation = metrics(data(folder, "validation"), weights, chosen)
    report = {
        "decay": best[0],
        "steps": best[1],
        "cross_validation_errors": losses[best][0],
        "train": metrics(train, weights, chosen),
        "validation": validation,
        "eligible_for_new_blind_test": validation["gained"] > 0
        and not validation["lost"]
        and validation["trained_loss"] < validation["base_loss"],
    }
    with (folder / "refit.json").open("x") as f:
        json.dump(report, f, indent=2, allow_nan=False)
    print(json.dumps(report))


if __name__ == "__main__":
    refit(Path(sys.argv[1]))

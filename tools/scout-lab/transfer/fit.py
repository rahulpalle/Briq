"""Fit a regularized, four-token residual on the 27B output layer only."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from features import samples


def data(folder, partition):
    rows = [(text, label) for split, text, label in samples() if split == partition]
    x = np.stack(
        [
            np.load(
                folder / (hashlib.sha256(text.encode()).hexdigest() + ".npy"), allow_pickle=False
            )
            for text, _ in rows
        ]
    ).astype(np.float64)
    if x.shape != (len(rows), 5120) or not np.isfinite(x).all():
        raise ValueError("Invalid embedding")
    return x, np.array([label for _, label in rows])


def evaluate(batch, weights):
    x, y = batch
    values = x @ weights
    values -= values.max(axis=1, keepdims=True)
    logprobs = values - np.log(np.exp(values).sum(axis=1, keepdims=True))
    return -float(logprobs[np.arange(len(y)), y].mean()), values.argmax(1) == y


def metrics(batch, weights, delta):
    before, old = evaluate(batch, weights)
    after, new = evaluate(batch, weights + delta)
    return dict(
        n=len(old),
        before=int(old.sum()),
        after=int(new.sum()),
        gained=int((new & ~old).sum()),
        lost=int((old & ~new).sum()),
        base_loss=before,
        trained_loss=after,
    )


def fit(folder):
    weights = np.load(folder / "weights.npy", allow_pickle=False).astype(np.float64)
    if weights.shape != (5120, 4) or not np.isfinite(weights).all():
        raise ValueError("Invalid projection")
    train, validation = (data(folder, name) for name in ("train", "validation"))
    x, y = train
    scale = np.linalg.norm(x, axis=1).mean()
    z = x / scale
    targets = np.eye(4)[y]
    initial = x @ weights
    update = np.zeros_like(weights)
    best_key = None
    for step in range(1, 401):
        logits = initial + z @ update
        probs = np.exp(logits - logits.max(axis=1, keepdims=True))
        probs /= probs.sum(axis=1, keepdims=True)
        grad = z.T @ (probs - targets) / len(y) + 0.001 * update
        update -= 3 * grad
        if step in (1, 5, 10, 25, 50, 100, 200, 400):
            delta = (update / scale).astype(np.float32)
            loss, correct = evaluate(validation, weights + delta)
            key = (-int(correct.sum()), loss)
            if best_key is None or key < best_key:
                best_key, chosen, epoch = key, delta, step
    # The test partition is opened only after the selected weights are fixed.
    with (folder / "choice_delta.npy").open("xb") as f:
        np.save(f, chosen, allow_pickle=False)
    report = {
        "steps": epoch,
        "modified_output_tokens": list("ABCD"),
        "train": metrics(train, weights, chosen),
        "validation": metrics(validation, weights, chosen),
        "test": metrics(data(folder, "test"), weights, chosen),
    }
    report["eligible_for_further_trial"] = all(
        report[name]["gained"] > 0
        and not report[name]["lost"]
        and report[name]["trained_loss"] < report[name]["base_loss"]
        for name in ("validation", "test")
    )
    with (folder / "fit.json").open("x") as f:
        json.dump(report, f, indent=2, allow_nan=False)
    print(json.dumps(report))


if __name__ == "__main__":
    fit(Path(sys.argv[1]))

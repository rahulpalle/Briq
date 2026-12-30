"""Train only four rows of the Qwen3.5 answer projection on a frozen trunk.

Local experiment only. Never use this head for free text or non-A–D outputs.
The base projection stays immutable. An adapter is selected on training data
only and must improve on two untouched splits before a browser trial.
"""
import argparse
import hashlib
import json
import os
import re
import time
from pathlib import Path

import numpy as np

SYSTEM = "Choose the single best answer. Return only its letter."


def digest(data):
    return hashlib.sha256(data).hexdigest()


def inputs(directory):
    groups = {}
    manifest = json.loads((directory / "manifest.json").read_text())
    seen = set()
    for split in ("train", "check", "dev"):
        original = (directory / (split + ".jsonl")).read_bytes()
        assert digest(original) == manifest["splits"][split]["sha256"]
        rows = [json.loads(x) for x in original.splitlines()]
        assert len(rows) == manifest["splits"][split]["count"] > 0
        for r in rows:
            assert r["id"] == digest(r["input"].encode())
            assert r["id"] not in seen and r["y"] in range(4)
            seen.add(r["id"])
        groups[split] = rows
    return groups


def rotate_training(groups):
    # Only rotate independent alternatives on training items. Any reference
    # to a position, label or combination leaves the original untouched.
    result = {**groups, 'train': list(groups['train'])}
    for row in groups['train']:
        parts = row['input'].split('\nOptions:\n')
        if len(parts) != 2:
            continue
        question, block = parts
        rows = block.split('\n')
        if len(rows) != 4 or any(not r.startswith(f"({c}) ") for c, r in zip('ABCD', rows)):
            continue
        choices = [r[4:] for r in rows]
        source = ' '.join([question, *choices])
        if re.search(r'\b(?:above|below|former|latter|preceding|following options|first option|last option|both|neither|either|choices? [a-d]|options? [a-d])\b', source, re.I):
            continue
        if re.search(r'\([a-dA-D]\)|\b[B-D]\b|\bA\s+(?:and|or|only)\b', source):
            continue
        for shift in (1, 2, 3):
            rotated = choices[shift:] + choices[:shift]
            prompt = question + '\nOptions:\n' + '\n'.join(f'({c}) {t}' for c,t in zip('ABCD',rotated))
            new_y = (row['y'] - shift) % 4
            assert rotated[new_y] == choices[row['y']]
            result['train'].append(dict(row, input=prompt, y=new_y, id=digest(prompt.encode())))
    return result


def encode(groups, directory, dest):
    import mlx.core as mx
    from mlx_lm import load
    os.environ["HF_HUB_OFFLINE"] = "1"
    model, tokenizer = load(str(directory), tokenizer_config={"trust_remote_code": False})
    lm = model.language_model
    ids = [tokenizer.encode(c, add_special_tokens=False) for c in "ABCD"]
    assert all(len(t) == 1 for t in ids)
    choice = mx.array([t[0] for t in ids])
    encoded = []
    for rows in groups.values():
        for row in rows:
            messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": row["input"]}]
            tokens = tokenizer.apply_chat_template(messages, add_generation_prompt=True, tokenize=True, enable_thinking=False)
            if hasattr(tokens, "input_ids"):
                tokens = tokens.input_ids
            assert 0 < len(tokens) <= 4096 and isinstance(tokens[0], int)
            encoded.append(tokens)
    # Right padding after the requested position cannot affect a causal model.
    # Gather the actual last prompt token, never a pad token.
    order = sorted(range(len(encoded)), key=lambda i: len(encoded[i]))
    features = np.zeros((len(order), lm.args.hidden_size), dtype=np.float32)
    scores = np.zeros((len(order), 4), dtype=np.float32)
    start = time.monotonic()
    for k in range(0, len(order), 4):
        idx = order[k:k + 4]
        batch = [encoded[i] for i in idx]
        width = max(map(len, batch))
        tokens = mx.array([t + [0] * (width - len(t)) for t in batch])
        last = mx.array([len(t) - 1 for t in batch])
        hidden = lm.model(tokens)[mx.arange(len(idx)), last]
        logits = lm.lm_head(hidden)[:, choice]
        features[idx] = np.array(hidden.astype(mx.float32))
        scores[idx] = np.array(logits.astype(mx.float32))
        if k % 20 == 0:
            print("Extracted", k+len(idx), "of",len(order), "elapsed", round(time.monotonic()-start, 1), flush=True)
    assert np.isfinite(features).all() and np.isfinite(scores).all()
    np.savez(dest / "features.npz", hidden=features, logits=scores, token_ids=np.array(ids).flatten())
    return features, scores


def probability(logits):
    v = np.exp(logits - logits.max(axis=1, keepdims=True))
    return v / v.sum(axis=1, keepdims=True)


def train(x, logits, y, steps=100):
    # Regularized multinomial regression with the base logits as offset.
    # Restrict updates to the span of the training activations. No lookup
    # table or retrieval corpus is needed for inference.
    x = x.astype(np.float64)
    scale = np.sqrt(np.mean(np.sum(x ** 2, axis=1)))
    assert 0 < scale < np.inf
    x = x / scale
    w = np.zeros((x.shape[1], 4))
    targets = np.eye(4)[y]
    gram = x @ x.T
    penalty = 0.25
    lr = 1 / (0.5 * np.linalg.eigvalsh(gram)[-1] + penalty)
    for _ in range(steps):
        grad = x.T @ (probability(logits + x @ w) - targets) + penalty * w
        w -= lr * grad
    return (w / scale).astype(np.float32)


def metrics(z, y):
    p = probability(z)[np.arange(len(y)), y]
    return {"count": len(y), "correct": int(np.sum(z.argmax(axis=1) == y)),
            "log_loss": round(float(-np.log(np.maximum(p, 1e-30)).mean()), 5)}


def assess(groups, x, z, dest):
    n = len(groups["train"])
    y = np.array([r["y"] for rows in groups.values() for r in rows])
    assert len(x) == len(z) == len(y)
    delta = train(x[:n], z[:n], y[:n])
    assert np.isfinite(delta).all()
    np.save(dest / "choice_delta.npy", delta, allow_pickle=False)
    report = {"trainable": delta.size, "shape": list(delta.shape), "splits": {}}
    k = 0
    for split, rows in groups.items():
        idx = slice(k, k + len(rows))
        before, after = z[idx], z[idx] + x[idx] @ delta
        report["splits"][split] = {"base": metrics(before, y[idx]), "candidate": metrics(after, y[idx])}
        k += len(rows)
    report["eligible_for_trial"] = all(
        s["candidate"]["correct"] > s["base"]["correct"] and
        s["candidate"]["log_loss"] < s["base"]["log_loss"]
        for key, s in report["splits"].items() if key != "train")
    (dest / "metrics.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("model", type=Path)
    parser.add_argument("data", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument('--rotate', action='store_true')
    args = parser.parse_args()
    dataset = inputs(args.data)
    if args.rotate:
        dataset = rotate_training(dataset)
    print('Example counts', {s: len(r) for s, r in dataset.items()}, flush=True)
    args.out.mkdir(mode=0o700)
    features, logits = encode(dataset, args.model, args.out)
    assess(dataset, features, logits, args.out)

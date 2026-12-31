"""Offline mistake replay for a pinned four-token output projection.

Inputs are verified training data, never user conversations or exam outcomes.
The cache is a frozen feature extraction from the original Qwen 4-bit model.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from fit_choice_head import digest, inputs, metrics, probability


def fit(hidden, logits, y, rounds=6):
    x = hidden.astype(np.float64)
    scale = np.sqrt(np.mean(np.sum(x*x, axis=1)))
    if not 0 < scale < np.inf:
        raise ValueError("Invalid training features")
    x /= scale
    gram = x @ x.T
    penalty = 0.25
    rate = 1 / (2 * np.linalg.eigvalsh(gram)[-1] + penalty)
    target = np.eye(4)[y]
    coef = np.zeros_like(target)
    memory = np.zeros(len(y))
    history = []
    for _ in range(rounds):
        z = logits + gram @ coef
        missed = z.argmax(axis=1) != y
        memory = np.minimum(3, 0.6*memory + missed)
        weights = (1 + memory)[:, None]
        for _ in range(60):
            grad = weights * (probability(logits + gram @ coef) - target) + penalty*coef
            coef -= rate*grad
        history.append(dict(replayed=int(missed.sum()), **metrics(logits + gram @ coef, y)))
    return (x.T @ coef / scale).astype(np.float32), history


def safe_scale(x, logits, y, delta):
    # A deployment candidate cannot sacrifice a previously correct training
    # decision. Choose the largest geometric step with zero such regressions.
    protected = logits.argmax(axis=1) == y
    for strength in (1., .5, .25, .125, .0625, .03125):
        after = (logits + x @ (delta*strength)).argmax(axis=1)
        if np.all(after[protected] == y[protected]):
            return strength
    return 0.


def preserve_answers(x, logits, y, delta):
    # Project the error update off the span of all previously correct training
    # activations. This protects their logits before the discrete no-loss gate.
    anchors = x[logits.argmax(axis=1) == y].astype(np.float64)
    if not len(anchors):
        return delta
    change = anchors @ delta
    coefficients = np.linalg.lstsq(anchors @ anchors.T, change, rcond=1e-10)[0]
    return (delta - anchors.T @ coefficients).astype(np.float32)


def preserve_margins(x, logits, y, delta):
    """Project the training update onto constraints for correct decisions.

    Leave the other three logits free to move. Each constraint has a normal
    with just two nonzero columns, so only a scalar dual variable is needed.
    """
    w = delta.astype(np.float64, copy=True)
    if not np.isfinite(w).all():
        raise ValueError("Invalid correction")
    anchors = np.flatnonzero(logits.argmax(axis=1) == y)
    a = x[anchors].astype(np.float64)
    z = logits[anchors].astype(np.float64)
    best = y[anchors]
    norms = np.sum(a*a, axis=1)
    gaps = z[np.arange(len(z)), best, None] - z
    # Keep at least 0.1 logit of the original lead, or the original gap
    # for narrower margins. Give ties a small numerical cushion.
    floor = np.clip(gaps, 1e-4, .1)
    dual = np.zeros_like(z)
    for _ in range(80):
        largest = 0.
        for i, right in enumerate(best):
            if not norms[i]:
                continue
            for other in range(4):
                if other == right:
                    continue
                movement = a[i] @ (w[:, right] - w[:, other])
                violation = floor[i, other] - gaps[i, other] - movement
                change = max(-dual[i, other], violation / (2*norms[i]))
                if change:
                    dual[i, other] += change
                    adjustment = change*a[i]
                    w[:, right] += adjustment
                    w[:, other] -= adjustment
                    largest = max(largest, abs(change)*2*norms[i])
        if largest < 1e-6:
            break
    # The existing discrete safe_scale check still runs after conversion.
    return w.astype(np.float32)


def evaluate(groups, x, z, protect=True, project=False, margins=False):
    n = len(groups['train'])
    if len(x) != len(z) or len(x) != sum(map(len, groups.values())) or z.shape[1] != 4:
        raise ValueError("Misaligned training cache")
    delta, history = fit(x[:n], z[:n], np.array([r['y'] for r in groups['train']]))
    if not np.isfinite(delta).all():
        raise ValueError("Invalid output projection")
    if project:
        delta = preserve_answers(x[:n], z[:n], np.array([r['y'] for r in groups['train']]), delta)
    if margins:
        if project or not protect:
            raise ValueError('Margin projection requires the discrete training gate')
        delta = preserve_margins(x[:n], z[:n], np.array([r['y'] for r in groups['train']]), delta)
    strength = safe_scale(x[:n], z[:n], np.array([r['y'] for r in groups['train']]), delta) if protect else 1.
    delta *= strength
    report = dict(projected=project, trainable=delta.size, shape=list(delta.shape), rounds=history, scale=strength, splits={})
    if margins:
        report['margin_projection'] = True
    k = 0
    for name, rows in groups.items():
        idx = slice(k, k + len(rows))
        y = np.array([r['y'] for r in rows])
        base, after = z[idx], z[idx] + x[idx] @ delta
        original, candidate = base.argmax(axis=1) == y, after.argmax(axis=1) == y
        report['splits'][name] = dict(base=metrics(base,y), candidate=metrics(after,y),
            gained=int((candidate & ~original).sum()), lost=int((original & ~candidate).sum()))
        k += len(rows)
    report['eligible_for_trial'] = report['splits']['train']['lost'] == 0 and all(
        s['gained'] > 0 and not s['lost'] and s['candidate']['log_loss'] < s['base']['log_loss']
        for s in (report['splits']['check'],report['splits']['dev']))
    return delta, report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    parser.add_argument('dest', type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--unscaled', action='store_true')
    mode.add_argument('--project', action='store_true')
    mode.add_argument('--margins', action='store_true')
    args = parser.parse_args()
    data, features = args.cache/'sets', args.cache/'head'/'features.npz'
    if (digest((data/'manifest.json').read_bytes()) != 'ec54018c7445d0bb3c1d194463f5eca6fddc39ad64349176d2fc4201d2a0a751'
            or digest(features.read_bytes()) != '3a911bd114cd85c8e70f53c4acd8c42da9d7e506233d53b02a4c6fc5c9138046'):
        raise ValueError("Expected the frozen feature and split pair")
    if not __debug__:
        raise RuntimeError('Input integrity checks require assertions')
    cache = np.load(features, allow_pickle=False)
    delta, report = evaluate(inputs(data), cache['hidden'], cache['logits'], protect=not args.unscaled,
                             project=args.project, margins=args.margins)
    args.dest.mkdir(mode=0o700)
    np.save(args.dest/'choice_delta.npy', delta, allow_pickle=False)
    if args.margins:
        report['correction_sha256'] = digest((args.dest/'choice_delta.npy').read_bytes())
    np.savez(args.dest/'features.npz', token_ids=cache['token_ids'])
    (args.dest/'metrics.json').write_text(json.dumps(report, indent=2)+'\n')
    print(json.dumps(report))


if __name__ == '__main__':
    main()

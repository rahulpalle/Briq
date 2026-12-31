"""Offline A-D diagnostic on the same questions used by the browser.

Run after the adaptive correction is frozen. The model receives only the
questions. Each input has one forward pass, shared by both projections.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import numpy as np
from fit_choice_head import digest, encode, inputs, metrics


def questions(root, stage, labels=False):
    manifest = json.loads((root/stage/'manifest.json').read_text())
    script = """
    const {generate}=require('./tests/scout-branch-transfer.cjs')
    const tasks=generate(Number(process.argv[1]))
    const hash=require('node:crypto').createHash('sha256').update(JSON.stringify(tasks)).digest('hex')
    require('node:assert/strict').equal(hash,process.argv[2])
    console.log(JSON.stringify(tasks.map(q=>process.argv[3]==='keys' ? q.target : {input:q.input})))
    """
    data = json.loads(subprocess.check_output(['node','-e',script,str(manifest['seed']),manifest['hash'],
                                               'keys' if labels else 'inputs']))
    if len(data) != 100:
        raise ValueError("Missing code questions")
    return data


def paired(logits, updated, y):
    if logits.shape != updated.shape or logits.shape != (len(y),4):
        raise ValueError("Incomplete outputs")
    if not (np.isfinite(logits).all() and np.isfinite(updated).all()):
        raise ValueError("Nonfinite outputs")
    a, b = logits.argmax(axis=1)==y, updated.argmax(axis=1)==y
    return dict(base=metrics(logits,y), candidate=metrics(updated,y),
                gained=int((~a & b).sum()), lost=int((a & ~b).sum()))


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('cache',type=Path)
    cli.add_argument('root',type=Path)
    args = cli.parse_args()
    if not __debug__ or not (args.cache/'mlx/config.json').is_file():
        raise RuntimeError('Requires the local model and enabled input checks')
    os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',HF_HUB_DISABLE_TELEMETRY='1')
    candidate = args.root/'candidate'
    training = json.loads((candidate/'metrics.json').read_text())
    weights = candidate/'choice_delta.npy'
    if digest(weights.read_bytes()) != training['correction_sha256'] or not training['margin_projection']:
        raise ValueError('Unverified candidate')
    delta = np.load(weights,allow_pickle=False)
    if delta.shape != (4096,4) or not np.isfinite(delta).all():
        raise ValueError('Invalid choice correction')
    prompts = {k:questions(args.root,k) for k in ('after','holdout')}
    stem = lambda row: ''.join(row['input'].split('\nOptions:')[0].lower().split())
    seen = {stem(r) for split in inputs(args.cache/'sets').values() for r in split}
    for rows in prompts.values():
        for r in rows:
            if set(r) != {'input'} or stem(r) in seen:
                raise ValueError('Repeated or labelled input')
            seen.add(stem(r))
    out = args.root/'model-screen'
    out.mkdir(mode=0o700)
    x, z = encode(prompts, args.cache/'mlx', out)
    with np.load(out/'features.npz',allow_pickle=False) as a, np.load(candidate/'features.npz',allow_pickle=False) as b:
        np.testing.assert_array_equal(a['token_ids'],b['token_ids'])
    updated = z+x@delta
    if z.shape != (200,4):
        raise ValueError('Missing outputs')
    results = {}
    for i,stage in enumerate(prompts):
        labels = questions(args.root,stage,True)
        y = np.array([['(A)','(B)','(C)','(D)'].index(label) for label in labels])
        part = slice(100*i,100*(i+1))
        results[stage] = paired(z[part],updated[part],y)
    report = dict(scope='Frozen 4-bit model, four answer tokens, no calculator or browser',
                  training=training, fresh=results, enabled=False)
    (out/'metrics.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(results))


if __name__ == '__main__':
    main()

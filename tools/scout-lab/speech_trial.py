"""Offline, isolated-word diagnostic. Never dispatch commands or edit a transcript."""
import argparse
import base64
import json
from pathlib import Path
import subprocess
import numpy as np

LABELS = ['down','go','left','no','off','on','right','stop','up','yes','_unknown_']
# 32 mel bands. Align the energy centroid to reduce silence variation.
freq = np.linspace(0, 8000, 257)
edges = np.geomspace(700+90,700+7600,34)-700
filters = np.maximum(0, np.minimum((freq[:,None]-edges[:-2]) / (edges[1:-1]-edges[:-2]),
                                  (edges[2:]-freq[:,None]) / (edges[2:]-edges[1:-1])))
window = np.hanning(400)


def features(pcm):
    x = np.frombuffer(base64.b64decode(pcm,validate=True),dtype='<i2').astype(float)
    y = x[1:] - .965*x[:-1]
    frames = np.lib.stride_tricks.sliding_window_view(y,400)[::160]
    mel = abs(np.fft.rfft(frames*window,512))**2 @ filters
    energy = mel.sum(axis=1)
    power = np.maximum(0,energy-np.median(energy)*1.5)**.45
    center = np.average(np.arange(len(power)), weights=power+1e-8)
    f = np.log(np.maximum(mel, 1))
    # Suppress stationary noise estimated within the current clip.
    f = np.maximum(0, f-np.percentile(f,15,axis=0)-.4)
    blocks = np.clip(int(round(center))+np.arange(-45,45),0,len(f)-1)
    a = f[blocks].reshape(30,3,32).mean(axis=1)
    a -= a.mean(axis=0)
    return (a / (np.linalg.norm(a)+1e-8)).ravel().astype('f')


def collect(holdout):
    cmd=['node','tests/scout-speech.cjs','--stream-capture','--room']
    if holdout:
        cmd.append('--holdout')
    inputs, labels, keys, speakers = [], [], [], set()
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as p:
        for line in p.stdout:
            row=json.loads(line)
            speakers.add(row['speaker'])
            keys.append(row['id'])
            labels.append(row['label'])
            inputs.append(features(row['pcm']) if row['pcm'] else None)
    if p.returncode or len(set(keys))!=len(keys) or len(keys)<2000:
        raise ValueError('Incomplete or duplicate capture set')
    return inputs, np.array(labels), keys, speakers


def train(x,y):
    target=np.eye(len(LABELS),dtype='f')[[LABELS.index(s) for s in y]]
    gram=np.exp(4*(x@x.T-1))
    weights=np.ones(len(y),dtype='f')
    for _ in range(2):
        # Leave-one-out residuals identify poorly supported training examples.
        regularized=gram+np.diag(.12/weights)
        inv=np.linalg.inv(regularized)
        alpha=inv@target
        loo=target-alpha/np.diag(inv)[:,None]
        weights=1+(loo.argmax(axis=1)!=target.argmax(axis=1)).astype('f')
    # Calibrate on leave-one-out training scores alone. A false interruption
    # costs more than asking for clarification. Never reinterpret a rejection
    # as another command, especially an approval.
    stop = LABELS.index('stop')
    gap = loo[:,stop] - np.delete(loo, stop, axis=1).max(axis=1)
    threshold = max(0., float(gap[y != 'stop'].max()))
    return alpha, threshold


def main():
    cli=argparse.ArgumentParser()
    cli.add_argument('reference',type=Path)
    cli.add_argument('out',type=Path)
    args=cli.parse_args()
    args.out.mkdir(mode=0o700)
    inputs,y,keys,speakers=collect(False)
    idx=[i for i,v in enumerate(inputs) if v is not None and y[i] in LABELS]
    x=np.stack([inputs[i] for i in idx])
    alpha,threshold=train(x,y[idx])
    np.savez(args.out/'kernel.npz', x=x,alpha=alpha,labels=LABELS,stop_margin=threshold)
    tests,t,ids,other=collect(True)
    if speakers & other or set(keys)&set(ids):
        raise ValueError('Speaker overlap')
    pred=np.full(len(ids),'_silence_',dtype='<U12')
    heard=[i for i,v in enumerate(tests) if v is not None]
    scores=np.exp(4*(np.stack([tests[i] for i in heard])@x.T-1))@alpha
    pred[heard]=np.array(LABELS)[scores.argmax(axis=1)]
    raw=pred.copy()
    stop=LABELS.index('stop')
    margin=scores[:,stop]-np.delete(scores,stop,axis=1).max(axis=1)
    rejected=(pred[heard]=='stop') & (margin<=threshold)
    pred[np.asarray(heard)[rejected]]='_uncertain_'
    reference={r['id']:r for r in map(json.loads,args.reference.read_text().splitlines())}
    matched=np.array([i for i,k in enumerate(ids) if k in reference])
    if len(matched)!=458 or len(matched)!=len(reference) or any(reference[ids[i]]['label']!=t[i] for i in matched):
        raise ValueError('Mismatched speech reference')
    correct=pred==t
    old=np.array([reference[ids[i]]['correct'] for i in matched],dtype=bool)
    now=correct[matched]
    stats=dict(train=len(x),speakers=[len(speakers),len(other)],matched=len(matched),
        base=int(old.sum()),candidate=int(now.sum()),gains=int(sum(~old & now)),losses=int(sum(old & ~now)),
        raw_false_stop=int(sum((raw=='stop') & (t!='stop'))),
        raw_true_stop=int(sum((raw=='stop') & (t=='stop'))),
        stop_margin=threshold,abstentions=int(rejected.sum()),
        false_stop=int(sum((pred=='stop') & (t!='stop'))),
        by_word={k:[int(sum(correct & (t==k))),int(sum(t==k))] for k in sorted(set(t))})
    print(json.dumps(stats))
    (args.out/'metrics.json').write_text(json.dumps(stats,indent=2)+'\n')


if __name__=='__main__':
    main()

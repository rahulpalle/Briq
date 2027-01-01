"""Fit a small transcript sentence ranker using training features only."""
import json, sys
from pathlib import Path
import numpy as np
from sklearn.ensemble import GradientBoostingRegressor

root=Path(sys.argv[1])
data=np.loadtxt((line.strip()[1:-1] for line in (root/'features.jsonl').open()),delimiter=',',dtype=np.float32)
assert data.shape[1]==24 and np.isfinite(data).all()
print('Sentence examples',len(data),flush=True)
profiles={
    'original':dict(max_depth=4,learning_rate=.09,min_samples_leaf=48,subsample=.27),
    'candidate':dict(max_depth=5,learning_rate=.10,min_samples_leaf=64,subsample=.60),
}
profile=sys.argv[2] if len(sys.argv)>2 else 'original'
reg=GradientBoostingRegressor(n_estimators=64,random_state=7118,**profiles[profile])
reg.fit(data[:,:-1],data[:,-1])
trees=[]
for est in reg.estimators_[:,0]:
    t=est.tree_
    trees.append([round(float(t.value[i,0,0])*reg.learning_rate,8) if t.children_left[i]<0 else
      [int(t.feature[i]),round(float(t.threshold[i]),7),int(t.children_left[i]),int(t.children_right[i])] for i in range(t.node_count)])
model={'base':float(reg.init_.constant_.item()),'trees':trees}
with (root/'model.json').open('x') as f:
    json.dump(model,f,separators=(',',':'))
print('Trees',len(trees))

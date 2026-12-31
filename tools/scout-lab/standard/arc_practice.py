"""Offline ARC-AGI-3 public environment experiment. Separate from Scout language scores."""
from pathlib import Path
from collections import Counter
import logging
import json
import sys
import random
import numpy as np
import arc_agi
from arcengine import GameAction


def centers(grid):
    # Only observe the rendered colors. Sample interior pixels of connected objects.
    found=np.zeros_like(grid,dtype=bool)
    points=[]
    for row,col in zip(*np.where(np.ones_like(grid))):
        if found[row,col]:
            continue
        color=grid[row,col]
        found[row,col]=True
        stack=[(int(row),int(col))]
        cells=[]
        while stack:
            y,x=stack.pop()
            cells.append((x,y))
            for u,v in ((x-1,y),(x+1,y),(x,y-1),(x,y+1)):
                if 0<=u<64 and 0<=v<64 and not found[v,u] and grid[v,u]==color:
                    found[v,u]=True
                    stack.append((v,u))
        if len(cells)>1300:
            continue
        a,b=np.mean(cells,axis=0)
        center=min(cells,key=lambda p:(p[0]-a)**2+(p[1]-b)**2)
        points.append(center)
    return points


class Explorer:
    """Visits and action effects are learned only within the current game."""
    def __init__(self,seed,adaptive):
        self.rng=random.Random(seed)
        self.adaptive=adaptive
        self.visits=Counter()
        self.stalls=Counter()
        self.coord=[]
        self.last=None
        self.streak=0
        self.clicks=0

    def choose(self,frame,available):
        rng=self.rng
        moves=[(a,0,0) for a in available if a not in (0,6,7)]
        if 6 in available:
            if self.adaptive and (not self.coord or self.clicks%15==0):
                self.coord=centers(frame)
            moves.extend((6,x,y) for x,y in self.coord)
            moves.append((6,rng.randrange(64),rng.randrange(64)))
        if not moves:
            moves=[(a,0,0) for a in available if a!=0]
        if not self.adaptive:
            return rng.choice(moves)
        key=frame[::2,::2].tobytes()
        def weight(move):
            a,x,y=move
            w=rng.random()-self.visits[key,move]*1.3-self.stalls[move]*.25
            if self.last and a in (1,2,3,4):
                if a==self.last[0] and self.streak<5:
                    w+=.32
                if a=={1:2,2:1,3:4,4:3}.get(self.last[0]):
                    w-=.45
            return w
        return max(moves,key=weight)

    def learn(self,old,move,new):
        self.visits[old[::2,::2].tobytes(),move]+=1
        if move[0]==6:
            self.clicks+=1
        if np.array_equal(old,new):
            self.stalls[move]+=1
            self.last=None
        else:
            self.streak=self.streak+1 if self.last==move else 1
            self.last=move


def run(policy,seed,budget):
    logging.disable(logging.CRITICAL)
    env=arc_agi.Arcade(operation_mode=arc_agi.OperationMode.OFFLINE)
    ids=json.loads(Path('public.json').read_text())
    assert sorted(t.game_id for t in env.get_environments())==ids
    file=Path(f'{policy}-{seed}-{budget}.jsonl')
    with file.open('x') as log:
        for idx,gid in enumerate(ids):
            solver=Explorer(seed+idx,policy=='adaptive')
            last=0
            result=dict(game=gid,levels=0,steps=0,resets=0)
            try:
                game=env.make(gid,seed=seed)
                state=game.reset()
                for step in range(budget):
                    if state.state.name=='WIN':
                        break
                    if state.state.name=='GAME_OVER':
                        result['resets']+=1
                        state=game.reset()
                        continue
                    grid=state.frame[-1].copy()
                    move=solver.choose(grid,state.available_actions)
                    action,x,y=move
                    state=game.step(GameAction.from_id(action),data={'x':x,'y':y} if action==6 else {})
                    result['steps']+=1
                    solver.learn(grid,move,state.frame[-1])
                    result['levels']=max(result['levels'],state.levels_completed)
                result['win']=state.state.name=='WIN'
            except Exception as e:
                result['error']=type(e).__name__
            print(json.dumps(result),file=log,flush=True)
    card=env.close_scorecard()
    with Path(f'score-{policy}-{seed}-{budget}.json').open('x') as out:
        json.dump(dict(score=card.score,environments=[dict(game=r.id,score=r.score,levels=r.levels_completed)
                  for r in card.environments]),out)
    print('Games',len(card.environments),'score',card.score)

if __name__=='__main__':
    policy,seed,budget=sys.argv[1:]
    assert policy in ('random','adaptive')
    run(policy,int(seed),int(budget))

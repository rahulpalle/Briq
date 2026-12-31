"""Public LS20 environment only. No submission or model credential in this process."""
import json
import sys
protocol=sys.stdout
sys.stdout=sys.stderr
import arc_agi
from arcengine import GameAction

arc=arc_agi.Arcade(operation_mode=arc_agi.OperationMode.OFFLINE)
game=arc.make('ls20-9607627b')
if not game:
    raise RuntimeError("Download LS20 with ARC-AGI 0.9.10 before running the offline evaluation")
for line in sys.stdin:
    cmd=json.loads(line)
    if cmd=='reset':
        state=game.reset()
    else:
        assert isinstance(cmd,str) and 1<=len(cmd)<=3 and set(cmd)<=set('1234')
        for digit in cmd:
            state=game.step(getattr(GameAction,'ACTION'+digit))
            if state.state.name!='NOT_FINISHED':
                break
    image=state.frame[-1]
    assert image.shape==(64,64)
    # Only a lossy grid of observations goes to the language model.
    grid=[''.join(format(int(x),'x') for x in row[1::3]) for row in image[1::3]]
    print(json.dumps(dict(grid=grid,levels=state.levels_completed,state=state.state.name)),file=protocol,flush=True)

"""Cache official public SDK packages. No score submission or loading game code."""
import arc_agi
import logging
import json
import re
from pathlib import Path

logging.disable(logging.CRITICAL)

class Cache(arc_agi.Arcade):
    def _create_wrapper(self,env_info,*args,**kwargs):
        # Only download. A separate offline, uncredentialed process runs the public environment.
        return env_info

arc=Cache()
ids=sorted(set(item.game_id for item in arc.get_environments()))
assert ids and all(re.fullmatch(r'[a-zA-Z0-9]{4}-[0-9a-f]+',i) for i in ids)
Path('public.json').write_text(json.dumps(ids))
for gid in ids:
    try:
        game=arc.make(gid)
        print(gid, bool(game),flush=True)
    except Exception as e:
        print(gid, type(e).__name__,flush=True)

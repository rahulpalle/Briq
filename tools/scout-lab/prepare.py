"""Stage the pinned MLX instruct model without changing the original snapshot."""
import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('source', type=Path)
parser.add_argument('target', type=Path)
args = parser.parse_args()
if args.source.resolve() == args.target.resolve():
    raise ValueError('Use a separate staging directory')
args.target.mkdir(exist_ok=False, parents=True)
template = (args.source / 'chat_template.jinja').read_text()
# The instruct checkpoint does not emit reasoning tokens at inference. The
# upstream tokenizer inserts an empty reasoning field for a final assistant
# turn at training time. Match its normal history rendering instead.
needle = r"'\n<think>\n' + reasoning_content.strip('\n') + '\n</think>\n\n'"
if template.count(needle) != 1:
    raise ValueError("Expected pinned tokenizer revision")
template = template.replace(needle, r"'\n'")
(args.target / 'chat_template.jinja').write_text(template)
for p in args.source.iterdir():
    if p.name == 'tokenizer_config.json':
        config = json.loads(p.read_text())
        if 'chat_template' in config:
            config['chat_template'] = template
        (args.target / p.name).write_text(json.dumps(config))
    elif p.suffix in {'.txt', '.safetensors', '.json'} and p.is_file():
        (args.target / p.name).symlink_to(p.resolve())

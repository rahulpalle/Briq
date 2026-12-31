"""Download only public source artifacts, in a fresh directory with no user data."""
from pathlib import Path
import hashlib
import sys
import urllib.request


def sources():
    base='https://raw.githubusercontent.com/Yale-LILY/QMSum/main/data/ALL/jsonl/'
    for split,sha in [('train','55964a968e4b4c1c9da2434678f213f3b70c0c3d3cf609f5cd4ecd44cc8d2427'),
                      ('val','fc7444e241bdbe6997c01720d07f1a58b7357284acb73f909766e5a4700db49f'),
                      ('test','6bcd428211260ad2efae3af76cbaf6a7f5ae4bb5e1e59c45a4b8e89539cb9208')]:
        name=split+'.jsonl'
        yield name,base+name,sha
    base='https://huggingface.co/datasets/'
    yield ('memory.json',base+'xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_s_cleaned.json',
           'd6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442')
    yield ('eval_utils.py','https://raw.githubusercontent.com/xiaowu0162/LongMemEval/'
           '9e0b455f4ef0e2ab8f2e582289761153549043fc/src/retrieval/eval_utils.py',
           'c98b8d1096877a15aa755c9de44fe33c195298466a2eb6f3c0f9f6bde8c72349')
    release=base+'ArtificialAnalysis/AA-Omniscience-Public'
    for name,version,file,sha in [
        ('aa.csv','-v1.1','AA-Omniscience_dataset_public.csv','f4fbdd1ddf906d16b39899f7aaf1c96375135ac8f12ab83dd1dd41997b5cc0d7'),
        ('aa.md','-v1.1','README.md','9590db711d360aa49c1aa86a71d234a7ae1715441eca5a1c3ad594e0522d954b'),
        ('omni.csv','','AA-Omniscience_dataset_public.csv','1e04603dafa3bd0d16d8151f07a5eb74c43d90c3a85d2fca120da2359174d02f')]:
        yield name,release+version+'/resolve/main/'+file,sha


def fetch(root):
    root.mkdir(exist_ok=True,mode=0o700)
    for name,url,expected in sources():
        dest=root/name
        if not dest.exists():
            digest=hashlib.sha256()
            tmp=dest.with_suffix(dest.suffix+'.partial')
            with urllib.request.urlopen(url,timeout=180) as stream,tmp.open('xb') as f:
                while chunk:=stream.read(1024*1024):
                    if f.tell()+len(chunk)>300_000_000:
                        raise ValueError(name)
                    f.write(chunk)
                    digest.update(chunk)
            if digest.hexdigest()!=expected:
                raise ValueError('Unexpected source version for '+name)
            tmp.rename(dest)
        with dest.open('rb') as f:
            if hashlib.file_digest(f,'sha256').hexdigest()!=expected:
                raise ValueError('Unexpected cached content for '+name)
        print('Verified',name,flush=True)


if __name__=='__main__':
    fetch(Path(sys.argv[1]))

"""Extract four frozen projection rows from Scout's pinned 27B GGUF on CPU."""

from pathlib import Path
import sys, hashlib
import numpy as np
import gguf


def projection(gguf_file, dest):
    with gguf_file.open("rb") as f:
        if (
            hashlib.file_digest(f, "sha256").hexdigest()
            != "bdfa99d488b501f5ca711f35c930f005319a064eabcaae23290571a25c499eeb"
        ):
            raise ValueError("Unexpected candidate model")
    reader = gguf.GGUFReader(gguf_file)
    (tensor,) = [t for t in reader.tensors if t.name == "output.weight"]
    ids = np.arange(32, 36)
    if tuple(tensor.shape) != (5120, 248320) or [
        reader.fields["tokenizer.ggml.tokens"].contents(int(i)) for i in ids
    ] != list("ABCD"):
        raise ValueError("Unexpected answer projection")
    weights = gguf.dequantize(tensor.data[ids], tensor.tensor_type).T
    if weights.shape != (5120, 4) or not np.isfinite(weights).all():
        raise ValueError("Invalid projection")
    with dest.open("xb") as f:
        np.save(f, weights, allow_pickle=False)
    print(weights.shape, flush=True)


if __name__ == "__main__":
    projection(*map(Path, sys.argv[1:]))

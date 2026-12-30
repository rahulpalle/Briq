"""Export a four-row output update as a rank-four, request-scoped GGUF adapter."""
import argparse
import hashlib
import json
from pathlib import Path

import gguf
import numpy as np


def export(base, folder, destination):
    report = json.loads((folder / "metrics.json").read_text())
    if report["eligible_for_trial"] is not True or destination.exists():
        raise ValueError("Check the training gate and choose a new destination")
    reader = gguf.GGUFReader(base)
    arch = reader.fields["general.architecture"].contents()
    shape, = [t.shape for t in reader.tensors if t.name == "output.weight"]
    if arch != "qwen35" or tuple(shape) != (4096, 248320):
        raise ValueError("Expected Qwen3.5-9B with an untied output projection")
    ids = np.load(folder / "features.npz", allow_pickle=False)["token_ids"]
    tokens = reader.fields["tokenizer.ggml.tokens"]
    if [tokens.contents(int(i)) for i in ids] != list("ABCD"):
        raise ValueError("Mismatched letter tokens")
    delta = np.load(folder / "choice_delta.npy", allow_pickle=False)
    if delta.shape != (4096, 4) or not np.isfinite(delta).all():
        raise ValueError("Invalid update")
    # GGML multiplies by B @ A. Only the four selected tokens have a
    # nonzero row of B. Alpha = rank keeps the scale equal to training.
    a = np.ascontiguousarray(delta.T, dtype=np.float32)
    b = np.zeros((int(shape[1]), 4), dtype=np.float32)
    b[ids] = np.eye(4)
    writer = gguf.GGUFWriter(destination, arch)
    writer.add_type("adapter")
    writer.add_string("adapter.type", "lora")
    writer.add_float32("adapter.lora.alpha", 4.0)
    writer.add_tensor("output.weight.lora_a", a)
    writer.add_tensor("output.weight.lora_b", b)
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()
    tensors = {t.name: t.data for t in gguf.GGUFReader(destination).tensors}
    np.testing.assert_array_equal(tensors["output.weight.lora_a"], a)
    np.testing.assert_array_equal(tensors["output.weight.lora_b"], b)
    print(hashlib.sha256(destination.read_bytes()).hexdigest())


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("base", type=Path)
    cli.add_argument("folder", type=Path)
    cli.add_argument("destination", type=Path)
    args = cli.parse_args()
    export(args.base, args.folder, args.destination)

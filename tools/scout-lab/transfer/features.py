"""Extract final-token states on independent synthetic data, using the pinned local model."""

import hashlib, json, os, random, secrets, socket, subprocess, sys, time, urllib.request, urllib.error
from pathlib import Path
import numpy as np


def samples():
    # Each split has different tasks and positions are balanced within each split.
    rng = random.Random(730831)
    names = "Ivo Asha Tariq Jae Mia Ken Vito Esra".split()
    for split, count in [("train", 48), ("validation", 16), ("test", 16)]:
        positions = list(range(4)) * (count // 4)
        rng.shuffle(positions)
        for i, pos in enumerate(positions):
            a = rng.randrange(24, 95)
            b = rng.randrange(8, 19)
            c = rng.randrange(2, 7)
            x, y, z, w = rng.sample(names, 4)
            if split == "train":
                variants = [
                    (
                        f"Four hours initially, then {a} minutes more. How many minutes?",
                        [240 + a, a, 240 - a, 240],
                    ),
                    (
                        f"{x} is older than {y}, who is older than {w}. {z} is younger than {w}. Who is youngest?",
                        [z, x, y, w],
                    ),
                    (
                        f"Each tray holds {b} cups. How many full trays can I pack from {a} cups?",
                        [a // b, a // b + 1, a - b, a + b],
                    ),
                    (
                        f"Each level has {b} seats. {c} levels sell out. There are {a} empty seats elsewhere. How many sold?",
                        [b * c, b + c, a + b * c, b * c - 1],
                    ),
                    (
                        f"A runner finishes ahead of {x} but behind {z}. Who necessarily finishes ahead of the runner?",
                        [z, x, y, w],
                    ),
                    (
                        f"In Python, what is len(range({c}, {a}, {b}))?",
                        [len(range(c, a, b)), a - c, a, a + b],
                    ),
                ]
            elif split == "validation":
                variants = [
                    (
                        f"After a reduction of {b} the price is {a}. What was the original price?",
                        [a + b, a - b, a, a + b + 1],
                    ),
                    (
                        f"{y} gave the key to {x}. {x} then passed it to {w}. Who now has it?",
                        [w, x, y, z],
                    ),
                ]
            else:
                variants = [
                    (
                        f"A path of {a} meters is extended by {b} meters on either end. How long is it?",
                        [a + 2 * b, a + b, a, a - 2 * b],
                    ),
                    (
                        f"{x} invited {w} before {y}. {z} received the next invitation. Who got the second invitation?",
                        [y, w, z, x],
                    ),
                ]
            q, answers = variants[i % len(variants)]
            right = answers[0]
            choices = answers[1:]
            rng.shuffle(choices)
            choices.insert(pos, right)
            if len(set(choices)) != 4:
                raise ValueError(("Ambiguous answers", q, choices))
            text = q + "\nOptions:\n" + "\n".join(f"({k}) {v}" for k, v in zip("ABCD", choices))
            yield split, text, pos


def collect(folder):
    file = Path(os.environ["SCOUT_GGUF"])
    with file.open("rb") as f:
        if (
            hashlib.file_digest(f, "sha256").hexdigest()
            != "bdfa99d488b501f5ca711f35c930f005319a064eabcaae23290571a25c499eeb"
        ):
            raise ValueError("Wrong base")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    token = secrets.token_hex(24)
    env = {k: os.environ[k] for k in ["PATH", "HOME", "TMPDIR"] if k in os.environ}
    env["LLAMA_API_KEY"] = token
    args = [
        os.environ["LLAMA_SERVER"],
        "-m",
        str(file),
        "--host",
        "127.0.0.1",
        "--port",
        str(port),
        "--no-ui",
        "--reasoning",
        "off",
        "--embedding",
        "--pooling",
        "last",
        "--embd-normalize",
        "-1",
        "-c",
        "1024",
        "-np",
        "1",
        "-ub",
        "512",
        "-b",
        "512",
        "-fa",
        "on",
        "--cache-ram",
        "0",
    ]
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def post(endpoint, body=None):
        req = urllib.request.Request(
            "http://127.0.0.1:" + str(port) + endpoint,
            data=json.dumps(body).encode() if body is not None else None,
            headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
        )
        with opener.open(req, timeout=90) as res:
            return json.load(res)

    examples = list(samples())
    assert len(set(text for _, text, _ in examples)) == len(examples)
    with (folder / "encoder.log").open("a") as log:
        child = subprocess.Popen(args, env=env, stdout=log, stderr=log)
        try:
            for _ in range(150):
                if child.poll() is not None:
                    raise RuntimeError("Encoder stopped")
                try:
                    if post("/health")["status"] == "ok":
                        break
                except (urllib.error.URLError, TimeoutError):
                    pass
                time.sleep(0.5)
            else:
                raise RuntimeError("Encoder unavailable")
            for n, (split, text, label) in enumerate(examples):
                path = folder / (hashlib.sha256(text.encode()).hexdigest() + ".npy")
                if path.exists():
                    continue
                prompt = post(
                    "/apply-template",
                    {
                        "messages": [
                            {
                                "role": "system",
                                "content": "Choose the single best answer. Return only its letter.",
                            },
                            {"role": "user", "content": text},
                        ]
                    },
                )["prompt"]
                if n == 0:
                    print("Template ending", repr(prompt[-39:]), flush=True)
                result = post("/embedding", {"content": prompt, "embd_normalize": -1})
                vector = np.asarray(result[0]["embedding"], dtype=np.float32).reshape(-1)
                if (
                    vector.shape != (5120,)
                    or not np.isfinite(vector).all()
                    or np.linalg.norm(vector) < 2
                ):
                    raise ValueError(
                        ("Unexpected feature vector", vector.shape, np.linalg.norm(vector))
                    )
                with path.open("xb") as f:
                    np.save(f, vector, allow_pickle=False)
                if not n or (n + 1) % 4 == 0:
                    print(
                        "Encoded", n + 1, split, round(float(np.linalg.norm(vector)), 3), flush=True
                    )
        finally:
            child.terminate()
            try:
                child.wait(timeout=8)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


if __name__ == "__main__":
    collect(Path(sys.argv[1]))

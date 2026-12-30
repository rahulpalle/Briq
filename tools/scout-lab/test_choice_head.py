import tempfile
import unittest
from pathlib import Path

import numpy as np

from fit_choice_head import assess, rotate_training


class ChoiceTest(unittest.TestCase):
    def test_rotation_preserves_correct_text_and_skips_references(self):
        def item(final):
            return {"y": 2, "input": "Pick a primary color.\nOptions:\n(A) green\n(B) violet\n(C) red\n(D) " + final}
        groups = {"train": [item("orange"), item("all of the above")], "dev": [item("purple")]}
        expanded = rotate_training(groups)
        self.assertEqual(len(expanded["train"]), 5)
        self.assertEqual(len(groups["train"]), 2)
        self.assertEqual(groups["dev"], expanded["dev"])
        for row in expanded["train"]:
            self.assertEqual(row["input"].splitlines()[2 + row["y"]][4:], "red")

    def test_check_labels_do_not_affect_weights(self):
        rng = np.random.default_rng(739)
        hidden = rng.normal(size=(30, 16)).astype(np.float32)
        logits = rng.normal(size=(30, 4)).astype(np.float32)
        groups = {key: [{"y": i % 4} for i in range(n)] for key, n in (("train", 20), ("check", 5), ("dev", 5))}
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory)
            assess(groups, hidden, logits, out)
            projection = (out / "choice_delta.npy").read_bytes()
            for key in ("check", "dev"):
                for item in groups[key]:
                    item["y"] = (item["y"] + 1) % 4
            assess(groups, hidden, logits, out)
            self.assertEqual(projection, (out / "choice_delta.npy").read_bytes())


if __name__ == "__main__":
    unittest.main()

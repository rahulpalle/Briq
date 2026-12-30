"""Regression checks for exact scoring. No weights or network required."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from app_screen import grade
from challenge import PROBES, complete, questions
from compare import compare, read
from paired import paired, passed
from subjects import SUBJECTS, BREADTH, summarize


class Screen(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "sample.json"
        self.rows = [dict(group=group, index=i, answer=row[-1], expected=row[-1], passed=True)
                     for group, entries in PROBES.items() for i, row in enumerate(entries)]

    def score(self, strict=True):
        self.path.write_text(json.dumps(self.rows))
        return read(self.path, strict)

    def test_original_screen_is_intact(self):
        encoded = json.dumps(PROBES, ensure_ascii=False, separators=(',', ':')).encode()
        self.assertEqual(hashlib.sha256(encoded).hexdigest(),
                         "cfe488c12ff7dd960008db315fe46b94187d3388775fcf042e7fa739ec68d9a1")
        for item in questions():
            row = PROBES[item["group"]][item["index"]]
            self.assertEqual(item["prefix"], list(row[:-2]))
            self.assertEqual(item["prompt"], row[-2] + " Reply only with the final answer, without units or explanation.")

    def test_only_complete_screen_qualifies(self):
        self.assertTrue(complete(self.rows))
        original = self.score()
        self.assertTrue(compare(original, original)["advanceToBroaderEvaluation"])
        for row in self.rows:
            with self.subTest(category=row["group"], index=row["index"]):
                row["answer"] = "incorrect"
                self.assertFalse(complete(self.rows))
                self.assertFalse(compare(original, self.score())["advanceToBroaderEvaluation"])
                row["answer"] = row["expected"]

    def test_invalid_records(self):
        good = self.rows
        for rows in [good[:-1], good[1:]+[good[1]], good+[good[0]],
                     [dict(good[0], index=False)]+good[1:],
                     [dict(good[0], error='timeout')]+good[1:],
                     [dict(good[0], expected="changed")]+good[1:]]:
            self.rows = rows
            self.assertFalse(complete(rows))
            with self.assertRaises(ValueError):
                self.score()

    def test_case_and_extra_words(self):
        row = next(row for row in self.rows if row["answer"].isalpha())
        row["answer"] = row["answer"].swapcase()
        self.assertTrue(all(self.score(False).values()))
        self.assertFalse(complete(self.rows))
        self.assertFalse(all(self.score().values()))
        row["answer"] = "Result = " + row["expected"]
        self.assertFalse(complete(self.rows))

    def test_app_requires_both_original_inputs_and_exact_results(self):
        rows = [dict(q, mode=mode, statuses=[], answer=PROBES[q['group']][q['index']][-1])
                for q in questions() for mode in ('text', 'voice')]
        self.assertEqual(grade(rows)['both'], 48)
        self.assertEqual(grade([dict(rows[0], statuses=[503])] + rows[1:])['both'], 47)
        self.assertEqual(grade([dict(rows[0], answer="wrong")] + rows[1:])['text'], 47)
        self.assertEqual(grade([dict(rows[0], error='timeout')] + rows[1:])['both'], 47)
        for bad in [rows[1:], rows[1:]+[rows[1]], [dict(rows[0], prefix=[])] + rows[1:],
                    [dict(rows[0], statuses="")] + rows[1:],
                    [dict(rows[0], prompt="different")] + rows[1:]]:
            with self.assertRaises(ValueError):
                grade(bad)

    def test_subjects_are_counted_once_and_require_every_answer(self):
        def sample(names, size, start):
            return dict(localReasoning=True, model='local', start=start,
                        rows=[dict(name=n, mode=m, passed=size, total=size, misses=[])
                              for n in names for m in ('text', 'voice')])
        public = sample(SUBJECTS, 20, 180)
        breadth = sample(BREADTH, 10, 0)
        result = summarize(public, breadth)
        self.assertTrue(result['pass'])
        self.assertEqual(result['uniqueQuestions']['both'], 230)
        self.assertEqual(result['breadth']['both'], 190)
        for item in public['rows'] + breadth['rows']:
            with self.subTest(name=item['name'], mode=item['mode']):
                item.update(misses=[180 if item['name'] in SUBJECTS else 0], passed=item['total'] - 1)
                result = summarize(public, breadth)
                self.assertFalse(result['pass'])
                self.assertEqual(result['uniqueQuestions']['both'], 229)
                item.update(misses=[], passed=item['total'])
        with self.assertRaises(ValueError):
            summarize(dict(public, start=179), breadth)
        with self.assertRaises(ValueError):
            summarize(public, dict(breadth, rows=breadth['rows'][1:]))
        with self.assertRaises(ValueError):
            summarize(public, dict(breadth, requestDifferences=['sample/0']))

    def test_identical_failures_are_not_a_pass(self):
        rows = [dict(name="example", mode=m, passed=1, total=2, misses=[0]) for m in ("text", "voice")]
        sample = paired(dict(localReasoning=True, rows=rows), ["example"], size=2)
        self.assertEqual(sample["passDisagreements"], {})
        report = dict(transfer=dict(completeConversations=1, totalConversations=1),
                      breadth=sample, additional=sample)
        self.assertFalse(passed(report))
        self.assertTrue(passed({**report, "breadth": dict(sample, bothPassed=2),
                                "additional": dict(sample, bothPassed=2)}))


if __name__ == "__main__":
    unittest.main()

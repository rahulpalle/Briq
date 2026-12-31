"""Local scoring invariants. No network, models or benchmark questions."""
import unittest
from score_public import outcome, breakdown

class Scores(unittest.TestCase):
    def test_incomplete_is_never_a_hit(self):
        for r in ({}, {'reply':'  '}, {'reply':'Moon','error':'incomplete'}, {'error':'timeout'}):
            self.assertEqual(outcome(r,'Moon'),'incomplete')

    def test_no_substring_or_semantic_credit(self):
        self.assertEqual(outcome({'reply':'  ＭＯＯＮ. '}, 'Moon'), 'hit')
        self.assertEqual(outcome({'reply':'Answer is Moon.'}, 'Moon'), 'unmatched')
        self.assertEqual(outcome({'reply':'10%'}, '10'), 'unmatched')
        self.assertEqual(outcome({'reply':"I don’t know."}, 'Moon'), 'abstention')

    def test_identical_denominator_including_failures(self):
        rows={'a':{'domain':'One'},'b':{'domain':'One'},'c':{'domain':'Two'}}
        outcomes={'a':{'chat':'hit','x':'incomplete'},'b':{'chat':'abstention','x':'unmatched'},'c':{'chat':'hit'}}
        actual=breakdown(['a','b'],outcomes,rows,['chat','x'])
        self.assertEqual(actual['All'],actual['One'])
        self.assertEqual(actual['All']['chat']['n'],2)
        self.assertEqual(actual['All']['x']['n'],2)
        self.assertEqual(actual['All']['x']['incomplete'],1)
        self.assertEqual(actual['Two']['chat']['n'],0)
        self.assertEqual(actual['Two']['x']['n'],0)

if __name__=='__main__':
    unittest.main()

"""Local scoring invariants. No network, models or benchmark questions."""
import unittest
from score_public import outcome, breakdown
from compare_profiles import compare
from hashlib import sha256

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

    def test_candidate_comparison_uses_one_mode_and_identical_pinned_questions(self):
        data = [dict(question='First?',answer='one'),dict(question='Second?',answer='two')]
        prompts = ['Answer\n\n'+x['question'] for x in data]
        rows = [dict(i=i,input=q,id=sha256(q.encode()).hexdigest()) for i,q in enumerate(prompts)]
        def attempts(profile, replies):
            return [dict(profile=profile,mode='chat',i=r['i'],input=r['id'],source=r['id'],reply=a)
                    for r,a in zip(rows,replies)]
        before = attempts('qwen35-9b-q6',['one','none'])
        after = attempts('qwen36-27b-q3',['','two'])
        def trial(candidate):
            return compare(rows,data,'Answer',before,candidate,'chat')
        result = trial(after[::-1])
        self.assertEqual((result['n'],result['gained'],result['lost']),(2,1,1))
        self.assertEqual(result['candidate']['incomplete'],1)
        for wrong in [before,after[:1],after+after,[after[0],dict(after[1],input='bad')],
                      [after[0],dict(after[1],mode='call')]]:
            with self.assertRaises(ValueError):
                trial(wrong)
        rows[0]['input']='different prompt'
        with self.assertRaises(ValueError):
            trial(after)

if __name__=='__main__':
    unittest.main()

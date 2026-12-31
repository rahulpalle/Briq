import unittest
import numpy as np
from adaptive_choice import evaluate, safe_scale, preserve_answers, preserve_margins
from branch_screen import paired
from speech_trial import features, train, LABELS
import base64


class AdaptiveTests(unittest.TestCase):
    def test_screen_records_losses_even_if_net_accuracy_is_flat(self):
        base = np.array([[3,0,0,0],[0,3,0,0]],dtype='f')
        y = np.array([0,0])
        result = paired(base,base[::-1],y)
        self.assertEqual((result['gained'],result['lost']),(1,1))
        with self.assertRaises(ValueError):
            paired(base,base[:1],y)
        with self.assertRaises(ValueError):
            paired(base,np.full_like(base,np.nan),y)

    def test_margin_projection_retains_decisions_but_allows_supported_moves(self):
        x = np.array([[1,0],[1,0],[1,1],[0,0]],dtype='f')
        z = np.array([[.04,0,0,0],[.04,0,0,0],[1,0,0,0],[1,0,0,0]],dtype='f')
        y = np.array([0,0,2,0])
        delta = np.array([[0,2,0,0],[0,0,7,0]],dtype='f')
        before = delta.copy()
        updated = preserve_margins(x,z,y,delta)
        np.testing.assert_array_equal((z+x@updated).argmax(axis=1),y)
        np.testing.assert_array_equal(before,delta)
        np.testing.assert_array_equal(updated[1],before[1])

    def test_margin_correction_does_not_use_held_out_inputs_or_labels(self):
        rng = np.random.default_rng(42)
        x,z = rng.normal(size=(52,24)).astype('f'),rng.normal(size=(52,4)).astype('f')
        groups = {s:[dict(y=i%4) for i in range(n)] for s,n in [('train',32),('check',10),('dev',10)]}
        first, report = evaluate(groups,x,z,margins=True)
        self.assertEqual(report['splits']['train']['lost'],0)
        x[32:] *= -3
        z[32:] += 2
        for key in ('dev','check'):
            for r in groups[key]:
                r['y'] = (r['y']+1)%4
        second, _ = evaluate(groups,x,z,margins=True)
        np.testing.assert_array_equal(first,second)
        with self.assertRaises(ValueError):
            evaluate(groups,x,z,protect=False,margins=True)

    def test_frozen_validation_does_not_change_fit(self):
        rng = np.random.default_rng(312)
        x = rng.normal(size=(44, 16)).astype('f')
        z = rng.normal(size=(44, 4)).astype('f')
        groups = {s:[dict(y=i%4) for i in range(n)] for s,n in [('train',32),('check',6),('dev',6)]}
        first, report = evaluate(groups,x,z)
        self.assertEqual(report['splits']['train']['lost'],0)
        for split in ('check','dev'):
            for r in groups[split]:
                r['y'] = (r['y']+2)%4
        other, _ = evaluate(groups,x,z)
        np.testing.assert_array_equal(first,other)

    def test_protected_examples_keep_logits_even_with_repeated_features(self):
        x = np.array([[1,0],[1,0],[0,1]],dtype='f')
        z = np.array([[1,0,0,0]]*3)
        delta = np.array([[0,3,0,0],[0,0,1,0]],dtype='f')
        result = preserve_answers(x,z,np.array([0,0,2]),delta)
        np.testing.assert_allclose(x[:2] @ result,0,atol=1e-6)
        np.testing.assert_allclose(result[1],delta[1])

    def test_large_harmful_update_is_blocked(self):
        self.assertEqual(safe_scale(np.eye(1),np.array([[1,0,0,0]]),np.array([0]),np.array([[0,100,0,0]])),0)

    def test_voice_features_are_bounded_and_do_not_take_labels(self):
        pcm=np.zeros(16000,dtype='<i2')
        self.assertTrue(np.isfinite(features(base64.b64encode(pcm.tobytes()))).all())
        x=np.eye(len(LABELS),dtype='f')
        alpha,margin=train(x,np.array(LABELS))
        self.assertTrue(np.isfinite(alpha).all())
        self.assertGreaterEqual(margin,0.)


if __name__=='__main__':
    unittest.main()

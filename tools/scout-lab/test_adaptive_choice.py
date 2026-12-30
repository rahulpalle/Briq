import unittest
import numpy as np
from adaptive_choice import evaluate, safe_scale, preserve_answers
from speech_trial import features, train, LABELS
import base64


class AdaptiveTests(unittest.TestCase):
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

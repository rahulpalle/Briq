// Collate only metrics and digests. Never copy weights or response text to reports.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

function trial(work, name, dir, log) {
  const read = file => fs.readFileSync(path.join(work, dir, file));
  const head = JSON.parse(read('metrics.json'));
  const result = { name, head };
  const checks = ['check', 'dev'];
  assert.equal(head.eligible_for_trial, checks.every(k => {
    const { base, candidate } = head.splits[k];
    return candidate.correct > base.correct && candidate.log_loss < base.log_loss;
  }));
  if (!head.eligible_for_trial) return result;

  result.digest = createHash('sha256').update(read('choice.gguf')).digest('hex');
  const lines = fs.readFileSync(path.join(work, log), 'utf8').trim().split('\n');
  const transfer = result.transfer = JSON.parse(lines.at(-1));
  for (const k of checks) {
    const { count, base, candidate, gained, lost, changed } = transfer[k];
    assert.equal(count, head.splits[k].base.count);
    assert([base, candidate, gained, lost, changed].every(n =>
      Number.isSafeInteger(n) && n >= 0 && n <= count));
    assert.equal(candidate - base, gained - lost);
    assert(gained + lost <= changed);
  }
  assert.equal(transfer.keep, checks.every(k => transfer[k].candidate > transfer[k].base));
  return result;
}

if (require.main === module) {
  const work = process.argv[2];
  const trials = [
    trial(work, 'Original training order', 'head', 'transfer.log'),
    trial(work, 'Rotated training choices', 'rotated', 'rot-transfer.log')
  ];
  process.stdout.write(JSON.stringify(trials, null, 2));
}

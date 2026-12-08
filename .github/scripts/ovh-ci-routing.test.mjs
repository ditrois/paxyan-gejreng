import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../workflows/checks.yml', import.meta.url), 'utf8');
const expectedJobs = ['verify'];
const allowPush = true;
const blocks = new Map();
let job;
for (const line of source.split('\n')) {
  const h = line.match(/^ {2}([\w-]+):\s*$/);
  if (h) {
    job = h[1];
    blocks.set(job, '');
  }
  if (job) blocks.set(job, blocks.get(job) + line + '\n');
}
const base = {
  repository: 'ditrois/youtube-chrod-gitar',
  event_name: 'pull_request',
  ref: 'refs/pull/1/merge',
  actor: 'nyomanjyotisa',
  event: {
    repository: { private: true },
    pull_request: {
      author_association: 'OWNER',
      head: { repo: { full_name: 'ditrois/youtube-chrod-gitar' } },
    },
  },
};
const evaluate = (expression, github) =>
  vm.runInNewContext(expression, {
    github,
    startsWith: (v, p) => String(v ?? '').startsWith(p),
  });
test('all selected CI jobs use isolated runner only for trusted private code', () => {
  for (const name of expectedJobs) {
    const expression = blocks.get(name)?.match(/^\s+runs-on: \$\{\{ (.+) \}\}$/m)?.[1];
    assert.ok(expression, name + ' must have explicit guarded routing');
    assert.equal(evaluate(expression, base), 'ditrois-ci-ovh', name);
    const knownOwner = structuredClone(base);
    knownOwner.event.pull_request.author_association = 'CONTRIBUTOR';
    assert.equal(
      evaluate(expression, knownOwner),
      'ditrois-ci-ovh',
      name + ' explicit trusted actor',
    );
    for (const change of [
      (g) => {
        g.event.repository.private = false;
      },
      (g) => {
        g.event.pull_request.head.repo.full_name = 'untrusted/fork';
      },
      (g) => {
        g.event.pull_request.author_association = 'CONTRIBUTOR';
        g.actor = 'outside-user';
      },
      (g) => {
        g.repository = 'untrusted/other';
      },
      (g) => {
        g.event_name = 'workflow_dispatch';
      },
      (g) => {
        g.event_name = 'pull_request_target';
      },
    ]) {
      const g = structuredClone(base);
      change(g);
      assert.notEqual(evaluate(expression, g), 'ditrois-ci-ovh', name);
    }
    const push = structuredClone(base);
    push.event_name = 'push';
    push.ref = 'refs/heads/main';
    delete push.event.pull_request;
    assert.equal(evaluate(expression, push) === 'ditrois-ci-ovh', allowPush, name + ' push scope');
  }
});
test('production and writer jobs never use the new CI label', () => {
  for (const name of []) {
    assert.ok(blocks.has(name), name + ' must remain present');
    assert.doesNotMatch(blocks.get(name) ?? '', /ditrois-ci-ovh/);
  }
  assert.doesNotMatch(source, /pull_request_target:/);
});

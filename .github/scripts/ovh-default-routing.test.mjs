import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const policy = JSON.parse(
  readFileSync(new URL('../ovh-runner-policy.json', import.meta.url), 'utf8'),
);
function block(path, name) {
  const source = readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
  const lines = source.split('\n'),
    start = lines.findIndex((line) => line === 'jobs:');
  const heads = lines.slice(start + 1).filter((line) => /^ +[\w-]+:\s*$/.test(line));
  const indent = Math.min(...heads.map((line) => line.match(/^ */)[0].length));
  let selected = false,
    out = '';
  for (const line of lines.slice(start + 1)) {
    const match = line.match(new RegExp('^ {' + indent + '}([\\w-]+):\\s*$'));
    if (match) {
      if (selected) break;
      selected = match[1] === name;
    }
    if (selected) out += line + '\n';
  }
  assert.ok(out, `${path}: missing ${name}`);
  return out;
}
const base = {
  repository: policy.repository,
  ref: 'refs/heads/' + policy.branch,
  event_name: 'push',
  actor: 'nyomanjyotisa',
  event: { repository: { private: true } },
};
function selected(source, g) {
  const value = source.match(/^\s+runs-on: (.+)$/m)?.[1];
  assert.ok(value, 'missing runner');
  if (!value.startsWith('${{')) return value.trim();
  return vm.runInNewContext(value.slice(3, -2).trim(), {
    github: g,
    vars: {},
    inputs: { local_runner_label: '' },
    startsWith: (v, p) => String(v ?? '').startsWith(p),
    format: (_, v) => String(v),
  });
}
for (const job of policy.jobs)
  test(`${job.path}: ${job.job} routes trusted default jobs to ${job.runner}`, () => {
    const source = block(job.path, job.job);
    assert.equal(selected(source, base), job.runner, 'default-branch push');
    for (const event of ['workflow_dispatch', 'schedule'])
      assert.equal(
        selected(source, { ...structuredClone(base), event_name: event }),
        job.runner,
        event,
      );
    const pr = structuredClone(base);
    pr.event_name = 'pull_request';
    pr.ref = 'refs/pull/42/merge';
    pr.event.pull_request = {
      author_association: 'MEMBER',
      head: { repo: { full_name: policy.repository } },
    };
    assert.equal(
      selected(source, pr) === job.runner,
      job.runner === 'ditrois-ci-ovh',
      'PR production isolation',
    );
    for (const change of [
      (g) => {
        g.event.repository.private = false;
      },
      (g) => {
        g.repository = 'outside/repo';
      },
      (g) => {
        g.event.pull_request.head.repo.full_name = 'outside/fork';
      },
      (g) => {
        g.actor = 'outsider';
        g.event.pull_request.author_association = 'CONTRIBUTOR';
      },
      (g) => {
        g.event_name = 'pull_request_target';
      },
    ]) {
      const g = structuredClone(pr);
      change(g);
      assert.notEqual(selected(source, g), job.runner, 'untrusted context');
    }
    const other = structuredClone(base);
    other.ref = 'refs/heads/other';
    assert.equal(
      selected(source, other) === job.runner,
      job.runner === 'ditrois-ci-ovh',
      'branch scope',
    );
  });

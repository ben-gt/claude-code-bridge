// Both run models with both engines: the shared checkout (execution_branch) and a worktree per job.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DEFAULTS } from '../src/config.js';
import { JobManager } from '../src/jobs.js';

const BRANCH = 'testing/passkeys';
function fixture(t, demo) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'merged-engines-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.join(root, 'app'); fs.mkdirSync(repo);
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', BRANCH); git('config', 'user.name', 'T'); git('config', 'user.email', 't@example.invalid');
  fs.writeFileSync(path.join(repo, 'f.txt'), 'a'); git('add', '.'); git('commit', '-qm', 'init');
  const cfg = { ...structuredClone(DEFAULTS), workspace_root: root, data_dir: path.join(root, '.jobs'), default_engine: 'claude', execution_branch: demo ? BRANCH : undefined };
  const m = new JobManager(cfg, {}, { log: { info() {}, error() {}, warn() {} } });
  m.pump = () => {};
  t.after(() => { for (const x of m.writeTimers.values()) clearTimeout(x); });
  return { m, git, repo, cfg };
}
const start = async (f, args) => { const { job_id } = await f.m.start({ project: 'app', prompt: 'Fix', base_branch: BRANCH, ...args }); const j = f.m.get(job_id); j.state = 'running'; return j; };
const codexSays = (f, job, text) => {
  f.m.handleCodexEvent(job, JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } }));
  f.m.handleCodexEvent(job, JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 5, output_tokens: 5 } }));
};

test('a Codex execute job on the demo commits in the checkout and keeps its answer', async t => {
  const f = fixture(t, true);
  const j = await start(f, { mode: 'execute', engine: 'codex' });
  f.m.spawnAgent = async job => {
    assert.equal(job.worktree, null);
    fs.writeFileSync(path.join(f.repo, 'f.txt'), 'b'); f.git('commit', '-qam', 'change'); codexSays(f, job, 'Changed it.');
    return { code: 0 };
  };
  await f.m.runJob(j);
  assert.equal(j.state, 'completed'); assert.equal(j.result_text, 'Changed it.');
  assert.equal(j.commits, 1); assert.equal(j.branch, BRANCH);
});

test('a Codex plan on the demo files its plan and is told it is read-only', async t => {
  const f = fixture(t, true);
  const j = await start(f, { mode: 'plan', engine: 'codex' });
  assert.equal(j.sandbox, 'read-only');
  f.m.spawnAgent = async job => { codexSays(f, job, 'The plan.'); return { code: 0 }; };
  await f.m.runJob(j);
  assert.equal(j.state, 'completed'); assert.equal(fs.readFileSync(j.plan_file, 'utf8').trim(), 'The plan.');
});

test('a timed-out Codex job parks its edits and does not offer continue_task', async t => {
  const f = fixture(t, true);
  const j = await start(f, { mode: 'execute', engine: 'codex' });
  f.m.spawnAgent = async () => { fs.writeFileSync(path.join(f.repo, 'f.txt'), 'half'); return { timedOut: true }; };
  await f.m.runJob(j);
  assert.equal(j.error_code, 'job_timeout'); assert.ok(j.parked_ref);
  assert.doesNotMatch(j.error, /continue_task/); assert.equal(f.m.status(j.id).next_step, undefined);
  assert.equal(f.git('status', '--porcelain'), '');
  await assert.rejects(f.m.continueJob({ job_id: j.id }), /Codex sessions cannot be resumed/);
});

test('worktree mode: a Claude job is continued on its branch, in the directory its session ran in', async t => {
  const f = fixture(t, false);
  const j = await start(f, { mode: 'execute' });
  let first;
  f.m.spawnAgent = async job => {
    first = job.worktree; assert.notEqual(first, null); job.session_id = 's1';
    fs.writeFileSync(path.join(first, 'f.txt'), 'part'); return { timedOut: true };
  };
  await f.m.runJob(j);
  assert.equal(j.error_code, 'job_timeout'); assert.equal(fs.existsSync(first), false);
  const c = f.m.get((await f.m.continueJob({ job_id: j.id })).job_id); c.state = 'running';
  f.m.spawnAgent = async job => {
    assert.equal(job.worktree, first); assert.equal(fs.readFileSync(path.join(first, 'f.txt'), 'utf8'), 'part');
    f.m.handleEvent(job, JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Done.', total_cost_usd: 1 }));
    return { code: 0 };
  };
  await f.m.runJob(c);
  assert.equal(c.state, 'completed', c.error); assert.equal(c.branch, j.branch);
  assert.equal(f.git('rev-parse', '--abbrev-ref', 'HEAD'), BRANCH);
});

test('jobs on one project take turns on the demo and run side by side in worktrees', async t => {
  for (const demo of [true, false]) {
    const f = fixture(t, demo);
    await start(f, { mode: 'plan' });
    const { job_id } = await f.m.start({ project: 'app', prompt: 'Other', mode: 'plan' });
    assert.equal(f.m.checkoutBusy(f.m.get(job_id)), demo);
    assert.equal(!!f.m.waitingFor(job_id), demo);
  }
});

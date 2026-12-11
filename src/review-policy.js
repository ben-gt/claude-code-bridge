// Branches that feed the original and Yurra deployments, respectively.
const environments = ['testing/passkeys', 'feature/yurra-copy-20261116'];
const workingBranch = /^bridge\/j_[a-z0-9]+$/;

export function reviewBase(cfg) {
  if (!cfg.interim_pr_only) return null;
  const base = cfg.deployment_base || cfg.deployment?.push_branch || cfg.execution_branch;
  if ((cfg.deployment?.push_branch && cfg.deployment.push_branch !== base) || !environments.includes(base) || (cfg.execution_branch && cfg.execution_branch !== base)) {
    throw new Error('Conflicting deployment branch configuration; stop and escalate.');
  }
  return base;
}

export function requireWorkingBranch(branch) {
  if (!workingBranch.test(branch)) throw new Error('Publication requires a dedicated bridge job branch.');
}

export function guardReviewPush(args) {
  const [command, quiet, upstream, remote, ref, ...extra] = args;
  if (command !== 'push' || quiet !== '--quiet' || upstream !== '-u' || remote !== 'origin' || extra.length) {
    throw new Error('Only a normal working branch push to origin is permitted.');
  }
  const [source, dest, ...rest] = String(ref).split(':');
  requireWorkingBranch(source);
  if (dest !== source || rest.length) throw new Error('The remote branch must match the working branch.');
}

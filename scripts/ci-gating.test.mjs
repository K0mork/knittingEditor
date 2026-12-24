// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const ci = readFileSync(join(repoRoot, '.github/workflows/ci.yml'), 'utf8');

/** `ci.yml`のジョブの本文。同じ字下げの次のキーの手前まで続く。 */
function job(name) {
  const body = ci.match(new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  [\\w-]+:|$(?![\\s\\S]))`, 'm'))?.[1];
  if (!body) throw new Error(`ci.yml must contain the ${name} job`);
  return body;
}

/** `marker`より後にある最初の`run: |`の中身。Actionsと同じく、字下げを外したシェルスクリプトとして返す。 */
function runScript(jobName, marker) {
  const body = job(jobName);
  const block = body.slice(body.indexOf(marker)).match(/^ {8}run: \|\n((?: {10}.*\n|\n)+)/m)?.[1];
  if (!block) throw new Error(`${jobName} must run a script after ${marker}`);
  return block.replace(/^ {10}/gm, '');
}

let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ci-gating-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

/** `git`・`gh`の代わりに置く実行ファイル。引数全体（`$*`）を`case`で分けて答える。 */
function stub(name, cases) {
  mkdirSync(join(dir, 'bin'), { recursive: true });
  const file = join(dir, 'bin', name);
  writeFileSync(file, `#!/usr/bin/env bash\ncase "$*" in\n${cases}\n*) echo "unexpected: ${name} $*" >&2; exit 64 ;;\nesac\n`);
  chmodSync(file, 0o755);
}

function runStep(script, env, cwd = repoRoot) {
  const output = join(dir, 'output');
  writeFileSync(output, '');
  // Actionsの`shell: bash`と同じ呼び出し方にする。
  const result = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], {
    cwd,
    encoding: 'utf8',
    env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'owner/repo', ...env },
  });
  const outputs = Object.fromEntries(readFileSync(output, 'utf8').split('\n').filter(Boolean).map((line) => line.split('=')));
  return { ...result, outputs };
}

// `deployed`は`success`の配信のSHA。新しい順に、配信中（in_progress）、成功、前の版（inactive）が並ぶ。
const deployments = (deployed) => `
  *"/deployments?environment=github-pages"*) printf '3\\n2\\n1\\n' ;;
  *"/deployments/3/statuses"*) echo in_progress ;;
  *"/deployments/2/statuses"*) echo ${deployed ? 'success' : 'failure'} ;;
  *"/deployments/1/statuses"*) echo inactive ;;
  *"/deployments/2 "*) echo ${deployed ?? ''} ;;`;

describe('ci.yml change detection', () => {
  const script = runScript('changes', '- id: detect');

  /** 変更したパスから、`changes`の出力を求める。`main`へのpushでは`sinceDeploy`が前回の配信からの差分になる。 */
  function detect(paths, { event = 'pull_request', ref = 'refs/pull/1/merge', base = 'base', deployed, sinceDeploy = paths } = {}) {
    stub('git', `
      "cat-file -e base^{commit}") ;;
      "cat-file -e "*) exit 1 ;;
      "-c core.quotePath=false diff --name-only base head") cat <<'PATHS'\n${paths.join('\n')}\nPATHS\n;;
      "-c core.quotePath=false diff --name-only deployed head") cat <<'PATHS'\n${sinceDeploy.join('\n')}\nPATHS\n;;
      "merge-base --is-ancestor deployed head") ;;`);
    stub('gh', deployments(deployed));
    const result = runStep(script, { GITHUB_EVENT_NAME: event, GITHUB_REF: ref, GITHUB_SHA: 'head', BASE_SHA: base });
    expect(result.stderr).not.toContain('unexpected');
    expect(result.status, result.stderr).toBe(0);
    return Object.entries(result.outputs).filter(([, value]) => value === 'true').map(([name]) => name);
  }
  const mainPush = { event: 'push', ref: 'refs/heads/main' };
  const everything = ['web', 'e2e', 'ios', 'ios_native'];

  it.each([
    ['documents and store images', ['README.md', 'docs/ANALYTICS.md', 'docs/dev-log/a.md', 'ios/docs/APP_STORE_METADATA.md', 'ios/docs/screenshots/a.png', 'ios/design/app-store-screenshots/screens/a.png'], []],
    ['repository settings', ['LICENSE', '.gitignore', '.claude/settings.json', '.github/dependabot.yml', '.github/release.yml'], []],
    ['Web code', ['src/main.tsx'], ['web', 'e2e']],
    ['public assets and unknown files', ['public/CNAME', 'something-new.txt'], ['web', 'e2e']],
    ['shared code', ['packages/editor-core/model/Board.ts'], ['web', 'e2e', 'ios']],
    ['Swift code', ['ios/App/WebViewModel.swift'], ['ios', 'ios_native']],
    ['iOS Web code', ['ios/Web/src/styles.css'], ['e2e', 'ios', 'ios_native']],
    ['workflows', ['.github/workflows/ci.yml'], everything],
    ['documents with Swift code', ['README.md', 'ios/project.yml'], ['ios', 'ios_native']],
  ])('selects the jobs for %s in a pull request', (_name, paths, expected) => {
    expect(detect(paths)).toEqual(expected);
  });

  // E2Eは`web`ジョブだけで動く。読むファイルが増えたのに判定が変わらないと、`ios/`だけの変更で走らない。
  it('runs E2E for every iOS file that E2E reads', () => {
    const lines = execFileSync('git', ['grep', '-hoE', "ios/(Web|App|test-fixtures|scripts|UITests)/[^'\"`]+", '--', 'tests/e2e'], { cwd: repoRoot, encoding: 'utf8' });
    const files = new Set(lines.split('\n').filter((path) => path && !path.includes('$')));
    expect(files.size).toBeGreaterThan(0);
    for (const file of files) expect(detect([file]), file).toContain('e2e');
  });

  // gitは既定で、日本語や引用符を含むパスを引用符で囲んで書き換える。
  it('classifies the names that git would quote', () => {
    const repo = join(dir, 'repo');
    const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim();
    execFileSync('git', ['init', '-q', repo]);
    git('commit', '-q', '--allow-empty', '-m', 'base');
    const change = (path) => {
      mkdirSync(join(repo, path, '..'), { recursive: true });
      writeFileSync(join(repo, path), '');
      git('add', '-A');
      git('commit', '-q', '-m', path);
      const env = { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/1/merge', GITHUB_SHA: git('rev-parse', 'HEAD'), BASE_SHA: git('rev-parse', 'HEAD~1') };
      const { outputs } = runStep(script, env, repo);
      return Object.keys(outputs).filter((name) => outputs[name] === 'true');
    };
    expect(change('ios/App/編み図.swift')).toEqual(['ios', 'ios_native']);
    expect(change('ios/docs/screenshots/編み図 1.png')).toEqual([]);
    expect(change('ios/App/a"b.swift')).toEqual(everything);
  });

  it('starts each job from its own output', () => {
    const body = job('changes');
    for (const name of everything) expect(body).toContain(`      ${name}: \${{ steps.detect.outputs.${name} }}\n`);
    for (const [name, output] of [['web', 'e2e'], ['ios_web', 'ios'], ['ios', 'ios_native']]) {
      expect(job(name)).toMatch(new RegExp(`^ {4}needs: changes\\n {4}if: needs\\.changes\\.outputs\\.${output} == 'true'$`, 'm'));
    }
  });

  it('validates everything when the changed files are unknown', () => {
    expect(detect([], { event: 'workflow_dispatch', ref: 'refs/heads/feature' })).toEqual(everything);
    expect(detect([], { base: '' })).toEqual(everything);
    expect(detect([], { base: '0000000000000000000000000000000000000000' })).toEqual(everything);
    expect(detect([], { base: 'missing' })).toEqual(everything);
  });

  it('leaves the Simulator to Full iOS validation on main', () => {
    expect(detect(['ios/App/WebViewModel.swift'], { ...mainPush, deployed: 'deployed' })).toEqual(['ios']);
    expect(detect(['.github/workflows/ci.yml'], { ...mainPush, deployed: 'deployed' })).toEqual(['web', 'e2e', 'ios']);
    expect(detect([], { ...mainPush, base: 'missing' })).toEqual(['web', 'e2e', 'ios']);
  });

  it('publishes Web changes that an earlier main run did not deploy', () => {
    const undeployed = { ...mainPush, deployed: 'deployed', sinceDeploy: ['src/main.tsx', 'ios/Web/src/styles.css', 'README.md'] };
    expect(detect(['README.md'], undeployed)).toEqual(['web', 'e2e']);
  });

  it('does not publish or repeat E2E for iOS changes that earlier main runs validated', () => {
    const earlier = { ...mainPush, deployed: 'deployed', sinceDeploy: ['ios/Web/src/styles.css', 'README.md'] };
    expect(detect(['README.md'], earlier)).toEqual([]);
    expect(detect(['ios/Web/src/styles.css'], earlier)).toEqual(['e2e', 'ios']);
  });

  it('publishes when the last deployment is unknown', () => {
    expect(detect(['README.md'], mainPush)).toEqual(['web', 'e2e']);
  });
});

describe('ci.yml gate', () => {
  const script = runScript('ci-gate', 'Require the checks');
  const passed = {
    CHANGES_RESULT: 'success', DOCS_RESULT: 'success', UNIT_RESULT: 'success',
    E2E_NEEDED: 'false', IOS_NEEDED: 'false', IOS_NATIVE_NEEDED: 'false',
    WEB_RESULT: 'skipped', IOS_WEB_RESULT: 'skipped', IOS_RESULT: 'skipped',
  };
  const gate = (env) => runStep(script, { ...passed, ...env }).status;

  it('passes a documentation-only change once the always-on jobs succeed', () => {
    expect(gate({})).toBe(0);
  });

  it.each(['CHANGES_RESULT', 'DOCS_RESULT', 'UNIT_RESULT'])('requires %s for every change', (name) => {
    for (const result of ['failure', 'cancelled', 'skipped']) expect(gate({ [name]: result }), result).toBe(1);
  });

  it.each([['E2E_NEEDED', 'WEB_RESULT'], ['IOS_NEEDED', 'IOS_WEB_RESULT'], ['IOS_NATIVE_NEEDED', 'IOS_RESULT']])('requires the job selected by %s', (needed, result) => {
    expect(gate({ [needed]: 'true', [result]: 'success' })).toBe(0);
    for (const value of ['failure', 'cancelled', 'skipped']) expect(gate({ [needed]: 'true', [result]: value }), value).toBe(1);
    expect(gate({ [needed]: '' })).toBe(1);
  });

  it('passes every result and decision to the gate', () => {
    const body = job('ci-gate');
    for (const name of ['changes', 'unit', 'web', 'ios_web', 'ios', 'app_store_docs']) {
      expect(body).toMatch(new RegExp(`needs: \\[[^\\]]*\\b${name}\\b`));
      expect(body).toContain(`needs.${name}.result }}`);
    }
    for (const [name, output] of [['E2E_NEEDED', 'e2e'], ['IOS_NEEDED', 'ios'], ['IOS_NATIVE_NEEDED', 'ios_native']]) {
      expect(body).toContain(`          ${name}: \${{ needs.changes.outputs.${output} }}\n`);
    }
    for (const [name, needed] of [['CHANGES', 'changes'], ['DOCS', 'app_store_docs'], ['UNIT', 'unit'], ['WEB', 'web'], ['IOS_WEB', 'ios_web'], ['IOS', 'ios']]) {
      expect(body).toContain(`          ${name}_RESULT: \${{ needs.${needed}.result }}\n`);
    }
    // 必要なジョブが失敗してもこのジョブを走らせ、skipを成功と取り違えないようにする。
    expect(body).toMatch(/^ {4}if: always\(\)$/m);
  });

  it('runs the unit tests and the document checks for every change', () => {
    for (const name of ['unit', 'app_store_docs']) expect(job(name)).not.toMatch(/^ {4}(if|needs):/m);
    expect(job('unit')).toContain('run: npm test');
  });
});

describe('ci.yml deployment', () => {
  const deploy = job('deploy');
  const script = runScript('deploy', 'Refuse to replace a newer deployment');

  function guard(relation) {
    stub('gh', `${deployments('deployed')}
      *"/compare/head...deployed "*) echo ${relation} ;;`);
    return runStep(script, { GITHUB_SHA: 'head' }).status;
  }

  it('publishes only Web changes on main after the gate', () => {
    for (const condition of ['!cancelled()', "github.ref == 'refs/heads/main'", "needs.changes.outputs.web == 'true'", "needs.ci-gate.result == 'success'", "needs.web.result == 'success'"]) {
      expect(deploy.match(/^ {4}if: (.*)$/m)?.[1]).toContain(condition);
    }
    expect(deploy).toMatch(/^ {4}needs: \[changes, ci-gate, web\]$/m);
    // 配信するときだけ、`web`ジョブが成果物を用意する。
    expect(job('web').split("if: github.ref == 'refs/heads/main' && needs.changes.outputs.web == 'true'")).toHaveLength(3);
  });

  it('refuses to replace a newer version when an old run is rerun', () => {
    expect(guard('ahead')).toBe(1);
    expect(guard('diverged')).toBe(1);
    expect(guard('behind')).toBe(0);
    expect(guard('identical')).toBe(0);
  });

  it('refuses to deploy a rerun when the current version is unknown', () => {
    stub('gh', deployments());
    expect(runStep(script, { GITHUB_SHA: 'head' }).status).not.toBe(0);
  });

  it('checks the current version only in reruns, before deploying', () => {
    const steps = deploy.split(/(?=^ {6}- )/m).slice(1);
    const at = steps.findIndex((step) => step.includes('Refuse to replace a newer deployment'));
    expect(steps[at]).toContain('if: github.run_attempt > 1');
    expect(at).toBeLessThan(steps.findIndex((step) => step.includes('actions/deploy-pages@')));
  });
});

// 上限が無いジョブは、止まると6時間、次の配信やmacOSランナーの順番待ちを止める。
it.each(['ci.yml', 'ios-full.yml'])('gives every job in %s a time limit', (file) => {
  const workflow = readFileSync(join(repoRoot, '.github/workflows', file), 'utf8');
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n')).split(/^(?= {2}[\w-]+:\n)/m).slice(1);
  expect(jobs.length).toBeGreaterThan(3);
  for (const body of jobs) expect(body, body.split('\n')[0]).toMatch(/^ {4}timeout-minutes: \d+$/m);
});

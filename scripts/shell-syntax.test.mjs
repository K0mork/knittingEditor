// @vitest-environment node
// CIで実行されないものも含めて、リポジトリのシェルスクリプトにシェバングに従った構文検査を通す。
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

function shellFromShebang(script) {
  const line = readFileSync(script, 'utf8').split('\n', 1)[0].trim();
  const match = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(line);
  if (!match) throw new Error(`${script}: missing shebang`);
  const interpreter = match[1].split('/').pop();
  if (interpreter === 'sh' || interpreter === 'bash') return interpreter;
  if (interpreter === 'env' && (match[2] === 'sh' || match[2] === 'bash')) return match[2];
  throw new Error(`${script}: unknown shebang ${line}`);
}

function checkShellScripts(scripts) {
  const failures = [];
  for (const script of scripts) {
    let shell;
    try {
      shell = shellFromShebang(script);
    } catch (error) {
      failures.push(error.message);
      continue;
    }
    const result = spawnSync(shell, ['-n', script], { encoding: 'utf8' });
    if (result.status !== 0) failures.push(`${script} failed ${shell} -n: ${(result.stderr || result.error?.message || '').trim()}`);
  }
  if (failures.length > 0) throw new Error(failures.join('\n'));
}

describe('shell scripts', () => {
  let directory;
  beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'shell-syntax-')); });
  afterEach(() => { rmSync(directory, { recursive: true, force: true }); });

  function temporaryScript(content) {
    const script = join(directory, 'script.sh');
    writeFileSync(script, content);
    return [script];
  }

  it('pass the syntax check of the shell in their shebang', () => {
    const tracked = execFileSync('git', ['ls-files', '*.sh'], { cwd: repoRoot, encoding: 'utf8' }).split('\n').filter(Boolean);
    expect(tracked).toContain('ios/scripts/check-release-assets.sh');
    checkShellScripts(tracked.map((path) => join(repoRoot, path)));
  });

  it('are rejected for an unknown shebang', () => {
    expect(() => checkShellScripts(temporaryScript('#!/usr/bin/env zsh\necho ok\n'))).toThrow(/unknown shebang/);
  });

  it('are rejected for a syntax error', () => {
    expect(() => checkShellScripts(temporaryScript('#!/bin/sh\nif [ -n "" ; then\n'))).toThrow(/failed sh -n/);
  });
});

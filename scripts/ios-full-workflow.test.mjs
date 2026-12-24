// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const full = readFileSync(new URL('../.github/workflows/ios-full.yml', import.meta.url), 'utf8');

// ジョブは行頭のキーで始まり、同じ字下げの次のキーの手前まで続く。中の空白の量には依存しない。
function job(workflow, name) {
  const pattern = new RegExp(`^([ \\t]+)${name}:[ \\t]*\\r?\\n([\\s\\S]*?)(?=^\\1[\\w-]+:|$(?![\\s\\S]))`, 'm');
  return workflow.match(pattern)?.[2] ?? '';
}

describe('ios-full.yml nightly skip', () => {
  const decide = job(full, 'decide');

  it.each(['ios_full', 'app_update', 'release_archive'])('runs %s only after an approved decide job', (name) => {
    const body = job(full, name);
    expect(body, `ios-full.yml must contain the ${name} job`).not.toBe('');
    expect(body).toMatch(/^ {4}needs:[ \t]*decide[ \t]*$/m);
    expect(body).toMatch(/^ {4}if:[ \t]*needs\.decide\.outputs\.run[ \t]*==[ \t]*'true'[ \t]*$/m);
  });

  it('skips only a nightly run whose commit already passed', () => {
    const guard = decide.indexOf('"$GITHUB_EVENT_NAME" != schedule');
    expect(guard, 'decide must special-case the nightly schedule').toBeGreaterThan(-1);
    expect(decide.slice(0, guard)).not.toContain('run=false');
    const schedule = decide.slice(guard);
    expect(schedule).toMatch(/\]\]; then\r?\n[ \t]+echo "run=true" >> "\$GITHUB_OUTPUT"\r?\n[ \t]+exit 0/);
    expect(schedule).toContain('head_sha=$GITHUB_SHA');
    expect(schedule).toContain('status=success');
    expect(schedule).toContain('run=false');
  });
});

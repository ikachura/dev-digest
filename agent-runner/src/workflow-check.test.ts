import { describe, it, expect } from 'vitest';
import { refuseWorkflow } from './workflow-check.js';

const jobs = 'jobs:\n  a:\n    runs-on: ubuntu-latest\n';

describe('refuseWorkflow (AC-6)', () => {
  it.each([
    'on: pull_request\n',
    'on: [push, pull_request]\n',
    'on:\n  pull_request:\n    types: [opened]\n',
    // The word outside of `on` or below an event starts nothing.
    '# pull_request_target\non:\n  push:\n    branches: [pull_request_target]\nname: pull_request_target\n',
  ])('accepts %j', (on) => expect(refuseWorkflow(on + jobs)).toBeNull());

  it.each([
    'on: pull_request_target\n',
    'on: [push, pull_request_target]\n',
    'on:\n  - pull_request_target\n',
    'on:\n  pull_request_target:\n    types: [opened]\n',
    '"on":\n  "pull_request_target": {}\n',
    'on: "pull_request\\u005ftarget"\n',
    'on:\n  ? "pull_request\\x5ftarget"\n  : null\n',
    '"\\x6fn": pull_request_target\n',
    'x: &e pull_request_target\non: *e\n',
    'x: &e pull_request_target\non: [*e]\n',
    'x: &e pull_request_target\non:\n  *e : {}\n',
    'x: &e\n  pull_request_target: {}\non:\n  <<: *e\n  push: {}\n',
    'x: &e\n  on: pull_request_target\n<<: *e\n',
    '%YAML 1.1\n---\non: pull_request_target\n',
    'On: Pull_Request_Target\n',
    'on: !!str pull_request_target\n',
  ])('refuses pull_request_target in %j', (on) =>
    expect(refuseWorkflow(on + jobs)).toMatch(/pull_request_target/),
  );

  it.each([
    ['', /empty/],
    ['# only a comment\n', /empty/],
    ['just text', /mapping/],
    ['- a\n- b\n', /mapping/],
    ['on: push\n---\non: push\n', /more than one/],
    ['on: push\njobs: [\n', /not valid YAML: .* at line \d+, column \d+$/],
    ['on: push\non: push\n', /not valid YAML/],
    ['on: *nothing\n', /not valid YAML/],
  ])('refuses %j', (text, reason) => {
    const res = refuseWorkflow(text);
    expect(res).toMatch(reason);
    expect(res).not.toContain('\n');
  });

  it('refuses an alias bomb', () => {
    const bomb = `a: &a [x,x,x,x,x,x,x,x,x]\n${'bcdefgh'
      .split('')
      .map((c, i) => `${c}: &${c} [${Array(9).fill(`*${'abcdefgh'[i]}`).join(',')}]\n`)
      .join('')}on: push\n`;
    expect(refuseWorkflow(bomb)).toMatch(/alias/);
  });
});

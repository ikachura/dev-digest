import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/platform/config.js';

const folders = (value?: string) => loadConfig({ PROJECT_CONTEXT_DIRS: value }).contextFolders;

describe('PROJECT_CONTEXT_DIRS → config.contextFolders', () => {
  it('replaces the default folders, trimmed, in the given order', () => {
    expect(folders('rules, docs')).toEqual(['rules', 'docs']);
  });

  it('keeps case and drops duplicates', () => {
    expect(folders('Docs,docs,Docs')).toEqual(['Docs', 'docs']);
  });

  it('drops entries that are not a single folder name', () => {
    expect(folders('docs/specs,rules,../up,a\\b,.,..,,/abs')).toEqual(['rules']);
  });

  it.each([undefined, '', ' , ', '../x, a/b, ..'])('uses the default for %j', (value) => {
    expect(folders(value)).toEqual(['specs', 'docs', 'insights']);
  });
});

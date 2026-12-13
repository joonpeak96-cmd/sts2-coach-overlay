import { describe, expect, it } from 'vitest';
import { getCandidateBaseRoots } from '../server/saveWatcher.mjs';

describe('Zero-Mod Cross-Platform Save Watcher Discovery', () => {
  it('resolves Windows APPDATA save root', () => {
    const roots = getCandidateBaseRoots(
      { APPDATA: 'C:\\Users\\player\\AppData\\Roaming' },
      'win32',
      'C:\\Users\\player',
    );
    expect(roots.some((r) => /SlayTheSpire2/i.test(r))).toBe(true);
  });

  it('resolves macOS Application Support save root', () => {
    const roots = getCandidateBaseRoots({}, 'darwin', '/Users/player');
    expect(roots.some((r) => r.includes('Application Support') && r.includes('SlayTheSpire2'))).toBe(true);
  });

  it('resolves Linux native and Steam Deck Proton compatdata 2868840 roots', () => {
    const roots = getCandidateBaseRoots({}, 'linux', '/home/deck');
    expect(roots.some((r) => r.includes('.local') && r.includes('SlayTheSpire2'))).toBe(true);
    expect(roots.some((r) => r.includes('2868840') && r.includes('SlayTheSpire2'))).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { createInitialAppState } from '../data/defaultState';
import {
  DEFAULT_SUBWAY_PRESETS,
  formatSubwayPresetLabel,
  isValidSubwayPresetTimes,
  normalizeSubwayPresets,
} from './subwayPresets';
import { stripSecretsForExport } from './e3Sync';

describe('normalizeSubwayPresets (migration)', () => {
  it('fills in the three defaults for old data without the field', () => {
    expect(normalizeSubwayPresets(undefined)).toEqual(DEFAULT_SUBWAY_PRESETS);
    expect(normalizeSubwayPresets(null)).toEqual(DEFAULT_SUBWAY_PRESETS);
    expect(normalizeSubwayPresets('nope')).toEqual(DEFAULT_SUBWAY_PRESETS);
  });

  it('returns copies, not the shared default objects', () => {
    const result = normalizeSubwayPresets(undefined);
    result[0].startMin = 0;
    expect(DEFAULT_SUBWAY_PRESETS[0].startMin).toBe(660);
  });

  it('keeps user presets as-is, including an intentionally empty list', () => {
    const mine = [{ id: 'morning', startMin: 480, endMin: 720 }];
    expect(normalizeSubwayPresets(mine)).toEqual(mine);
    expect(normalizeSubwayPresets([])).toEqual([]);
  });

  it('drops invalid entries and repairs missing/duplicate ids', () => {
    const result = normalizeSubwayPresets([
      { startMin: 540, endMin: 840 },
      { id: 'x', startMin: 900, endMin: 800 }, // end before start
      { id: 'x', startMin: 600, endMin: 900 },
      { id: 'x', startMin: 700, endMin: 1000 },
      { id: 'bad', startMin: 'nine', endMin: 900 },
      null,
    ]);
    expect(result).toHaveLength(3);
    expect(new Set(result.map((p) => p.id)).size).toBe(3);
    expect(result[0]).toMatchObject({ startMin: 540, endMin: 840 });
  });
});

describe('formatSubwayPresetLabel', () => {
  it('formats whole and half hours like the old hardcoded labels', () => {
    expect(formatSubwayPresetLabel({ startMin: 660, endMin: 960 })).toBe('11:00–16:00 (5h)');
    expect(formatSubwayPresetLabel({ startMin: 780, endMin: 1050 })).toBe('13:00–17:30 (4.5h)');
    expect(formatSubwayPresetLabel({ startMin: 1020, endMin: 1320 })).toBe('17:00–22:00 (5h)');
  });

  it('formats other durations readably', () => {
    expect(formatSubwayPresetLabel({ startMin: 540, endMin: 825 })).toBe('09:00–13:45 (4h45m)');
    expect(formatSubwayPresetLabel({ startMin: 540, endMin: 585 })).toBe('09:00–09:45 (45m)');
  });
});

describe('isValidSubwayPresetTimes', () => {
  it('requires end after start within one day', () => {
    expect(isValidSubwayPresetTimes(660, 960)).toBe(true);
    expect(isValidSubwayPresetTimes(960, 660)).toBe(false);
    expect(isValidSubwayPresetTimes(660, 660)).toBe(false);
    expect(isValidSubwayPresetTimes(-30, 660)).toBe(false);
    expect(isValidSubwayPresetTimes(660, 1500)).toBe(false);
    expect(isValidSubwayPresetTimes(NaN, 960)).toBe(false);
  });
});

describe('presets in app state / backup export', () => {
  it('new state starts with the defaults', () => {
    expect(createInitialAppState().settings.subwayPresets).toEqual(DEFAULT_SUBWAY_PRESETS);
  });

  it('survives secret-free backup export', () => {
    const state = createInitialAppState();
    state.settings.subwayPresets = [{ id: 'morning', startMin: 480, endMin: 720 }];
    expect(stripSecretsForExport(state).settings.subwayPresets).toEqual(
      state.settings.subwayPresets
    );
  });
});

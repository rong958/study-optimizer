import { describe, expect, it } from 'vitest';
import { createInitialAppState } from '../data/defaultState';
import { StudyTask } from '../types/schedule';
import { parseNycuE3Ics } from './e3Parser';
import {
  E3_AUTO_SYNC_MIN_INTERVAL_MS,
  isValidE3IcsUrl,
  mergeE3Tasks,
  sanitizeE3SyncError,
  shouldAutoSyncE3,
  stripSecretsForExport,
} from './e3Sync';

// Fake URL for tests only — never a real subscription link/token.
const FAKE_E3_URL = 'https://e3p.nycu.edu.tw/calendar/export_execute.php?userid=0&authtoken=FAKE';

function makeTask(patch: Partial<StudyTask>): StudyTask {
  return {
    id: 'e3-uid-1',
    externalUid: 'uid-1@e3p.nycu.edu.tw',
    source: 'nycu_e3',
    title: '作業一',
    type: 'homework',
    subjectId: 'subj-a',
    coupledSubjectIds: [],
    examMultiplier: 1,
    baseEffectiveMin: 90,
    completedEffectiveMin: 0,
    dueDate: '2027-01-10',
    dueTimeMin: 1439,
    leadDays: 7,
    minPrepDays: 1,
    difficulty: 'medium',
    allowCampusWork: true,
    unitLabel: '部分',
    totalUnits: 0,
    completedUnits: 0,
    completed: false,
    ...patch,
  };
}

describe('E3 auto-sync throttling', () => {
  const now = Date.parse('2027-01-01T12:00:00.000Z');

  it('only accepts NYCU E3 calendar URLs', () => {
    expect(isValidE3IcsUrl(FAKE_E3_URL)).toBe(true);
    expect(isValidE3IcsUrl('https://e3.nycu.edu.tw/calendar/export_execute.php?x=1')).toBe(true);
    expect(isValidE3IcsUrl('https://example.com/calendar.ics')).toBe(false);
    expect(isValidE3IcsUrl('')).toBe(false);
    expect(isValidE3IcsUrl(undefined)).toBe(false);
  });

  it('syncs on load when a URL is saved and never synced', () => {
    expect(shouldAutoSyncE3({ e3IcsUrl: FAKE_E3_URL }, now)).toBe(true);
    expect(shouldAutoSyncE3({ e3IcsUrl: '' }, now)).toBe(false);
  });

  it('skips when the last attempt is inside the throttle window', () => {
    const recent = new Date(now - E3_AUTO_SYNC_MIN_INTERVAL_MS + 60_000).toISOString();
    expect(
      shouldAutoSyncE3({ e3IcsUrl: FAKE_E3_URL, lastE3SyncAttemptAt: recent }, now)
    ).toBe(false);
    expect(shouldAutoSyncE3({ e3IcsUrl: FAKE_E3_URL, lastE3SyncAt: recent }, now)).toBe(false);
  });

  it('syncs again once the throttle window has passed, even after a failure', () => {
    const old = new Date(now - E3_AUTO_SYNC_MIN_INTERVAL_MS - 1000).toISOString();
    expect(shouldAutoSyncE3({ e3IcsUrl: FAKE_E3_URL, lastE3SyncAttemptAt: old }, now)).toBe(true);
  });
});

describe('mergeE3Tasks (UID dedupe / reschedule)', () => {
  it('updates a rescheduled event in place and preserves local edits', () => {
    const existing = [
      makeTask({
        completed: true,
        completedEffectiveMin: 45,
        baseEffectiveMin: 240,
        leadDays: 10,
        notes: '我自己的筆記',
      }),
    ];
    const incoming = [
      makeTask({ title: '作業一（延期）', dueDate: '2027-01-17', dueTimeMin: 1200, type: 'exam', subjectId: 'subj-b' }),
    ];
    const { tasks, added, updated } = mergeE3Tasks(existing, incoming);
    expect(tasks).toHaveLength(1);
    expect(added).toBe(0);
    expect(updated).toBe(1);
    expect(tasks[0].dueDate).toBe('2027-01-17');
    expect(tasks[0].title).toBe('作業一（延期）');
    expect(tasks[0].type).toBe('exam');
    expect(tasks[0].subjectId).toBe('subj-b');
    // Local edits survive the sync.
    expect(tasks[0].completed).toBe(true);
    expect(tasks[0].completedEffectiveMin).toBe(45);
    expect(tasks[0].baseEffectiveMin).toBe(240);
    expect(tasks[0].leadDays).toBe(10);
    expect(tasks[0].notes).toBe('我自己的筆記');
  });

  it('adds new events and never deletes tasks that vanish from E3', () => {
    const existing = [makeTask({}), makeTask({ id: 'manual-1', externalUid: undefined, source: 'manual', title: '手動待辦' })];
    const incoming = [makeTask({ id: 'e3-uid-2', externalUid: 'uid-2@e3p.nycu.edu.tw', title: '作業二' })];
    const { tasks, added } = mergeE3Tasks(existing, incoming);
    expect(added).toBe(1);
    expect(tasks).toHaveLength(3);
    expect(tasks.some((t) => t.id === 'manual-1')).toBe(true);
    expect(tasks.some((t) => t.externalUid === 'uid-1@e3p.nycu.edu.tw')).toBe(true);
  });

  it('collapses duplicate UIDs within one feed into a single task', () => {
    const incoming = [
      makeTask({ dueDate: '2027-01-10' }),
      makeTask({ dueDate: '2027-01-12', title: '作業一（改期）' }),
    ];
    const { tasks } = mergeE3Tasks([], incoming);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].dueDate).toBe('2027-01-12');
  });
});

describe('secret handling', () => {
  it('strips private calendar URLs from exported backups/snapshots', () => {
    const state = createInitialAppState('2027-01-01');
    state.reminders.e3IcsUrl = FAKE_E3_URL;
    state.reminders.googleIcsUrl = 'https://calendar.google.com/calendar/ical/fake/private.ics';
    const exported = stripSecretsForExport(state);
    expect(exported.reminders.e3IcsUrl).toBe('');
    expect(exported.reminders.googleIcsUrl).toBe('');
    expect(JSON.stringify(exported)).not.toContain('authtoken');
    // Original state (localStorage copy) is untouched.
    expect(state.reminders.e3IcsUrl).toBe(FAKE_E3_URL);
  });

  it('sanitizes URLs and tokens out of sync error messages', () => {
    const msg = sanitizeE3SyncError(new Error(`fetch failed for ${FAKE_E3_URL}`));
    expect(msg).not.toContain('authtoken=FAKE');
    expect(msg).not.toContain('e3p.nycu.edu.tw');
  });
});

describe('parseNycuE3Ics duplicate UID handling', () => {
  it('keeps only the last occurrence of a duplicated UID', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:dup-1@e3p.nycu.edu.tw',
      'SUMMARY:作業一',
      'DTSTART:20270110T010000Z',
      'DTEND:20270110T010000Z',
      'CATEGORIES:1151.517509',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:dup-1@e3p.nycu.edu.tw',
      'SUMMARY:作業一',
      'DTSTART:20270117T010000Z',
      'DTEND:20270117T010000Z',
      'CATEGORIES:1151.517509',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const parsed = parseNycuE3Ics(ics, '2027-01-01', [], {
      hwLeadDays: 7,
      examLeadDays: 14,
      examMinPrepDays: 3,
    });
    expect(parsed.tasks).toHaveLength(1);
    expect(parsed.tasks[0].dueDate).toBe('2027-01-17');
    expect(parsed.upcomingCount).toBe(1);
  });
});

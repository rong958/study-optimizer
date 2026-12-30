import { AppState, StudyTask } from '../types/schedule';

/**
 * E3 auto-sync helpers.
 *
 * The E3 calendar subscription URL contains a personal authtoken and must be
 * treated like a password: it lives only in this browser's localStorage,
 * and must never be written to logs, backups, snapshots, or error messages.
 */

/** Minimum gap between automatic (on-page-load) sync attempts. */
export const E3_AUTO_SYNC_MIN_INTERVAL_MS = 30 * 60 * 1000;

const E3_URL_PREFIXES = ['https://e3p.nycu.edu.tw/', 'https://e3.nycu.edu.tw/'];

export function isValidE3IcsUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return E3_URL_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

export interface E3SyncTiming {
  e3IcsUrl?: string;
  lastE3SyncAt?: string;
  lastE3SyncAttemptAt?: string;
}

/**
 * Decide whether opening the page should trigger an automatic sync.
 * Throttled by the most recent attempt (success or failure) so reopening
 * the page repeatedly never hammers E3. Manual sync bypasses this check.
 */
export function shouldAutoSyncE3(
  timing: E3SyncTiming,
  nowMs: number = Date.now(),
  minIntervalMs: number = E3_AUTO_SYNC_MIN_INTERVAL_MS
): boolean {
  if (!isValidE3IcsUrl(timing.e3IcsUrl)) return false;
  const lastAttempt = Math.max(
    parseTimeMs(timing.lastE3SyncAttemptAt),
    parseTimeMs(timing.lastE3SyncAt)
  );
  if (!lastAttempt) return true;
  return nowMs - lastAttempt >= minIntervalMs;
}

function parseTimeMs(iso: string | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

/** Strip anything that could leak the subscription URL/token from an error. */
export function sanitizeE3SyncError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '同步失败';
  const cleaned = raw
    .replace(/https?:\/\/\S+/gi, '[网址已隐藏]')
    .replace(/authtoken=[^&\s"']+/gi, 'authtoken=[已隐藏]')
    .trim()
    .slice(0, 160);
  return cleaned || '同步失败';
}

export interface MergeE3TasksResult {
  tasks: StudyTask[];
  added: number;
  updated: number;
}

/**
 * Merge freshly parsed E3 tasks into existing tasks, keyed by externalUid
 * (falling back to the deterministic task id for legacy imports).
 *
 * - Same UID = same event: update only E3-owned fields (title, due date/time,
 *   type, subject) so a teacher rescheduling an assignment moves the existing
 *   item instead of duplicating it.
 * - Local edits (completed, progress, estimated minutes, lead days, notes…)
 *   are preserved.
 * - Events that disappear from E3 are left untouched — never auto-deleted.
 * - Duplicate UIDs inside one feed collapse into a single task (last wins).
 */
export function mergeE3Tasks(existing: StudyTask[], incoming: StudyTask[]): MergeE3TasksResult {
  const tasks = [...existing];
  const indexByUid = new Map<string, number>();
  const indexById = new Map<string, number>();
  tasks.forEach((t, i) => {
    if (t.externalUid) indexByUid.set(t.externalUid, i);
    indexById.set(t.id, i);
  });

  let added = 0;
  let updated = 0;
  for (const inc of incoming) {
    const idx =
      (inc.externalUid ? indexByUid.get(inc.externalUid) : undefined) ?? indexById.get(inc.id);
    if (idx === undefined) {
      indexById.set(inc.id, tasks.length);
      if (inc.externalUid) indexByUid.set(inc.externalUid, tasks.length);
      tasks.push(inc);
      added++;
    } else {
      const prev = tasks[idx];
      tasks[idx] = {
        ...prev,
        title: inc.title,
        dueDate: inc.dueDate,
        dueTimeMin: inc.dueTimeMin,
        type: inc.type,
        subjectId: inc.subjectId,
        source: 'nycu_e3',
        externalUid: inc.externalUid ?? prev.externalUid,
      };
      if (inc.externalUid) indexByUid.set(inc.externalUid, idx);
      updated++;
    }
  }
  return { tasks, added, updated };
}

/**
 * Return a copy of the app state safe to export as a JSON backup/snapshot:
 * private calendar subscription URLs (E3 + Google secret iCal) are removed.
 * Restoring such a backup keeps the URLs already saved in this browser
 * (see importStateJson), so nothing breaks — the secret simply never
 * travels inside a file that might be shared or committed to a repo.
 */
export function stripSecretsForExport(state: AppState): AppState {
  return {
    ...state,
    reminders: {
      ...state.reminders,
      e3IcsUrl: '',
      googleIcsUrl: '',
      lastE3SyncError: undefined,
    },
  };
}

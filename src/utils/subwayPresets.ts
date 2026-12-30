import { SubwayPreset } from '../types/schedule';

/**
 * Editable Subway shift presets ("預排"): the user's usual shift windows,
 * stored in settings.subwayPresets so they persist in localStorage and in
 * JSON backups. Tapping a preset adds a real SubwayShift for the selected
 * date; editing presets never touches already-scheduled shifts.
 */

export const DEFAULT_SUBWAY_PRESETS: SubwayPreset[] = [
  { id: 'preset-subway-1', startMin: 660, endMin: 960 }, // 11:00–16:00
  { id: 'preset-subway-2', startMin: 780, endMin: 1050 }, // 13:00–17:30
  { id: 'preset-subway-3', startMin: 1020, endMin: 1320 }, // 17:00–22:00
];

export function isValidSubwayPresetTimes(startMin: number, endMin: number): boolean {
  return (
    Number.isFinite(startMin) &&
    Number.isFinite(endMin) &&
    startMin >= 0 &&
    endMin <= 1440 &&
    endMin > startMin
  );
}

function minToTime(min: number): string {
  const w = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(w / 60)).padStart(2, '0')}:${String(w % 60).padStart(2, '0')}`;
}

/** Auto-generated label, e.g. "11:00–16:00 (5h)" or "13:00–17:30 (4.5h)". */
export function formatSubwayPresetLabel(preset: Pick<SubwayPreset, 'startMin' | 'endMin'>): string {
  const durMin = preset.endMin - preset.startMin;
  let dur: string;
  if (durMin % 30 === 0) {
    dur = `${durMin / 60}h`;
  } else if (durMin < 60) {
    dur = `${durMin}m`;
  } else {
    dur = `${Math.floor(durMin / 60)}h${durMin % 60}m`;
  }
  return `${minToTime(preset.startMin)}–${minToTime(preset.endMin)} (${dur})`;
}

/**
 * Migration / sanitization for persisted or imported data:
 * - missing or non-array value (old localStorage / old backup) -> defaults
 * - array -> keep only entries with valid times; repair missing/duplicate ids
 * - empty array stays empty (user deleted every preset on purpose; the UI
 *   still lets them add one back)
 */
export function normalizeSubwayPresets(input: unknown): SubwayPreset[] {
  if (!Array.isArray(input)) {
    return DEFAULT_SUBWAY_PRESETS.map((p) => ({ ...p }));
  }
  const seenIds = new Set<string>();
  const result: SubwayPreset[] = [];
  input.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return;
    const { id, startMin, endMin } = raw as Partial<SubwayPreset>;
    if (typeof startMin !== 'number' || typeof endMin !== 'number') return;
    if (!isValidSubwayPresetTimes(startMin, endMin)) return;
    let safeId = typeof id === 'string' && id.trim() ? id : `preset-subway-${i + 1}`;
    while (seenIds.has(safeId)) safeId = `${safeId}-x`;
    seenIds.add(safeId);
    result.push({ id: safeId, startMin, endMin });
  });
  return result;
}

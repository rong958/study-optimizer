import { DayOfWeek } from '../types/schedule';

export const WEEKDAY_NAMES_ZH: Record<DayOfWeek, string> = {
  0: '周日',
  1: '周一',
  2: '周二',
  3: '周三',
  4: '周四',
  5: '周五',
  6: '周六',
};

export const WEEKDAY_SHORT_ZH: Record<DayOfWeek, string> = {
  0: '日',
  1: '一',
  2: '二',
  3: '三',
  4: '四',
  5: '五',
  6: '六',
};

export function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function addDays(dateStr: string, delta: number): string {
  const d = parseDateStr(dateStr);
  d.setDate(d.getDate() + delta);
  return toDateStr(d);
}

export function diffDays(fromDateStr: string, toDateStrVal: string): number {
  const a = parseDateStr(fromDateStr).getTime();
  const b = parseDateStr(toDateStrVal).getTime();
  return Math.round((b - a) / 86400000);
}

export function getDayOfWeek(dateStr: string): DayOfWeek {
  return parseDateStr(dateStr).getDay() as DayOfWeek;
}

/**
 * Returns the logical "Study Day" for a given timestamp.
 * Because the user sleeps at 01:30, 00:00–02:59 belongs to the previous calendar study day
 * with currentMin = 1440 + minutesFromMidnight.
 */
export function getCurrentStudyClock(now: Date = new Date()): {
  studyDate: string;
  currentMin: number;
} {
  const hours = now.getHours();
  const mins = now.getMinutes();
  const rawMin = hours * 60 + mins;
  if (rawMin < 180) {
    // 00:00 - 02:59 belongs to previous study day
    const prev = new Date(now);
    prev.setDate(prev.getDate() - 1);
    return {
      studyDate: toDateStr(prev),
      currentMin: 1440 + rawMin,
    };
  }
  return {
    studyDate: toDateStr(now),
    currentMin: rawMin,
  };
}

/** Formats minutes from 00:00, supporting > 1440 (next-day late night) */
export function formatMinutes(min: number, includeNextDayPrefix = false): string {
  const isNextDay = min >= 1440;
  const wrapped = ((min % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const base = `${pad2(h)}:${pad2(m)}`;
  return isNextDay && includeNextDayPrefix ? `次日 ${base}` : base;
}

export function formatTimeRange(startMin: number, endMin: number): string {
  const startStr = formatMinutes(startMin, false);
  const endStr = formatMinutes(endMin, false);
  const suffix = startMin >= 1440 || endMin > 1440 ? ' (深夜)' : '';
  return `${startStr}–${endStr}${suffix}`;
}

export function formatDurationZh(minutes: number): string {
  const rounded = Math.round(minutes);
  if (rounded <= 0) return '0 分钟';
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h === 0) return `${m} 分钟`;
  if (m === 0) return `${h} 小时`;
  return `${h} 小时 ${m} 分`;
}

export function formatShortDateZh(dateStr: string, todayStr: string): string {
  const d = parseDateStr(dateStr);
  const dow = WEEKDAY_NAMES_ZH[d.getDay() as DayOfWeek];
  const diff = diffDays(todayStr, dateStr);
  const md = `${d.getMonth() + 1}/${d.getDate()}`;
  if (diff === 0) return `今天 (${md} ${dow})`;
  if (diff === 1) return `明天 (${md} ${dow})`;
  if (diff === 2) return `后天 (${md} ${dow})`;
  return `${md} ${dow}`;
}

export function getMondayOfWeek(dateStr: string): string {
  const dow = getDayOfWeek(dateStr);
  const offset = dow === 0 ? -6 : 1 - dow;
  return addDays(dateStr, offset);
}

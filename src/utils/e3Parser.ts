import { StudyTask, Subject } from '../types/schedule';
import { addDays, toDateStr } from './date';

function unfoldLines(raw: string): string[] {
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

function unescapeIcs(val: string): string {
  return val
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseDateVal(rawValue: string, params: string): { dateStr: string; minutes: number } | null {
  const val = rawValue.trim();
  const isAllDay = params.includes('VALUE=DATE') || /^\d{8}$/.test(val);
  if (isAllDay && /^\d{8}/.test(val)) {
    const dt = new Date(Number(val.slice(0, 4)), Number(val.slice(4, 6)) - 1, Number(val.slice(6, 8)));
    return { dateStr: toDateStr(dt), minutes: 1439 };
  }
  const m = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  const dt = m[7]
    ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)))
    : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  return { dateStr: toDateStr(dt), minutes: dt.getHours() * 60 + dt.getMinutes() };
}

const E3_PALETTE = ['#2563EB', '#0D9488', '#7C3AED', '#D97706', '#E11D48', '#059669', '#0284C7', '#9333EA'];

export interface ParsedE3Result {
  newSubjects: Subject[];
  tasks: StudyTask[];
  upcomingCount: number;
  pastCount: number;
  skippedOpensCount: number;
}

/**
 * Safely parses a read-only NYCU E3 (Moodle) .ics calendar feed into StudyTask assignments & exams.
 * - Imports events across [today - 60d, today + 180d] so current-month historical exports display cleanly
 * - Marks past deadlines as completed so they show on the calendar without clogging future study plans
 * - Skips redundant Moodle quiz-open announcements ("啟用" / "opens") so only real deadlines appear
 * - Formats NYCU CATEGORIES like "1151.517509" cleanly as "课号 517509"
 */
export function parseNycuE3Ics(
  icsText: string,
  todayDate: string,
  existingSubjects: Subject[],
  defaults: { hwLeadDays: number; examLeadDays: number; examMinPrepDays: number },
  pastDaysWindow = 60,
  futureDaysWindow = 180
): ParsedE3Result {
  const lines = unfoldLines(icsText);
  const minDate = addDays(todayDate, -pastDaysWindow);
  const maxDate = addDays(todayDate, futureDaysWindow);

  const subjectByKey = new Map<string, Subject>();
  for (const s of existingSubjects) {
    subjectByKey.set(s.name.toLowerCase(), s);
    if (s.code) subjectByKey.set(s.code.toLowerCase(), s);
  }
  const newSubjects: Subject[] = [];
  const tasks: StudyTask[] = [];
  let upcomingCount = 0;
  let pastCount = 0;
  let skippedOpensCount = 0;

  let inEvent = false;
  let uid = '';
  let summary = '';
  let categories = '';
  let description = '';
  let dtStartRaw = '';
  let dtStartParams = '';
  let dtEndRaw = '';
  let dtEndParams = '';

  const ensureSubject = (rawCourseName: string): Subject => {
    const trimmed = rawCourseName.trim();
    // Handle NYCU Moodle format like "1151.517509" -> code "517509", name "课号 517509"
    const nycuMatch = trimmed.match(/^\d{4}\.(\d{5,7})$/);
    let finalName: string;
    let code: string;
    if (nycuMatch) {
      code = nycuMatch[1];
      finalName = `课号 ${nycuMatch[1]}`;
    } else {
      const cleaned = trimmed
        .replace(/^\[[^\]]+\]\s*/, '')
        .replace(/^\([^)]+\)\s*/, '')
        .trim();
      finalName = cleaned || existingSubjects[0]?.name || 'E3 课程';
      code = finalName.slice(0, 6).toUpperCase();
    }

    const found =
      subjectByKey.get(finalName.toLowerCase()) ?? subjectByKey.get(code.toLowerCase());
    if (found) return found;

    const created: Subject = {
      id: `subj-e3-${code}-${newSubjects.length}`,
      name: finalName,
      code,
      color: E3_PALETTE[(existingSubjects.length + newSubjects.length) % E3_PALETTE.length],
      defaultUnit: '部分',
      defaultUnitsPerHour: 2,
    };
    subjectByKey.set(finalName.toLowerCase(), created);
    subjectByKey.set(code.toLowerCase(), created);
    newSubjects.push(created);
    return created;
  };

  const flush = () => {
    const rawDate = dtEndRaw || dtStartRaw;
    const rawParams = dtEndRaw ? dtEndParams : dtStartParams;
    if (!rawDate) return;
    const parsed = parseDateVal(rawDate, rawParams);
    if (!parsed) return;
    if (parsed.dateStr < minDate || parsed.dateStr > maxDate) return;

    const rawTitle = unescapeIcs(summary) || 'E3 待办事项';

    // Skip redundant Moodle open notifications ("Unit 6 Quiz 啟用", "Quiz-05 opens")
    if (/(啟用|启用|opens)$/i.test(rawTitle)) {
      skippedOpensCount++;
      return;
    }

    // Clean common Moodle deadline suffixes
    const cleanTitle =
      rawTitle
        .replace(/\s*(is due|closes|關閉|关闭|已截止|截止)$/i, '')
        .trim() || rawTitle;

    const isExam = /考|測驗|测验|exam|quiz|midterm|final|test/i.test(cleanTitle);
    const isPast = parsed.dateStr < todayDate;
    if (isPast) pastCount++;
    else upcomingCount++;

    const subj = ensureSubject(unescapeIcs(categories));
    const safeUid = (uid || `${parsed.dateStr}-${cleanTitle}`).trim();

    // Duplicate UID inside one feed (e.g. teacher edited the event):
    // keep only the last occurrence so it can never create two tasks.
    const dupIdx = tasks.findIndex((t) => t.externalUid === safeUid);
    if (dupIdx !== -1) {
      if (tasks[dupIdx].dueDate < todayDate) pastCount--;
      else upcomingCount--;
      tasks.splice(dupIdx, 1);
    }

    tasks.push({
      id: `e3-${safeUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 42)}`,
      externalUid: safeUid,
      source: 'nycu_e3',
      title: cleanTitle,
      type: isExam ? 'exam' : 'homework',
      subjectId: subj.id,
      coupledSubjectIds: [],
      examMultiplier: 1,
      baseEffectiveMin: isExam ? 180 : 90,
      completedEffectiveMin: isPast ? (isExam ? 180 : 90) : 0,
      dueDate: parsed.dateStr,
      dueTimeMin: parsed.minutes,
      leadDays: isExam ? defaults.examLeadDays : defaults.hwLeadDays,
      minPrepDays: isExam ? defaults.examMinPrepDays : 1,
      difficulty: isExam ? 'hard' : 'medium',
      allowCampusWork: true,
      unitLabel: isExam ? '页' : '部分',
      totalUnits: 0,
      completedUnits: 0,
      notes: description ? unescapeIcs(description).slice(0, 180) : '同步自 NYCU E3 行事历',
      completed: isPast,
    });
  };

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      uid = '';
      summary = '';
      categories = '';
      description = '';
      dtStartRaw = '';
      dtStartParams = '';
      dtEndRaw = '';
      dtEndParams = '';
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent) flush();
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const keyPart = line.slice(0, colon);
    const val = line.slice(colon + 1);
    const semi = keyPart.indexOf(';');
    const prop = (semi === -1 ? keyPart : keyPart.slice(0, semi)).toUpperCase();
    const params = semi === -1 ? '' : keyPart.slice(semi + 1).toUpperCase();

    if (prop === 'UID') uid = val.trim();
    else if (prop === 'SUMMARY') summary = val;
    else if (prop === 'CATEGORIES') categories = val;
    else if (prop === 'DESCRIPTION') description = val;
    else if (prop === 'DTSTART') {
      dtStartRaw = val;
      dtStartParams = params;
    } else if (prop === 'DTEND') {
      dtEndRaw = val;
      dtEndParams = params;
    }
  }

  return {
    newSubjects,
    tasks: tasks.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    upcomingCount,
    pastCount,
    skippedOpensCount,
  };
}

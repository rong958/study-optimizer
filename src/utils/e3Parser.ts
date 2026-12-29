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

const E3_PALETTE = ['#2563EB', '#0D9488', '#7C3AED', '#D97706', '#E11D48', '#059669', '#0284C7'];

export interface ParsedE3Result {
  newSubjects: Subject[];
  tasks: StudyTask[];
}

/**
 * Safely parses a read-only NYCU E3 (Moodle) .ics calendar feed into StudyTask assignments & exams.
 * Never handles or requires passwords — strictly reads exported VEVENT titles, course categories, and due dates.
 */
export function parseNycuE3Ics(
  icsText: string,
  todayDate: string,
  existingSubjects: Subject[],
  defaults: { hwLeadDays: number; examLeadDays: number; examMinPrepDays: number },
  horizonDays = 60
): ParsedE3Result {
  const lines = unfoldLines(icsText);
  const maxDate = addDays(todayDate, horizonDays);

  const subjectByName = new Map<string, Subject>();
  for (const s of existingSubjects) {
    subjectByName.set(s.name.toLowerCase(), s);
  }
  const newSubjects: Subject[] = [];
  const tasks: StudyTask[] = [];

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
    // Strip NYCU Moodle semester prefix like "[114下] " or "(1142)" if present
    const cleaned = rawCourseName
      .replace(/^\[[^\]]+\]\s*/, '')
      .replace(/^\([^)]+\)\s*/, '')
      .trim();
    const finalName = cleaned || existingSubjects[0]?.name || 'E3 课程';
    const key = finalName.toLowerCase();
    const found = subjectByName.get(key);
    if (found) return found;

    const created: Subject = {
      id: `subj-e3-${Date.now()}-${newSubjects.length}`,
      name: finalName,
      code: finalName.slice(0, 4).toUpperCase(),
      color: E3_PALETTE[(existingSubjects.length + newSubjects.length) % E3_PALETTE.length],
      defaultUnit: '部分',
      defaultUnitsPerHour: 2,
    };
    subjectByName.set(key, created);
    newSubjects.push(created);
    return created;
  };

  const flush = () => {
    const rawDate = dtEndRaw || dtStartRaw;
    const rawParams = dtEndRaw ? dtEndParams : dtStartParams;
    if (!rawDate) return;
    const parsed = parseDateVal(rawDate, rawParams);
    if (!parsed) return;
    if (parsed.dateStr < todayDate || parsed.dateStr > maxDate) return;

    const rawTitle = unescapeIcs(summary) || 'E3 待办事项';
    // Clean common Moodle suffixes like " 截止" / " is due"
    const cleanTitle = rawTitle.replace(/\s*(is due|已截止|截止)$/i, '').trim() || rawTitle;
    const isExam = /考|測驗|测验|exam|quiz|midterm|final|test/i.test(cleanTitle);

    const subj = ensureSubject(unescapeIcs(categories));
    const safeUid = (uid || `${parsed.dateStr}-${cleanTitle}`).trim();

    tasks.push({
      id: `e3-${safeUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 42)}`,
      externalUid: safeUid,
      source: 'nycu_e3',
      title: cleanTitle,
      type: isExam ? 'exam' : 'homework',
      subjectId: subj.id,
      coupledSubjectIds: [],
      examMultiplier: 1,
      baseEffectiveMin: isExam ? 240 : 90,
      completedEffectiveMin: 0,
      dueDate: parsed.dateStr,
      dueTimeMin: parsed.minutes,
      leadDays: isExam ? defaults.examLeadDays : defaults.hwLeadDays,
      minPrepDays: isExam ? defaults.examMinPrepDays : 1,
      difficulty: isExam ? 'hard' : 'medium',
      allowCampusWork: true,
      unitLabel: isExam ? '页' : '部分',
      totalUnits: 0,
      completedUnits: 0,
      notes: description ? unescapeIcs(description).slice(0, 140) : '同步自 NYCU E3 行事历',
      completed: false,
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
  };
}

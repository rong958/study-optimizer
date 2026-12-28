import { PersonalEvent } from '../types/schedule';
import { addDays, parseDateStr, toDateStr } from './date';

function unfoldIcsLines(raw: string): string[] {
  // RFC 5545 line folding: CRLF or LF followed by single space or tab
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const unfolded = normalized.replace(/\n[ \t]/g, '');
  return unfolded.split('\n');
}

function unescapeIcsValue(val: string): string {
  return val
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

interface ParsedIcsDate {
  dateStr: string; // YYYY-MM-DD
  minutes: number; // 0..1439
  allDay: boolean;
  dateObj: Date;
}

function parseIcsDateTime(rawValue: string, params: string): ParsedIcsDate | null {
  const val = rawValue.trim();
  const isAllDay = params.includes('VALUE=DATE') || /^\d{8}$/.test(val);

  if (isAllDay && /^\d{8}/.test(val)) {
    const y = Number(val.slice(0, 4));
    const m = Number(val.slice(4, 6));
    const d = Number(val.slice(6, 8));
    const dt = new Date(y, m - 1, d, 0, 0, 0, 0);
    return {
      dateStr: toDateStr(dt),
      minutes: 0,
      allDay: true,
      dateObj: dt,
    };
  }

  const match = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!match) return null;

  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const hh = Number(match[4]);
  const mm = Number(match[5]);
  const ss = Number(match[6] ?? '0');
  const isUtc = Boolean(match[7]);

  const dt = isUtc
    ? new Date(Date.UTC(y, m - 1, d, hh, mm, ss))
    : new Date(y, m - 1, d, hh, mm, ss);

  return {
    dateStr: toDateStr(dt),
    minutes: dt.getHours() * 60 + dt.getMinutes(),
    allDay: false,
    dateObj: dt,
  };
}

const BYDAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

/**
 * Parses a Google Calendar (or Apple/Outlook) RFC 5545 .ics string into PersonalEvent items
 * falling within [windowStartDate, windowEndDate].
 * Supports single events, UTC/local times, all-day events, and weekly recurring rules (RRULE:FREQ=WEEKLY).
 */
export function parseGoogleCalendarIcs(
  icsText: string,
  windowStartDate: string,
  horizonDays = 28
): PersonalEvent[] {
  const lines = unfoldIcsLines(icsText);
  const windowEndDate = addDays(windowStartDate, horizonDays);
  const events: PersonalEvent[] = [];

  let inEvent = false;
  let uid = '';
  let summary = '';
  let location = '';
  let dtStartRaw = '';
  let dtStartParams = '';
  let dtEndRaw = '';
  let dtEndParams = '';
  let rrule = '';
  let status = '';

  const flushEvent = () => {
    if (!dtStartRaw || status.toUpperCase() === 'CANCELLED') return;
    // Skip events exported by Study Optimizer itself to prevent circular self-blocking!
    if (uid.endsWith('@study-optimizer.local')) return;

    const start = parseIcsDateTime(dtStartRaw, dtStartParams);
    if (!start) return;
    const end = dtEndRaw ? parseIcsDateTime(dtEndRaw, dtEndParams) : null;

    const title = unescapeIcsValue(summary) || 'Google 日历行程';
    const loc = location ? unescapeIcsValue(location) : undefined;

    // Determine event duration in minutes
    let durationMin = 60;
    if (start.allDay) {
      durationMin = 12 * 60; // All-day event treated as 09:00–21:00 if marked busy
    } else if (end) {
      const diff = Math.round((end.dateObj.getTime() - start.dateObj.getTime()) / 60000);
      if (diff > 0) durationMin = Math.min(diff, 16 * 60);
    }

    const pushOccurrence = (occDate: string, occStartMin: number, occAllDay: boolean, suffix: string) => {
      if (occDate < windowStartDate || occDate > windowEndDate) return;
      const startMin = occAllDay ? 540 : occStartMin;
      const endMin = occAllDay ? 1260 : Math.min(1530, occStartMin + durationMin);
      if (endMin <= startMin) return;

      events.push({
        id: `gcal-${uid || 'evt'}-${occDate}-${suffix}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
        title,
        date: occDate,
        startMin,
        endMin,
        category: 'google',
        source: 'google_ics',
        location: loc,
        allDay: occAllDay,
      });
    };

    // Handle RRULE:FREQ=WEEKLY (common for recurring hangouts/club meetings)
    if (rrule && rrule.includes('FREQ=WEEKLY')) {
      const parts = Object.fromEntries(
        rrule.split(';').map((kv) => {
          const [k, v] = kv.split('=');
          return [k?.toUpperCase(), v ?? ''];
        })
      );
      const interval = Math.max(1, Number(parts.INTERVAL) || 1);
      const untilParsed = parts.UNTIL ? parseIcsDateTime(parts.UNTIL, '') : null;
      const untilDate = untilParsed ? untilParsed.dateStr : windowEndDate;
      const byDays = parts.BYDAY
        ? parts.BYDAY.split(',')
            .map((d) => BYDAY_MAP[d.slice(-2).toUpperCase()])
            .filter((n) => n !== undefined)
        : [start.dateObj.getDay()];

      const startEpochDays = Math.floor(parseDateStr(start.dateStr).getTime() / 86400000);
      for (let offset = 0; offset <= horizonDays; offset++) {
        const candDate = addDays(windowStartDate, offset);
        if (candDate < start.dateStr || candDate > untilDate) continue;
        const candObj = parseDateStr(candDate);
        if (!byDays.includes(candObj.getDay())) continue;
        const candEpochDays = Math.floor(candObj.getTime() / 86400000);
        const weeksDiff = Math.floor((candEpochDays - startEpochDays) / 7);
        if (weeksDiff >= 0 && weeksDiff % interval === 0) {
          pushOccurrence(candDate, start.minutes, start.allDay, `w${offset}`);
        }
      }
    } else {
      pushOccurrence(start.dateStr, start.minutes, start.allDay, '0');
    }
  };

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      uid = '';
      summary = '';
      location = '';
      dtStartRaw = '';
      dtStartParams = '';
      dtEndRaw = '';
      dtEndParams = '';
      rrule = '';
      status = '';
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent) flushEvent();
      inEvent = false;
      continue;
    }
    if (!inEvent) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx);
    const value = line.slice(colonIdx + 1);
    const semiIdx = keyPart.indexOf(';');
    const propName = (semiIdx === -1 ? keyPart : keyPart.slice(0, semiIdx)).toUpperCase();
    const params = semiIdx === -1 ? '' : keyPart.slice(semiIdx + 1).toUpperCase();

    if (propName === 'UID') uid = value.trim();
    else if (propName === 'SUMMARY') summary = value;
    else if (propName === 'LOCATION') location = value;
    else if (propName === 'DTSTART') {
      dtStartRaw = value;
      dtStartParams = params;
    } else if (propName === 'DTEND') {
      dtEndRaw = value;
      dtEndParams = params;
    } else if (propName === 'RRULE') rrule = value.trim();
    else if (propName === 'STATUS') status = value.trim();
  }

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
}

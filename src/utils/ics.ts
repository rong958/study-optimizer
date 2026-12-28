import { ScheduledBlock, StudyTask, Subject } from '../types/schedule';
import { addDays, formatDurationZh, pad2 } from './date';

function toIcsLocalDateTime(dateStr: string, minutesFromMidnight: number): string {
  let finalDate = dateStr;
  let wrappedMin = minutesFromMidnight;
  if (minutesFromMidnight >= 1440) {
    finalDate = addDays(dateStr, Math.floor(minutesFromMidnight / 1440));
    wrappedMin = minutesFromMidnight % 1440;
  }
  const [y, m, d] = finalDate.split('-');
  const hh = pad2(Math.floor(wrappedMin / 60));
  const mm = pad2(wrappedMin % 60);
  return `${y}${m}${d}T${hh}${mm}00`;
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/**
 * Generates an RFC 5545 .ics calendar file containing all scheduled study blocks
 * with 15-minute native system alarms and dual-unit (duration + pages/units) targets.
 */
export function generateStudyIcs(
  blocks: ScheduledBlock[],
  tasks: StudyTask[],
  subjects: Subject[]
): string {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//StudyOptimizer//OR Time Planner//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:时序优排 · 学习提醒',
  ];

  for (const blk of blocks) {
    const task = taskMap.get(blk.taskId);
    if (!task) continue;
    const subj = subjectMap.get(task.subjectId);
    const subjPrefix = subj ? `[${subj.name}] ` : '';

    const venueTag =
      blk.venue === 'campus_homework'
        ? '🏢工读清空作业'
        : blk.venue === 'campus_reading'
          ? '🏢工读穿插看书'
          : '📚专心学习';

    const unitText = blk.unitRangeLabel ? ` · 至少完成 ${blk.unitRangeLabel}` : '';
    const summary = `${venueTag} ${subjPrefix}${task.title} (${formatDurationZh(blk.effectiveMin)})`;
    const description = [
      `目标有效学时：至少 ${formatDurationZh(blk.effectiveMin)}${unitText}`,
      `排程依据：${blk.reasonTag}`,
      `截止日期：${task.dueDate}`,
      blk.venue !== 'free'
        ? '提示：此任务已智能分配至校内工读 6 小时班次内穿插完成，无需占用课余自由时间。'
        : '提示：由时序优排运筹学引擎规划，按时打卡可防考前抱佛脚。',
    ].join('\n');

    const dtStart = toIcsLocalDateTime(blk.date, blk.startMin);
    const dtEnd = toIcsLocalDateTime(blk.date, blk.endMin);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${blk.id}@study-optimizer.local`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `SUMMARY:${escapeIcsText(summary)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT15M',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`15 分钟后开始：${summary}`)}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadIcsFile(content: string, filename = 'study-optimizer-plan.ics') {
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

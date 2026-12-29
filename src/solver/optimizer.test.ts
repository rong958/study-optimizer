import { describe, expect, it } from 'vitest';
import { createInitialAppState } from '../data/defaultState';
import {
  analyzeDeferralImpact,
  getTaskTotalRequiredMin,
  solveStudySchedule,
} from './optimizer';
import { addDays, getDayOfWeek } from '../utils/date';
import { parseNycuE3Ics } from '../utils/e3Parser';
import { buildDailyEmailDigest } from '../utils/emailDigest';
import { generateStudyIcs } from '../utils/ics';
import { parseGoogleCalendarIcs } from '../utils/icsParser';

describe('Operations Research Study Schedule Optimizer', () => {
  const BASE_DATE = '2026-12-28'; // Monday

  it('respects all hard constraints: 13:00 start, morning class rule, Sat 19:30–Sun 19:00 lockout, 01:00 cutoff, and Subway recovery', () => {
    const state = createInitialAppState(BASE_DATE);
    const sol = solveStudySchedule(state, { todayDate: BASE_DATE, nowMin: 780 });

    for (const blk of sol.blocks) {
      if (blk.venue !== 'free') continue;
      const dow = getDayOfWeek(blk.date);

      // Must end by latestStudyMin (01:00 next day = 1500)
      expect(blk.endMin).toBeLessThanOrEqual(state.settings.latestStudyMin);

      // Weekend lockout: Sat >= 19:30 (1170) blocked, Sun < 19:00 (1140) blocked
      if (dow === 6) {
        expect(blk.endMin).toBeLessThanOrEqual(1170);
      }
      if (dow === 0) {
        expect(blk.startMin).toBeGreaterThanOrEqual(1140);
      }

      // Morning class / no morning class rule
      const dayClasses = state.classes.filter((c) => c.dayOfWeek === dow);
      const morningClass = dayClasses.find((c) => c.startMin < 720);
      if (morningClass) {
        // Must not schedule study before morning class ends + break
        expect(blk.startMin).toBeGreaterThanOrEqual(
          morningClass.endMin + state.settings.postClassBreakMin
        );
      } else if (dow !== 0) {
        // No morning class -> start >= 13:00 (780)
        expect(blk.startMin).toBeGreaterThanOrEqual(780);
      }

      // Must not overlap Subway shift or its recovery window
      const daySubways = state.subwayShifts.filter((s) => s.date === blk.date);
      for (const sub of daySubways) {
        const overlaps =
          blk.startMin < sub.endMin + state.settings.postSubwayRecoveryMin &&
          blk.endMin > sub.startMin;
        expect(overlaps).toBe(false);
      }
    }
  });

  it('absorbs non-hard small/medium homework inside 17:00–23:00 Campus Work-Study without consuming free time', () => {
    const state = createInitialAppState(BASE_DATE);
    const sol = solveStudySchedule(state, { todayDate: BASE_DATE, nowMin: 780 });

    const hw1Summary = sol.taskSummaries['task-hw-1'];
    expect(hw1Summary.campusAbsorbed).toBe(true);
    expect(hw1Summary.deficitMin).toBe(0);

    const hw1Blocks = sol.blocks.filter((b) => b.taskId === 'task-hw-1');
    expect(hw1Blocks.length).toBe(1);
    expect(hw1Blocks[0].venue).toBe('campus_homework');
    expect(hw1Blocks[0].startMin).toBe(1020); // 17:00
    expect(hw1Blocks[0].endMin).toBe(1380); // 23:00

    // Hard homework (allowCampusWork: false) must NEVER be put into campus work
    const hw2Blocks = sol.blocks.filter((b) => b.taskId === 'task-hw-2');
    expect(hw2Blocks.every((b) => b.venue === 'free')).toBe(true);
  });

  it('applies multi-subject exam multiplier (1.75x) and enforces >= 3 distinct prep days across 2-week window', () => {
    const state = createInitialAppState(BASE_DATE);
    const exam1 = state.tasks.find((t) => t.id === 'task-exam-1')!;
    expect(getTaskTotalRequiredMin(exam1)).toBe(420); // 240 * 1.75 = 420 min (7h)

    const sol = solveStudySchedule(state, { todayDate: BASE_DATE, nowMin: 780 });
    const exam1Summary = sol.taskSummaries['task-exam-1'];
    expect(exam1Summary.scheduledDistinctDays).toBeGreaterThanOrEqual(3);
    expect(exam1Summary.deficitMin).toBe(0);

    // Every scheduled block for exam-1 must be within [examDate - 14d, examDate)
    const exam1Blocks = sol.blocks.filter((b) => b.taskId === 'task-exam-1');
    for (const blk of exam1Blocks) {
      expect(blk.date < exam1.dueDate).toBe(true);
      expect(blk.date >= addDays(exam1.dueDate, -14)).toBe(true);
      // Should also compute dual-unit range label (pages)
      expect(blk.unitRangeLabel).toBeTruthy();
    }
  });

  it('reduces today to minimal baseline when Low-Energy Mode ("状态不好一键减负") is triggered and replans cleanly', () => {
    const state = createInitialAppState(BASE_DATE);
    state.dailyOverrides[BASE_DATE] = {
      date: BASE_DATE,
      lowEnergyMode: true,
      lowEnergyCapMin: 30,
    };

    const sol = solveStudySchedule(state, { todayDate: BASE_DATE, nowMin: 780 });
    const todaySum = sol.daySummaries[BASE_DATE];
    expect(todaySum.lowEnergyMode).toBe(true);
    expect(todaySum.scheduledFreeMin).toBeLessThanOrEqual(30);
    expect(sol.diagnostics.some((d) => d.code === 'LOW_ENERGY_ACTIVE')).toBe(true);
  });

  it('detects mathematical infeasibility and outputs concrete deficit hours & bottleneck suggestions', () => {
    const state = createInitialAppState(BASE_DATE);
    // Add an impossibly huge exam due in 2 days while Subway blocks those days
    state.subwayShifts.push(
      { id: 'sub-block-1', date: BASE_DATE, startMin: 780, endMin: 1380 },
      { id: 'sub-block-2', date: addDays(BASE_DATE, 1), startMin: 780, endMin: 1380 }
    );
    state.tasks.push({
      id: 'task-impossible',
      title: '不可能完成的突击大考',
      type: 'exam',
      subjectId: 'subj-acct',
      coupledSubjectIds: ['subj-econ'],
      examMultiplier: 2,
      baseEffectiveMin: 600, // 20h total in 2 blocked days!
      completedEffectiveMin: 0,
      dueDate: addDays(BASE_DATE, 2),
      dueTimeMin: 540,
      leadDays: 14,
      minPrepDays: 3,
      difficulty: 'hard',
      allowCampusWork: false,
      unitLabel: '页',
      totalUnits: 300,
      completedUnits: 0,
    });

    const sol = solveStudySchedule(state, { todayDate: BASE_DATE, nowMin: 780 });
    expect(sol.status).toBe('infeasible');
    expect(sol.metrics.totalDeficitMin).toBeGreaterThan(0);
    const errAlert = sol.diagnostics.find(
      (d) => d.code === 'INFEASIBLE_DEFICIT' && d.taskIds.includes('task-impossible')
    );
    expect(errAlert).toBeDefined();
    expect(errAlert!.deficitMin).toBeGreaterThan(0);
  });

  it('generates valid RFC 5545 .ics calendar export with VALARM reminders and deadline countdowns', () => {
    const state = createInitialAppState(BASE_DATE);
    const sol = solveStudySchedule(state, { todayDate: BASE_DATE, nowMin: 780 });
    const ics = generateStudyIcs(sol.blocks, state.tasks, state.subjects, sol);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics).toContain('截止还有');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('blocks Personal Events & Google Calendar .ics events with transition buffer and computes task time budgets', () => {
    const state = createInitialAppState(BASE_DATE);
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:dinner-with-friends@google.com',
      'SUMMARY:和大学朋友吃火锅',
      'DTSTART:20261229T180000',
      'DTEND:20261229T203000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:self-exported@study-optimizer.local',
      'SUMMARY:Should Be Ignored Self Export',
      'DTSTART:20261229T140000',
      'DTEND:20261229T150000',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const parsed = parseGoogleCalendarIcs(sampleIcs, BASE_DATE, 28);
    expect(parsed.length).toBe(1);
    expect(parsed[0].title).toBe('和大学朋友吃火锅');
    expect(parsed[0].date).toBe('2026-12-29');
    expect(parsed[0].startMin).toBe(1080); // 18:00
    expect(parsed[0].endMin).toBe(1230); // 20:30

    state.personalEvents = parsed;
    const sol = solveStudySchedule(state, { todayDate: BASE_DATE, nowMin: 780 });

    // Free blocks on 2026-12-29 must NOT overlap 18:00–20:45 (event + 15m buffer)
    const dec29FreeBlocks = sol.blocks.filter((b) => b.date === '2026-12-29' && b.venue === 'free');
    for (const blk of dec29FreeBlocks) {
      const overlaps = blk.startMin < 1245 && blk.endMin > 1080;
      expect(overlaps).toBe(false);
    }

    // Verify task time-budget calculation and email digest generation
    const hw2Summary = sol.taskSummaries['task-hw-2'];
    expect(hw2Summary.windowAvailableFreeMin).toBeGreaterThan(0);

    const digest = buildDailyEmailDigest(state, sol);
    expect(digest.subject).toContain('时序优排今日提醒');
    expect(digest.plainText).toContain('截止前你还有');
    expect(digest.html).toContain('还差工时');
  });

  it('supports customizable weekly lockout rules (non-Sat/Sun) and parses NYCU E3 Moodle .ics deadlines', () => {
    const state = createInitialAppState(BASE_DATE);
    // Replace Sat/Sun lockout with custom Wednesday 13:00–16:00 rest block
    state.settings.weeklyLockouts = [
      {
        id: 'custom-wed',
        label: '周三社团',
        enabled: true,
        startDayOfWeek: 3,
        startMin: 780,
        endDayOfWeek: 3,
        endMin: 960,
      },
    ];
    const sol = solveStudySchedule(state, { todayDate: BASE_DATE, nowMin: 780 });
    // Saturday evening is now FREE (no longer hardcoded!)
    const satDate = '2027-01-02';
    expect(sol.daySummaries[satDate].isWeekendLockedPartial).toBe(false);

    // Parse real NYCU E3 Moodle .ics format (including past current-month records, 1151.xxxxxx course codes, and opens/closes quiz pairs)
    const e3Ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:81864@e3p.nycu.edu.tw',
      'SUMMARY:第12週作業',
      'DTSTART:20261201T010000Z',
      'DTEND:20261201T010000Z',
      'CATEGORIES:1151.517509',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:84485@e3p.nycu.edu.tw',
      'SUMMARY:Unit 6 Quiz 啟用',
      'DTSTART:20261216T160000Z',
      'DTEND:20261216T160000Z',
      'CATEGORIES:1151.562024',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:84486@e3p.nycu.edu.tw',
      'SUMMARY:Unit 6 Quiz 關閉',
      'DTSTART:20261223T090000Z',
      'DTEND:20261223T090000Z',
      'CATEGORIES:1151.562024',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:67890@e3p.nycu.edu.tw',
      'SUMMARY:Midterm Exam',
      'CATEGORIES:1151.517213',
      'DTSTART:20270112T010000Z',
      'DTEND:20270112T030000Z',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const parsed = parseNycuE3Ics(e3Ics, BASE_DATE, state.subjects, {
      hwLeadDays: 7,
      examLeadDays: 14,
      examMinPrepDays: 3,
    });
    // Skips "Unit 6 Quiz 啟用", imports 2 past Dec events (completed: true) + 1 future Jan exam (completed: false)
    expect(parsed.skippedOpensCount).toBe(1);
    expect(parsed.pastCount).toBe(2);
    expect(parsed.upcomingCount).toBe(1);
    expect(parsed.tasks.length).toBe(3);
    expect(parsed.tasks[0].title).toBe('第12週作業');
    expect(parsed.tasks[0].completed).toBe(true);
    expect(parsed.tasks[1].title).toBe('Unit 6 Quiz');
    expect(parsed.tasks[1].type).toBe('exam');
    expect(parsed.tasks[2].type).toBe('exam');
    expect(parsed.tasks[2].completed).toBe(false);
    expect(parsed.newSubjects.some((s) => s.name === '课号 517509')).toBe(true);
  });

  it('dynamically adjusts 7-day net usable budget by willingness windows & custom meal deduction and computes non-double-counted Net Slack & Latest Start Date', () => {
    const state = createInitialAppState(BASE_DATE);
    const solFull = solveStudySchedule(state, { todayDate: BASE_DATE, nowMin: 780 });

    // User dynamically turns OFF afternoon study and sets 60-min daily meal/break deduction
    const tightState = createInitialAppState(BASE_DATE);
    tightState.settings.studyWindows.afternoon = 0;
    tightState.settings.dailyMealAndBreakMin = 60;
    const solTight = solveStudySchedule(tightState, { todayDate: BASE_DATE, nowMin: 780 });

    expect(solTight.metrics.next7DaysNetFreeMin).toBeLessThan(solFull.metrics.next7DaysNetFreeMin);

    const hw2 = solTight.taskSummaries['task-hw-2'];
    expect(hw2.competingTasksMin).toBeGreaterThan(0); // Accounts for earlier hw-1 without double-counting!
    expect(hw2.latestStartDate).toBeTruthy();
    expect(['safe', 'warn', 'danger']).toContain(hw2.riskLevel);

    // Procrastination Ripple-Effect test: deferring task-hw-2 to 1 day before deadline reduces remaining days & reports impact
    const impact = analyzeDeferralImpact(state, solFull, 'task-hw-2', addDays(BASE_DATE, 4), true);
    expect(impact).not.toBeNull();
    expect(impact!.daysLeftFromRef).toBe(1);
    expect(impact!.summary.length).toBeGreaterThan(5);
  });
});

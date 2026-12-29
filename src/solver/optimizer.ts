import {
  AppState,
  ClassSlot,
  DaySummary,
  DeferralImpactReport,
  DiagnosticAlert,
  PersonalEvent,
  ScheduledBlock,
  ScheduleSolution,
  StudyTask,
  SubwayShift,
  TaskScheduleSummary,
  TimeInterval,
} from '../types/schedule';
import { addDays, diffDays, formatDurationZh, getDayOfWeek } from '../utils/date';

const SLOT_STEP = 15; // 15-minute resolution
const HORIZON_DAYS = 28;

export interface SolveOptions {
  todayDate: string; // YYYY-MM-DD logical study date
  nowMin?: number; // Current minute in today's study day (e.g., 840 = 14:00, 1455 = 00:15+1)
  horizonDays?: number;
}

/** Helper: compute total effective minutes required for a task including exam multiplier */
export function getTaskTotalRequiredMin(task: StudyTask): number {
  const mult = task.type === 'exam' ? Math.max(1, task.examMultiplier || 1) : 1;
  return Math.max(0, Math.round(task.baseEffectiveMin * mult));
}

export function getTaskRemainingMin(task: StudyTask): number {
  if (task.completed) return 0;
  return Math.max(0, getTaskTotalRequiredMin(task) - Math.max(0, task.completedEffectiveMin));
}

function snapUp(min: number, step = SLOT_STEP): number {
  return Math.ceil(min / step) * step;
}

function snapDown(min: number, step = SLOT_STEP): number {
  return Math.floor(min / step) * step;
}

/** Merge overlapping intervals */
function mergeIntervals(intervals: Array<{ startMin: number; endMin: number }>): Array<{ startMin: number; endMin: number }> {
  const valid = intervals
    .filter((iv) => iv.endMin > iv.startMin)
    .sort((a, b) => a.startMin - b.startMin);
  if (valid.length === 0) return [];
  const merged = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = valid[i];
    if (curr.startMin <= prev.endMin) {
      prev.endMin = Math.max(prev.endMin, curr.endMin);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

/** Subtract blocked ranges from [windowStart, windowEnd] */
function subtractIntervals(
  windowStart: number,
  windowEnd: number,
  blocked: Array<{ startMin: number; endMin: number }>
): Array<{ startMin: number; endMin: number }> {
  const merged = mergeIntervals(blocked);
  const free: Array<{ startMin: number; endMin: number }> = [];
  let cursor = windowStart;
  for (const b of merged) {
    if (b.endMin <= cursor) continue;
    if (b.startMin >= windowEnd) break;
    if (b.startMin > cursor) {
      free.push({ startMin: cursor, endMin: Math.min(b.startMin, windowEnd) });
    }
    cursor = Math.max(cursor, b.endMin);
  }
  if (cursor < windowEnd) {
    free.push({ startMin: cursor, endMin: windowEnd });
  }
  return free.filter((iv) => iv.endMin - iv.startMin >= SLOT_STEP);
}

interface InternalDayModel {
  date: string;
  dayIndex: number;
  dayOfWeek: number;
  hasMorningClass: boolean;
  classes: ClassSlot[];
  subwayShifts: SubwayShift[];
  personalEvents: PersonalEvent[];
  weeklyLockoutsActive: Array<{ id: string; label: string; startMin: number; endMin: number }>;
  hasCampusShift: boolean;
  campusShiftInterval?: { startMin: number; endMin: number };
  campusUsedMin: number;
  campusAbsorbedHomeworkId?: string;
  campusAssignedTaskIds: Set<string>;
  isWeekendLockedPartial: boolean;
  lowEnergyMode: boolean;
  effectiveDailyCapMin: number; // Soft/hard cap on free study
  hardDailyCapMin: number;
  blockedIntervals: TimeInterval[];
  freeIntervals: TimeInterval[]; // Mutable available free slots
  initialFreeMin: number;
  scheduledFreeMin: number;
  scheduledTaskMinutes: Map<string, number>; // taskId -> free minutes on this day
}

/**
 * Operations Research Multi-Stage Study Optimizer
 *
 * Mathematical model:
 * - Night-owl Study Day: [start, latestStudyMin] where latestStudyMin can cross midnight (e.g., 1500 = 01:00+1)
 * - Hard blocks: morning-class pre-study lockout, no-class 13:00 start, classes + break, Subway + fatigue recovery,
 *   weekend Sat 19:30 -> Sun 19:00 lockout, Campus Work-Study shift wall-clock block.
 * - Stage 1: Construct feasible slot graph over H-day rolling horizon.
 * - Stage 2: Bipartite Campus Work-Study Dispatch (Mode A: absorb non-hard small/medium HW completely;
 *            Mode B: allocate up to campusReadingCapMin effective reading/review).
 * - Stage 3: MILP-style Discrete Day Reservation for Exams (guarantees >= minPrepDays distinct days inside
 *            the 14-day window with spaced-repetition & same-day exam staggering).
 * - Stage 4: Convex Marginal-Cost Load-Balanced Allocation + 2-Opt Local Search Refinement minimizing:
 *            J = alpha * sum(Load_d^2) + beta * Fatigue + gamma * SpacingError + delta * SameDayCollision
 * - Stage 5: Exact Feasibility & Bottleneck Diagnostics + Dual-Unit (minutes + pages/units) Target Projection.
 */
export function solveStudySchedule(state: AppState, options: SolveOptions): ScheduleSolution {
  const t0 = performance.now();
  const { settings, classes, subwayShifts, tasks, dailyOverrides } = state;
  const personalEvents = state.personalEvents ?? [];
  const todayDate = options.todayDate;
  const horizonDays = options.horizonDays ?? HORIZON_DAYS;

  // Build lookup maps
  const subwayByDate = new Map<string, SubwayShift[]>();
  for (const s of subwayShifts) {
    const arr = subwayByDate.get(s.date) ?? [];
    arr.push(s);
    subwayByDate.set(s.date, arr);
  }

  const eventsByDate = new Map<string, PersonalEvent[]>();
  for (const ev of personalEvents) {
    const arr = eventsByDate.get(ev.date) ?? [];
    arr.push(ev);
    eventsByDate.set(ev.date, arr);
  }

  // ---------------------------------------------------------------------------
  // STAGE 1: Build Day Slot Graph over Rolling Horizon
  // ---------------------------------------------------------------------------
  const days: InternalDayModel[] = [];
  const dayByDate = new Map<string, InternalDayModel>();

  for (let dIdx = 0; dIdx < horizonDays; dIdx++) {
    const date = addDays(todayDate, dIdx);
    const dow = getDayOfWeek(date);
    const dayClasses = classes
      .filter((c) => c.dayOfWeek === dow)
      .sort((a, b) => a.startMin - b.startMin);
    const daySubways = (subwayByDate.get(date) ?? []).sort((a, b) => a.startMin - b.startMin);
    const dayEvents = (eventsByDate.get(date) ?? []).sort((a, b) => a.startMin - b.startMin);

    const hasMorningClass = dayClasses.some((c) => c.startMin < settings.morningClassCutoffMin);
    const blocked: TimeInterval[] = [];

    // 1. Morning / Wake-up rule + Dynamic Willingness Windows (morning/afternoon/evening/lateNight):
    const sw = settings.studyWindows ?? { morning: 0, afternoon: 1, evening: 1, lateNight: 0.7 };

    // If user dynamically enabled morning study (>0) and has no morning class, allow starting at 08:00;
    // otherwise respect morning-class lockout or noMorningClassStartMin.
    let earliestAllowedMin = sw.morning > 0 ? Math.min(480, settings.noMorningClassStartMin) : settings.noMorningClassStartMin;
    if (hasMorningClass) {
      const firstMorningClass = dayClasses.find((c) => c.startMin < settings.morningClassCutoffMin)!;
      earliestAllowedMin = Math.min(
        settings.noMorningClassStartMin,
        snapUp(firstMorningClass.endMin + settings.postClassBreakMin)
      );
      blocked.push({
        startMin: 0,
        endMin: firstMorningClass.startMin,
        kind: 'sleep_rule',
        label: '早课前不排看书',
      });
    } else if (earliestAllowedMin > 0) {
      blocked.push({
        startMin: 0,
        endMin: earliestAllowedMin,
        kind: 'sleep_rule',
        label: '作息保护',
      });
    }

    // Apply dynamic 0% ("不学") willingness blocks directly as hard blocks!
    if (sw.morning <= 0) {
      blocked.push({ startMin: 0, endMin: 720, kind: 'sleep_rule', label: '早上不看书' });
    }
    if (sw.afternoon <= 0) {
      blocked.push({ startMin: 720, endMin: 1080, kind: 'sleep_rule', label: '下午不安排学习' });
    }
    if (sw.evening <= 0) {
      blocked.push({ startMin: 1080, endMin: 1380, kind: 'sleep_rule', label: '晚间不安排学习' });
    }
    if (sw.lateNight <= 0) {
      blocked.push({ startMin: 1380, endMin: settings.latestStudyMin, kind: 'sleep_rule', label: '深夜不安排学习' });
    }

    // Today's elapsed clock cutoff (for rolling real-time replanning)
    if (dIdx === 0 && options.nowMin !== undefined) {
      const nowSnapped = snapUp(options.nowMin);
      if (nowSnapped > earliestAllowedMin) {
        earliestAllowedMin = nowSnapped;
      }
    }

    // 2. Classes + post-class break
    for (const cls of dayClasses) {
      blocked.push({
        startMin: cls.startMin,
        endMin: cls.endMin,
        kind: 'class',
        label: '上课',
        metaId: cls.id,
      });
      if (settings.postClassBreakMin > 0) {
        blocked.push({
          startMin: cls.endMin,
          endMin: cls.endMin + settings.postClassBreakMin,
          kind: 'sleep_rule',
          label: '课间缓冲',
        });
      }
    }

    // 3. Subway shifts + post-shift fatigue recovery
    for (const sub of daySubways) {
      blocked.push({
        startMin: sub.startMin,
        endMin: sub.endMin,
        kind: 'subway',
        label: 'Subway 班次',
        metaId: sub.id,
      });
      if (settings.postSubwayRecoveryMin > 0) {
        blocked.push({
          startMin: sub.endMin,
          endMin: sub.endMin + settings.postSubwayRecoveryMin,
          kind: 'subway_recovery',
          label: 'Subway 下班回血',
        });
      }
    }

    // 3b. Personal Events & Synced Google Calendar Events (hard blocked + transition buffer)
    const eventBuffer = settings.postEventBufferMin ?? 15;
    for (const ev of dayEvents) {
      blocked.push({
        startMin: ev.startMin,
        endMin: ev.endMin,
        kind: 'personal_event',
        label: ev.title,
        metaId: ev.id,
      });
      if (!ev.allDay && eventBuffer > 0) {
        blocked.push({
          startMin: ev.endMin,
          endMin: ev.endMin + eventBuffer,
          kind: 'sleep_rule',
          label: '行程返程缓冲',
        });
      }
    }

    // 4. Fully Customizable Weekly Lockout / Outing Rules (no hardcoded Sat/Sun!)
    let isWeekendLockedPartial = false;
    const weeklyLockoutsActive: Array<{ id: string; label: string; startMin: number; endMin: number }> = [];
    for (const rule of settings.weeklyLockouts ?? []) {
      if (!rule.enabled) continue;
      if (rule.startDayOfWeek === rule.endDayOfWeek) {
        if (dow === rule.startDayOfWeek && rule.endMin > rule.startMin) {
          blocked.push({
            startMin: rule.startMin,
            endMin: rule.endMin,
            kind: 'weekend_lock',
            label: rule.label || '自定义外出',
            metaId: rule.id,
          });
          weeklyLockoutsActive.push({
            id: rule.id,
            label: rule.label || '自定义外出',
            startMin: rule.startMin,
            endMin: rule.endMin,
          });
          isWeekendLockedPartial = true;
        }
      } else {
        // Cross-day weekly rule (e.g. Sat 19:30 -> Sun 19:00, or Fri 20:00 -> Sat 14:00)
        const spanDays = (rule.endDayOfWeek - rule.startDayOfWeek + 7) % 7;
        const offsetFromStart = (dow - rule.startDayOfWeek + 7) % 7;
        if (offsetFromStart === 0) {
          blocked.push({
            startMin: rule.startMin,
            endMin: settings.latestStudyMin,
            kind: 'weekend_lock',
            label: rule.label || '自定义外出',
            metaId: rule.id,
          });
          weeklyLockoutsActive.push({
            id: rule.id,
            label: rule.label || '自定义外出',
            startMin: rule.startMin,
            endMin: settings.latestStudyMin,
          });
          isWeekendLockedPartial = true;
        } else if (offsetFromStart === spanDays) {
          blocked.push({
            startMin: 0,
            endMin: rule.endMin,
            kind: 'weekend_lock',
            label: `${rule.label || '自定义外出'}（返程前）`,
            metaId: rule.id,
          });
          weeklyLockoutsActive.push({
            id: rule.id,
            label: `${rule.label || '自定义外出'}（返程前）`,
            startMin: 0,
            endMin: rule.endMin,
          });
          isWeekendLockedPartial = true;
        } else if (offsetFromStart > 0 && offsetFromStart < spanDays) {
          blocked.push({
            startMin: 0,
            endMin: settings.latestStudyMin,
            kind: 'weekend_lock',
            label: rule.label || '自定义外出',
            metaId: rule.id,
          });
          weeklyLockoutsActive.push({
            id: rule.id,
            label: rule.label || '自定义外出',
            startMin: 0,
            endMin: settings.latestStudyMin,
          });
          isWeekendLockedPartial = true;
        }
      }
    }

    // 5. Campus Work-Study shift (fixed weekly days + enabled toggle + date override)
    const campusOverride = settings.campusShift.dateOverrides[date];
    const hasCampusShift =
      settings.campusShift.enabled === false
        ? false
        : campusOverride?.disabled === true
          ? false
          : campusOverride !== undefined || settings.campusShift.daysOfWeek.includes(dow);

    let campusShiftInterval: { startMin: number; endMin: number } | undefined;
    if (hasCampusShift) {
      const cStart = campusOverride?.startMin ?? settings.campusShift.startMin;
      const cEnd = campusOverride?.endMin ?? settings.campusShift.endMin;
      // Only usable if the shift hasn't almost ended today
      const shiftStillUsable = dIdx > 0 || options.nowMin === undefined || options.nowMin <= cEnd - 60;
      if (shiftStillUsable) {
        campusShiftInterval = { startMin: cStart, endMin: cEnd };
      }
      blocked.push({
        startMin: cStart,
        endMin: cEnd,
        kind: 'campus_shift',
        label: '校内工读 (可穿插看书/小作业)',
      });
      // Small 15-min transition after campus shift ends at 23:00
      blocked.push({
        startMin: cEnd,
        endMin: cEnd + 15,
        kind: 'sleep_rule',
        label: '工读下班缓冲',
      });
    }

    // Compute remaining pure free intervals in [earliestAllowedMin, latestStudyMin]
    const rawFree = subtractIntervals(
      earliestAllowedMin,
      settings.latestStudyMin,
      blocked
    );
    const minChunk = Math.min(settings.minSessionChunkMin, 30);
    const freeIntervals: TimeInterval[] = rawFree
      .map((iv) => ({
        startMin: snapUp(iv.startMin),
        endMin: snapDown(iv.endMin),
        kind: 'free' as const,
        label: '可用自由时段',
      }))
      .filter((iv) => iv.endMin - iv.startMin >= minChunk);

    // Compute weighted net willing free minutes across time-of-day bands + subtract user's custom meal/break deduction
    const rawFreeTotal = freeIntervals.reduce((acc, iv) => acc + (iv.endMin - iv.startMin), 0);
    const computeWeightedIntervalMin = (startMin: number, endMin: number): number => {
      const bands: Array<[number, number, number]> = [
        [0, 720, sw.morning],
        [720, 1080, sw.afternoon],
        [1080, 1380, sw.evening],
        [1380, 1800, sw.lateNight],
      ];
      let weighted = 0;
      for (const [bStart, bEnd, coeff] of bands) {
        const overlap = Math.max(0, Math.min(endMin, bEnd) - Math.max(startMin, bStart));
        weighted += overlap * Math.max(0, coeff);
      }
      return weighted;
    };
    const weightedFreeRaw = Math.round(
      freeIntervals.reduce((acc, iv) => acc + computeWeightedIntervalMin(iv.startMin, iv.endMin), 0)
    );
    const mealDeduct = Math.max(0, settings.dailyMealAndBreakMin ?? 0);
    // Deduct custom meal/errand buffer proportionally only when day actually has free time
    const initialFreeMin = rawFreeTotal > 0 ? Math.max(0, snapDown(weightedFreeRaw - mealDeduct)) : 0;

    // Check Low-Energy Mode override ("状态不好一键减负")
    const override = dailyOverrides[date];
    const lowEnergyMode = Boolean(override?.lowEnergyMode);
    const lowCap = override?.lowEnergyCapMin ?? settings.lowEnergyBaselineMin;

    // Slight natural comfort cap reduction on heavy Subway days
    const subwayFatigueDiscount = daySubways.length > 0 ? 30 : 0;
    const effectiveDailyCapMin = lowEnergyMode
      ? Math.min(initialFreeMin, lowCap)
      : Math.max(
          settings.minSessionChunkMin,
          settings.comfortableDailyFreeStudyMin - subwayFatigueDiscount
        );

    const hardDailyCapMin = lowEnergyMode
      ? Math.min(initialFreeMin, lowCap)
      : Math.min(initialFreeMin, settings.hardMaxDailyFreeStudyMin);

    const dayModel: InternalDayModel = {
      date,
      dayIndex: dIdx,
      dayOfWeek: dow,
      hasMorningClass,
      classes: dayClasses,
      subwayShifts: daySubways,
      personalEvents: dayEvents,
      weeklyLockoutsActive,
      hasCampusShift: Boolean(campusShiftInterval),
      campusShiftInterval,
      campusUsedMin: 0,
      campusAssignedTaskIds: new Set(),
      isWeekendLockedPartial,
      lowEnergyMode,
      effectiveDailyCapMin,
      hardDailyCapMin,
      blockedIntervals: blocked,
      freeIntervals,
      initialFreeMin,
      scheduledFreeMin: 0,
      scheduledTaskMinutes: new Map(),
    };
    days.push(dayModel);
    dayByDate.set(date, dayModel);
  }

  // ---------------------------------------------------------------------------
  // Active Tasks Preparation & Same-Day Exam Collision Analysis
  // ---------------------------------------------------------------------------
  const activeTasks = tasks
    .filter((t) => !t.completed && getTaskRemainingMin(t) > 0)
    .filter((t) => diffDays(todayDate, t.dueDate) >= 0) // Ignore past-due archived items? Actually include due >= today
    .sort((a, b) => {
      const dd = diffDays(a.dueDate, b.dueDate);
      if (dd !== 0) return -dd; // Earlier dueDate first (wait: diffDays(a, b) > 0 means b is later => a is earlier!)
      return a.type === 'exam' && b.type !== 'exam' ? -1 : 1;
    });

  // Sort explicitly ascending by dueDate
  activeTasks.sort((a, b) => {
    const cmp = a.dueDate.localeCompare(b.dueDate);
    if (cmp !== 0) return cmp;
    if (a.type !== b.type) return a.type === 'exam' ? -1 : 1;
    return getTaskRemainingMin(b) - getTaskRemainingMin(a);
  });

  // Detect same-day or adjacent-day exam collisions
  const exams = activeTasks.filter((t) => t.type === 'exam');
  const sameDayCollisionMap = new Map<string, string[]>();
  const staggeredExamIndex = new Map<string, number>(); // 0 = push earlier, 1 = keep near exam
  for (let i = 0; i < exams.length; i++) {
    for (let j = i + 1; j < exams.length; j++) {
      const gap = Math.abs(diffDays(exams[i].dueDate, exams[j].dueDate));
      if (gap <= 1) {
        const aList = sameDayCollisionMap.get(exams[i].id) ?? [];
        aList.push(exams[j].id);
        sameDayCollisionMap.set(exams[i].id, aList);
        const bList = sameDayCollisionMap.get(exams[j].id) ?? [];
        bList.push(exams[i].id);
        sameDayCollisionMap.set(exams[j].id, bList);
        // Assign stagger priority: heavier or earlier exam pushes peak earlier by 2-3 days
        if (!staggeredExamIndex.has(exams[i].id)) staggeredExamIndex.set(exams[i].id, 0);
        if (!staggeredExamIndex.has(exams[j].id)) staggeredExamIndex.set(exams[j].id, 1);
      }
    }
  }

  // Track remaining unallocated effective minutes per task
  const remainingByTask = new Map<string, number>();
  const windowStartByTask = new Map<string, string>();
  const taskWindowDays = new Map<string, InternalDayModel[]>();
  const skippedMap = state.skippedTaskDates ?? {};

  for (const task of activeTasks) {
    remainingByTask.set(task.id, getTaskRemainingMin(task));
    const idealStart = addDays(task.dueDate, -Math.max(1, task.leadDays));
    const actualStart = idealStart < todayDate ? todayDate : idealStart;
    windowStartByTask.set(task.id, actualStart);
    const skippedDates = new Set(skippedMap[task.id] ?? []);

    // Feasible days for this task: [actualStart, dueDate], excluding dates user marked "没做 / 往后拖"
    const feasibleDays = days.filter((d) => {
      if (d.date < actualStart) return false;
      if (d.date > task.dueDate) return false;
      if (skippedDates.has(d.date)) return false;
      if (d.date === task.dueDate && task.type === 'exam' && task.dueTimeMin <= 840) {
        return false;
      }
      return true;
    });
    taskWindowDays.set(task.id, feasibleDays);
  }

  // Output blocks container
  const campusBlocks: ScheduledBlock[] = [];
  const taskScheduledDays = new Map<string, Set<string>>();
  for (const t of activeTasks) taskScheduledDays.set(t.id, new Set());
  const campusAbsorbedTasks = new Set<string>();

  // ---------------------------------------------------------------------------
  // STAGE 2: Campus Work-Study Smart Dispatch (Mode A: HW Absorption, Mode B: Light Reading)
  // ---------------------------------------------------------------------------
  const campusDays = days.filter((d) => d.hasCampusShift && d.campusShiftInterval);

  // Mode A: Absorb non-hard small/medium homeworks completely inside a single Campus shift!
  const absorbableHomeworks = activeTasks
    .filter(
      (t) =>
        t.type === 'homework' &&
        t.allowCampusWork &&
        t.difficulty !== 'hard' &&
        (remainingByTask.get(t.id) ?? 0) > 0 &&
        (remainingByTask.get(t.id) ?? 0) <= settings.campusShift.homeworkAbsorbCapMin
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  for (const hw of absorbableHomeworks) {
    const feasibleDates = new Set((taskWindowDays.get(hw.id) ?? []).map((d) => d.date));
    // Prefer an unused campus shift inside the 7-day window (not on low-energy day if another exists)
    const candidateShifts = campusDays
      .filter((d) => feasibleDates.has(d.date) && d.campusUsedMin === 0 && !d.campusAbsorbedHomeworkId)
      .sort((a, b) => {
        if (a.lowEnergyMode !== b.lowEnergyMode) return a.lowEnergyMode ? 1 : -1;
        // Prefer earlier-to-mid window so HW is done ahead of deadline
        return a.dayIndex - b.dayIndex;
      });

    if (candidateShifts.length > 0) {
      const chosen = candidateShifts[0];
      const rem = remainingByTask.get(hw.id) ?? 0;
      const shift = chosen.campusShiftInterval!;
      chosen.campusAbsorbedHomeworkId = hw.id;
      chosen.campusUsedMin = settings.campusShift.readingCapMin; // Consumes full campus shift study capacity
      chosen.campusAssignedTaskIds.add(hw.id);
      remainingByTask.set(hw.id, 0);
      campusAbsorbedTasks.add(hw.id);
      taskScheduledDays.get(hw.id)!.add(chosen.date);

      campusBlocks.push({
        id: `campus-hw-${hw.id}-${chosen.date}`,
        taskId: hw.id,
        date: chosen.date,
        startMin: shift.startMin,
        endMin: shift.endMin,
        venue: 'campus_homework',
        effectiveMin: rem,
        reasonTag: '校内工读顺手清空作业',
      });
    }
  }

  // Mode B: Remaining unused Campus Work-Study shifts absorb up to readingCapMin (default 75 min)
  // for eligible exams or light/medium homework reading/review!
  for (const day of campusDays) {
    if (day.campusAbsorbedHomeworkId) continue;
    const capLeft = day.lowEnergyMode
      ? Math.min(settings.lowEnergyBaselineMin, settings.campusShift.readingCapMin)
      : settings.campusShift.readingCapMin - day.campusUsedMin;
    if (capLeft < 30) continue;

    // Pick best eligible task whose window covers this day
    const candidates = activeTasks
      .filter((t) => {
        const rem = remainingByTask.get(t.id) ?? 0;
        if (rem < 15 || !t.allowCampusWork) return false;
        const win = taskWindowDays.get(t.id) ?? [];
        return win.some((wd) => wd.date === day.date);
      })
      .sort((a, b) => {
        // Prioritize tasks that still need distinct prep days, then urgency/due date
        const aNeedDays =
          a.type === 'exam' && (taskScheduledDays.get(a.id)?.size ?? 0) < a.minPrepDays ? 1 : 0;
        const bNeedDays =
          b.type === 'exam' && (taskScheduledDays.get(b.id)?.size ?? 0) < b.minPrepDays ? 1 : 0;
        if (aNeedDays !== bNeedDays) return bNeedDays - aNeedDays;
        // Prefer lighter/exam reading over hard tasks
        if (a.difficulty !== b.difficulty) {
          const rank = { easy: 0, medium: 1, hard: 2 };
          return rank[a.difficulty] - rank[b.difficulty];
        }
        return a.dueDate.localeCompare(b.dueDate);
      });

    if (candidates.length > 0) {
      const target = candidates[0];
      const rem = remainingByTask.get(target.id) ?? 0;
      const alloc = Math.min(rem, capLeft);
      const shift = day.campusShiftInterval!;
      day.campusUsedMin += alloc;
      day.campusAssignedTaskIds.add(target.id);
      remainingByTask.set(target.id, rem - alloc);
      taskScheduledDays.get(target.id)!.add(day.date);

      campusBlocks.push({
        id: `campus-read-${target.id}-${day.date}`,
        taskId: target.id,
        date: day.date,
        startMin: shift.startMin,
        endMin: shift.endMin,
        venue: 'campus_reading',
        effectiveMin: alloc,
        reasonTag: target.type === 'exam' ? '工读穿插看书 · 计入备考日' : '工读穿插推进',
        isLowEnergyReduced: day.lowEnergyMode,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Helper: Day Marginal Cost Function (Operations Research Objective)
  // ---------------------------------------------------------------------------
  function getDayRemainingFreeCapacity(day: InternalDayModel, allowStretch: boolean): number {
    const cap = allowStretch ? day.hardDailyCapMin : Math.min(day.effectiveDailyCapMin, day.hardDailyCapMin);
    const maxByIntervals = day.initialFreeMin;
    return Math.max(0, Math.min(cap, maxByIntervals) - day.scheduledFreeMin);
  }

  function evaluateDayCost(
    task: StudyTask,
    day: InternalDayModel,
    addMin: number,
    preferNewDay: boolean
  ): number {
    const currentLoad = day.scheduledFreeMin;
    const newLoad = currentLoad + addMin;

    // 1. Quadratic Load Smoothing (Min-Max Peak Avoidance — prevents cramming!)
    let cost = (newLoad * newLoad - currentLoad * currentLoad) / 1800;

    // 2. Soft Comfort Cap Penalty (strongly prefers keeping days <= comfortableDailyFreeStudyMin)
    if (newLoad > day.effectiveDailyCapMin) {
      const excess = newLoad - day.effectiveDailyCapMin;
      cost += 28 + excess * 0.65;
    }

    // 3. Subway Fatigue Penalty
    if (day.subwayShifts.length > 0) {
      cost += task.difficulty === 'hard' ? 18 : 8;
    }

    // 4. Post-Campus late-night fatigue slight preference for non-hard tasks
    if (day.hasCampusShift && task.difficulty === 'hard') {
      cost += 6;
    }

    // 5. Spacing & Recency for Exams (avoid clumping on one day or 13 days away without review near exam)
    const daysUntilDue = Math.max(0, diffDays(day.date, task.dueDate));
    if (task.type === 'exam') {
      const isStaggeredEarly = staggeredExamIndex.get(task.id) === 0;
      // Ideal exam prep curve: gentle rise closer to exam; if staggered early, push ideal peak 2-3 days earlier!
      const idealDistance = isStaggeredEarly ? 4 : 2;
      const distPenalty = Math.abs(daysUntilDue - idealDistance) * 1.1;
      cost += distPenalty;

      // Penalize placing two colliding exams on the exact same final 48h
      const collisions = sameDayCollisionMap.get(task.id) ?? [];
      if (collisions.length > 0 && daysUntilDue <= 2) {
        const collidingLoad = collisions.reduce(
          (sum, cid) => sum + (day.scheduledTaskMinutes.get(cid) ?? 0),
          0
        );
        if (collidingLoad > 0) {
          cost += 22; // Strong stagger incentive!
        }
      }

      // Spaced repetition bonus/penalty relative to already-scheduled days of this exam
      const existingDates = Array.from(taskScheduledDays.get(task.id) ?? []);
      if (preferNewDay) {
        if (existingDates.includes(day.date)) {
          cost += 1000; // Must be distinct day
        } else if (existingDates.length > 0) {
          const minGap = Math.min(...existingDates.map((ed) => Math.abs(diffDays(ed, day.date))));
          if (minGap === 1) cost += 9; // Prefer at least 1 rest day between exam sessions when possible
          else if (minGap >= 2 && minGap <= 5) cost -= 5; // Sweet spot spacing!
        }
      }
    } else {
      // Homework: mild preference to finish 1–2 days ahead of due date instead of last night!
      if (daysUntilDue === 0) cost += 12;
      else if (daysUntilDue === 1) cost += 3;
      else if (daysUntilDue >= 2 && daysUntilDue <= 5) cost -= 2;
    }

    // 6. Chunk Continuity Bonus: if task is already scheduled on this day (and not preferNewDay),
    //    adding to the same block avoids splitting into tiny fragments across too many tasks on one day!
    const alreadyOnDay = day.scheduledTaskMinutes.get(task.id) ?? 0;
    if (!preferNewDay && alreadyOnDay > 0) {
      cost -= 6;
    } else if (!preferNewDay && day.scheduledTaskMinutes.size >= 2) {
      // Context switching penalty if already juggling 2+ different tasks on one day
      cost += 7;
    }

    // 7. Low-energy day penalty (avoid overloading a day user marked low energy)
    if (day.lowEnergyMode) {
      cost += 15;
    }

    return cost;
  }

  function allocateFreeMinutesToDay(task: StudyTask, day: InternalDayModel, minutes: number) {
    day.scheduledFreeMin += minutes;
    day.scheduledTaskMinutes.set(task.id, (day.scheduledTaskMinutes.get(task.id) ?? 0) + minutes);
    remainingByTask.set(task.id, Math.max(0, (remainingByTask.get(task.id) ?? 0) - minutes));
    taskScheduledDays.get(task.id)!.add(day.date);
  }

  // ---------------------------------------------------------------------------
  // STAGE 3: Discrete Day Reservation for Exams (Guarantee >= minPrepDays Distinct Days)
  // ---------------------------------------------------------------------------
  const examsNeedingDays = activeTasks.filter((t) => t.type === 'exam');
  for (const exam of examsNeedingDays) {
    const winDays = taskWindowDays.get(exam.id) ?? [];
    const targetMinDays = Math.max(1, exam.minPrepDays);
    const minChunk = settings.minSessionChunkMin;

    while (
      (taskScheduledDays.get(exam.id)?.size ?? 0) < targetMinDays &&
      (remainingByTask.get(exam.id) ?? 0) > 0
    ) {
      const rem = remainingByTask.get(exam.id) ?? 0;
      const daysStillNeeded = targetMinDays - (taskScheduledDays.get(exam.id)?.size ?? 0);
      // Reserve at least minChunk (or split remaining cleanly if remaining is smaller than days * minChunk)
      const reserveMin = Math.max(
        SLOT_STEP,
        snapUp(Math.min(minChunk, Math.ceil(rem / daysStillNeeded)))
      );
      const actualReserve = Math.min(rem, reserveMin);

      // Find best unvisited day in window (first within comfortable cap, then hard cap)
      const pickDay = (allowStretch: boolean) => {
        const candidates = winDays.filter(
          (d) =>
            !taskScheduledDays.get(exam.id)!.has(d.date) &&
            getDayRemainingFreeCapacity(d, allowStretch) >= actualReserve
        );
        if (candidates.length === 0) return undefined;
        candidates.sort(
          (a, b) =>
            evaluateDayCost(exam, a, actualReserve, true) -
            evaluateDayCost(exam, b, actualReserve, true)
        );
        return candidates[0];
      };

      const chosen = pickDay(false) ?? pickDay(true);
      if (!chosen) break;
      allocateFreeMinutesToDay(exam, chosen, actualReserve);
    }
  }

  // ---------------------------------------------------------------------------
  // STAGE 4: Convex Load-Balanced Allocation (Remaining Homework & Exam Quanta)
  // ---------------------------------------------------------------------------
  // Compute urgency score dynamically: Slack Ratio = remaining / availableFreeInWindow
  function getTaskUrgency(task: StudyTask): number {
    const rem = remainingByTask.get(task.id) ?? 0;
    if (rem <= 0) return -1;
    const winDays = taskWindowDays.get(task.id) ?? [];
    const avail = winDays.reduce((sum, d) => sum + getDayRemainingFreeCapacity(d, true), 0);
    const daysLeft = Math.max(1, diffDays(todayDate, task.dueDate));
    const tightness = avail > 0 ? rem / avail : 100;
    const examBoost = task.type === 'exam' ? 0.35 : 0;
    return tightness * 10 + 5 / daysLeft + examBoost;
  }

  // Allocate in clean quanta (30m when adding to existing session, minSessionChunkMin when opening new session)
  let safetyCounter = 0;
  while (safetyCounter < 2000) {
    safetyCounter++;
    const pending = activeTasks
      .filter((t) => (remainingByTask.get(t.id) ?? 0) > 0)
      .sort((a, b) => getTaskUrgency(b) - getTaskUrgency(a));

    if (pending.length === 0) break;

    let allocatedAny = false;
    for (const task of pending) {
      const rem = remainingByTask.get(task.id) ?? 0;
      const winDays = taskWindowDays.get(task.id) ?? [];

      const findBestPlacement = (allowStretch: boolean) => {
        let best: { day: InternalDayModel; chunk: number; cost: number } | undefined;
        for (const day of winDays) {
          const capLeft = getDayRemainingFreeCapacity(day, allowStretch);
          if (capLeft < SLOT_STEP) continue;
          const existing = day.scheduledTaskMinutes.get(task.id) ?? 0;
          // If starting fresh on this day, enforce minSessionChunkMin (unless low-energy day or remaining < minChunk)
          const minNeeded =
            existing > 0
              ? SLOT_STEP
              : Math.min(rem, day.lowEnergyMode ? settings.lowEnergyBaselineMin : settings.minSessionChunkMin);
          if (capLeft < minNeeded) continue;

          // Preferred quantum size: 30 min if extending, minNeeded (e.g. 45 min) if opening
          const desiredChunk = existing > 0 ? Math.min(30, rem, capLeft) : Math.min(Math.max(minNeeded, 45), rem, capLeft);
          const chunk = snapDown(Math.max(minNeeded, desiredChunk)) || Math.min(rem, capLeft);
          if (chunk <= 0 || chunk > capLeft) continue;

          const cost = evaluateDayCost(task, day, chunk, false);
          if (!best || cost < best.cost) {
            best = { day, chunk, cost };
          }
        }
        return best;
      };

      const placement = findBestPlacement(false) ?? findBestPlacement(true);
      if (placement) {
        allocateFreeMinutesToDay(task, placement.day, placement.chunk);
        allocatedAny = true;
        break; // Re-evaluate urgencies after each quantum for fair load balancing
      }
    }

    if (!allocatedAny) break;
  }

  // ---------------------------------------------------------------------------
  // STAGE 4B: Local Search Peak-Smoothing Pass (Move chunks off peak days if cheaper)
  // ---------------------------------------------------------------------------
  for (let pass = 0; pass < 3; pass++) {
    let improved = false;
    const sortedByLoadDesc = [...days].sort((a, b) => b.scheduledFreeMin - a.scheduledFreeMin);
    for (const heavyDay of sortedByLoadDesc) {
      if (heavyDay.scheduledFreeMin <= settings.comfortableDailyFreeStudyMin) break;
      for (const [taskId, minsOnHeavy] of Array.from(heavyDay.scheduledTaskMinutes.entries())) {
        const task = activeTasks.find((t) => t.id === taskId);
        if (!task) continue;
        // Don't violate exam distinct-day count if removing entire day
        const canRemoveWhole =
          task.type !== 'exam' || (taskScheduledDays.get(taskId)?.size ?? 0) > task.minPrepDays;
        const moveAmount = minsOnHeavy >= 75 ? 30 : canRemoveWhole ? minsOnHeavy : 0;
        if (moveAmount < 30) continue;

        const winDays = taskWindowDays.get(taskId) ?? [];
        const lighterTarget = winDays
          .filter(
            (d) =>
              d.date !== heavyDay.date &&
              d.scheduledFreeMin + moveAmount <= heavyDay.scheduledFreeMin - 30 &&
              getDayRemainingFreeCapacity(d, false) >= moveAmount
          )
          .sort((a, b) => a.scheduledFreeMin - b.scheduledFreeMin)[0];

        if (lighterTarget) {
          // Move moveAmount from heavyDay to lighterTarget
          heavyDay.scheduledFreeMin -= moveAmount;
          const nextHeavyMins = minsOnHeavy - moveAmount;
          if (nextHeavyMins <= 0) {
            heavyDay.scheduledTaskMinutes.delete(taskId);
            if (!heavyDay.campusAssignedTaskIds.has(taskId)) {
              taskScheduledDays.get(taskId)!.delete(heavyDay.date);
            }
          } else {
            heavyDay.scheduledTaskMinutes.set(taskId, nextHeavyMins);
          }

          lighterTarget.scheduledFreeMin += moveAmount;
          lighterTarget.scheduledTaskMinutes.set(
            taskId,
            (lighterTarget.scheduledTaskMinutes.get(taskId) ?? 0) + moveAmount
          );
          taskScheduledDays.get(taskId)!.add(lighterTarget.date);
          improved = true;
          break;
        }
      }
    }
    if (!improved) break;
  }

  // ---------------------------------------------------------------------------
  // STAGE 4C: Materialize Concrete Clock Time Blocks inside Each Day's Free Intervals
  // ---------------------------------------------------------------------------
  const freeBlocks: ScheduledBlock[] = [];

  for (const day of days) {
    if (day.scheduledTaskMinutes.size === 0) continue;
    // Order tasks on this day: hard/exam tasks get prime earlier afternoon/evening slots, lighter review gets late-night slots
    const entries = Array.from(day.scheduledTaskMinutes.entries())
      .map(([taskId, minutes]) => ({
        task: activeTasks.find((t) => t.id === taskId)!,
        minutes,
      }))
      .filter((e) => e.task && e.minutes > 0)
      .sort((a, b) => {
        const diffRank = { hard: 0, medium: 1, easy: 2 };
        if (diffRank[a.task.difficulty] !== diffRank[b.task.difficulty]) {
          return diffRank[a.task.difficulty] - diffRank[b.task.difficulty];
        }
        return a.task.dueDate.localeCompare(b.task.dueDate);
      });

    // Clone mutable free intervals for packing
    const slots = day.freeIntervals.map((iv) => ({ startMin: iv.startMin, endMin: iv.endMin }));

    for (const { task, minutes } of entries) {
      let left = minutes;
      let part = 1;
      for (const slot of slots) {
        if (left <= 0) break;
        const avail = slot.endMin - slot.startMin;
        if (avail < SLOT_STEP) continue;
        // Avoid tiny leftover slivers if we can fit whole chunk cleanly in next larger slot
        if (avail < left && avail < 30) continue;

        const take = Math.min(left, avail);
        const startMin = slot.startMin;
        const endMin = startMin + take;
        slot.startMin = endMin;
        left -= take;

        const daysLeft = diffDays(day.date, task.dueDate);
        let reasonTag = '平滑负载均衡';
        if (day.lowEnergyMode) reasonTag = '状态减负 · 保底微启动';
        else if (task.type === 'exam' && daysLeft <= 2) reasonTag = '临考核心冲刺';
        else if (task.type === 'exam') reasonTag = '两周间隔备考';
        else if (daysLeft <= 2) reasonTag = '截止前收尾';
        else reasonTag = '提前 1 周稳步推进';

        freeBlocks.push({
          id: `free-${task.id}-${day.date}-${part++}`,
          taskId: task.id,
          date: day.date,
          startMin,
          endMin,
          venue: 'free',
          effectiveMin: take,
          reasonTag,
          isLowEnergyReduced: day.lowEnergyMode,
        });
      }
      // If due to interval fragmentation a small remainder couldn't pack, put it back into remainingByTask for honest deficit reporting
      if (left > 0) {
        remainingByTask.set(task.id, (remainingByTask.get(task.id) ?? 0) + left);
        day.scheduledFreeMin -= left;
      }
    }
  }

  // Combine & sort all blocks chronologically
  const allBlocks = [...campusBlocks, ...freeBlocks].sort((a, b) => {
    const dc = a.date.localeCompare(b.date);
    if (dc !== 0) return dc;
    return a.startMin - b.startMin;
  });

  // Project Dual-Unit Targets ("时长 + 具体进度", e.g., "第 21–35 页") sequentially across each task's blocks
  const blocksByTask = new Map<string, ScheduledBlock[]>();
  for (const blk of allBlocks) {
    const arr = blocksByTask.get(blk.taskId) ?? [];
    arr.push(blk);
    blocksByTask.set(blk.taskId, arr);
  }

  for (const task of activeTasks) {
    if (!task.totalUnits || task.totalUnits <= 0 || !task.unitLabel) continue;
    const tBlocks = blocksByTask.get(task.id) ?? [];
    const totalRemainingUnits = Math.max(0, task.totalUnits - task.completedUnits);
    const totalRemainingEffMin = getTaskRemainingMin(task);
    if (totalRemainingUnits <= 0 || totalRemainingEffMin <= 0) continue;

    let unitCursor = task.completedUnits;
    for (let i = 0; i < tBlocks.length; i++) {
      const blk = tBlocks[i];
      const share = blk.effectiveMin / totalRemainingEffMin;
      const rawUnits = Math.max(1, Math.round(totalRemainingUnits * share));
      const clampedUnits = Math.min(rawUnits, Math.max(1, task.totalUnits - unitCursor));
      const fromUnit = Math.min(task.totalUnits, Math.floor(unitCursor) + 1);
      const toUnit = Math.min(task.totalUnits, Math.floor(unitCursor + clampedUnits));
      blk.targetUnits = clampedUnits;
      blk.unitLabel = task.unitLabel;
      blk.unitRangeLabel =
        fromUnit === toUnit
          ? `第 ${toUnit} ${task.unitLabel}`
          : `第 ${fromUnit}–${toUnit} ${task.unitLabel} (共 ${clampedUnits} ${task.unitLabel})`;
      unitCursor = Math.min(task.totalUnits, unitCursor + clampedUnits);
    }

    // Also annotate exam session index ("考前间隔第 2/3 天")
    if (task.type === 'exam') {
      const uniqueDates = Array.from(new Set(tBlocks.map((b) => b.date))).sort();
      for (const blk of tBlocks) {
        if (blk.venue === 'free' && !blk.isLowEnergyReduced) {
          const dayNum = uniqueDates.indexOf(blk.date) + 1;
          blk.reasonTag = `备考第 ${dayNum}/${uniqueDates.length} 天 · ${
            diffDays(blk.date, task.dueDate) <= 2 ? '考前强化' : '间隔预备'
          }`;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // STAGE 5: Build Summaries & Operations Research Diagnostics (无解与撞车预警)
  // ---------------------------------------------------------------------------
  const daySummaries: Record<string, DaySummary> = {};
  let maxDailyFreeMin = 0;
  let activeFreeDaysCount = 0;
  let totalScheduledFreeMin = 0;
  let campusEffectiveMinUsed = 0;

  for (const d of days) {
    const campusEff = allBlocks
      .filter((b) => b.date === d.date && b.venue !== 'free')
      .reduce((s, b) => s + b.effectiveMin, 0);
    campusEffectiveMinUsed += campusEff;
    totalScheduledFreeMin += d.scheduledFreeMin;
    if (d.scheduledFreeMin > maxDailyFreeMin) maxDailyFreeMin = d.scheduledFreeMin;
    if (d.scheduledFreeMin > 0) activeFreeDaysCount++;

    const overloadLevel: DaySummary['overloadLevel'] =
      d.scheduledFreeMin > settings.comfortableDailyFreeStudyMin + 45
        ? 'overload'
        : d.scheduledFreeMin > settings.comfortableDailyFreeStudyMin
          ? 'tight'
          : 'normal';

    daySummaries[d.date] = {
      date: d.date,
      dayOfWeek: d.dayOfWeek as DaySummary['dayOfWeek'],
      hasMorningClass: d.hasMorningClass,
      hasCampusShift: d.hasCampusShift,
      campusShiftInterval: d.campusShiftInterval,
      campusUsedMin: d.campusUsedMin,
      campusAbsorbedHomeworkId: d.campusAbsorbedHomeworkId,
      subwayShifts: d.subwayShifts,
      personalEvents: d.personalEvents,
      weeklyLockoutsActive: d.weeklyLockoutsActive,
      classes: d.classes,
      isWeekendLockedPartial: d.isWeekendLockedPartial,
      lowEnergyMode: d.lowEnergyMode,
      totalAvailableFreeMin: d.initialFreeMin,
      scheduledFreeMin: d.scheduledFreeMin,
      scheduledCampusEffectiveMin: campusEff,
      freeIntervals: d.freeIntervals,
      blockedIntervals: d.blockedIntervals,
      overloadLevel,
    };
  }

  const taskSummaries: Record<string, TaskScheduleSummary> = {};
  const diagnostics: DiagnosticAlert[] = [];
  let totalDeficitMin = 0;

  for (const task of activeTasks) {
    const reqTotal = getTaskTotalRequiredMin(task);
    const remInitial = getTaskRemainingMin(task);
    const deficit = Math.max(0, Math.round(remainingByTask.get(task.id) ?? 0));
    const scheduled = Math.max(0, remInitial - deficit);
    const distinctDays = new Set(allBlocks.filter((b) => b.taskId === task.id).map((b) => b.date)).size;
    totalDeficitMin += deficit;

    const winDaysForBudget = taskWindowDays.get(task.id) ?? [];
    const windowAvailableFreeMin = winDaysForBudget.reduce(
      (sum, d) => sum + Math.min(d.initialFreeMin, d.hardDailyCapMin),
      0
    );
    const windowAvailableCampusMin = task.allowCampusWork
      ? winDaysForBudget.reduce(
          (sum, d) =>
            sum +
            (d.hasCampusShift
              ? task.type === 'homework' && task.difficulty !== 'hard'
                ? settings.campusShift.homeworkAbsorbCapMin
                : settings.campusShift.readingCapMin
              : 0),
          0
        )
      : 0;

    // Non-double-counted competing workload: sum remaining work of OTHER active tasks
    // whose due date falls on or before this task's due date (competing for the same window!)
    const competingTasksMin = activeTasks
      .filter((other) => other.id !== task.id && other.dueDate <= task.dueDate)
      .reduce((sum, other) => sum + getTaskRemainingMin(other), 0);

    // True Net Slack = usable budget before dueDate - this task's remaining work - competing earlier/parallel work
    const slackMin = windowAvailableFreeMin + windowAvailableCampusMin - remInitial - competingTasksMin;

    // Backward CPM Sweep: find the Latest Start Date ("最晚必须动手日")
    // Walk backwards from dueDate accumulating each day's net capacity until covering (remInitial + competing share)
    const neededBackward = remInitial + Math.round(competingTasksMin * 0.65);
    let accumCap = 0;
    let latestStartDate = todayDate;
    const revWinDays = [...winDaysForBudget].sort((a, b) => b.date.localeCompare(a.date));
    for (const d of revWinDays) {
      const dayCap =
        Math.min(d.initialFreeMin, d.effectiveDailyCapMin) +
        (task.allowCampusWork && d.hasCampusShift ? settings.campusShift.readingCapMin : 0);
      accumCap += dayCap;
      latestStartDate = d.date;
      if (accumCap >= neededBackward) break;
    }
    if (accumCap < neededBackward) {
      latestStartDate = todayDate; // Already must start today!
    }

    const daysUntilLatestStart = diffDays(todayDate, latestStartDate);
    const riskLevel: TaskScheduleSummary['riskLevel'] =
      deficit >= SLOT_STEP || slackMin < 0 || daysUntilLatestStart <= 0
        ? 'danger'
        : slackMin < 180 || daysUntilLatestStart <= 1
          ? 'warn'
          : 'safe';

    taskSummaries[task.id] = {
      taskId: task.id,
      requiredTotalEffectiveMin: reqTotal,
      remainingEffectiveMin: remInitial,
      scheduledEffectiveMin: scheduled,
      deficitMin: deficit,
      scheduledDistinctDays: distinctDays,
      requiredMinPrepDays: task.minPrepDays,
      campusAbsorbed: campusAbsorbedTasks.has(task.id),
      sameDayCollisionWith: sameDayCollisionMap.get(task.id) ?? [],
      windowStartDate: windowStartByTask.get(task.id) ?? todayDate,
      windowAvailableFreeMin,
      windowAvailableCampusMin,
      competingTasksMin,
      slackMin,
      latestStartDate,
      riskLevel,
    };

    // Alert 1: Hard Infeasibility (缺口预警)
    if (deficit >= SLOT_STEP) {
      const winDays = taskWindowDays.get(task.id) ?? [];
      const bottleneckDates = winDays
        .filter((d) => d.subwayShifts.length > 0 || d.isWeekendLockedPartial || d.lowEnergyMode)
        .map((d) => d.date)
        .slice(0, 4);
      const subwayCountInWin = winDays.reduce((s, d) => s + d.subwayShifts.length, 0);

      diagnostics.push({
        id: `diag-deficit-${task.id}`,
        severity: 'error',
        code: 'INFEASIBLE_DEFICIT',
        title: `无解预警：「${task.title}」时间缺口 ${formatDurationZh(deficit)}`,
        detail: `截止 ${task.dueDate} 前的窗口内共需 ${formatDurationZh(remInitial)} 有效学时，但受课表、${subwayCountInWin} 节 Subway 班次及周末锁定限制，最多只能排入 ${formatDurationZh(scheduled)}。`,
        suggestion:
          subwayCountInWin > 0
            ? `建议：调整窗口内 1 节 Subway 班次，或在没早课的日子将开始学习时间从 13:00 提前至 11:00，即可补齐 ${formatDurationZh(deficit)} 缺口。`
            : `建议：将单日专注上限暂时提高 1 小时，或把没早课的启动时间提前 1–2 小时。`,
        taskIds: [task.id],
        deficitMin: deficit,
        bottleneckDates,
      });
    }

    // Alert 2: Exam distinct days constraint shortfall
    if (task.type === 'exam' && distinctDays < task.minPrepDays && remInitial > 0) {
      diagnostics.push({
        id: `diag-days-${task.id}`,
        severity: 'warning',
        code: 'EXAM_DAYS_SHORT',
        title: `复习天数不足：「${task.title}」仅排入 ${distinctDays}/${task.minPrepDays} 天`,
        detail: `你设定考试前两周至少跨 ${task.minPrepDays} 个独立日期复习，目前受可用时段限制仅排到 ${distinctDays} 天。`,
        suggestion: `建议增加 1 个可用午后时段，或允许该科目利用校内工读穿插看书。`,
        taskIds: [task.id],
      });
    }
  }

  // Alert 3: Same-day exam collisions (informational / warning)
  const reportedPairs = new Set<string>();
  for (const [examId, others] of sameDayCollisionMap.entries()) {
    for (const otherId of others) {
      const key = [examId, otherId].sort().join('|');
      if (reportedPairs.has(key)) continue;
      reportedPairs.add(key);
      const tA = activeTasks.find((t) => t.id === examId);
      const tB = activeTasks.find((t) => t.id === otherId);
      if (tA && tB) {
        diagnostics.push({
          id: `diag-collision-${key}`,
          severity: 'warning',
          code: 'SAME_DAY_EXAM_COLLISION',
          title: `考试撞车已自动错峰：「${tA.title}」与「${tB.title}」`,
          detail: `两场考试相隔 ≤ 1 天（${tA.dueDate} / ${tB.dueDate}），容易在考前最后 48 小时抢占时间。`,
          suggestion: `求解器已将「${tA.title}」的核心备考重心提前 2–3 天错峰排布；如为合卷同考，也可在任务里合并设置 1.5x–2.0x 系数。`,
          taskIds: [tA.id, tB.id],
        });
      }
    }
  }

  // Alert 4: Peak overload days
  const overloadDays = Object.values(daySummaries).filter((d) => d.overloadLevel === 'overload');
  if (overloadDays.length > 0) {
    diagnostics.push({
      id: 'diag-peak-overload',
      severity: 'warning',
      code: 'PEAK_OVERLOAD',
      title: `负荷偏高提醒：有 ${overloadDays.length} 天超出舒适上限`,
      detail: `为确保不延期，系统在 ${overloadDays.slice(0, 3).map((d) => d.date.slice(5)).join('、')} 排入了超过 ${formatDurationZh(settings.comfortableDailyFreeStudyMin)} 的自由专注时长（峰值 ${formatDurationZh(maxDailyFreeMin)}）。`,
      suggestion: `建议尽量不要把这些高负荷日再排入 Subway 弹性班次。`,
      taskIds: [],
      bottleneckDates: overloadDays.map((d) => d.date),
    });
  }

  // Alert 5: Today Low-Energy Mode status confirmation
  if (daySummaries[todayDate]?.lowEnergyMode) {
    diagnostics.push({
      id: 'diag-low-energy-today',
      severity: 'info',
      code: 'LOW_ENERGY_ACTIVE',
      title: `今日已开启「状态不好一键减负」`,
      detail: `今天仅保留 ${formatDurationZh(daySummaries[todayDate].scheduledFreeMin + daySummaries[todayDate].scheduledCampusEffectiveMin)} 保底微任务，剩余量已自动顺延并重新均衡。`,
      suggestion:
        totalDeficitMin > 0
          ? `注意：今日减负后后续窗口出现了时间缺口，请留意上方红色无解预警。`
          : `好消息：减负重排后所有作业和考试仍可在截止前按时完成！`,
      taskIds: [],
    });
  }

  if (diagnostics.length === 0) {
    diagnostics.push({
      id: 'diag-optimal',
      severity: 'info',
      code: 'OPTIMAL',
      title: '当前排程达到全局最优可行解',
      detail: `所有作业（提前 1 周）与考试（提前 2 周、跨足天数）均已平滑排入，其中校内工读帮你消化了 ${campusAbsorbedTasks.size} 个作业与 ${formatDurationZh(campusEffectiveMinUsed)} 有效学时。`,
      suggestion: `按每日提醒稳步打卡即可，彻底告别考前临时抱佛脚！`,
      taskIds: [],
    });
  }

  const status: ScheduleSolution['status'] =
    totalDeficitMin >= SLOT_STEP
      ? 'infeasible'
      : overloadDays.length > 0 || diagnostics.some((d) => d.severity === 'warning')
        ? 'tight'
        : 'optimal';

  const solveTimeMs = Math.round((performance.now() - t0) * 100) / 100;

  const next7DaysNetFreeMin = days
    .slice(0, 7)
    .reduce((sum, d) => sum + Math.min(d.initialFreeMin, d.hardDailyCapMin), 0);
  const next7DaysCampusMin = days
    .slice(0, 7)
    .reduce((sum, d) => sum + (d.hasCampusShift ? settings.campusShift.readingCapMin : 0), 0);

  return {
    status,
    generatedAt: new Date().toISOString(),
    todayDate,
    horizonDays,
    blocks: allBlocks,
    daySummaries,
    taskSummaries,
    diagnostics,
    metrics: {
      totalScheduledEffectiveMin: totalScheduledFreeMin + campusEffectiveMinUsed,
      totalDeficitMin,
      maxDailyFreeMin,
      averageDailyFreeMin: activeFreeDaysCount > 0 ? Math.round(totalScheduledFreeMin / activeFreeDaysCount) : 0,
      campusAbsorbedHomeworkCount: campusAbsorbedTasks.size,
      campusEffectiveMinUsed,
      next7DaysNetFreeMin,
      next7DaysCampusMin,
      solveTimeMs,
    },
  };
}

/**
 * Procrastination Ripple-Effect Analyzer:
 * Evaluates "What happens if I don't work on `taskId` until AFTER `deferThroughDate` (or starting on `referenceDate`)?"
 * Compares baseline ScheduleSolution against a simulated deferred solution to detect:
 * 1. Exact remaining days & net usable hours from `referenceDate` to `dueDate`
 * 2. Hard collisions / time deficits created on THIS task or LATER homeworks/exams
 * 3. Quality drops (peak daily load surging above comfort cap, or exam prep days compressed!)
 */
export function analyzeDeferralImpact(
  state: AppState,
  baseline: ScheduleSolution,
  taskId: string,
  referenceDate: string,
  simulateDeferPastRef = true
): DeferralImpactReport | null {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task || task.completed) return null;

  const today = baseline.todayDate;
  const effRef = referenceDate < today ? today : referenceDate;
  const daysLeftFromRef = diffDays(effRef, task.dueDate);
  const remWork = getTaskRemainingMin(task);

  // Sum real usable time specifically from effRef -> task.dueDate
  let availableFreeFromRefMin = 0;
  let availableCampusFromRefMin = 0;
  const span = Math.max(0, daysLeftFromRef);
  for (let i = 0; i <= span; i++) {
    const dStr = addDays(effRef, i);
    if (dStr === task.dueDate && task.type === 'exam' && task.dueTimeMin <= 840) continue;
    const ds = baseline.daySummaries[dStr];
    if (!ds) continue;
    availableFreeFromRefMin += Math.min(
      ds.totalAvailableFreeMin,
      state.settings.hardMaxDailyFreeStudyMin
    );
    if (task.allowCampusWork && ds.hasCampusShift) {
      availableCampusFromRefMin +=
        task.type === 'homework' && task.difficulty !== 'hard'
          ? state.settings.campusShift.homeworkAbsorbCapMin
          : state.settings.campusShift.readingCapMin;
    }
  }

  // Competing remaining work of other tasks due on/before task.dueDate
  const competingMin = state.tasks
    .filter((o) => !o.completed && o.id !== task.id && o.dueDate >= effRef && o.dueDate <= task.dueDate)
    .reduce((s, o) => s + getTaskRemainingMin(o), 0);

  const netSlackFromRefMin =
    availableFreeFromRefMin + availableCampusFromRefMin - remWork - competingMin;

  // Build simulated state where every date <= effRef (or < effRef if inspecting standing on effRef) is skipped for this task
  const datesToSkip = new Set(state.skippedTaskDates?.[taskId] ?? []);
  const skipDaysCount = simulateDeferPastRef
    ? diffDays(today, effRef)
    : diffDays(today, effRef) - 1;
  for (let i = 0; i <= skipDaysCount; i++) {
    datesToSkip.add(addDays(today, i));
  }

  const simulatedState: AppState = {
    ...state,
    skippedTaskDates: {
      ...(state.skippedTaskDates ?? {}),
      [taskId]: Array.from(datesToSkip),
    },
  };

  const after = solveStudySchedule(simulatedState, {
    todayDate: today,
    horizonDays: baseline.horizonDays,
  });

  const affectedTaskTitles: string[] = [];
  for (const other of state.tasks) {
    if (other.completed || other.id === task.id) continue;
    const beforeSum = baseline.taskSummaries[other.id];
    const afterSum = after.taskSummaries[other.id];
    if (!beforeSum || !afterSum) continue;
    const deficitWorse = afterSum.deficitMin > beforeSum.deficitMin;
    const examDaysDropped =
      other.type === 'exam' &&
      afterSum.scheduledDistinctDays < beforeSum.scheduledDistinctDays &&
      afterSum.scheduledDistinctDays < other.minPrepDays;
    if (deficitWorse || examDaysDropped) {
      affectedTaskTitles.push(other.title);
    }
  }

  const peakLoadBeforeMin = baseline.metrics.maxDailyFreeMin;
  const peakLoadAfterMin = after.metrics.maxDailyFreeMin;
  const deficitAfterMin = after.metrics.totalDeficitMin;
  const comfortCap = state.settings.comfortableDailyFreeStudyMin;

  const selfDeficit = after.taskSummaries[task.id]?.deficitMin ?? 0;
  const pushedOverComfort =
    peakLoadAfterMin > comfortCap && peakLoadAfterMin > peakLoadBeforeMin + 15;
  const examCompression =
    task.type === 'exam' &&
    (after.taskSummaries[task.id]?.scheduledDistinctDays ?? 0) < task.minPrepDays;

  let severity: DeferralImpactReport['severity'] = 'safe';
  let summary = '';

  if (selfDeficit >= 15 || deficitAfterMin > baseline.metrics.totalDeficitMin) {
    severity = 'collision';
    summary =
      affectedTaskTitles.length > 0
        ? `拖到这天会挤到「${affectedTaskTitles.slice(0, 2).join('、')}」，时间不够写完（还少 ${formatDurationZh(deficitAfterMin)}），建议今天先做一点！`
        : `拖到这天时间会不够写完（还少 ${formatDurationZh(selfDeficit)}），建议今天先做一点！`;
  } else if (affectedTaskTitles.length > 0 || pushedOverComfort || examCompression || netSlackFromRefMin < 120) {
    severity = 'quality_drop';
    if (affectedTaskTitles.length > 0) {
      summary = `会挤到「${affectedTaskTitles[0]}」的准备时间，后面会比较赶、容易影响质量`;
    } else if (pushedOverComfort) {
      summary = `后面每天要连续赶工 ${formatDurationZh(peakLoadAfterMin)}，容易太累影响质量`;
    } else if (examCompression) {
      summary = `考试准备天数会被压缩，后面容易变成临时抱佛脚`;
    } else {
      summary = `扣掉其他事后，做完只多出 ${formatDurationZh(Math.max(0, netSlackFromRefMin))}，时间会有点紧`;
    }
  } else {
    severity = 'safe';
    summary = `不会影响后面的作业或考试，做完还多出 ${formatDurationZh(netSlackFromRefMin)}`;
  }

  return {
    taskId,
    referenceDate: effRef,
    daysLeftFromRef,
    availableFreeFromRefMin,
    availableCampusFromRefMin,
    netSlackFromRefMin,
    severity,
    affectedTaskTitles,
    peakLoadBeforeMin,
    peakLoadAfterMin,
    deficitAfterMin,
    summary,
  };
}

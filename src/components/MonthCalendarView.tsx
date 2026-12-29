import { useMemo, useState } from 'react';
import { BatteryLow, Check, Play, Plus, Trash2, Undo2 } from 'lucide-react';
import { analyzeDeferralImpact, getTaskTotalRequiredMin } from '../solver/optimizer';
import {
  AppState,
  ClassSlot,
  DayOfWeek,
  DeferralImpactReport,
  PersonalEvent,
  ScheduledBlock,
  ScheduleSolution,
  StudyTask,
  SubwayShift,
} from '../types/schedule';
import {
  addDays,
  diffDays,
  formatDurationZh,
  formatMinutes,
  formatTimeRange,
  getDayOfWeek,
  parseDateStr,
  toDateStr,
  WEEKDAY_NAMES_ZH,
  WEEKDAY_SHORT_ZH,
} from '../utils/date';

interface MonthCalendarViewProps {
  state: AppState;
  solution: ScheduleSolution;
  viewYear: number;
  viewMonth: number; // 0-indexed (0 = Jan, 11 = Dec)
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onStartFocus: (block: ScheduledBlock) => void;
  onOpenAddForDate: (date: string) => void;
  onEditTask: (task: StudyTask) => void;
  onUpdateClass: (id: string, patch: Partial<ClassSlot>) => void;
  onDeleteClass: (id: string) => void;
  onUpdateSubway: (id: string, patch: Partial<SubwayShift>) => void;
  onDeleteSubway: (id: string) => void;
  onUpdatePersonalEvent: (id: string, patch: Partial<PersonalEvent>) => void;
  onDeletePersonalEvent: (id: string) => void;
  onToggleLowEnergy: (date: string) => void;
  onSetLowEnergyCap: (date: string, capMin: number) => void;
  onSetTaskProgressFraction: (taskId: string, fraction: number, dateStr: string) => void;
  onDeferTaskOnDate: (taskId: string, dateStr: string) => void;
  onClearTaskDeferral: (taskId: string, dateStr: string) => void;
  onOpenRules: () => void;
}

function minToTimeInput(min: number): string {
  const wrapped = ((min % 1440) + 1440) % 1440;
  const h = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const m = String(wrapped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function timeInputToMin(val: string): number {
  const [h, m] = val.split(':').map(Number);
  return h * 60 + m;
}

interface VisualPill {
  id: string;
  text: string;
  shortMobileText: string;
  bgClass: string;
  textClass: string;
  mobileBgClass: string;
  mobileTextClass: string;
  bold?: boolean;
  priority: number;
}

export function MonthCalendarView({
  state,
  solution,
  viewYear,
  viewMonth,
  selectedDate,
  onSelectDate,
  onStartFocus,
  onOpenAddForDate,
  onEditTask,
  onUpdateClass,
  onDeleteClass,
  onUpdateSubway,
  onDeleteSubway,
  onUpdatePersonalEvent,
  onDeletePersonalEvent,
  onToggleLowEnergy,
  onSetLowEnergyCap,
  onSetTaskProgressFraction,
  onDeferTaskOnDate,
  onClearTaskDeferral,
  onOpenRules,
}: MonthCalendarViewProps) {
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [lastDeferImpact, setLastDeferImpact] = useState<{
    taskId: string;
    taskTitle: string;
    dateStr: string;
    report: DeferralImpactReport;
  } | null>(null);

  const today = solution.todayDate;
  const subjectMap = useMemo(
    () => new Map(state.subjects.map((s) => [s.id, s])),
    [state.subjects]
  );
  const taskMap = useMemo(
    () => new Map(state.tasks.map((t) => [t.id, t])),
    [state.tasks]
  );

  // Build 5 or 6 Monday-first calendar weeks for (viewYear, viewMonth)
  const calendarDates = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const firstDow = firstOfMonth.getDay(); // 0=Sun..6=Sat
    const mondayOffset = firstDow === 0 ? -6 : 1 - firstDow;
    const gridStart = new Date(viewYear, viewMonth, 1 + mondayOffset);
    const lastOfMonth = new Date(viewYear, viewMonth + 1, 0);
    const totalDaysNeeded = Math.ceil((lastOfMonth.getDate() - mondayOffset) / 7) * 7;
    const count = Math.max(35, Math.min(42, totalDaysNeeded));
    return Array.from({ length: count }, (_, i) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      return toDateStr(d);
    });
  }, [viewYear, viewMonth]);

  // Precompute visual bars & shift dots for every visible day cell
  const cellDataMap = useMemo(() => {
    const activeTasks = state.tasks.filter((t) => !t.completed);
    const completedTasks = state.tasks.filter((t) => Boolean(t.completed));
    const blocksByDate = new Map<string, ScheduledBlock[]>();
    for (const b of solution.blocks) {
      const arr = blocksByDate.get(b.date) ?? [];
      arr.push(b);
      blocksByDate.set(b.date, arr);
    }

    // Track exam session numbers ("备考 1/3")
    const examSessionIndex = new Map<string, { idx: number; total: number }>();
    for (const t of activeTasks.filter((x) => x.type === 'exam')) {
      const dates = Array.from(
        new Set(solution.blocks.filter((b) => b.taskId === t.id).map((b) => b.date))
      ).sort();
      dates.forEach((d, i) => {
        examSessionIndex.set(`${t.id}|${d}`, { idx: i + 1, total: dates.length });
      });
    }

    const result = new Map<
      string,
      {
        dots: Array<{ color: string; title: string }>;
        pills: VisualPill[];
      }
    >();

    for (const date of calendarDates) {
      const dow = getDayOfWeek(date);
      const daySummary = solution.daySummaries[date];
      const dayBlocks = blocksByDate.get(date) ?? [];

      // 1. Minimalist corner dots for shifts & outings
      const dots: Array<{ color: string; title: string }> = [];
      const hasCampus =
        daySummary?.hasCampusShift ??
        (state.settings.campusShift.enabled && state.settings.campusShift.daysOfWeek.includes(dow));
      if (hasCampus) dots.push({ color: '#D97706', title: '校内工读' });

      const hasSubway = state.subwayShifts.some((s) => s.date === date);
      if (hasSubway) dots.push({ color: '#334155', title: 'Subway 班次' });

      const hasOuting =
        Boolean(daySummary?.weeklyLockoutsActive?.length) ||
        state.personalEvents.some((e) => e.date === date);
      if (hasOuting) dots.push({ color: '#7C3AED', title: '自定义外出 / 行程' });

      // 2. Visual Pills (Deadlines -> Scheduled Study Sessions -> Soft Prep Window Bars)
      const pills: VisualPill[] = [];
      const coveredTaskIds = new Set<string>();

      // A. Deadlines on this exact date (Highest visual priority!)
      for (const t of activeTasks) {
        if (t.dueDate === date) {
          coveredTaskIds.add(t.id);
          if (t.type === 'exam') {
            pills.push({
              id: `due-${t.id}`,
              text: `🎯 ${t.examMultiplier > 1 ? '联考' : '考试'} · ${t.title}`,
              shortMobileText: '考试',
              bgClass: 'bg-rose-600',
              textClass: 'text-white',
              mobileBgClass: 'bg-rose-600',
              mobileTextClass: 'text-white',
              bold: true,
              priority: 1,
            });
          } else {
            pills.push({
              id: `due-${t.id}`,
              text: `📌 交作业 · ${t.title}`,
              shortMobileText: '作业',
              bgClass: 'bg-blue-600',
              textClass: 'text-white',
              mobileBgClass: 'bg-blue-600',
              mobileTextClass: 'text-white',
              bold: true,
              priority: 2,
            });
          }
        }
      }

      // A2. Completed / Historical Deadlines (soft muted tag so imported past month E3 events show cleanly!)
      for (const t of completedTasks) {
        if (t.dueDate === date) {
          pills.push({
            id: `done-${t.id}`,
            text: `✓ ${t.title}`,
            shortMobileText: t.type === 'exam' ? '已考' : '已交',
            bgClass: t.type === 'exam' ? 'bg-rose-50' : 'bg-slate-100',
            textClass: t.type === 'exam' ? 'text-rose-500' : 'text-slate-500',
            mobileBgClass: t.type === 'exam' ? 'bg-rose-50' : 'bg-slate-100',
            mobileTextClass: t.type === 'exam' ? 'text-rose-500' : 'text-slate-500',
            priority: 8,
          });
        }
      }

      // B. Scheduled study sessions on this day
      for (const blk of dayBlocks) {
        const t = taskMap.get(blk.taskId);
        if (!t) continue;
        coveredTaskIds.add(t.id);
        const hrs = Math.round((blk.effectiveMin / 60) * 10) / 10;

        if (blk.venue === 'campus_homework') {
          pills.push({
            id: `blk-${blk.id}`,
            text: `工读清空 · ${t.title}`,
            shortMobileText: '工读',
            bgClass: 'bg-amber-100',
            textClass: 'text-amber-900',
            mobileBgClass: 'bg-amber-100',
            mobileTextClass: 'text-amber-800',
            bold: true,
            priority: 3,
          });
        } else if (t.type === 'exam') {
          const sess = examSessionIndex.get(`${t.id}|${date}`);
          const prefix = sess ? `备考 ${sess.idx}/${sess.total}` : '备考';
          pills.push({
            id: `blk-${blk.id}`,
            text: `${prefix} · ${t.title} ${hrs}h`,
            shortMobileText: '备考',
            bgClass: 'bg-rose-100',
            textClass: 'text-rose-800',
            mobileBgClass: 'bg-rose-100',
            mobileTextClass: 'text-rose-700',
            bold: true,
            priority: 3,
          });
        } else {
          pills.push({
            id: `blk-${blk.id}`,
            text: `准备 · ${t.title} ${hrs}h`,
            shortMobileText: '准备',
            bgClass: 'bg-blue-100',
            textClass: 'text-blue-800',
            mobileBgClass: 'bg-blue-100',
            mobileTextClass: 'text-blue-700',
            bold: true,
            priority: 4,
          });
        }
      }

      // C. Soft visual prep-window bars across days so user sees AT A GLANCE when prep starts!
      for (const t of activeTasks) {
        if (coveredTaskIds.has(t.id)) continue;
        const winStart = addDays(t.dueDate, -t.leadDays);
        if (date >= winStart && date < t.dueDate) {
          const isStart = date === winStart;
          if (t.type === 'exam') {
            pills.push({
              id: `win-${t.id}`,
              text: isStart ? `← 开始备考 · ${t.title}` : `${t.title} 备考期`,
              shortMobileText: '备考',
              bgClass: 'bg-rose-50/90',
              textClass: isStart ? 'text-rose-600' : 'text-rose-400',
              mobileBgClass: 'bg-rose-50',
              mobileTextClass: 'text-rose-500',
              priority: 6,
            });
          } else {
            pills.push({
              id: `win-${t.id}`,
              text: isStart ? `← 作业准备期 · ${t.title}` : `${t.title} 准备期`,
              shortMobileText: '准备',
              bgClass: 'bg-blue-50/90',
              textClass: isStart ? 'text-blue-600' : 'text-blue-400',
              mobileBgClass: 'bg-blue-50',
              mobileTextClass: 'text-blue-500',
              priority: 7,
            });
          }
        }
      }

      // D. Personal manual events (like dinner with friends)
      for (const ev of state.personalEvents.filter((e) => e.date === date)) {
        pills.push({
          id: `ev-${ev.id}`,
          text: `${ev.source === 'google_ics' ? '📅' : '🍽️'} ${ev.title}`,
          shortMobileText: '行程',
          bgClass: 'bg-violet-50',
          textClass: 'text-violet-700',
          mobileBgClass: 'bg-violet-100',
          mobileTextClass: 'text-violet-700',
          priority: 5,
        });
      }

      pills.sort((a, b) => a.priority - b.priority);
      result.set(date, { dots, pills });
    }
    return result;
  }, [calendarDates, state, solution, taskMap]);

  // Selected Day Drawer Data
  const selDow = getDayOfWeek(selectedDate);
  const selDateObj = parseDateStr(selectedDate);
  const selClasses = state.classes
    .filter((c) => c.dayOfWeek === selDow)
    .sort((a, b) => a.startMin - b.startMin);
  const selSubways = state.subwayShifts
    .filter((s) => s.date === selectedDate)
    .sort((a, b) => a.startMin - b.startMin);
  const selEvents = state.personalEvents
    .filter((e) => e.date === selectedDate)
    .sort((a, b) => a.startMin - b.startMin);
  const selBlocks = solution.blocks
    .filter((b) => b.date === selectedDate)
    .sort((a, b) => a.startMin - b.startMin);
  const selDueTasks = state.tasks.filter((t) => t.dueDate === selectedDate);
  const selSummary = solution.daySummaries[selectedDate];
  const selHasCampus =
    selSummary?.hasCampusShift ??
    (state.settings.campusShift.enabled && state.settings.campusShift.daysOfWeek.includes(selDow));

  // Tasks whose prep window [dueDate - leadDays, dueDate] covers selectedDate, even if auto-solver placed them on another day (e.g. 1/4, 1/5 for 1/6 due!)
  const scheduledTaskIdsOnSel = new Set(selBlocks.map((b) => b.taskId));
  const selPrepWindowTasks = state.tasks.filter((t) => {
    if (t.completed) return false;
    if (scheduledTaskIdsOnSel.has(t.id)) return false;
    const winStart = addDays(t.dueDate, -t.leadDays);
    return selectedDate >= winStart && selectedDate <= t.dueDate;
  });

  const handleDeferClick = (task: StudyTask) => {
    const report = analyzeDeferralImpact(state, solution, task.id, selectedDate, true);
    onDeferTaskOnDate(task.id, selectedDate);
    if (report) {
      setLastDeferImpact({
        taskId: task.id,
        taskTitle: task.title,
        dateStr: selectedDate,
        report,
      });
    }
  };

  const renderProgressPills = (task: StudyTask) => {
    const totalReq = getTaskTotalRequiredMin(task);
    const curRatio = totalReq > 0 ? task.completedEffectiveMin / totalReq : 0;
    const isDeferredToday = (state.skippedTaskDates?.[task.id] ?? []).includes(selectedDate);
    const options = [
      { label: '1/3', val: 1 / 3 },
      { label: '一半', val: 0.5 },
      { label: '剩一些', val: 0.8 },
      { label: '做完', val: 1 },
    ];
    return (
      <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-slate-200/60">
        <span className="text-[11px] text-slate-500 mr-0.5">当天进度：</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (isDeferredToday) {
              onClearTaskDeferral(task.id, selectedDate);
              setLastDeferImpact(null);
            } else {
              handleDeferClick(task);
            }
          }}
          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
            isDeferredToday
              ? 'bg-amber-500 text-white'
              : 'bg-white hover:bg-amber-50 text-slate-600 border border-slate-200'
          }`}
        >
          {isDeferredToday ? '已往后拖' : '没做·往后拖'}
        </button>
        {options.map((opt) => {
          const active = !isDeferredToday && Math.abs(curRatio - opt.val) < 0.08;
          return (
            <button
              key={opt.label}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLastDeferImpact(null);
                onSetTaskProgressFraction(task.id, opt.val, selectedDate);
              }}
              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                active
                  ? opt.val >= 1
                    ? 'bg-emerald-600 text-white'
                    : 'bg-blue-600 text-white'
                  : 'bg-white hover:bg-blue-50 text-slate-700 border border-slate-200'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  };

  const isTodayLowEnergy = Boolean(state.dailyOverrides[today]?.lowEnergyMode);
  const todayLowCap = state.dailyOverrides[today]?.lowEnergyCapMin ?? state.settings.lowEnergyBaselineMin;

  // Upcoming tasks relative to selectedDate (or today if viewing past dates)
  const effectiveRefDate = selectedDate >= today ? selectedDate : today;
  const isViewingFutureDay = selectedDate > today;
  const upcomingTasks = state.tasks
    .filter((t) => !t.completed && diffDays(effectiveRefDate, t.dueDate) >= 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 4);

  return (
    <div className="space-y-3">
      {/* Whisper-Quiet 1-Line Legend Strip (Matching Figma Screen 1) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200/70 font-medium">
            <span className="w-2 h-2 rounded-full bg-rose-600" />
            考试 & 备考条
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200/70 font-medium">
            <span className="w-2 h-2 rounded-full bg-blue-600" />
            作业 & 准备条
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200/70 font-medium">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            校内工读
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-medium">
            <span className="w-2 h-2 rounded-full bg-slate-700" />
            Subway
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-violet-50 text-violet-700 border border-violet-200/70 font-medium">
            <span className="w-2 h-2 rounded-full bg-violet-600" />
            外出 / 行程
          </span>
        </div>

        {/* Calm One-Click Low-Energy Pill */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onToggleLowEnergy(today)}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
              isTodayLowEnergy
                ? 'bg-amber-500 text-white border-amber-600'
                : 'bg-amber-50/90 hover:bg-amber-100 text-amber-900 border-amber-200'
            }`}
          >
            <BatteryLow className="w-3.5 h-3.5" />
            {isTodayLowEnergy ? `今日已减负 (${todayLowCap}分 · 点此恢复)` : '今天状态不好？一键减负至 30 分'}
          </button>
          {isTodayLowEnergy && (
            <div className="flex items-center gap-1">
              {[20, 30, 45].map((m) => (
                <button
                  key={m}
                  onClick={() => onSetLowEnergyCap(today, m)}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                    todayLowCap === m ? 'bg-amber-600 text-white' : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {m}分
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Split Layout: Left 7-Col Month Calendar + Right Selected Day Drawer */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_364px] gap-5 items-start">
        {/* LEFT: Clean Spacious Month Calendar Card */}
        <section className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-slate-200/80 bg-slate-50/70">
            {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((d) => (
              <div
                key={d}
                className={`py-2.5 px-2 sm:px-3 text-center sm:text-left text-xs font-semibold ${
                  d === 6 || d === 0 ? 'text-slate-500' : 'text-slate-700'
                }`}
              >
                <span className="hidden sm:inline">{WEEKDAY_NAMES_ZH[d]}</span>
                <span className="sm:hidden">{WEEKDAY_SHORT_ZH[d]}</span>
              </div>
            ))}
          </div>

          {/* Month Cells */}
          <div className="grid grid-cols-7">
            {calendarDates.map((date, idx) => {
              const dObj = parseDateStr(date);
              const isCurrentMonth = dObj.getMonth() === viewMonth;
              const isToday = date === today;
              const isSelected = date === selectedDate;
              const info = cellDataMap.get(date);
              const dots = info?.dots ?? [];
              const pills = info?.pills ?? [];
              const dayLabelDesktop =
                dObj.getDate() === 1 ? `${dObj.getMonth() + 1}月1日` : String(dObj.getDate());
              const dayLabelMobile =
                dObj.getDate() === 1 ? `${dObj.getMonth() + 1}/1` : String(dObj.getDate());

              return (
                <div
                  key={date}
                  onClick={() => {
                    onSelectDate(date);
                    setEditingItemId(null);
                  }}
                  className={`min-h-[78px] sm:min-h-[126px] p-1.5 sm:p-2 border-b border-r border-slate-100 transition-colors cursor-pointer flex flex-col gap-1 ${
                    idx % 7 === 6 ? 'border-r-0' : ''
                  } ${
                    isSelected
                      ? 'bg-blue-50/45 ring-2 ring-inset ring-blue-600 z-10'
                      : isCurrentMonth
                        ? 'bg-white hover:bg-slate-50/70'
                        : 'bg-slate-50/45 hover:bg-slate-100/50'
                  }`}
                >
                  {/* Top Row: Date number + corner shift dots */}
                  <div className="flex items-center justify-between gap-1">
                    {isToday ? (
                      <span className="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center tabular-nums">
                        {dObj.getDate()}
                      </span>
                    ) : (
                      <span
                        className={`text-xs sm:text-[13px] tabular-nums whitespace-nowrap ${
                          dObj.getDate() === 1
                            ? 'font-bold text-slate-900'
                            : isCurrentMonth
                              ? 'font-medium text-slate-800'
                              : 'font-normal text-slate-400'
                        }`}
                      >
                        <span className="hidden sm:inline">{dayLabelDesktop}</span>
                        <span className="sm:hidden">{dayLabelMobile}</span>
                      </span>
                    )}

                    {/* Minimalist Shift/Outing Corner Dots */}
                    {dots.length > 0 && (
                      <div className="flex items-center gap-1 shrink-0">
                        {dots.map((dot, i) => (
                          <span
                            key={i}
                            title={dot.title}
                            className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full"
                            style={{ backgroundColor: dot.color }}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Desktop Visual Prep Bars & Deadline Flags (max 3 clean rows) */}
                  <div className="hidden sm:flex flex-col gap-1 mt-0.5">
                    {pills.slice(0, 3).map((p) => (
                      <div
                        key={p.id}
                        className={`px-1.5 py-0.5 rounded-md text-[11px] leading-snug truncate ${p.bgClass} ${p.textClass} ${
                          p.bold ? 'font-semibold' : 'font-medium'
                        }`}
                        title={p.text}
                      >
                        {p.text}
                      </div>
                    ))}
                    {pills.length > 3 && (
                      <div className="text-[10px] text-slate-400 pl-1 font-medium">
                        +{pills.length - 3} 项
                      </div>
                    )}
                  </div>

                  {/* Mobile Compact 2-Character Visual Pill (Exact match to Figma Screen 3!) */}
                  <div className="flex sm:hidden flex-col items-center gap-0.5 mt-0.5">
                    {pills.slice(0, 1).map((p) => (
                      <span
                        key={p.id}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold leading-none whitespace-nowrap ${p.mobileBgClass} ${p.mobileTextClass}`}
                      >
                        {p.shortMobileText}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* RIGHT: Calm Click-to-Edit Selected Day Drawer */}
        <aside className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-5 shadow-2xs lg:sticky lg:top-20">
          {/* Drawer Header */}
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900 tabular-nums">
                {selDateObj.getMonth() + 1} 月 {selDateObj.getDate()} 日 · {WEEKDAY_NAMES_ZH[selDow]}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">点击任意课表或排班可直接修改时间</p>
            </div>
            <button
              onClick={() => onOpenAddForDate(selectedDate)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              新增
            </button>
          </div>

          {/* Instant Procrastination Ripple-Effect Feedback Card */}
          {lastDeferImpact && (
            <div
              className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                lastDeferImpact.report.severity === 'collision'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : lastDeferImpact.report.severity === 'quality_drop'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-bold">
                <span>
                  {lastDeferImpact.report.severity === 'collision'
                    ? '🔴 拖延撞车预警'
                    : lastDeferImpact.report.severity === 'quality_drop'
                      ? '🟠 拖延将影响后续质量'
                      : '🟢 已顺延 · 暂不影响后续'}
                </span>
                <button
                  onClick={() => {
                    onClearTaskDeferral(lastDeferImpact.taskId, lastDeferImpact.dateStr);
                    setLastDeferImpact(null);
                  }}
                  className="inline-flex items-center gap-1 underline opacity-80 hover:opacity-100 cursor-pointer"
                >
                  <Undo2 className="w-3 h-3" />
                  撤销
                </button>
              </div>
              <p className="leading-relaxed">
                「{lastDeferImpact.taskTitle}」在 {lastDeferImpact.dateStr.slice(5)} 往后拖：
                {lastDeferImpact.report.summary}
              </p>
            </div>
          )}

          {/* Day Schedule Blocks (Clean 2-Line Cards, Inline Click-to-Edit!) */}
          <div className="space-y-2.5">
            {/* Deadlines falling on this exact date (including imported E3 assignments/quizzes) */}
            {selDueTasks.map((t) => {
              const subj = subjectMap.get(t.subjectId);
              const isExam = t.type === 'exam';
              return (
                <div
                  key={`sel-due-${t.id}`}
                  onClick={() => onEditTask(t)}
                  className={`rounded-xl border p-3.5 cursor-pointer transition-colors space-y-1 ${
                    t.completed
                      ? 'bg-slate-50 border-slate-200/80 opacity-85'
                      : isExam
                        ? 'bg-rose-50 border-rose-200'
                        : 'bg-blue-50 border-blue-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className={`font-bold ${
                        t.completed
                          ? 'text-slate-500'
                          : isExam
                            ? 'text-rose-700'
                            : 'text-blue-700'
                      }`}
                    >
                      {t.completed
                        ? '✓ 已截止 / 完成'
                        : isExam
                          ? '🎯 考试日'
                          : '📌 交作业截止'}
                      {subj ? ` · ${subj.name}` : ''}
                    </span>
                    <span className="text-slate-400 font-medium">编辑 ›</span>
                  </div>
                  <div className="text-[15px] font-bold text-slate-900">{t.title}</div>
                  {t.notes && (
                    <div className="text-xs text-slate-500 line-clamp-2">{t.notes}</div>
                  )}
                </div>
              );
            })}

            {/* Fixed Classes on this day (Editable!) */}
            {selClasses.map((cls) => {
              const subj = subjectMap.get(cls.subjectId);
              const isEditing = editingItemId === cls.id;
              return (
                <div
                  key={cls.id}
                  className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 transition-colors hover:border-slate-300"
                >
                  <div
                    onClick={() => setEditingItemId(isEditing ? null : cls.id)}
                    className="cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-600 tabular-nums flex items-center gap-2">
                        <span
                          className="w-1 h-3.5 rounded-full"
                          style={{ backgroundColor: subj?.color ?? '#64748B' }}
                        />
                        {formatTimeRange(cls.startMin, cls.endMin)}
                      </span>
                      <span className="text-slate-400 font-medium">
                        {isEditing ? '收起' : '改时间 ›'}
                      </span>
                    </div>
                    <div className="text-[15px] font-bold text-slate-900">
                      {subj?.name ?? '课程'}（课程）
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs">
                        <select
                          value={cls.dayOfWeek}
                          onChange={(e) =>
                            onUpdateClass(cls.id, { dayOfWeek: Number(e.target.value) as DayOfWeek })
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-medium"
                        >
                          {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((d) => (
                            <option key={d} value={d}>
                              {WEEKDAY_NAMES_ZH[d]}
                            </option>
                          ))}
                        </select>
                        <input
                          type="time"
                          value={minToTimeInput(cls.startMin)}
                          onChange={(e) =>
                            onUpdateClass(cls.id, { startMin: timeInputToMin(e.target.value) })
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                        <span>–</span>
                        <input
                          type="time"
                          value={minToTimeInput(cls.endMin)}
                          onChange={(e) =>
                            onUpdateClass(cls.id, { endMin: timeInputToMin(e.target.value) })
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                      </div>
                      <div className="flex justify-between">
                        <button
                          onClick={() => {
                            onDeleteClass(cls.id);
                            setEditingItemId(null);
                          }}
                          className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          删除此课
                        </button>
                        <button
                          onClick={() => setEditingItemId(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          完成
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Subway Shifts (Editable!) */}
            {selSubways.map((sub) => {
              const isEditing = editingItemId === sub.id;
              return (
                <div
                  key={sub.id}
                  className="rounded-xl bg-slate-100/90 border border-slate-200 p-3.5"
                >
                  <div
                    onClick={() => setEditingItemId(isEditing ? null : sub.id)}
                    className="cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-700 tabular-nums flex items-center gap-2">
                        <span className="w-1 h-3.5 rounded-full bg-slate-700" />
                        {formatTimeRange(sub.startMin, sub.endMin)}
                      </span>
                      <span className="text-slate-500 font-medium">
                        {isEditing ? '收起' : '改时间 ›'}
                      </span>
                    </div>
                    <div className="text-[15px] font-bold text-slate-900">Subway 班次</div>
                  </div>

                  {isEditing && (
                    <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs">
                        <input
                          type="time"
                          value={minToTimeInput(sub.startMin)}
                          onChange={(e) =>
                            onUpdateSubway(sub.id, { startMin: timeInputToMin(e.target.value) })
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                        <span>–</span>
                        <input
                          type="time"
                          value={minToTimeInput(sub.endMin)}
                          onChange={(e) =>
                            onUpdateSubway(sub.id, { endMin: timeInputToMin(e.target.value) })
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                      </div>
                      <div className="flex justify-between">
                        <button
                          onClick={() => {
                            onDeleteSubway(sub.id);
                            setEditingItemId(null);
                          }}
                          className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          删除班次
                        </button>
                        <button
                          onClick={() => setEditingItemId(null)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
                        >
                          完成
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Campus Work-Study Indicator (if no campus study block already covers it) */}
            {selHasCampus && !selBlocks.some((b) => b.venue !== 'free') && (
              <div
                onClick={onOpenRules}
                className="rounded-xl bg-amber-50/80 border border-amber-200/80 p-3.5 cursor-pointer hover:border-amber-300 space-y-1"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-amber-800 tabular-nums flex items-center gap-2">
                    <span className="w-1 h-3.5 rounded-full bg-amber-500" />
                    {formatTimeRange(
                      state.settings.campusShift.startMin,
                      state.settings.campusShift.endMin
                    )}
                  </span>
                  <span className="text-amber-700 font-medium">自定义 ›</span>
                </div>
                <div className="text-[15px] font-bold text-slate-900">校内工读（空余可吸纳作业）</div>
              </div>
            )}

            {/* Active Weekly Outings / Custom Rest Rules */}
            {selSummary?.weeklyLockoutsActive.map((lk) => (
              <div
                key={lk.id}
                onClick={onOpenRules}
                className="rounded-xl bg-violet-50/70 border border-violet-200/80 p-3.5 cursor-pointer hover:border-violet-300 space-y-1"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-violet-700 tabular-nums flex items-center gap-2">
                    <span className="w-1 h-3.5 rounded-full bg-violet-600" />
                    {formatMinutes(lk.startMin)} – {formatMinutes(lk.endMin)}
                  </span>
                  <span className="text-violet-600 font-medium">改规则 ›</span>
                </div>
                <div className="text-[15px] font-bold text-slate-900">{lk.label}</div>
              </div>
            ))}

            {/* Personal Events (Editable!) */}
            {selEvents.map((ev) => {
              const isEditing = editingItemId === ev.id;
              return (
                <div
                  key={ev.id}
                  className="rounded-xl bg-violet-50/80 border border-violet-200 p-3.5"
                >
                  <div
                    onClick={() => setEditingItemId(isEditing ? null : ev.id)}
                    className="cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-violet-700 tabular-nums flex items-center gap-2">
                        <span className="w-1 h-3.5 rounded-full bg-violet-600" />
                        {formatTimeRange(ev.startMin, ev.endMin)}
                      </span>
                      <span className="text-violet-500 font-medium">
                        {isEditing ? '收起' : '改时间 ›'}
                      </span>
                    </div>
                    <div className="text-[15px] font-bold text-slate-900">{ev.title}</div>
                  </div>
                  {isEditing && (
                    <div className="mt-3 pt-3 border-t border-violet-200 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs">
                        <input
                          type="time"
                          value={minToTimeInput(ev.startMin)}
                          onChange={(e) =>
                            onUpdatePersonalEvent(ev.id, { startMin: timeInputToMin(e.target.value) })
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                        <span>–</span>
                        <input
                          type="time"
                          value={minToTimeInput(ev.endMin)}
                          onChange={(e) =>
                            onUpdatePersonalEvent(ev.id, { endMin: timeInputToMin(e.target.value) })
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                      </div>
                      <div className="flex justify-between">
                        <button
                          onClick={() => {
                            onDeletePersonalEvent(ev.id);
                            setEditingItemId(null);
                          }}
                          className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          删除行程
                        </button>
                        <button
                          onClick={() => setEditingItemId(null)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer"
                        >
                          完成
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Scheduled Study Blocks (Primary Focus Action!) */}
            {selBlocks.map((blk) => {
              const task = taskMap.get(blk.taskId);
              if (!task) return null;
              const isExam = task.type === 'exam';
              const isCampus = blk.venue !== 'free';

              return (
                <div
                  key={blk.id}
                  className={`rounded-xl border p-3.5 space-y-1.5 ${
                    isCampus
                      ? 'bg-amber-50/90 border-amber-200'
                      : isExam
                        ? 'bg-rose-50/80 border-rose-200'
                        : 'bg-blue-50/80 border-blue-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className={`font-bold tabular-nums flex items-center gap-2 ${
                        isCampus ? 'text-amber-800' : isExam ? 'text-rose-700' : 'text-blue-700'
                      }`}
                    >
                      <span
                        className={`w-1 h-3.5 rounded-full ${
                          isCampus ? 'bg-amber-500' : isExam ? 'bg-rose-600' : 'bg-blue-600'
                        }`}
                      />
                      {formatTimeRange(blk.startMin, blk.endMin)}
                    </span>
                    <span className="font-semibold text-slate-600 tabular-nums">
                      {isCampus ? '工读穿插 · ' : '最少 '}
                      {formatDurationZh(blk.effectiveMin)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[15px] font-bold text-slate-900 truncate">
                        {task.title}
                      </div>
                      {blk.unitRangeLabel && (
                        <div className="text-xs text-slate-600 mt-0.5">{blk.unitRangeLabel}</div>
                      )}
                    </div>
                    <button
                      onClick={() => onStartFocus(blk)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                        isExam
                          ? 'bg-rose-600 hover:bg-rose-700'
                          : 'bg-blue-600 hover:bg-blue-700'
                      }`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                      专注
                    </button>
                  </div>

                  {/* Quick Fractional Progress & Deferral Pills */}
                  {renderProgressPills(task)}
                </div>
              );
            })}

            {/* Active Tasks in Prep Window on this Day (so 1/4, 1/5 ALWAYS have action & progress options!) */}
            {selPrepWindowTasks.map((task) => {
              const isExam = task.type === 'exam';
              const totalReq = getTaskTotalRequiredMin(task);
              const pct =
                totalReq > 0 ? Math.min(100, Math.round((task.completedEffectiveMin / totalReq) * 100)) : 0;
              const daysLeftFromSel = diffDays(selectedDate, task.dueDate);
              const syntheticBlock: ScheduledBlock = {
                id: `manual-${task.id}-${selectedDate}`,
                taskId: task.id,
                date: selectedDate,
                startMin: 1140,
                endMin: 1200,
                venue: 'free',
                effectiveMin: Math.min(60, Math.max(30, totalReq - task.completedEffectiveMin)),
                reasonTag: '自选推进',
              };

              return (
                <div
                  key={`prep-${task.id}`}
                  className={`rounded-xl border border-dashed p-3.5 space-y-2 ${
                    isExam
                      ? 'bg-rose-50/40 border-rose-200'
                      : 'bg-blue-50/40 border-blue-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-semibold ${isExam ? 'text-rose-700' : 'text-blue-700'}`}>
                      {isExam ? '🎯 备考期内 · 可选推进' : '📌 作业准备期内 · 可选推进'}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      进度 {pct}% · 距截止 {daysLeftFromSel} 天
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[15px] font-bold text-slate-900 truncate">
                      {task.title}
                    </div>
                    <button
                      onClick={() => onStartFocus(syntheticBlock)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 text-blue-700 text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      现在做
                    </button>
                  </div>

                  {renderProgressPills(task)}
                </div>
              );
            })}

            {selDueTasks.length === 0 &&
              selPrepWindowTasks.length === 0 &&
              selClasses.length === 0 &&
              selSubways.length === 0 &&
              selEvents.length === 0 &&
              selBlocks.length === 0 &&
              !selHasCampus &&
              (selSummary?.weeklyLockoutsActive.length ?? 0) === 0 && (
                <div className="text-center py-8 rounded-xl bg-slate-50 text-xs text-slate-400">
                  这一天目前完全空闲
                </div>
              )}
          </div>

          {/* Clean Graphic Upcoming Deadlines Progress List (Dynamic to Selected Date!) */}
          <div className="border-t border-slate-100 pt-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                {isViewingFutureDay
                  ? `若拖到 ${selectedDate.slice(5).replace('-', '/')} 的剩余评估`
                  : '近期作业与考试一览'}
              </h3>
              <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md tabular-nums">
                7天净可用 {formatDurationZh(solution.metrics.next7DaysNetFreeMin)}
              </span>
            </div>
            {upcomingTasks.length === 0 ? (
              <p className="text-xs text-slate-400">暂无待完成任务，点右上角「+ 新增」添加。</p>
            ) : (
              <div className="space-y-3">
                {upcomingTasks.map((t) => {
                  const totalReq = getTaskTotalRequiredMin(t);
                  const pct =
                    totalReq > 0
                      ? Math.min(100, Math.round((t.completedEffectiveMin / totalReq) * 100))
                      : 100;
                  const daysLeftFromRef = diffDays(effectiveRefDate, t.dueDate);
                  const sum = solution.taskSummaries[t.id];
                  // Compute date-relative impact when user clicks a future day (like 1/4 or 1/5!)
                  const refImpact = isViewingFutureDay
                    ? analyzeDeferralImpact(state, solution, t.id, effectiveRefDate, false)
                    : null;

                  const isExam = t.type === 'exam';
                  const barColor = isExam ? '#E11D48' : '#2563EB';
                  const trackColor = isExam ? '#FFE4E6' : '#DBEAFE';

                  const latestLabel = sum
                    ? sum.latestStartDate <= today
                      ? '今天必须动手'
                      : diffDays(today, sum.latestStartDate) === 1
                        ? '最晚明天动手'
                        : `最晚 ${sum.latestStartDate.slice(5).replace('-', '/')} 动手`
                    : '';

                  const effectiveRisk = refImpact
                    ? refImpact.severity === 'collision'
                      ? 'danger'
                      : refImpact.severity === 'quality_drop'
                        ? 'warn'
                        : 'safe'
                    : (sum?.riskLevel ?? 'safe');

                  const riskDot =
                    effectiveRisk === 'danger'
                      ? '🔴'
                      : effectiveRisk === 'warn'
                        ? '🟠'
                        : '🟢';

                  const displaySlackMin = refImpact
                    ? refImpact.netSlackFromRefMin
                    : (sum?.slackMin ?? 0);

                  const slackText =
                    displaySlackMin < 0
                      ? `净可用缺 ${formatDurationZh(-displaySlackMin)}`
                      : `余裕 +${formatDurationZh(displaySlackMin)}`;

                  return (
                    <button
                      key={t.id}
                      onClick={() => onEditTask(t)}
                      className="w-full text-left space-y-1.5 group cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="font-bold text-slate-800 group-hover:text-blue-600 truncate">
                          {isExam ? '🎯 ' : '📌 '}
                          {t.title}
                          {isExam && t.examMultiplier > 1 ? ` (×${t.examMultiplier})` : ''}
                        </span>
                        <span
                          className="text-xs font-bold tabular-nums shrink-0"
                          style={{ color: barColor }}
                        >
                          {t.dueDate.slice(5).replace('-', '/')} ·{' '}
                          {daysLeftFromRef === 0
                            ? '当天截止'
                            : isViewingFutureDay
                              ? `从该日剩 ${daysLeftFromRef} 天`
                              : `剩 ${daysLeftFromRef} 天`}
                        </span>
                      </div>
                      <div
                        className="h-2 rounded-full overflow-hidden"
                        style={{ backgroundColor: trackColor }}
                      >
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(8, pct)}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                      <div className="text-xs text-slate-600 tabular-nums flex items-center justify-between gap-2">
                        <span className="truncate">
                          {riskDot}{' '}
                          {refImpact
                            ? refImpact.severity === 'collision'
                              ? '拖到这天会撞车！'
                              : refImpact.severity === 'quality_drop'
                                ? '拖到这天质量会降'
                                : `届时可用 ${formatDurationZh(refImpact.availableFreeFromRefMin)}`
                            : latestLabel}
                        </span>
                        <span
                          className={`font-semibold shrink-0 ${
                            effectiveRisk === 'danger'
                              ? 'text-red-600'
                              : effectiveRisk === 'warn'
                                ? 'text-amber-600'
                                : 'text-emerald-700'
                          }`}
                        >
                          {!isViewingFutureDay && sum?.campusAbsorbed ? '工读可做完' : slackText}
                        </span>
                      </div>
                      {refImpact && refImpact.severity !== 'safe' && (
                        <div className="text-[11px] text-amber-800 bg-amber-50/90 rounded-lg px-2 py-1">
                          {refImpact.summary}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

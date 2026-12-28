import { useState } from 'react';
import { ChevronLeft, ChevronRight, Moon } from 'lucide-react';
import { AppState, ScheduledBlock, ScheduleSolution } from '../types/schedule';
import {
  addDays,
  formatDurationZh,
  formatMinutes,
  formatTimeRange,
  getDayOfWeek,
  getMondayOfWeek,
  WEEKDAY_NAMES_ZH,
} from '../utils/date';

interface WeekTimelineViewProps {
  state: AppState;
  solution: ScheduleSolution;
  onSelectBlock: (block: ScheduledBlock) => void;
}

const START_MIN = 480; // 08:00
const END_MIN = 1530; // 01:30 next day (night-owl study day!)
const TOTAL_SPAN = END_MIN - START_MIN; // 1050 min
const PX_PER_MIN = 0.72; // Generous vertical scale so 30–45m blocks stay crisp
const TOP_PAD = 14; // Prevents 08:00 label from clipping at top rounded edge
const GRID_HEIGHT = Math.round(TOTAL_SPAN * PX_PER_MIN) + TOP_PAD + 14;

const HOUR_TICKS = [480, 600, 720, 780, 900, 1020, 1140, 1260, 1380, 1440, 1500];

export function WeekTimelineView({
  state,
  solution,
  onSelectBlock,
}: WeekTimelineViewProps) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [mobileSelectedIdx, setMobileSelectedIdx] = useState<number>(() => {
    const dow = getDayOfWeek(solution.todayDate);
    return dow === 0 ? 6 : dow - 1;
  });

  const monday = addDays(getMondayOfWeek(solution.todayDate), weekOffset * 7);
  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));

  const taskMap = new Map(state.tasks.map((t) => [t.id, t]));
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));

  const minToTop = (m: number) =>
    TOP_PAD + Math.max(0, (Math.min(END_MIN, m) - START_MIN) * PX_PER_MIN);
  const spanToHeight = (s: number, e: number) =>
    Math.max(22, (Math.min(END_MIN, e) - Math.max(START_MIN, s)) * PX_PER_MIN);

  const renderDayColumn = (date: string) => {
    const summary = solution.daySummaries[date];
    const blocks = solution.blocks.filter((b) => b.date === date);
    const campusBlocks = blocks.filter((b) => b.venue !== 'free');
    const freeBlocks = blocks.filter((b) => b.venue === 'free');
    const dow = getDayOfWeek(date);
    const dayClasses = state.classes.filter((c) => c.dayOfWeek === dow);
    const daySubways = state.subwayShifts.filter((s) => s.date === date);
    const dayEvents = (state.personalEvents ?? []).filter((e) => e.date === date);

    // Check weekend lock visual
    const { weekendLockout } = state.settings;
    const isSatLock = weekendLockout.enabled && dow === weekendLockout.startDayOfWeek;
    const isSunLock = weekendLockout.enabled && dow === weekendLockout.endDayOfWeek;

    return (
      <div
        key={date}
        className="relative border-l border-slate-200/70 bg-white first:border-l-0"
        style={{ height: GRID_HEIGHT }}
      >
        {/* Hour horizontal guide lines */}
        {HOUR_TICKS.map((tick) => (
          <div
            key={tick}
            className={`absolute inset-x-0 border-t ${
              tick === 1440
                ? 'border-indigo-300 border-dashed z-10'
                : tick === 780
                  ? 'border-blue-100'
                  : 'border-slate-100'
            }`}
            style={{ top: minToTop(tick) }}
          />
        ))}

        {/* Morning pre-13:00 rest / no-class soft shade */}
        {!dayClasses.some((c) => c.startMin < state.settings.morningClassCutoffMin) && !isSunLock && (
          <div
            className="absolute inset-x-0 bg-slate-50/80 pointer-events-none"
            style={{
              top: minToTop(START_MIN),
              height: spanToHeight(START_MIN, state.settings.noMorningClassStartMin),
            }}
          />
        )}

        {/* Weekend Lockout Hard Shade */}
        {isSatLock && (
          <div
            className="absolute inset-x-1 rounded-lg bg-slate-200/75 border border-slate-300/80 px-1.5 py-1 text-[10px] text-slate-600 font-medium overflow-hidden"
            style={{
              top: minToTop(weekendLockout.startMin),
              height: spanToHeight(weekendLockout.startMin, END_MIN),
            }}
          >
            周末固定外出锁定
          </div>
        )}
        {isSunLock && (
          <div
            className="absolute inset-x-1 rounded-lg bg-slate-200/75 border border-slate-300/80 px-1.5 py-1 text-[10px] text-slate-600 font-medium overflow-hidden"
            style={{
              top: minToTop(START_MIN),
              height: spanToHeight(START_MIN, weekendLockout.endMin),
            }}
          >
            周末外出返程前 (19:00 后可学)
          </div>
        )}

        {/* Fixed Classes */}
        {dayClasses.map((cls) => {
          const subj = subjectMap.get(cls.subjectId);
          return (
            <div
              key={cls.id}
              className="absolute inset-x-1 rounded-lg bg-slate-100 border border-slate-300/80 px-1.5 py-1 text-[11px] overflow-hidden"
              style={{
                top: minToTop(cls.startMin),
                height: spanToHeight(cls.startMin, cls.endMin),
              }}
            >
              <div className="font-semibold text-slate-800 truncate">
                课 · {subj?.name ?? '课程'}
              </div>
              <div className="text-[10px] text-slate-500 tabular-nums">
                {formatTimeRange(cls.startMin, cls.endMin)}
              </div>
            </div>
          );
        })}

        {/* Subway Shifts (Hard 0% Lock) */}
        {daySubways.map((sub) => (
          <div
            key={sub.id}
            className="absolute inset-x-1 rounded-lg bg-slate-700 text-white px-2 py-1 text-[11px] shadow-2xs overflow-hidden z-10"
            style={{
              top: minToTop(sub.startMin),
              height: spanToHeight(sub.startMin, sub.endMin),
            }}
          >
            <div className="font-semibold truncate">Subway 班次</div>
            <div className="text-[10px] text-slate-200 tabular-nums">
              {formatTimeRange(sub.startMin, sub.endMin)}
            </div>
          </div>
        ))}

        {/* Personal & Synced Google Calendar Events */}
        {dayEvents.map((ev) => (
          <div
            key={ev.id}
            className="absolute inset-x-1 rounded-lg bg-violet-100/95 border border-violet-300 text-violet-950 px-2 py-1 text-[11px] shadow-2xs overflow-hidden z-20"
            style={{
              top: minToTop(ev.startMin),
              height: spanToHeight(ev.startMin, ev.endMin),
            }}
          >
            <div className="font-semibold truncate">
              {ev.source === 'google_ics' ? '📅 ' : '🍽️ '}
              {ev.title}
            </div>
            <div className="text-[10px] text-violet-700 tabular-nums">
              {formatTimeRange(ev.startMin, ev.endMin)}
            </div>
          </div>
        ))}

        {/* Campus Work-Study Dual-Layer Container (17:00 - 23:00) */}
        {summary?.hasCampusShift && summary.campusShiftInterval && (
          <div
            className="absolute inset-x-1 rounded-xl bg-amber-50/95 border border-amber-300/90 p-1.5 overflow-hidden z-10 flex flex-col justify-between"
            style={{
              top: minToTop(summary.campusShiftInterval.startMin),
              height: spanToHeight(
                summary.campusShiftInterval.startMin,
                summary.campusShiftInterval.endMin
              ),
            }}
          >
            <div>
              <div className="text-[10px] font-semibold text-amber-900 flex items-center justify-between">
                <span>🏢 校内工读</span>
                <span className="tabular-nums opacity-80">17–23</span>
              </div>
              {campusBlocks.length > 0 ? (
                <div className="mt-1.5 space-y-1">
                  {campusBlocks.map((cb) => {
                    const t = taskMap.get(cb.taskId);
                    if (!t) return null;
                    return (
                      <button
                        key={cb.id}
                        onClick={() => onSelectBlock(cb)}
                        className="w-full text-left rounded-lg bg-white/95 hover:bg-white border border-amber-300 px-2 py-1.5 shadow-2xs transition-colors cursor-pointer"
                      >
                        <div className="text-[10px] font-semibold text-amber-700">
                          {cb.venue === 'campus_homework' ? '✓ 顺手清空作业' : '穿插有效看书'}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-900 line-clamp-2 leading-snug mt-0.5">
                          {t.title}
                        </div>
                        <div className="text-[10px] text-slate-600 tabular-nums mt-0.5">
                          折合 {formatDurationZh(cb.effectiveMin)}
                          {cb.targetUnits ? ` · ${cb.targetUnits}${cb.unitLabel}` : ''}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[10px] text-amber-700/75 mt-2">
                  空余工读槽（可随时吸收中小作业或 1.25h 看书）
                </div>
              )}
            </div>
          </div>
        )}

        {/* Free Dedicated Study Blocks */}
        {freeBlocks.map((blk) => {
          const task = taskMap.get(blk.taskId);
          if (!task) return null;
          const subj = subjectMap.get(task.subjectId);
          const color = subj?.color ?? '#2563EB';
          const h = spanToHeight(blk.startMin, blk.endMin);
          const isCompact = h < 42;

          return (
            <button
              key={blk.id}
              onClick={() => onSelectBlock(blk)}
              className={`absolute inset-x-1 rounded-lg text-left px-2 text-white shadow-xs hover:brightness-105 transition-all overflow-hidden z-20 cursor-pointer ${
                isCompact ? 'py-0.5 flex items-center gap-1' : 'py-1'
              }`}
              style={{
                top: minToTop(blk.startMin),
                height: h,
                backgroundColor: color,
              }}
            >
              {isCompact ? (
                <div className="text-[10px] font-semibold truncate leading-none w-full">
                  <span className="tabular-nums opacity-90">{formatMinutes(blk.startMin)}</span>{' '}
                  {task.title}
                </div>
              ) : (
                <>
                  <div className="text-[10px] font-medium opacity-90 tabular-nums truncate">
                    {formatTimeRange(blk.startMin, blk.endMin)}
                  </div>
                  <div className="text-[11px] font-semibold leading-tight line-clamp-2">
                    {task.title}
                  </div>
                  {h >= 54 && blk.unitRangeLabel && (
                    <div className="text-[10px] opacity-90 truncate mt-0.5">
                      {blk.unitRangeLabel}
                    </div>
                  )}
                </>
              )}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Toolbar + Legend */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setWeekOffset((w) => Math.max(0, w - 1))}
            disabled={weekOffset === 0}
            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-semibold text-slate-800 tabular-nums min-w-[155px] text-center">
            {weekDates[0].slice(5)} ~ {weekDates[6].slice(5)}
            {weekOffset === 0 ? ' (本周)' : weekOffset === 1 ? ' (下周)' : ` (+${weekOffset}周)`}
          </span>
          <button
            onClick={() => setWeekOffset((w) => Math.min(3, w + 1))}
            disabled={weekOffset >= 3}
            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-600" />
            专心学习
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-200 border border-amber-400" />
            校内工读双层槽
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-700" />
            Subway 班
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-violet-200 border border-violet-400" />
            个人/Google行程
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-200 border border-slate-300" />
            周末外出/课程
          </span>
          <span className="inline-flex items-center gap-1 text-indigo-600 font-medium">
            <Moon className="w-3.5 h-3.5" />
            虚线为跨零点 00:00
          </span>
        </div>
      </div>

      {/* Mobile Day Selector */}
      <div className="grid grid-cols-7 gap-1 md:hidden">
        {weekDates.map((d, idx) => {
          const dow = getDayOfWeek(d);
          const isSelected = mobileSelectedIdx === idx;
          const isToday = d === solution.todayDate;
          const loadMin = solution.daySummaries[d]?.scheduledFreeMin ?? 0;
          return (
            <button
              key={d}
              onClick={() => setMobileSelectedIdx(idx)}
              className={`py-2 rounded-xl text-center border transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-blue-600 text-white border-blue-600'
                  : isToday
                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                    : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              <div className="text-[11px] opacity-80">{WEEKDAY_NAMES_ZH[dow]}</div>
              <div className="text-sm font-bold tabular-nums">{d.slice(8)}</div>
              <div
                className={`text-[10px] tabular-nums mt-0.5 ${
                  isSelected ? 'text-blue-100' : 'text-slate-400'
                }`}
              >
                {loadMin > 0 ? `${Math.round((loadMin / 60) * 10) / 10}h` : '—'}
              </div>
            </button>
          );
        })}
      </div>

      {/* Timeline Grid Container */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        {/* Desktop 7-Day Column Headers + Daily Load Balance Bars */}
        <div className="hidden md:grid grid-cols-[64px_repeat(7,1fr)] border-b border-slate-200 bg-slate-50/70">
          <div className="p-2 text-[11px] text-slate-400 flex items-end justify-center font-medium">
            时段
          </div>
          {weekDates.map((d) => {
            const dow = getDayOfWeek(d);
            const sum = solution.daySummaries[d];
            const isToday = d === solution.todayDate;
            const loadMin = sum?.scheduledFreeMin ?? 0;
            const cap = state.settings.comfortableDailyFreeStudyMin;
            const pct = Math.min(100, Math.round((loadMin / Math.max(60, cap)) * 100));
            const barColor =
              sum?.overloadLevel === 'overload'
                ? 'bg-red-500'
                : sum?.overloadLevel === 'tight'
                  ? 'bg-amber-500'
                  : 'bg-blue-500';

            return (
              <div
                key={d}
                className={`p-2.5 border-l border-slate-200/70 ${
                  isToday ? 'bg-blue-50/60' : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`text-xs font-semibold ${
                      isToday ? 'text-blue-700' : 'text-slate-700'
                    }`}
                  >
                    {WEEKDAY_NAMES_ZH[dow]} {d.slice(5)}
                  </span>
                  {isToday && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-600 text-white font-medium">
                      今天
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>自由学 {formatDurationZh(loadMin)}</span>
                  {sum?.lowEnergyMode && <span className="text-amber-600 font-medium">减负</span>}
                </div>
                <div className="h-1.5 bg-slate-200/80 rounded-full overflow-hidden mt-1">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Scrollable Time Grid Body */}
        <div className="grid grid-cols-[56px_1fr] md:grid-cols-[64px_repeat(7,1fr)]">
          {/* Time Axis Labels */}
          <div className="relative bg-slate-50/40" style={{ height: GRID_HEIGHT }}>
            {HOUR_TICKS.map((tick) => (
              <div
                key={tick}
                className={`absolute right-2 -translate-y-1/2 text-[10px] tabular-nums font-medium ${
                  tick >= 1440 ? 'text-indigo-600 font-semibold' : 'text-slate-400'
                }`}
                style={{ top: minToTop(tick) }}
              >
                {tick === 1440 ? '00:00+' : formatMinutes(tick)}
              </div>
            ))}
          </div>

          {/* Mobile Single Selected Day */}
          <div className="md:hidden">{renderDayColumn(weekDates[mobileSelectedIdx])}</div>

          {/* Desktop 7 Columns */}
          <div className="hidden md:contents">
            {weekDates.map((d) => renderDayColumn(d))}
          </div>
        </div>
      </div>
    </div>
  );
}

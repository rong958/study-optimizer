import {
  AlertTriangle,
  BatteryLow,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Clock,
  Coffee,
  Flame,
  Info,
  Play,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  AppState,
  ScheduledBlock,
  ScheduleSolution,
} from '../types/schedule';
import {
  addDays,
  diffDays,
  formatDurationZh,
  formatShortDateZh,
  formatTimeRange,
} from '../utils/date';

interface TodayPanelProps {
  state: AppState;
  solution: ScheduleSolution;
  onStartFocus: (block: ScheduledBlock) => void;
  onToggleLowEnergy: () => void;
  onSetLowEnergyCap: (capMin: number) => void;
  onJumpToSchedule: () => void;
  onAddTask: () => void;
}

export function TodayPanel({
  state,
  solution,
  onStartFocus,
  onToggleLowEnergy,
  onSetLowEnergyCap,
  onJumpToSchedule,
  onAddTask,
}: TodayPanelProps) {
  const today = solution.todayDate;
  const todaySummary = solution.daySummaries[today];
  const todayBlocks = solution.blocks.filter((b) => b.date === today);

  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));
  const taskMap = new Map(state.tasks.map((t) => [t.id, t]));

  const isLowEnergy = Boolean(todaySummary?.lowEnergyMode);
  const currentLowCap =
    state.dailyOverrides[today]?.lowEnergyCapMin ?? state.settings.lowEnergyBaselineMin;

  const totalTodayEffectiveMin = todayBlocks.reduce((acc, b) => acc + b.effectiveMin, 0);

  // Next 2 days preview blocks
  const nextDays = [addDays(today, 1), addDays(today, 2)].map((d) => ({
    date: d,
    summary: solution.daySummaries[d],
    blocks: solution.blocks.filter((b) => b.date === d),
  }));

  return (
    <div className="space-y-5">
      {/* Top Action Strip: Today Summary + Low Energy One-Click Replan */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
              <span>{formatShortDateZh(today, today)}</span>
              <span>·</span>
              <span className="tabular-nums">
                夜猫子学习日（最晚至次日 {state.settings.latestStudyMin === 1500 ? '01:00' : '01:00+'}）
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 tracking-tight">
              {todayBlocks.length > 0 ? (
                <>
                  今日建议至少投入{' '}
                  <span className="text-blue-600 tabular-nums">
                    {formatDurationZh(totalTodayEffectiveMin)}
                  </span>
                </>
              ) : (
                '今天没有必须完成的硬性学习任务'
              )}
            </h1>
            {/* Today's Hard Context Chips */}
            <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
              {todaySummary?.hasMorningClass ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                  早上有课 · 课前已锁定不排书
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                  无早课 · 13:00 后开始排程
                </span>
              )}

              {todaySummary?.hasCampusShift && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200/70">
                  <Briefcase className="w-3 h-3" />
                  校内工读 17:00–23:00 (可吸纳小作业/看书)
                </span>
              )}

              {todaySummary?.subwayShifts.map((sub) => (
                <span
                  key={sub.id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-700 text-white"
                >
                  Subway {formatTimeRange(sub.startMin, sub.endMin)} (不可看书)
                </span>
              ))}

              {todaySummary?.personalEvents.map((ev) => (
                <span
                  key={ev.id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-violet-100 text-violet-800 border border-violet-200/80"
                >
                  {ev.source === 'google_ics' ? '📅 Google' : '🗓️ 行程'} · {ev.title}{' '}
                  {formatTimeRange(ev.startMin, ev.endMin)}
                </span>
              ))}

              {todaySummary?.isWeekendLockedPartial && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-200 text-slate-700">
                  含周末固定外出锁定
                </span>
              )}
            </div>
          </div>

          {/* Low-Energy One-Click Toggle */}
          <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
            <button
              onClick={onToggleLowEnergy}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all cursor-pointer border ${
                isLowEnergy
                  ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 shadow-xs'
                  : 'bg-amber-50/90 hover:bg-amber-100 text-amber-900 border-amber-200'
              }`}
            >
              <BatteryLow className="w-4 h-4" />
              {isLowEnergy ? '已开启今日减负（点此恢复正常）' : '今天状态不好 · 一键减负'}
            </button>

            {isLowEnergy && (
              <div className="flex items-center gap-1.5 text-xs text-amber-800">
                <span>今日保底：</span>
                {[20, 30, 45].map((m) => (
                  <button
                    key={m}
                    onClick={() => onSetLowEnergyCap(m)}
                    className={`px-2 py-0.5 rounded-md font-medium tabular-nums cursor-pointer transition-colors ${
                      currentLowCap === m
                        ? 'bg-amber-600 text-white'
                        : 'bg-amber-100 hover:bg-amber-200 text-amber-900'
                    }`}
                  >
                    {m}分
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Main Grid: Today's Study Blocks (Left 2 cols) + OR Diagnostics & Upcoming (Right 1 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Today's Actionable Schedule Cards */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2 className="text-sm font-semibold text-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <Flame className="w-4 h-4 text-blue-600" />
              今日最优排程时段
            </h2>
            <span className="text-xs text-slate-500 hidden sm:inline">
              点击任意时段直接开启倒计时与进度打卡
            </span>
          </div>

          {todayBlocks.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center">
              <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                <Coffee className="w-5 h-5" />
              </div>
              <p className="font-medium text-slate-800">今日剩余时段已清空或暂无待办</p>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {state.tasks.filter((t) => !t.completed).length === 0
                  ? '目前没有进行中的作业或考试，点击右上角添加你的第一项截止任务。'
                  : '剩余任务已平滑安排在未来更合理的日期，今天好好休息或打工吧。'}
              </p>
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  onClick={onAddTask}
                  className="px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 cursor-pointer"
                >
                  添加作业 / 考试
                </button>
                <button
                  onClick={onJumpToSchedule}
                  className="px-3.5 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200 cursor-pointer"
                >
                  调整本周 Subway 排班
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {todayBlocks.map((blk) => {
                const task = taskMap.get(blk.taskId);
                if (!task) return null;
                const subj = subjectMap.get(task.subjectId);
                const isCampus = blk.venue !== 'free';

                return (
                  <div
                    key={blk.id}
                    className={`rounded-2xl border p-4 sm:p-5 transition-all ${
                      isCampus
                        ? 'bg-gradient-to-r from-amber-50/90 to-white border-amber-200/90'
                        : 'bg-white border-slate-200/80 hover:border-blue-300'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {/* Time & Venue badges */}
                        <div className="flex flex-wrap items-center gap-2 mb-1.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold tabular-nums ${
                              isCampus
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-blue-50 text-blue-700'
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5" />
                            {formatTimeRange(blk.startMin, blk.endMin)}
                          </span>

                          {isCampus ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-amber-200/60 text-amber-900">
                              <Briefcase className="w-3 h-3" />
                              {blk.venue === 'campus_homework'
                                ? '校内工读 · 顺手清空作业'
                                : '校内工读 · 穿插看书'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-600">
                              {blk.reasonTag}
                            </span>
                          )}

                          {task.type === 'exam' && task.examMultiplier > 1 && (
                            <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200/70">
                              多科同考 ×{task.examMultiplier}
                            </span>
                          )}
                        </div>

                        {/* Title */}
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: subj?.color ?? '#2563EB' }}
                          />
                          <h3 className="font-semibold text-slate-900 text-base truncate">
                            {task.title}
                          </h3>
                        </div>

                        {/* Dual-Unit Quantitative Target */}
                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                          <span className="inline-flex items-center gap-1.5 text-slate-800 font-medium">
                            <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
                            最少有效学习{' '}
                            <strong className="text-blue-700 tabular-nums">
                              {formatDurationZh(blk.effectiveMin)}
                            </strong>
                          </span>
                          {blk.unitRangeLabel && (
                            <span className="inline-flex items-center gap-1 text-slate-700 bg-slate-100/90 px-2.5 py-0.5 rounded-md text-xs font-medium">
                              量化目标：{blk.unitRangeLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Primary Action */}
                      <div className="flex items-center gap-2 shrink-0 pt-1 sm:pt-0">
                        <button
                          onClick={() => onStartFocus(blk)}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current" />
                          开始专注 / 打卡
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Upcoming 2 Days Sneak Peek */}
          <div className="pt-2">
            <h2 className="text-sm font-semibold text-slate-700 mb-2.5 px-0.5">
              明后两天预排预览
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {nextDays.map(({ date, summary, blocks }) => (
                <div
                  key={date}
                  className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-800">
                      {formatShortDateZh(date, today)}
                    </span>
                    <span className="text-xs font-medium tabular-nums text-slate-500">
                      合计 {formatDurationZh(blocks.reduce((s, b) => s + b.effectiveMin, 0))}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {summary?.hasCampusShift && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-amber-50 text-amber-800">
                        工读 17–23
                      </span>
                    )}
                    {summary?.subwayShifts.map((s) => (
                      <span
                        key={s.id}
                        className="text-[11px] px-2 py-0.5 rounded bg-slate-700 text-white"
                      >
                        Subway {formatTimeRange(s.startMin, s.endMin)}
                      </span>
                    ))}
                    {summary?.isWeekendLockedPartial && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                        周末外出锁
                      </span>
                    )}
                  </div>
                  {blocks.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">无安排，自由休息</p>
                  ) : (
                    <div className="space-y-1.5">
                      {blocks.map((b) => {
                        const t = taskMap.get(b.taskId);
                        if (!t) return null;
                        return (
                          <button
                            key={b.id}
                            onClick={() => onStartFocus(b)}
                            className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 hover:bg-blue-50/70 transition-colors cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-slate-800 truncate">
                                {b.venue !== 'free' ? '🏢 ' : ''}
                                {t.title}
                              </div>
                              <div className="text-[11px] text-slate-500 tabular-nums">
                                {formatTimeRange(b.startMin, b.endMin)}
                                {b.unitRangeLabel ? ` · ${b.unitRangeLabel}` : ''}
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-blue-700 tabular-nums shrink-0">
                              {formatDurationZh(b.effectiveMin)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: OR Solver Diagnostics & Key Metrics */}
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-blue-600" />
              运筹学排程诊断与预警
            </h2>
            <div className="space-y-2.5">
              {solution.diagnostics.map((diag) => {
                const styles = {
                  error: {
                    box: 'bg-red-50/90 border-red-200 text-red-900',
                    icon: XCircle,
                    iconColor: 'text-red-600',
                  },
                  warning: {
                    box: 'bg-amber-50/90 border-amber-200 text-amber-900',
                    icon: AlertTriangle,
                    iconColor: 'text-amber-600',
                  },
                  info: {
                    box:
                      diag.code === 'OPTIMAL'
                        ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
                        : 'bg-blue-50/80 border-blue-200 text-blue-900',
                    icon: diag.code === 'OPTIMAL' ? CheckCircle2 : Info,
                    iconColor: diag.code === 'OPTIMAL' ? 'text-emerald-600' : 'text-blue-600',
                  },
                }[diag.severity];

                const Icon = styles.icon;
                return (
                  <div
                    key={diag.id}
                    className={`rounded-xl border p-3 text-xs space-y-1 ${styles.box}`}
                  >
                    <div className="font-semibold flex items-start gap-1.5">
                      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${styles.iconColor}`} />
                      <span>{diag.title}</span>
                    </div>
                    <p className="opacity-90 leading-relaxed pl-5">{diag.detail}</p>
                    <p className="font-medium opacity-95 pl-5 pt-0.5">{diag.suggestion}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Deadline & Remaining Time Budget Radar */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-slate-800">
              作业截止 & 剩余可用时间雷达
            </h2>
            <div className="space-y-2">
              {state.tasks
                .filter((t) => !t.completed && diffDays(today, t.dueDate) >= 0)
                .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
                .slice(0, 4)
                .map((task) => {
                  const sum = solution.taskSummaries[task.id];
                  const daysLeft = diffDays(today, task.dueDate);
                  if (!sum) return null;
                  return (
                    <div
                      key={task.id}
                      className="rounded-xl bg-slate-50 border border-slate-100 p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 truncate">{task.title}</span>
                        <span
                          className={`font-semibold tabular-nums shrink-0 ${
                            daysLeft <= 2
                              ? 'text-red-600'
                              : daysLeft <= 5
                                ? 'text-amber-600'
                                : 'text-slate-500'
                          }`}
                        >
                          剩 {daysLeft} 天
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                        <span>
                          还差 <strong className="text-blue-700">{formatDurationZh(sum.remainingEffectiveMin)}</strong>
                        </span>
                        <span>
                          可用 <strong className="text-slate-800">{formatDurationZh(sum.windowAvailableFreeMin)}</strong>
                          {sum.windowAvailableCampusMin > 0
                            ? ` + ${formatDurationZh(sum.windowAvailableCampusMin)} 工读`
                            : ''}
                        </span>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Key Optimization Metrics Card */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-800">未来 28 天排程指标</h2>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">工读顺手吸收</div>
                <div className="text-lg font-bold text-amber-700 tabular-nums mt-0.5">
                  {formatDurationZh(solution.metrics.campusEffectiveMinUsed)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  清空 {solution.metrics.campusAbsorbedHomeworkCount} 项作业
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">单日最高自由负荷</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                  {formatDurationZh(solution.metrics.maxDailyFreeMin)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  日均 {formatDurationZh(solution.metrics.averageDailyFreeMin)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">已排有效总学时</div>
                <div className="text-lg font-bold text-blue-700 tabular-nums mt-0.5">
                  {formatDurationZh(solution.metrics.totalScheduledEffectiveMin)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">时间缺口</div>
                <div
                  className={`text-lg font-bold tabular-nums mt-0.5 ${
                    solution.metrics.totalDeficitMin > 0 ? 'text-red-600' : 'text-emerald-600'
                  }`}
                >
                  {solution.metrics.totalDeficitMin > 0
                    ? formatDurationZh(solution.metrics.totalDeficitMin)
                    : '0 (全达标)'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

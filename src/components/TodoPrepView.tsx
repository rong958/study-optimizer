import { useMemo, useState } from 'react';
import { CheckCircle2, Edit3, Play, Plus } from 'lucide-react';
import { getTaskTotalRequiredMin } from '../solver/optimizer';
import {
  AppState,
  ScheduledBlock,
  ScheduleSolution,
  StudyTask,
} from '../types/schedule';
import {
  addDays,
  diffDays,
  formatDurationZh,
  formatMinutes,
  getDayOfWeek,
  WEEKDAY_SHORT_ZH,
} from '../utils/date';

interface TodoPrepViewProps {
  state: AppState;
  solution: ScheduleSolution;
  onStartFocus: (block: ScheduledBlock) => void;
  onEditTask: (task: StudyTask) => void;
  onAddTask: () => void;
  onSetTaskProgressFraction: (taskId: string, fraction: number, dateStr: string) => void;
  onToggleComplete: (taskId: string) => void;
}

const GANTT_DAYS = 21;

export function TodoPrepView({
  state,
  solution,
  onStartFocus,
  onEditTask,
  onAddTask,
  onSetTaskProgressFraction,
  onToggleComplete,
}: TodoPrepViewProps) {
  const [showDone, setShowDone] = useState(false);
  const today = solution.todayDate;
  const subjectMap = useMemo(
    () => new Map(state.subjects.map((s) => [s.id, s])),
    [state.subjects]
  );

  const activeTasks = useMemo(
    () =>
      state.tasks
        .filter((t) => !t.completed && diffDays(today, t.dueDate) >= 0)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.dueTimeMin - b.dueTimeMin),
    [state.tasks, today]
  );

  const completedTasks = useMemo(
    () =>
      state.tasks
        .filter((t) => Boolean(t.completed))
        .sort((a, b) => b.dueDate.localeCompare(a.dueDate)),
    [state.tasks]
  );

  const ganttDates = useMemo(
    () => Array.from({ length: GANTT_DAYS }, (_, i) => addDays(today, i)),
    [today]
  );

  // Map (taskId|date) -> scheduled block summary
  const scheduledMap = useMemo(() => {
    const m = new Map<string, { effMin: number; isCampus: boolean; block: ScheduledBlock }>();
    for (const b of solution.blocks) {
      const k = `${b.taskId}|${b.date}`;
      const existing = m.get(k);
      if (existing) {
        existing.effMin += b.effectiveMin;
      } else {
        m.set(k, { effMin: b.effectiveMin, isCampus: b.venue !== 'free', block: b });
      }
    }
    return m;
  }, [solution.blocks]);

  const openFocusForTask = (task: StudyTask) => {
    const nextBlk = solution.blocks.find((b) => b.taskId === task.id && b.date >= today);
    if (nextBlk) {
      onStartFocus(nextBlk);
      return;
    }
    const rem = Math.max(30, getTaskTotalRequiredMin(task) - task.completedEffectiveMin);
    onStartFocus({
      id: `quick-${task.id}`,
      taskId: task.id,
      date: today,
      startMin: 1140,
      endMin: 1140 + Math.min(60, rem),
      venue: 'free',
      effectiveMin: Math.min(60, rem),
      reasonTag: '自选推进',
    });
  };

  return (
    <div className="space-y-6">
      {/* SECTION 1: Visual Prep Timeline Chart (Gantt View) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              预备时间甘特图（未来 3 周）
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              浅色条 = 建议准备区间 · 深色块 = 已排好的准备日 · 终点旗 = 交作业 / 考试日
            </p>
          </div>
          <button
            onClick={onAddTask}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            新增作业 / 考试
          </button>
        </div>

        {activeTasks.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400 bg-slate-50 rounded-xl">
            目前没有待完成的作业或考试，点右上角「新增作业 / 考试」开始规划！
          </div>
        ) : (
          <div className="overflow-x-auto pb-1">
            <div className="min-w-[780px]">
              {/* Date Axis Header */}
              <div className="grid grid-cols-[170px_repeat(21,minmax(28px,1fr))] border-b border-slate-200 pb-2 text-center">
                <div className="text-left text-xs font-semibold text-slate-500 pl-2 flex items-end">
                  要做的事
                </div>
                {ganttDates.map((d, idx) => {
                  const dow = getDayOfWeek(d);
                  const isToday = idx === 0;
                  const isWeekend = dow === 0 || dow === 6;
                  return (
                    <div
                      key={d}
                      className={`flex flex-col items-center justify-end text-[11px] tabular-nums ${
                        isToday
                          ? 'text-blue-700 font-bold'
                          : isWeekend
                            ? 'text-slate-400'
                            : 'text-slate-600'
                      }`}
                    >
                      <span className="text-[10px]">{WEEKDAY_SHORT_ZH[dow]}</span>
                      <span
                        className={`mt-0.5 w-6 h-5 flex items-center justify-center rounded-md ${
                          isToday ? 'bg-blue-600 text-white' : ''
                        }`}
                      >
                        {d.slice(8).replace(/^0/, '')}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Gantt Rows */}
              <div className="divide-y divide-slate-100">
                {activeTasks.map((task) => {
                  const subj = subjectMap.get(task.subjectId);
                  const isExam = task.type === 'exam';
                  const winStart = addDays(task.dueDate, -task.leadDays);
                  const totalReq = getTaskTotalRequiredMin(task);
                  const pct =
                    totalReq > 0
                      ? Math.min(100, Math.round((task.completedEffectiveMin / totalReq) * 100))
                      : 100;

                  return (
                    <div
                      key={task.id}
                      className="grid grid-cols-[170px_repeat(21,minmax(28px,1fr))] items-center py-2.5 hover:bg-slate-50/70 transition-colors"
                    >
                      {/* Row label */}
                      <button
                        onClick={() => onEditTask(task)}
                        className="text-left pr-3 pl-2 min-w-0 cursor-pointer group"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: subj?.color ?? (isExam ? '#E11D48' : '#2563EB') }}
                          />
                          <span className="text-xs font-bold text-slate-900 group-hover:text-blue-600 truncate">
                            {task.title}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 pl-3.5 tabular-nums">
                          已完成 {pct}% · {task.dueDate.slice(5)} {formatMinutes(task.dueTimeMin)}
                        </div>
                      </button>

                      {/* 21 Day Cells */}
                      {ganttDates.map((d) => {
                        const isDue = d === task.dueDate;
                        const inWindow = d >= winStart && d <= task.dueDate;
                        const sched = scheduledMap.get(`${task.id}|${d}`);
                        const isWinStart = d === winStart;

                        return (
                          <div key={d} className="h-8 px-0.5 flex items-center justify-center relative">
                            {inWindow && (
                              <div
                                className={`h-6 w-full flex items-center justify-center text-[10px] font-bold tabular-nums transition-all ${
                                  isWinStart ? 'rounded-l-md' : ''
                                } ${isDue ? 'rounded-r-md' : ''} ${
                                  isDue
                                    ? isExam
                                      ? 'bg-rose-600 text-white rounded-md shadow-2xs'
                                      : 'bg-blue-600 text-white rounded-md shadow-2xs'
                                    : sched
                                      ? sched.isCampus
                                        ? 'bg-amber-400 text-amber-950 rounded-md cursor-pointer'
                                        : isExam
                                          ? 'bg-rose-400 text-white rounded-md cursor-pointer'
                                          : 'bg-blue-400 text-white rounded-md cursor-pointer'
                                      : isExam
                                        ? 'bg-rose-100/80 text-rose-400'
                                        : 'bg-blue-100/80 text-blue-400'
                                }`}
                                onClick={() => sched && onStartFocus(sched.block)}
                                title={
                                  isDue
                                    ? `${isExam ? '考试' : '交作业'}：${task.dueDate} ${formatMinutes(task.dueTimeMin)}`
                                    : sched
                                      ? `${d} 安排 ${formatDurationZh(sched.effMin)}（点此开始专注）`
                                      : `${task.title} 建议准备区间`
                                }
                              >
                                {isDue
                                  ? isExam
                                    ? '考'
                                    : '交'
                                  : sched
                                    ? `${Math.round((sched.effMin / 60) * 10) / 10}h`
                                    : ''}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* SECTION 2: Plain-Language Todo & Remaining Prep Time Table */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-900">待办事项与剩余准备时间</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              所有时间都已扣掉上课、上班与外出，直接点按钮更新进度
            </p>
          </div>
          {completedTasks.length > 0 && (
            <button
              onClick={() => setShowDone((v) => !v)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              {showDone ? '隐藏已完成' : `查看已完成 (${completedTasks.length})`}
            </button>
          )}
        </div>

        {activeTasks.length > 0 && (
          <div className="space-y-3">
            {activeTasks.map((task) => {
              const subj = subjectMap.get(task.subjectId);
              const isExam = task.type === 'exam';
              const totalReq = getTaskTotalRequiredMin(task);
              const remWork = Math.max(0, totalReq - task.completedEffectiveMin);
              const pct =
                totalReq > 0
                  ? Math.min(100, Math.round((task.completedEffectiveMin / totalReq) * 100))
                  : 100;
              const daysLeft = diffDays(today, task.dueDate);
              const sum = solution.taskSummaries[task.id];
              const availTotal =
                (sum?.windowAvailableFreeMin ?? 0) + (sum?.windowAvailableCampusMin ?? 0);
              const extraMin = sum?.slackMin ?? availTotal - remWork;

              const progressOptions = [
                { label: '1/3', val: 1 / 3 },
                { label: '一半', val: 0.5 },
                { label: '剩一些', val: 0.8 },
                { label: '做完', val: 1 },
              ];

              const statusBadge =
                sum?.riskLevel === 'danger'
                  ? {
                      bg: 'bg-red-50 text-red-700 border-red-200',
                      text: `🔴 时间不够（还少 ${formatDurationZh(Math.max(15, -extraMin))}），建议今天先做一点`,
                    }
                  : sum?.riskLevel === 'warn'
                    ? {
                        bg: 'bg-amber-50 text-amber-800 border-amber-200',
                        text: `🟠 时间偏紧（做完只多出 ${formatDurationZh(Math.max(0, extraMin))}），最晚明天开始`,
                      }
                    : {
                        bg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                        text: sum?.campusAbsorbed
                          ? `🟢 已排进校内工读顺手做完，不占课余时间`
                          : `🟢 时间够用（做完还多出 ${formatDurationZh(Math.max(0, extraMin))}）`,
                      };

              return (
                <div
                  key={task.id}
                  className="rounded-2xl border border-slate-200/80 p-4 hover:border-slate-300 transition-colors space-y-3"
                >
                  {/* Top Row: Title + Exact Due Date & Time + Actions */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                          isExam ? 'bg-rose-600 text-white' : 'bg-blue-600 text-white'
                        }`}
                      >
                        {isExam ? '考试' : '作业'}
                      </span>
                      <span className="text-base font-bold text-slate-900 truncate">
                        {task.title}
                      </span>
                      {subj && (
                        <span className="text-xs text-slate-500 font-medium">· {subj.name}</span>
                      )}
                      {isExam && task.examMultiplier > 1 && (
                        <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                          两科同考 ×{task.examMultiplier}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-bold tabular-nums px-2.5 py-1 rounded-lg ${
                          daysLeft <= 2
                            ? 'bg-red-50 text-red-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {task.dueDate.slice(5)} ({WEEKDAY_SHORT_ZH[getDayOfWeek(task.dueDate)]}){' '}
                        {formatMinutes(task.dueTimeMin)} · 剩 {daysLeft} 天
                      </span>
                      <button
                        onClick={() => openFocusForTask(task)}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-white text-xs font-semibold cursor-pointer ${
                          isExam ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'
                        }`}
                      >
                        <Play className="w-3 h-3 fill-current" />
                        专注
                      </button>
                      <button
                        onClick={() => onEditTask(task)}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                        title="编辑"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Middle Row: Labeled Progress Bar + Plain-Language Time Comparison */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-center">
                    {/* Clear Labeled Completion Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="font-semibold text-slate-700">
                          完成进度：<strong className="text-slate-900">{pct}%</strong>
                        </span>
                        <span className="text-slate-500">
                          还要做 <strong className="text-blue-700">{formatDurationZh(remWork)}</strong>（总需{' '}
                          {formatDurationZh(totalReq)}）
                        </span>
                      </div>
                      <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.max(4, pct)}%`,
                            backgroundColor: isExam ? '#E11D48' : '#2563EB',
                          }}
                        />
                      </div>
                    </div>

                    {/* Plain-Language Remaining Usable Time Status */}
                    <div className={`rounded-xl border px-3 py-2 text-xs space-y-0.5 ${statusBadge.bg}`}>
                      <div className="font-semibold">{statusBadge.text}</div>
                      <div className="opacity-85 tabular-nums">
                        截止前扣掉上课上班，共有{' '}
                        <strong>{formatDurationZh(sum?.windowAvailableFreeMin ?? 0)}</strong> 自由时间
                        {(sum?.windowAvailableCampusMin ?? 0) > 0
                          ? ` + ${formatDurationZh(sum?.windowAvailableCampusMin ?? 0)} 工读可用`
                          : ''}
                      </div>
                    </div>
                  </div>

                  {/* Bottom Row: One-Tap Fractional Progress Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                    <span className="text-xs text-slate-500 mr-1">一键更新进度：</span>
                    {progressOptions.map((opt) => {
                      const active = Math.abs(pct / 100 - opt.val) < 0.08;
                      return (
                        <button
                          key={opt.label}
                          onClick={() => onSetTaskProgressFraction(task.id, opt.val, today)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? opt.val >= 1
                                ? 'bg-emerald-600 text-white'
                                : 'bg-blue-600 text-white'
                              : 'bg-slate-50 hover:bg-blue-50 text-slate-700 border border-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Completed Section */}
        {showDone && completedTasks.length > 0 && (
          <div className="border-t border-slate-100 pt-4 space-y-2">
            <div className="text-xs font-semibold text-slate-500">已完成 ({completedTasks.length})</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {completedTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70 text-xs"
                >
                  <span className="flex items-center gap-1.5 text-slate-600 truncate">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="truncate line-through">{t.title}</span>
                    <span className="text-slate-400 tabular-nums shrink-0">{t.dueDate.slice(5)}</span>
                  </span>
                  <button
                    onClick={() => onToggleComplete(t.id)}
                    className="text-blue-600 hover:underline shrink-0 cursor-pointer"
                  >
                    恢复
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

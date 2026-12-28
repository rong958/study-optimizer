import { useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Edit3,
  Plus,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { getTaskTotalRequiredMin } from '../solver/optimizer';
import { AppState, ScheduleSolution, StudyTask } from '../types/schedule';
import { diffDays, formatDurationZh } from '../utils/date';

interface TasksAndExamsViewProps {
  state: AppState;
  solution: ScheduleSolution;
  onAddTask: () => void;
  onEditTask: (task: StudyTask) => void;
  onDeleteTask: (taskId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onQuickLog: (task: StudyTask) => void;
}

export function TasksAndExamsView({
  state,
  solution,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onToggleComplete,
  onQuickLog,
}: TasksAndExamsViewProps) {
  const [filter, setFilter] = useState<'all' | 'exam' | 'homework' | 'done'>('all');
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));

  const filtered = state.tasks
    .filter((t) => {
      if (filter === 'done') return Boolean(t.completed);
      if (t.completed) return false;
      if (filter === 'exam') return t.type === 'exam';
      if (filter === 'homework') return t.type === 'homework';
      return true;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  return (
    <div className="space-y-4">
      {/* Header Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto max-w-full">
          {[
            { id: 'all', label: '进行中' },
            { id: 'exam', label: '考试 (2周)' },
            { id: 'homework', label: '作业 (1周)' },
            { id: 'done', label: '已完成' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id as typeof filter)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-blue-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          onClick={onAddTask}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          新建作业或考试
        </button>
      </div>

      {/* Task Cards */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-sm text-slate-500">
          当前分类下没有任务。
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filtered.map((task) => {
            const subj = subjectMap.get(task.subjectId);
            const coupledNames = task.coupledSubjectIds
              .map((id) => subjectMap.get(id)?.name)
              .filter(Boolean);
            const totalReq = getTaskTotalRequiredMin(task);
            const pct =
              totalReq > 0
                ? Math.min(100, Math.round((task.completedEffectiveMin / totalReq) * 100))
                : 100;
            const daysLeft = diffDays(solution.todayDate, task.dueDate);
            const sum = solution.taskSummaries[task.id];

            return (
              <div
                key={task.id}
                className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col justify-between gap-3.5"
              >
                <div className="space-y-2">
                  {/* Badges row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          task.type === 'exam'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200/70'
                            : 'bg-blue-50 text-blue-700 border border-blue-200/70'
                        }`}
                      >
                        {task.type === 'exam' ? '考试' : '作业'}
                      </span>

                      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: subj?.color ?? '#2563EB' }}
                        />
                        {subj?.name ?? '未分类'}
                        {coupledNames.length > 0 && ` + ${coupledNames.join(' + ')}`}
                      </span>

                      {task.type === 'exam' && task.examMultiplier > 1 && (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-600 text-white tabular-nums">
                          同考 ×{task.examMultiplier}
                        </span>
                      )}
                    </div>

                    <span
                      className={`text-xs font-semibold tabular-nums ${
                        daysLeft <= 2
                          ? 'text-red-600'
                          : daysLeft <= 5
                            ? 'text-amber-600'
                            : 'text-slate-500'
                      }`}
                    >
                      {daysLeft < 0
                        ? `已过截止 (${task.dueDate})`
                        : daysLeft === 0
                          ? '今天截止'
                          : `还有 ${daysLeft} 天 (${task.dueDate.slice(5)})`}
                    </span>
                  </div>

                  {/* Title */}
                  <h3 className="font-semibold text-slate-900 text-base leading-snug">
                    {task.title}
                  </h3>

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                      <span>
                        已投入 {formatDurationZh(task.completedEffectiveMin)} / 总需{' '}
                        <strong>{formatDurationZh(totalReq)}</strong>
                        {task.type === 'exam' && task.examMultiplier > 1
                          ? ` (基础 ${formatDurationZh(task.baseEffectiveMin)} × ${task.examMultiplier})`
                          : ''}
                      </span>
                      <span className="font-semibold text-slate-800">{pct}%</span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: subj?.color ?? '#2563EB',
                        }}
                      />
                    </div>
                    {task.totalUnits > 0 && (
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        具体进度：{task.completedUnits} / {task.totalUnits} {task.unitLabel}
                      </div>
                    )}
                    {sum && !task.completed && (
                      <div className="text-[11px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1 tabular-nums mt-1">
                        <span>
                          还差 <strong className="text-blue-700">{formatDurationZh(sum.remainingEffectiveMin)}</strong> 要做
                        </span>
                        <span>
                          截止前可用 <strong>{formatDurationZh(sum.windowAvailableFreeMin)}</strong> 自由
                          {sum.windowAvailableCampusMin > 0
                            ? ` + ${formatDurationZh(sum.windowAvailableCampusMin)} 工读`
                            : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* OR Allocation Status Pills */}
                  {sum && !task.completed && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {sum.deficitMin >= 15 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
                          <AlertCircle className="w-3 h-3" />
                          缺口 {formatDurationZh(sum.deficitMin)}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-50 text-emerald-700">
                          <CheckCircle2 className="w-3 h-3" />
                          已排足 · 跨 {sum.scheduledDistinctDays} 天
                          {task.type === 'exam' ? ` (要求≥${task.minPrepDays}天)` : ''}
                        </span>
                      )}

                      {sum.campusAbsorbed && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                          <Briefcase className="w-3 h-3" />
                          校内工读顺手吸收
                        </span>
                      )}

                      {sum.sameDayCollisionWith.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-purple-50 text-purple-700">
                          <Shuffle className="w-3 h-3" />
                          已自动错峰防撞车
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Actions Footer */}
                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                  <div className="flex items-center gap-1.5">
                    {!task.completed && (
                      <button
                        onClick={() => onQuickLog(task)}
                        className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold cursor-pointer"
                      >
                        手动打卡进度
                      </button>
                    )}
                    <button
                      onClick={() => onToggleComplete(task.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium cursor-pointer"
                    >
                      {task.completed ? '恢复进行中' : '标为完成'}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => onEditTask(task)}
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                      title="编辑"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => onDeleteTask(task.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      title="删除"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

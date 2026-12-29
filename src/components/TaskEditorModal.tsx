import { useEffect, useState } from 'react';
import { Calculator, X } from 'lucide-react';
import { StudyTask, Subject, TaskDifficulty, TaskType } from '../types/schedule';
import { addDays, formatDurationZh, formatMinutes } from '../utils/date';

interface TaskEditorModalProps {
  subjects: Subject[];
  todayDate: string;
  initialTask?: StudyTask;
  onClose: () => void;
  onSave: (task: StudyTask) => void;
  onDelete?: (taskId: string) => void;
}

export function TaskEditorModal({
  subjects,
  todayDate,
  initialTask,
  onClose,
  onSave,
  onDelete,
}: TaskEditorModalProps) {
  const defaultSubj = subjects[0];
  const [type, setType] = useState<TaskType>(initialTask?.type ?? 'homework');
  const [title, setTitle] = useState(initialTask?.title ?? '');
  const [subjectId, setSubjectId] = useState(initialTask?.subjectId ?? defaultSubj?.id ?? '');
  const [coupledSubjectIds, setCoupledSubjectIds] = useState<string[]>(
    initialTask?.coupledSubjectIds ?? []
  );
  const [examMultiplier, setExamMultiplier] = useState<number>(
    initialTask?.examMultiplier ?? 1
  );
  const [baseHours, setBaseHours] = useState<number>(
    initialTask ? Math.round((initialTask.baseEffectiveMin / 60) * 10) / 10 : 1.5
  );
  const [dueDate, setDueDate] = useState(
    initialTask?.dueDate ?? addDays(todayDate, type === 'exam' ? 14 : 7)
  );
  const [dueTime, setDueTime] = useState(
    initialTask ? formatMinutes(initialTask.dueTimeMin, false) : type === 'exam' ? '09:00' : '23:59'
  );
  const [leadDays, setLeadDays] = useState<number>(
    initialTask?.leadDays ?? (type === 'exam' ? 14 : 7)
  );
  const [minPrepDays, setMinPrepDays] = useState<number>(
    initialTask?.minPrepDays ?? (type === 'exam' ? 3 : 1)
  );
  const [difficulty, setDifficulty] = useState<TaskDifficulty>(
    initialTask?.difficulty ?? 'medium'
  );
  const [allowCampusWork, setAllowCampusWork] = useState<boolean>(
    initialTask?.allowCampusWork ?? true
  );
  const [unitLabel, setUnitLabel] = useState(
    initialTask?.unitLabel ?? defaultSubj?.defaultUnit ?? '页'
  );
  const [totalUnits, setTotalUnits] = useState<number>(initialTask?.totalUnits ?? 0);
  const [notes, setNotes] = useState(initialTask?.notes ?? '');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currentSubject = subjects.find((s) => s.id === subjectId);

  const handleTypeSwitch = (nextType: TaskType) => {
    setType(nextType);
    if (!initialTask) {
      setLeadDays(nextType === 'exam' ? 14 : 7);
      setMinPrepDays(nextType === 'exam' ? 3 : 1);
      setDueDate(addDays(todayDate, nextType === 'exam' ? 14 : 7));
      setDueTime(nextType === 'exam' ? '09:00' : '23:59');
      setBaseHours(nextType === 'exam' ? 4 : 1.5);
      if (nextType === 'homework') {
        setCoupledSubjectIds([]);
        setExamMultiplier(1);
      }
    }
  };

  const toggleCoupledSubject = (id: string) => {
    setCoupledSubjectIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length > 0 && examMultiplier === 1) {
        setExamMultiplier(1.5);
      } else if (next.length === 0) {
        setExamMultiplier(1);
      }
      return next;
    });
  };

  const autoConvertUnitsToHours = () => {
    if (!currentSubject || totalUnits <= 0) return;
    const estHours = Math.max(
      0.5,
      Math.round((totalUnits / Math.max(1, currentSubject.defaultUnitsPerHour)) * 4) / 4
    );
    setBaseHours(estHours);
  };

  const totalEffectiveMin = Math.round(
    Math.max(15, baseHours * 60) * (type === 'exam' ? Math.max(1, examMultiplier) : 1)
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !subjectId) return;
    onSave({
      id: initialTask?.id ?? `task-${Date.now()}`,
      title: title.trim(),
      type,
      subjectId,
      coupledSubjectIds: type === 'exam' ? coupledSubjectIds : [],
      examMultiplier: type === 'exam' ? examMultiplier : 1,
      baseEffectiveMin: Math.max(15, Math.round(baseHours * 60)),
      completedEffectiveMin: initialTask?.completedEffectiveMin ?? 0,
      dueDate,
      dueTimeMin: (() => {
        const [h, m] = dueTime.split(':').map(Number);
        return (h || 0) * 60 + (m || 0);
      })(),
      leadDays: Math.max(1, leadDays),
      minPrepDays: type === 'exam' ? Math.max(2, minPrepDays) : 1,
      difficulty,
      allowCampusWork,
      unitLabel: unitLabel.trim() || '页',
      totalUnits: Math.max(0, Math.round(totalUnits)),
      completedUnits: initialTask?.completedUnits ?? 0,
      notes: notes.trim() || undefined,
      completed: initialTask?.completed ?? false,
    });
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-base">
            {initialTask ? '编辑作业 / 考试' : '添加作业或考试'}
          </h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Type Switch */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => handleTypeSwitch('homework')}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                type === 'homework'
                  ? 'bg-white text-blue-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              作业（默认提前 1 周）
            </button>
            <button
              type="button"
              onClick={() => handleTypeSwitch('exam')}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                type === 'exam'
                  ? 'bg-white text-rose-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              考试（提前 2 周 · 跨多天）
            </button>
          </div>

          {/* Title & Subject */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-slate-600 block mb-1">任务名称</span>
              <input
                type="text"
                required
                placeholder={type === 'exam' ? '例如：微积分期中考试' : '例如：运筹学第 4 章习题'}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">主科目</span>
              <select
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  const found = subjects.find((s) => s.id === e.target.value);
                  if (found && !initialTask) setUnitLabel(found.defaultUnit);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                {type === 'exam' ? '考试日期' : '交作业日期'}
              </span>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm tabular-nums"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                {type === 'exam' ? '考试时间' : '截止时间'}
              </span>
              <input
                type="time"
                required
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm tabular-nums"
              />
            </label>
          </div>

          {/* Combined Multi-Subject Exam Multiplier */}
          {type === 'exam' && subjects.length > 1 && (
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/60 p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-rose-900">
                是否包含其他科目同场考试？（自动按 1.5x–2.0x 放大预备时间）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {subjects
                  .filter((s) => s.id !== subjectId)
                  .map((s) => {
                    const checked = coupledSubjectIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleCoupledSubject(s.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          checked
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300'
                        }`}
                      >
                        {checked ? '✓ ' : '+ '}
                        {s.name}
                      </button>
                    );
                  })}
              </div>

              {coupledSubjectIds.length > 0 && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-rose-800 font-medium">同考工作量倍率：</span>
                  <div className="flex gap-1.5">
                    {[1.5, 1.75, 2.0].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setExamMultiplier(m)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums cursor-pointer ${
                          examMultiplier === m
                            ? 'bg-rose-600 text-white'
                            : 'bg-white text-rose-800 border border-rose-200'
                        }`}
                      >
                        ×{m}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Dual-Unit Workload Estimation */}
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                工作量估算（时长 + 具体页数/题量双提示）
              </span>
              <span className="text-xs font-bold text-blue-700 tabular-nums">
                总需有效学时：{formatDurationZh(totalEffectiveMin)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <label className="block">
                <span className="text-[11px] text-slate-600 block mb-1">基础需时长 (小时)</span>
                <input
                  type="number"
                  min={0.5}
                  max={40}
                  step={0.25}
                  value={baseHours}
                  onChange={(e) => setBaseHours(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm tabular-nums"
                />
              </label>

              <label className="block">
                <span className="text-[11px] text-slate-600 block mb-1">总页数/份数 (选填)</span>
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={totalUnits}
                  onChange={(e) => setTotalUnits(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm tabular-nums"
                />
              </label>

              <label className="block">
                <span className="text-[11px] text-slate-600 block mb-1">进度单位</span>
                <input
                  type="text"
                  value={unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                  placeholder="页 / 份讲义 / 题"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm"
                />
              </label>
            </div>

            {totalUnits > 0 && currentSubject && (
              <button
                type="button"
                onClick={autoConvertUnitsToHours}
                className="inline-flex items-center gap-1.5 text-xs text-blue-700 hover:underline font-medium cursor-pointer"
              >
                <Calculator className="w-3.5 h-3.5" />
                按「{currentSubject.name}」参考速率 ({currentSubject.defaultUnitsPerHour}{' '}
                {currentSubject.defaultUnit}/小时) 自动换算基础时长
              </button>
            )}
          </div>

          {/* Constraints: Lead Days, Min Prep Days, Difficulty, Campus Work */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">提前预备天数</span>
              <input
                type="number"
                min={1}
                max={30}
                value={leadDays}
                onChange={(e) => setLeadDays(Number(e.target.value))}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-sm tabular-nums"
              />
            </label>

            {type === 'exam' && (
              <label className="block">
                <span className="text-xs font-medium text-slate-600 block mb-1">至少分散复习天数</span>
                <input
                  type="number"
                  min={2}
                  max={7}
                  value={minPrepDays}
                  onChange={(e) => setMinPrepDays(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-sm tabular-nums"
                />
              </label>
            )}

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">难度等级</span>
              <select
                value={difficulty}
                onChange={(e) => {
                  const d = e.target.value as TaskDifficulty;
                  setDifficulty(d);
                  if (type === 'homework' && d === 'hard') setAllowCampusWork(false);
                }}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-sm bg-white"
              >
                <option value="easy">轻松 (工读可做)</option>
                <option value="medium">中等 (工读可做)</option>
                <option value="hard">高难 (专心时段)</option>
              </select>
            </label>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200/80 bg-amber-50/50 cursor-pointer">
            <input
              type="checkbox"
              checked={allowCampusWork}
              onChange={(e) => setAllowCampusWork(e.target.checked)}
              className="mt-0.5 accent-amber-600"
            />
            <div className="text-xs">
              <div className="font-semibold text-amber-950">
                允许排入「校内工读 17:00–23:00」时段
              </div>
              <div className="text-amber-800/80 mt-0.5">
                勾选后，非高难中小作业可直接由工读顺手清空；考试阅读复习可利用工读穿插推进。
              </div>
            </div>
          </label>

          <input
            type="text"
            placeholder="备注（可选，例如考试范围第 1–5 章）"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
          />
          </div>

          <div className="px-5 py-3.5 border-t border-slate-100 bg-white flex items-center justify-between gap-2 shrink-0">
            <div>
              {initialTask && onDelete && (
                <button
                  type="button"
                  onClick={() => {
                    onDelete(initialTask.id);
                    onClose();
                  }}
                  className="px-3 py-2 rounded-xl text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                >
                  删除此任务
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-xs cursor-pointer"
              >
                保存并更新月历
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

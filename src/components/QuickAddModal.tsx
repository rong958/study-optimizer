import { useEffect, useState } from 'react';
import { Calculator, X } from 'lucide-react';
import {
  ClassSlot,
  DayOfWeek,
  PersonalEvent,
  StudyTask,
  Subject,
  SubwayShift,
  TaskDifficulty,
  TaskType,
} from '../types/schedule';
import { addDays, formatDurationZh, getDayOfWeek, WEEKDAY_NAMES_ZH } from '../utils/date';

interface QuickAddModalProps {
  subjects: Subject[];
  defaultDate: string;
  defaultHomeworkLeadDays: number;
  defaultExamLeadDays: number;
  defaultExamMinPrepDays: number;
  onSaveTask: (task: StudyTask) => void;
  onSaveSubway: (shift: SubwayShift) => void;
  onSaveEvent: (evt: PersonalEvent) => void;
  onSaveClass: (cls: ClassSlot) => void;
  onClose: () => void;
}

function timeToMin(v: string): number {
  const [h, m] = v.split(':').map(Number);
  return h * 60 + m;
}

export function QuickAddModal({
  subjects,
  defaultDate,
  defaultHomeworkLeadDays,
  defaultExamLeadDays,
  defaultExamMinPrepDays,
  onSaveTask,
  onSaveSubway,
  onSaveEvent,
  onSaveClass,
  onClose,
}: QuickAddModalProps) {
  const [tab, setTab] = useState<'task' | 'shift' | 'class'>('task');

  // Task state
  const [taskType, setTaskType] = useState<TaskType>('homework');
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [coupledIds, setCoupledIds] = useState<string[]>([]);
  const [examMultiplier, setExamMultiplier] = useState(1);
  const [dueDate, setDueDate] = useState(addDays(defaultDate, defaultHomeworkLeadDays));
  const [dueTime, setDueTime] = useState('23:59');
  const [baseHours, setBaseHours] = useState(1.5);
  const [leadDays, setLeadDays] = useState(defaultHomeworkLeadDays);
  const [minPrepDays, setMinPrepDays] = useState(1);
  const [difficulty, setDifficulty] = useState<TaskDifficulty>('medium');
  const [allowCampusWork, setAllowCampusWork] = useState(true);
  const [totalUnits, setTotalUnits] = useState(0);
  const [unitLabel, setUnitLabel] = useState(subjects[0]?.defaultUnit ?? '页');

  // Shift / Event state
  const [itemKind, setItemKind] = useState<'subway' | 'event'>('subway');
  const [itemDate, setItemDate] = useState(defaultDate);
  const [itemTitle, setItemTitle] = useState('');
  const [itemStart, setItemStart] = useState('13:00');
  const [itemEnd, setItemEnd] = useState('17:30');

  // Class state
  const [clsSubjectId, setClsSubjectId] = useState(subjects[0]?.id ?? '');
  const [clsDay, setClsDay] = useState<DayOfWeek>(getDayOfWeek(defaultDate));
  const [clsStart, setClsStart] = useState('09:00');
  const [clsEnd, setClsEnd] = useState('11:00');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const currentSubject = subjects.find((s) => s.id === subjectId);

  const handleTaskTypeSwitch = (next: TaskType) => {
    setTaskType(next);
    setLeadDays(next === 'exam' ? defaultExamLeadDays : defaultHomeworkLeadDays);
    setMinPrepDays(next === 'exam' ? defaultExamMinPrepDays : 1);
    setDueDate(addDays(defaultDate, next === 'exam' ? defaultExamLeadDays : defaultHomeworkLeadDays));
    setDueTime(next === 'exam' ? '09:00' : '23:59');
    setBaseHours(next === 'exam' ? 4 : 1.5);
    if (next === 'homework') {
      setCoupledIds([]);
      setExamMultiplier(1);
    }
  };

  const toggleCoupled = (id: string) => {
    setCoupledIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length > 0 && examMultiplier === 1) setExamMultiplier(1.5);
      if (next.length === 0) setExamMultiplier(1);
      return next;
    });
  };

  const totalMin = Math.round(
    Math.max(15, baseHours * 60) * (taskType === 'exam' ? Math.max(1, examMultiplier) : 1)
  );

  const submitTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !subjectId) return;
    onSaveTask({
      id: `task-${Date.now()}`,
      title: title.trim(),
      type: taskType,
      subjectId,
      coupledSubjectIds: taskType === 'exam' ? coupledIds : [],
      examMultiplier: taskType === 'exam' ? examMultiplier : 1,
      baseEffectiveMin: Math.max(15, Math.round(baseHours * 60)),
      completedEffectiveMin: 0,
      dueDate,
      dueTimeMin: timeToMin(dueTime),
      leadDays: Math.max(1, leadDays),
      minPrepDays: taskType === 'exam' ? Math.max(2, minPrepDays) : 1,
      difficulty,
      allowCampusWork,
      unitLabel: unitLabel.trim() || '页',
      totalUnits: Math.max(0, Math.round(totalUnits)),
      completedUnits: 0,
      completed: false,
      source: 'manual',
    });
    onClose();
  };

  const submitShiftOrEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const s = timeToMin(itemStart);
    const en = timeToMin(itemEnd);
    if (en <= s) return;
    if (itemKind === 'subway') {
      onSaveSubway({
        id: `sub-${Date.now()}`,
        date: itemDate,
        startMin: s,
        endMin: en,
        note: 'Subway 班次',
      });
    } else {
      onSaveEvent({
        id: `evt-${Date.now()}`,
        title: itemTitle.trim() || '外出活动',
        date: itemDate,
        startMin: s,
        endMin: en,
        category: 'social',
        source: 'manual',
      });
    }
    onClose();
  };

  const submitClass = (e: React.FormEvent) => {
    e.preventDefault();
    const s = timeToMin(clsStart);
    const en = timeToMin(clsEnd);
    if (!clsSubjectId || en <= s) return;
    onSaveClass({
      id: `cls-${Date.now()}`,
      subjectId: clsSubjectId,
      dayOfWeek: clsDay,
      startMin: s,
      endMin: en,
    });
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-base">新增日程</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3 Clean Tabs */}
        <div className="px-5 pt-3 pb-2 bg-slate-50/70 border-b border-slate-100 grid grid-cols-3 gap-1.5">
          {[
            { id: 'task', label: '作业 / 考试' },
            { id: 'shift', label: 'Subway / 外出' },
            { id: 'class', label: '课表' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                tab === t.id
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'task' && (
          <form onSubmit={submitTask} className="flex flex-col flex-1 min-h-0">
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => handleTaskTypeSwitch('homework')}
                  className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    taskType === 'homework' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  📌 作业（提前 {defaultHomeworkLeadDays} 天）
                </button>
                <button
                  type="button"
                  onClick={() => handleTaskTypeSwitch('exam')}
                  className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    taskType === 'exam' ? 'bg-white text-rose-700 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  🎯 考试（提前 {defaultExamLeadDays} 天）
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block sm:col-span-2">
                  <span className="text-xs font-medium text-slate-600 block mb-1">名称</span>
                  <input
                    type="text"
                    required
                    placeholder={taskType === 'exam' ? '例如：运筹学期中考' : '例如：作业 #4'}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-slate-600 block mb-1">科目</span>
                  <select
                    value={subjectId}
                    onChange={(e) => {
                      setSubjectId(e.target.value);
                      const s = subjects.find((x) => x.id === e.target.value);
                      if (s) setUnitLabel(s.defaultUnit);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm"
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
                    {taskType === 'exam' ? '考试日期' : '交作业日期'}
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
                    {taskType === 'exam' ? '考试时间' : '截止时间'}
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

              {taskType === 'exam' && subjects.length > 1 && (
                <div className="rounded-xl bg-rose-50/60 border border-rose-200/80 p-3 space-y-2">
                  <div className="text-xs font-semibold text-rose-900">
                    同场多科考试（可选，自动 1.5x–2.0x）
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {subjects
                      .filter((s) => s.id !== subjectId)
                      .map((s) => {
                        const on = coupledIds.includes(s.id);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => toggleCoupled(s.id)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                              on
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white text-slate-700 border-slate-200'
                            }`}
                          >
                            {on ? '✓ ' : '+ '}
                            {s.name}
                          </button>
                        );
                      })}
                  </div>
                  {coupledIds.length > 0 && (
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-rose-800">倍率：</span>
                      <div className="flex gap-1.5">
                        {[1.5, 1.75, 2.0].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setExamMultiplier(m)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${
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

              <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5 space-y-2.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-700">快速估时（按科目难度自动算）</span>
                  <span className="text-blue-700 tabular-nums">
                    预估 {formatDurationZh(totalMin)}
                  </span>
                </div>

                {/* S / M / L Difficulty-Scaled Quick Workload Buttons */}
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { code: 'S', label: 'S 轻量', base: 1, diff: 'easy' as TaskDifficulty },
                    { code: 'M', label: 'M 常规', base: 2.5, diff: 'medium' as TaskDifficulty },
                    { code: 'L', label: 'L 硬核', base: 5, diff: 'hard' as TaskDifficulty },
                  ].map((tier) => {
                    const subjMult = currentSubject?.difficultyMultiplier ?? 1.0;
                    const estHrs = Math.round(tier.base * subjMult * 1.2 * 4) / 4;
                    return (
                      <button
                        key={tier.code}
                        type="button"
                        onClick={() => {
                          setBaseHours(estHrs);
                          setDifficulty(tier.diff);
                          if (taskType === 'homework' && tier.diff === 'hard') {
                            setAllowCampusWork(false);
                          }
                        }}
                        className="py-1.5 px-2 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-xs font-semibold text-slate-700 cursor-pointer tabular-nums"
                      >
                        {tier.label} · {estHrs}h
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <label className="block">
                    <span className="text-[11px] text-slate-500">小时</span>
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
                    <span className="text-[11px] text-slate-500">总页数/题数</span>
                    <input
                      type="number"
                      min={0}
                      value={totalUnits}
                      onChange={(e) => setTotalUnits(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm tabular-nums"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-slate-500">单位</span>
                    <input
                      type="text"
                      value={unitLabel}
                      onChange={(e) => setUnitLabel(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm"
                    />
                  </label>
                </div>
                {totalUnits > 0 && currentSubject && (
                  <button
                    type="button"
                    onClick={() =>
                      setBaseHours(
                        Math.max(
                          0.5,
                          Math.round((totalUnits / Math.max(1, currentSubject.defaultUnitsPerHour)) * 4) / 4
                        )
                      )
                    }
                    className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline cursor-pointer"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    按速率自动换算小时
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="text-[11px] text-slate-500">提前天数</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={leadDays}
                    onChange={(e) => setLeadDays(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-sm tabular-nums"
                  />
                </label>
                {taskType === 'exam' && (
                  <label className="block">
                    <span className="text-[11px] text-slate-500">最少备考天数</span>
                    <input
                      type="number"
                      min={2}
                      max={7}
                      value={minPrepDays}
                      onChange={(e) => setMinPrepDays(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-sm tabular-nums"
                    />
                  </label>
                )}
                <label className="block">
                  <span className="text-[11px] text-slate-500">难度</span>
                  <select
                    value={difficulty}
                    onChange={(e) => {
                      const d = e.target.value as TaskDifficulty;
                      setDifficulty(d);
                      if (taskType === 'homework' && d === 'hard') setAllowCampusWork(false);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-sm"
                  >
                    <option value="easy">轻松</option>
                    <option value="medium">中等</option>
                    <option value="hard">高难</option>
                  </select>
                </label>
              </div>

              <label className="flex items-center gap-2 text-xs text-amber-900 bg-amber-50/70 border border-amber-200 rounded-xl p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowCampusWork}
                  onChange={(e) => setAllowCampusWork(e.target.checked)}
                  className="accent-amber-600"
                />
                允许排入校内工读穿插完成
              </label>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
              >
                保存并画上月历
              </button>
            </div>
          </form>
        )}

        {tab === 'shift' && (
          <form onSubmit={submitShiftOrEvent} className="p-5 space-y-4">
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setItemKind('subway')}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  itemKind === 'subway' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                🥪 Subway 班次
              </button>
              <button
                type="button"
                onClick={() => setItemKind('event')}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  itemKind === 'event' ? 'bg-white text-violet-700 shadow-2xs' : 'text-slate-600'
                }`}
              >
                🍽️ 约饭 / 外出行程
              </button>
            </div>

            {itemKind === 'event' && (
              <label className="block">
                <span className="text-xs font-medium text-slate-600 block mb-1">活动名称</span>
                <input
                  type="text"
                  required
                  placeholder="例如：和朋友吃晚饭"
                  value={itemTitle}
                  onChange={(e) => setItemTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
                />
              </label>
            )}

            <div className="grid grid-cols-3 gap-2.5">
              <label className="block">
                <span className="text-xs text-slate-600 block mb-1">日期</span>
                <input
                  type="date"
                  value={itemDate}
                  onChange={(e) => setItemDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-sm tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-600 block mb-1">开始</span>
                <input
                  type="time"
                  value={itemStart}
                  onChange={(e) => setItemStart(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-sm tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-600 block mb-1">结束</span>
                <input
                  type="time"
                  value={itemEnd}
                  onChange={(e) => setItemEnd(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-sm tabular-nums"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
              >
                添加到这一天
              </button>
            </div>
          </form>
        )}

        {tab === 'class' && (
          <form onSubmit={submitClass} className="p-5 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-slate-600 block mb-1">科目</span>
                <select
                  value={clsSubjectId}
                  onChange={(e) => setClsSubjectId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-slate-600 block mb-1">星期</span>
                <select
                  value={clsDay}
                  onChange={(e) => setClsDay(Number(e.target.value) as DayOfWeek)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm"
                >
                  {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((d) => (
                    <option key={d} value={d}>
                      {WEEKDAY_NAMES_ZH[d]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-slate-600 block mb-1">上课时间</span>
                <input
                  type="time"
                  value={clsStart}
                  onChange={(e) => setClsStart(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-xs text-slate-600 block mb-1">下课时间</span>
                <input
                  type="time"
                  value={clsEnd}
                  onChange={(e) => setClsEnd(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm tabular-nums"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-medium cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer"
              >
                保存课程
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

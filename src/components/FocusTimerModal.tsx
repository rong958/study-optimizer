import { useEffect, useState } from 'react';
import { Check, Pause, Play, RotateCcw, X } from 'lucide-react';
import { ScheduledBlock, StudyTask, Subject } from '../types/schedule';
import { formatDurationZh, formatTimeRange } from '../utils/date';

interface FocusTimerModalProps {
  block: ScheduledBlock;
  task: StudyTask;
  subject?: Subject;
  onClose: () => void;
  onLogComplete: (payload: {
    taskId: string;
    effectiveMin: number;
    unitsDone: number;
    venue: 'free' | 'campus';
    note?: string;
  }) => void;
}

export function FocusTimerModal({
  block,
  task,
  subject,
  onClose,
  onLogComplete,
}: FocusTimerModalProps) {
  const targetSec = Math.max(60, block.effectiveMin * 60);
  const [remainingSec, setRemainingSec] = useState(targetSec);
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Manual check-in form state
  const [logMinutes, setLogMinutes] = useState(block.effectiveMin);
  const [logUnits, setLogUnits] = useState(block.targetUnits ?? 0);
  const [note, setNote] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [running]);

  // Sync elapsed minutes into check-in box when user pauses after >= 1 minute
  const actualElapsedMin = Math.round(elapsedSec / 60);

  const mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const ss = String(remainingSec % 60).padStart(2, '0');
  const progress = Math.min(1, Math.max(0, (targetSec - remainingSec) / targetSec));
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLogComplete({
      taskId: task.id,
      effectiveMin: logMinutes,
      unitsDone: logUnits,
      venue: block.venue === 'free' ? 'free' : 'campus',
      note: note.trim() || undefined,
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
        className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: subject?.color ?? '#2563EB' }}
              />
              <span className="text-xs font-medium text-slate-500 truncate">
                {subject?.name ?? '未分类科目'} · {formatTimeRange(block.startMin, block.endMin)}
              </span>
            </div>
            <h3 className="font-semibold text-slate-900 text-base truncate">{task.title}</h3>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Dual-Unit Target Pill */}
          <div className="bg-blue-50/70 border border-blue-100 rounded-xl px-4 py-3 text-sm">
            <div className="text-blue-900 font-medium">
              本次建议目标：至少专注 <span className="tabular-nums font-semibold">{formatDurationZh(block.effectiveMin)}</span>
              {block.unitRangeLabel && (
                <span>
                  {' '}
                  · 推进 <span className="font-semibold">{block.unitRangeLabel}</span>
                </span>
              )}
            </div>
            <div className="text-xs text-blue-700/80 mt-0.5">
              {block.venue === 'free'
                ? `排程依据：${block.reasonTag}`
                : '校内工读穿插模式：6 小时内累计完成上述有效量即可，不占用课余时间'}
            </div>
          </div>

          {/* Circular Countdown Timer */}
          <div className="flex flex-col items-center py-1">
            <div className="relative w-40 h-40 flex items-center justify-center">
              <svg className="w-40 h-40 -rotate-90" viewBox="0 0 148 148">
                <circle
                  cx="74"
                  cy="74"
                  r={radius}
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="8"
                />
                <circle
                  cx="74"
                  cy="74"
                  r={radius}
                  fill="none"
                  stroke={running ? '#2563EB' : '#64748B'}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-300"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-bold tabular-nums tracking-tight text-slate-900">
                  {mm}:{ss}
                </span>
                <span className="text-xs text-slate-500 mt-0.5">
                  {running ? '专注进行中…' : elapsedSec > 0 ? `已计 ${actualElapsedMin} 分钟` : '准备开始'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 mt-3">
              <button
                type="button"
                onClick={() => setRunning((r) => !r)}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm shadow-xs transition-colors cursor-pointer"
              >
                {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {running ? '暂停计时' : elapsedSec > 0 ? '继续专注' : '开始专注倒计时'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setRemainingSec(targetSec);
                  setElapsedSec(0);
                }}
                title="重置计时器"
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
            {actualElapsedMin >= 1 && (
              <button
                type="button"
                onClick={() => setLogMinutes(actualElapsedMin)}
                className="text-xs text-blue-600 hover:underline mt-2 cursor-pointer"
              >
                将已计时长 ({actualElapsedMin} 分钟) 填入下方打卡框
              </button>
            )}
          </div>

          {/* Check-in Form */}
          <form onSubmit={handleSubmit} className="space-y-3 border-t border-slate-100 pt-4">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              记录本次真实完成度（提交后自动重算剩余天数）
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs text-slate-600 block mb-1">实际有效学习 (分钟)</span>
                <input
                  type="number"
                  min={0}
                  max={600}
                  step={5}
                  value={logMinutes}
                  onChange={(e) => setLogMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </label>

              {task.totalUnits > 0 ? (
                <label className="block">
                  <span className="text-xs text-slate-600 block mb-1">
                    推进进度 ({task.unitLabel})
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={task.totalUnits}
                    value={logUnits}
                    onChange={(e) => setLogUnits(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </label>
              ) : (
                <div className="flex items-end pb-2 text-xs text-slate-400">
                  此任务按纯时长追踪
                </div>
              )}
            </div>

            <input
              type="text"
              placeholder="可选备注（例如：第 4 题卡住了下次优先看）"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-sm inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              保存打卡并更新后续最优排程
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

import { ChevronLeft, ChevronRight, Mail, Plus, SlidersHorizontal } from 'lucide-react';
import { ScheduleSolution } from '../types/schedule';
import { formatDurationZh } from '../utils/date';

export type MainView = 'month' | 'todo' | 'week' | 'rules';

interface TopBarProps {
  activeView: MainView;
  onSelectView: (v: MainView) => void;
  monthLabel: string;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onJumpToday: () => void;
  solution: ScheduleSolution;
  onOpenQuickAdd: () => void;
  onOpenReminders: () => void;
}

export function TopBar({
  activeView,
  onSelectView,
  monthLabel,
  onPrevMonth,
  onNextMonth,
  onJumpToday,
  solution,
  onOpenQuickAdd,
  onOpenReminders,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Left: Brand + Clean Month Nav */}
        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
          <button
            onClick={() => onSelectView('month')}
            className="flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs shadow-2xs">
              OR
            </div>
            <span className="font-bold text-slate-900 text-[16px] tracking-tight hidden sm:inline">
              时序优排
            </span>
          </button>

          {activeView === 'month' && (
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                onClick={onJumpToday}
                className="px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs sm:text-[13px] font-medium text-slate-700 cursor-pointer shrink-0"
              >
                今天
              </button>
              <div className="flex items-center">
                <button
                  onClick={onPrevMonth}
                  aria-label="上个月"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={onNextMonth}
                  aria-label="下个月"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
              <span className="font-bold text-slate-900 text-sm sm:text-lg tabular-nums whitespace-nowrap">
                <span className="hidden sm:inline">{monthLabel}</span>
                <span className="sm:hidden">{monthLabel.replace(' 年 ', '/').replace(' 月', '')}</span>
              </span>
            </div>
          )}

          {activeView === 'todo' && (
            <span className="font-bold text-slate-900 text-base sm:text-lg">待办与预备时间</span>
          )}
          {activeView === 'week' && (
            <span className="font-bold text-slate-900 text-base sm:text-lg">周时间轴</span>
          )}
          {activeView === 'rules' && (
            <span className="font-bold text-slate-900 text-base sm:text-lg">自定义规则与同步</span>
          )}
        </div>

        {/* Center: Clean 3-View Switcher (Desktop) */}
        <div className="hidden md:flex items-center gap-1 bg-slate-100 p-1 rounded-xl shrink-0">
          <button
            onClick={() => onSelectView('month')}
            className={`px-3.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
              activeView === 'month'
                ? 'bg-white text-blue-600 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            月历
          </button>
          <button
            onClick={() => onSelectView('todo')}
            className={`px-3.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
              activeView === 'todo'
                ? 'bg-white text-blue-600 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            待办与预备
          </button>
          <button
            onClick={() => onSelectView('week')}
            className={`px-3.5 py-1.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
              activeView === 'week'
                ? 'bg-white text-blue-600 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            周时间轴
          </button>
        </div>

        {/* Right: Single Primary CTA + Quiet Secondary Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {solution.status === 'infeasible' && (
            <button
              onClick={() => onSelectView('todo')}
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold cursor-pointer"
              title="查看哪些作业时间不够"
            >
              ⚠️ 时间不够（还少 {formatDurationZh(solution.metrics.totalDeficitMin)}）
            </button>
          )}

          <button
            onClick={onOpenQuickAdd}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-[13px] font-semibold shadow-2xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">新增作业 / 排班</span>
            <span className="sm:hidden">新增</span>
          </button>

          <button
            onClick={onOpenReminders}
            title="Email 提醒与日历导出"
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-700 text-[13px] font-medium cursor-pointer"
          >
            <Mail className="w-4 h-4 text-slate-600" />
            <span className="hidden lg:inline">邮件</span>
          </button>

          <button
            onClick={() => onSelectView(activeView === 'rules' ? 'month' : 'rules')}
            title="自定义课表、打工、外出与 E3 同步"
            className={`hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[13px] font-medium transition-colors cursor-pointer ${
              activeView === 'rules'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 hover:bg-slate-100 border-slate-200/80 text-slate-700'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>自定义规则</span>
          </button>
        </div>
      </div>
    </header>
  );
}

import {
  AlertTriangle,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Download,
  Mail,
  Plus,
  Settings,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { ScheduleSolution } from '../types/schedule';
import { formatDurationZh } from '../utils/date';

export type NavTab = 'today' | 'week' | 'schedule' | 'tasks';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  solution: ScheduleSolution;
  onAddTask: () => void;
  onOpenReminders: () => void;
  onExportIcs: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  activeTab,
  onSelectTab,
  solution,
  onAddTask,
  onOpenReminders,
  onExportIcs,
  onOpenSettings,
}: TopBarProps) {
  const navItems: Array<{ id: NavTab; label: string; icon: typeof Sparkles }> = [
    { id: 'today', label: '今日执行', icon: Sparkles },
    { id: 'week', label: '周时间轴', icon: CalendarDays },
    { id: 'schedule', label: '课表与排班', icon: CalendarPlus },
    { id: 'tasks', label: '作业与考试', icon: ClipboardList },
  ];

  const statusConfig = {
    optimal: {
      bg: 'bg-emerald-50 border-emerald-200/80 text-emerald-800',
      icon: CheckCircle2,
      iconColor: 'text-emerald-600',
      label: '最优可行解',
      detail: `校内工读已吸收 ${solution.metrics.campusAbsorbedHomeworkCount} 项作业 · 峰值 ${formatDurationZh(solution.metrics.maxDailyFreeMin)}/天`,
    },
    tight: {
      bg: 'bg-amber-50 border-amber-200/80 text-amber-900',
      icon: AlertTriangle,
      iconColor: 'text-amber-600',
      label: '排程偏紧',
      detail: `存在考前撞车或高负荷日（峰值 ${formatDurationZh(solution.metrics.maxDailyFreeMin)}/天），已自动错峰平衡`,
    },
    infeasible: {
      bg: 'bg-red-50 border-red-200/80 text-red-900',
      icon: XCircle,
      iconColor: 'text-red-600',
      label: `无解预警 · 缺口 ${formatDurationZh(solution.metrics.totalDeficitMin)}`,
      detail: '当前排班与截止日存在硬冲突，请查看下方诊断建议',
    },
  }[solution.status];

  const StatusIcon = statusConfig.icon;

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        {/* Brand */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-xs">
            OR
          </div>
          <div className="leading-tight truncate">
            <span className="font-semibold text-slate-900 text-[15px] tracking-tight">时序优排</span>
            <span className="hidden md:inline text-xs text-slate-500 ml-2">
              运筹学学习与打工规划
            </span>
          </div>
        </div>

        {/* Desktop Nav */}
        <nav className="hidden md:flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={onAddTask}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-sm font-medium transition-colors shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">添加作业/考试</span>
            <span className="sm:hidden">添加</span>
          </button>

          <button
            onClick={onOpenReminders}
            title="作业截止倒计时、剩余可用时间雷达与 Email 提醒"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 text-sm font-medium transition-colors cursor-pointer"
          >
            <Mail className="w-4 h-4 text-blue-600" />
            <span className="hidden lg:inline">邮件提醒</span>
          </button>

          <button
            onClick={onExportIcs}
            title="导出 .ics 到手机或电脑系统日历（带提前 15 分钟闹钟与截止倒计时）"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 text-sm font-medium transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span className="hidden xl:inline">导出日历</span>
          </button>

          <button
            onClick={onOpenSettings}
            title="作息与求解器参数设置"
            aria-label="设置"
            className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Compact OR Solver Status Strip */}
      <div className={`border-t text-xs ${statusConfig.bg}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <StatusIcon className={`w-3.5 h-3.5 shrink-0 ${statusConfig.iconColor}`} />
            <span className="font-semibold shrink-0">{statusConfig.label}</span>
            <span className="truncate opacity-85 hidden sm:inline">{statusConfig.detail}</span>
          </div>
          <span className="tabular-nums opacity-70 shrink-0">
            求解耗时 {solution.metrics.solveTimeMs}ms
          </span>
        </div>
      </div>
    </header>
  );
}

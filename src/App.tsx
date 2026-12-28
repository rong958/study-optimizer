import { useState } from 'react';
import { CalendarDays, CalendarPlus, ClipboardList, Sparkles } from 'lucide-react';
import { FocusTimerModal } from './components/FocusTimerModal';
import { RemindersModal } from './components/RemindersModal';
import { SettingsModal } from './components/SettingsModal';
import { TaskEditorModal } from './components/TaskEditorModal';
import { TasksAndExamsView } from './components/TasksAndExamsView';
import { TimetableAndShiftsView } from './components/TimetableAndShiftsView';
import { TodayPanel } from './components/TodayPanel';
import { NavTab, TopBar } from './components/TopBar';
import { WeekTimelineView } from './components/WeekTimelineView';
import { useStudyStore } from './hooks/useStudyStore';
import { ScheduledBlock, StudyTask } from './types/schedule';
import { downloadIcsFile, generateStudyIcs } from './utils/ics';

export default function App() {
  const store = useStudyStore();
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [activeFocusBlock, setActiveFocusBlock] = useState<ScheduledBlock | null>(null);
  const [editingTask, setEditingTask] = useState<StudyTask | null | 'new'>(null);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const handleExportIcs = () => {
    if (store.solution.blocks.length === 0) {
      store.showToast('当前没有可导出的排程时段');
      return;
    }
    const content = generateStudyIcs(
      store.solution.blocks,
      store.state.tasks,
      store.state.subjects,
      store.solution
    );
    downloadIcsFile(content, `study-plan-${store.solution.todayDate}.ics`);
    store.showToast(
      `已导出 ${store.solution.blocks.length} 个学习闹钟 + 作业截止倒计时 (.ics)，可直接导入日历`
    );
  };

  const handleQuickLogTask = (task: StudyTask) => {
    // Open FocusTimerModal with a synthetic block for immediate manual logging
    const syntheticBlock: ScheduledBlock = {
      id: `quick-${task.id}`,
      taskId: task.id,
      date: store.solution.todayDate,
      startMin: store.clock.currentMin,
      endMin: store.clock.currentMin + 45,
      venue: 'free',
      effectiveMin: 45,
      targetUnits: task.totalUnits > 0 ? Math.max(1, Math.round(task.totalUnits / 5)) : undefined,
      unitLabel: task.unitLabel,
      reasonTag: '手动进度打卡',
    };
    setActiveFocusBlock(syntheticBlock);
  };

  const mobileNavItems: Array<{ id: NavTab; label: string; icon: typeof Sparkles }> = [
    { id: 'today', label: '今日', icon: Sparkles },
    { id: 'week', label: '周视图', icon: CalendarDays },
    { id: 'schedule', label: '排班/课表', icon: CalendarPlus },
    { id: 'tasks', label: '任务/考试', icon: ClipboardList },
  ];

  const activeFocusTask = activeFocusBlock
    ? store.state.tasks.find((t) => t.id === activeFocusBlock.taskId)
    : undefined;
  const activeFocusSubject = activeFocusTask
    ? store.state.subjects.find((s) => s.id === activeFocusTask.subjectId)
    : undefined;

  return (
    <div className="min-h-dvh flex flex-col bg-[#F6F7F9]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        solution={store.solution}
        onAddTask={() => setEditingTask('new')}
        onOpenReminders={() => setRemindersOpen(true)}
        onExportIcs={handleExportIcs}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-24 md:pb-8">
        {activeTab === 'today' && (
          <TodayPanel
            state={store.state}
            solution={store.solution}
            onStartFocus={(blk) => setActiveFocusBlock(blk)}
            onToggleLowEnergy={() => {
              const wasOn = Boolean(store.state.dailyOverrides[store.solution.todayDate]?.lowEnergyMode);
              store.toggleLowEnergyMode(store.solution.todayDate);
              store.showToast(
                wasOn
                  ? '已恢复今日正常排程强度'
                  : '已开启今日状态差减负模式，剩余量已平滑顺延'
              );
            }}
            onSetLowEnergyCap={(cap) => {
              store.setLowEnergyCap(store.solution.todayDate, cap);
              store.showToast(`今日保底已调整为 ${cap} 分钟并重新排程`);
            }}
            onJumpToSchedule={() => setActiveTab('schedule')}
            onAddTask={() => setEditingTask('new')}
          />
        )}

        {activeTab === 'week' && (
          <WeekTimelineView
            state={store.state}
            solution={store.solution}
            onSelectBlock={(blk) => setActiveFocusBlock(blk)}
          />
        )}

        {activeTab === 'schedule' && (
          <TimetableAndShiftsView
            state={store.state}
            todayDate={store.solution.todayDate}
            onAddSubwayShift={(sh) => {
              store.addSubwayShift(sh);
              store.showToast('已添加 Subway 班次，学习时间轴已实时重算');
            }}
            onDeleteSubwayShift={(id) => {
              store.deleteSubwayShift(id);
              store.showToast('已移除 Subway 班次并重算');
            }}
            onAddPersonalEvent={(evt) => {
              store.addPersonalEvent(evt);
              store.showToast(`已添加行程「${evt.title}」，学习排程已自动避开`);
            }}
            onDeletePersonalEvent={(id) => {
              store.deletePersonalEvent(id);
              store.showToast('已删除个人行程并重算');
            }}
            onImportGoogleIcsText={store.importGoogleIcsText}
            onShowToast={store.showToast}
            onUpdateSettings={store.updateSettings}
            onAddClass={(cls) => {
              store.addClassSlot(cls);
              store.showToast('已添加课程并更新早课保护规则');
            }}
            onDeleteClass={store.deleteClassSlot}
            onClearClasses={store.clearClasses}
            onAddSubject={(subj) => {
              store.addSubject(subj);
              store.showToast(`已新增科目「${subj.name}」`);
            }}
            onDeleteSubject={store.deleteSubject}
          />
        )}

        {activeTab === 'tasks' && (
          <TasksAndExamsView
            state={store.state}
            solution={store.solution}
            onAddTask={() => setEditingTask('new')}
            onEditTask={(t) => setEditingTask(t)}
            onDeleteTask={(id) => {
              store.deleteTask(id);
              store.showToast('已删除任务并重新平衡剩余排程');
            }}
            onToggleComplete={store.toggleTaskComplete}
            onQuickLog={handleQuickLogTask}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 safe-bottom">
        <div className="grid grid-cols-4 px-2 pt-1.5 pb-1">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center py-1 rounded-xl gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  active ? 'text-blue-600' : 'text-slate-500'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.3]' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      {activeFocusBlock && activeFocusTask && (
        <FocusTimerModal
          block={activeFocusBlock}
          task={activeFocusTask}
          subject={activeFocusSubject}
          onClose={() => setActiveFocusBlock(null)}
          onLogComplete={store.logStudyProgress}
        />
      )}

      {editingTask !== null && (
        <TaskEditorModal
          subjects={store.state.subjects}
          todayDate={store.solution.todayDate}
          initialTask={editingTask === 'new' ? undefined : editingTask}
          onClose={() => setEditingTask(null)}
          onSave={(task) => {
            store.upsertTask(task);
            store.showToast('任务已保存，运筹学引擎已更新最优方案');
          }}
        />
      )}

      {remindersOpen && (
        <RemindersModal
          state={store.state}
          solution={store.solution}
          onUpdateReminders={store.updateReminders}
          onExportIcs={handleExportIcs}
          onShowToast={store.showToast}
          onClose={() => setRemindersOpen(false)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          state={store.state}
          onUpdateSettings={store.updateSettings}
          onImportJson={store.importStateJson}
          onClearDemoContent={store.clearDemoContent}
          onResetToDemo={store.resetToDemo}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Toast Notification */}
      {store.toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-900/95 text-white text-xs sm:text-sm font-medium shadow-lg max-w-[90vw] text-center">
          {store.toast}
        </div>
      )}
    </div>
  );
}

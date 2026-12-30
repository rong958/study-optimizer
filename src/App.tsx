import { useState } from 'react';
import { CalendarDays, CalendarRange, ListTodo, SlidersHorizontal } from 'lucide-react';
import { CustomRulesView } from './components/CustomRulesView';
import { FocusTimerModal } from './components/FocusTimerModal';
import { MonthCalendarView } from './components/MonthCalendarView';
import { QuickAddModal } from './components/QuickAddModal';
import { RemindersModal } from './components/RemindersModal';
import { TaskEditorModal } from './components/TaskEditorModal';
import { TodoPrepView } from './components/TodoPrepView';
import { MainView, TopBar } from './components/TopBar';
import { WeekTimelineView } from './components/WeekTimelineView';
import { useStudyStore } from './hooks/useStudyStore';
import { ScheduledBlock, StudyTask } from './types/schedule';
import { parseDateStr } from './utils/date';
import { downloadIcsFile, generateStudyIcs } from './utils/ics';

export default function App() {
  const store = useStudyStore();
  const todayObj = parseDateStr(store.solution.todayDate);

  // Default hero view is Month Calendar (per user preference + Figma design!)
  const [activeView, setActiveView] = useState<MainView>('month');
  const [viewYear, setViewYear] = useState(todayObj.getFullYear());
  const [viewMonth, setViewMonth] = useState(todayObj.getMonth());
  const [selectedDate, setSelectedDate] = useState(store.solution.todayDate);

  const [activeFocusBlock, setActiveFocusBlock] = useState<ScheduledBlock | null>(null);
  const [quickAddDate, setQuickAddDate] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<StudyTask | null>(null);
  const [remindersOpen, setRemindersOpen] = useState(false);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    const t = parseDateStr(store.solution.todayDate);
    setViewYear(t.getFullYear());
    setViewMonth(t.getMonth());
    setSelectedDate(store.solution.todayDate);
  };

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
    store.showToast(`已导出 ${store.solution.blocks.length} 个日历闹钟 (.ics)`);
  };

  const activeFocusTask = activeFocusBlock
    ? store.state.tasks.find((t) => t.id === activeFocusBlock.taskId)
    : undefined;
  const activeFocusSubject = activeFocusTask
    ? store.state.subjects.find((s) => s.id === activeFocusTask.subjectId)
    : undefined;

  const monthLabel = `${viewYear} 年 ${viewMonth + 1} 月`;

  return (
    <div className="min-h-dvh flex flex-col bg-[#F8FAFC]">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        monthLabel={monthLabel}
        onPrevMonth={handlePrevMonth}
        onNextMonth={handleNextMonth}
        onJumpToday={handleJumpToday}
        solution={store.solution}
        onOpenQuickAdd={() => setQuickAddDate(selectedDate)}
        onOpenReminders={() => setRemindersOpen(true)}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-3 sm:px-6 py-4 pb-24 md:pb-8">
        {activeView === 'month' && (
          <MonthCalendarView
            state={store.state}
            solution={store.solution}
            viewYear={viewYear}
            viewMonth={viewMonth}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onStartFocus={(blk) => setActiveFocusBlock(blk)}
            onOpenAddForDate={(d) => setQuickAddDate(d)}
            onEditTask={(t) => setEditingTask(t)}
            onUpdateClass={store.updateClassSlot}
            onDeleteClass={(id) => {
              store.deleteClassSlot(id);
              store.showToast('已删除课程并重算');
            }}
            onUpdateSubway={store.updateSubwayShift}
            onDeleteSubway={(id) => {
              store.deleteSubwayShift(id);
              store.showToast('已删除 Subway 班次');
            }}
            onUpdatePersonalEvent={store.updatePersonalEvent}
            onDeletePersonalEvent={(id) => {
              store.deletePersonalEvent(id);
              store.showToast('已删除行程');
            }}
            onToggleLowEnergy={(d) => {
              const wasOn = Boolean(store.state.dailyOverrides[d]?.lowEnergyMode);
              store.toggleLowEnergyMode(d);
              store.showToast(wasOn ? '已恢复正常排程强度' : '今日已减负，剩余量已平滑顺延');
            }}
            onSetLowEnergyCap={(d, cap) => {
              store.setLowEnergyCap(d, cap);
              store.showToast(`今日保底已调为 ${cap} 分钟`);
            }}
            onSetTaskProgressFraction={store.setTaskProgressFraction}
            onDeferTaskOnDate={(taskId, d) => {
              store.deferTaskOnDate(taskId, d);
              store.showToast('已顺延至后续时段，请留意右侧连锁影响提示');
            }}
            onClearTaskDeferral={(taskId, d) => {
              store.clearTaskDeferralOnDate(taskId, d);
              store.showToast('已恢复该日排程');
            }}
            onOpenTodoView={() => setActiveView('todo')}
            onOpenRules={() => setActiveView('rules')}
          />
        )}

        {activeView === 'todo' && (
          <TodoPrepView
            state={store.state}
            solution={store.solution}
            onStartFocus={(blk) => setActiveFocusBlock(blk)}
            onEditTask={(t) => setEditingTask(t)}
            onAddTask={() => setQuickAddDate(selectedDate)}
            onSetTaskProgressFraction={store.setTaskProgressFraction}
            onToggleComplete={store.toggleTaskComplete}
          />
        )}

        {activeView === 'week' && (
          <WeekTimelineView
            state={store.state}
            solution={store.solution}
            onSelectBlock={(blk) => setActiveFocusBlock(blk)}
          />
        )}

        {activeView === 'rules' && (
          <CustomRulesView
            state={store.state}
            solution={store.solution}
            todayDate={store.solution.todayDate}
            onBackToMonth={() => setActiveView('month')}
            onUpdateSettings={store.updateSettings}
            onAddWeeklyLockout={(r) => {
              store.addWeeklyLockout(r);
              store.showToast('已新增自定义固定外出时段');
            }}
            onUpdateWeeklyLockout={store.updateWeeklyLockout}
            onDeleteWeeklyLockout={store.deleteWeeklyLockout}
            onAddClass={store.addClassSlot}
            onUpdateClass={store.updateClassSlot}
            onDeleteClass={store.deleteClassSlot}
            onClearClasses={store.clearClasses}
            onAddSubwayShift={store.addSubwayShift}
            onDeleteSubwayShift={store.deleteSubwayShift}
            onAddSubject={store.addSubject}
            onUpdateSubject={store.updateSubject}
            onUpdateReminders={store.updateReminders}
            onImportE3IcsText={store.importNycuE3IcsText}
            onSyncE3Url={(url) => store.syncE3FromUrl(url, { force: true })}
            onImportGoogleIcsText={store.importGoogleIcsText}
            onOpenRemindersModal={() => setRemindersOpen(true)}
            onExportIcs={handleExportIcs}
            onClearDemoContent={store.clearDemoContent}
            onResetToDemo={store.resetToDemo}
            onImportJson={store.importStateJson}
            onShowToast={store.showToast}
          />
        )}
      </main>

      {/* Clean 4-Tab Mobile Bottom Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 safe-bottom">
        <div className="grid grid-cols-4 px-2 pt-2 pb-1.5 gap-1">
          {[
            { id: 'month', label: '月历', icon: CalendarDays },
            { id: 'todo', label: '待办', icon: ListTodo },
            { id: 'week', label: '周视图', icon: CalendarRange },
            { id: 'rules', label: '规则', icon: SlidersHorizontal },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveView(item.id as MainView)}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer ${
                  active ? 'bg-blue-50 text-blue-600' : 'text-slate-500'
                }`}
              >
                <Icon className="w-4 h-4" />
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

      {quickAddDate !== null && (
        <QuickAddModal
          subjects={store.state.subjects}
          defaultDate={quickAddDate}
          defaultHomeworkLeadDays={store.state.settings.defaultHomeworkLeadDays}
          defaultExamLeadDays={store.state.settings.defaultExamLeadDays}
          defaultExamMinPrepDays={store.state.settings.defaultExamMinPrepDays}
          onSaveTask={(t) => {
            store.upsertTask(t);
            store.showToast('已新增任务并更新月历准备条');
          }}
          onSaveSubway={(s) => {
            store.addSubwayShift(s);
            store.showToast('已新增 Subway 班次并重算');
          }}
          onSaveEvent={(e) => {
            store.addPersonalEvent(e);
            store.showToast(`已新增行程「${e.title}」`);
          }}
          onSaveClass={(c) => {
            store.addClassSlot(c);
            store.showToast('已新增课程并重算');
          }}
          onClose={() => setQuickAddDate(null)}
        />
      )}

      {editingTask && (
        <TaskEditorModal
          subjects={store.state.subjects}
          todayDate={store.solution.todayDate}
          initialTask={editingTask}
          onClose={() => setEditingTask(null)}
          onSave={(task) => {
            store.upsertTask(task);
            store.showToast('任务已更新');
          }}
          onDelete={(id) => {
            store.deleteTask(id);
            store.showToast('已删除任务');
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

      {store.toast && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-900/95 text-white text-xs sm:text-sm font-medium shadow-lg max-w-[90vw] text-center">
          {store.toast}
        </div>
      )}
    </div>
  );
}

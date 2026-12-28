import { useCallback, useEffect, useMemo, useState } from 'react';
import { createInitialAppState, DEFAULT_ROUTINE_SETTINGS } from '../data/defaultState';
import { solveStudySchedule } from '../solver/optimizer';
import {
  AppState,
  ClassSlot,
  EmailReminderConfig,
  PersonalEvent,
  StudyLog,
  StudyTask,
  Subject,
  SubwayShift,
  UserRoutineSettings,
} from '../types/schedule';
import { getCurrentStudyClock } from '../utils/date';
import { parseGoogleCalendarIcs } from '../utils/icsParser';

const STORAGE_KEY = 'study_optimizer_state_v1';

function loadSavedState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialAppState();
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed || !parsed.settings || !Array.isArray(parsed.tasks)) {
      return createInitialAppState();
    }
    const defaults = createInitialAppState();
    return {
      ...defaults,
      ...parsed,
      personalEvents: Array.isArray(parsed.personalEvents)
        ? parsed.personalEvents
        : defaults.personalEvents,
      reminders: {
        ...defaults.reminders,
        ...(parsed.reminders ?? {}),
      },
      settings: {
        ...DEFAULT_ROUTINE_SETTINGS,
        ...parsed.settings,
        weekendLockout: {
          ...DEFAULT_ROUTINE_SETTINGS.weekendLockout,
          ...(parsed.settings.weekendLockout ?? {}),
        },
        campusShift: {
          ...DEFAULT_ROUTINE_SETTINGS.campusShift,
          ...(parsed.settings.campusShift ?? {}),
          dateOverrides: parsed.settings.campusShift?.dateOverrides ?? {},
        },
      },
    };
  } catch {
    return createInitialAppState();
  }
}

export function useStudyStore() {
  const [state, setState] = useState<AppState>(() => loadSavedState());
  const [clock, setClock] = useState(() => getCurrentStudyClock());
  const [toast, setToast] = useState<string | null>(null);

  // Keep logical study clock fresh every minute
  useEffect(() => {
    const timer = setInterval(() => {
      setClock(getCurrentStudyClock());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  // Persist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota issues
    }
  }, [state]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(t);
  }, [toast]);

  // Run Operations Research Solver reactively whenever state changes
  const solution = useMemo(() => {
    return solveStudySchedule(state, {
      todayDate: clock.studyDate,
      // When evening/night has passed, allow planning remaining evening slots accurately;
      // if currently early morning before 13:00, solver already starts at 13:00 anyway.
      nowMin: clock.currentMin,
      horizonDays: 28,
    });
  }, [state, clock.studyDate, clock.currentMin]);

  // Mutations
  const updateSettings = useCallback(
    (updater: (prev: UserRoutineSettings) => UserRoutineSettings) => {
      setState((prev) => ({
        ...prev,
        settings: updater(prev.settings),
      }));
    },
    []
  );

  const toggleLowEnergyMode = useCallback(
    (date: string, capMin?: number) => {
      setState((prev) => {
        const current = prev.dailyOverrides[date];
        const nextEnabled = !current?.lowEnergyMode;
        const nextOverrides = {
          ...prev.dailyOverrides,
          [date]: {
            date,
            lowEnergyMode: nextEnabled,
            lowEnergyCapMin: capMin ?? current?.lowEnergyCapMin ?? prev.settings.lowEnergyBaselineMin,
          },
        };
        return { ...prev, dailyOverrides: nextOverrides };
      });
    },
    []
  );

  const setLowEnergyCap = useCallback((date: string, capMin: number) => {
    setState((prev) => ({
      ...prev,
      dailyOverrides: {
        ...prev.dailyOverrides,
        [date]: {
          date,
          lowEnergyMode: true,
          lowEnergyCapMin: capMin,
        },
      },
    }));
  }, []);

  const upsertTask = useCallback((task: StudyTask) => {
    setState((prev) => {
      const exists = prev.tasks.some((t) => t.id === task.id);
      const tasks = exists
        ? prev.tasks.map((t) => (t.id === task.id ? task : t))
        : [...prev.tasks, task];
      return { ...prev, tasks };
    });
  }, []);

  const deleteTask = useCallback((taskId: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
    }));
  }, []);

  const toggleTaskComplete = useCallback((taskId: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId ? { ...t, completed: !t.completed } : t
      ),
    }));
  }, []);

  const logStudyProgress = useCallback(
    (payload: {
      taskId: string;
      effectiveMin: number;
      unitsDone: number;
      venue: 'free' | 'campus';
      note?: string;
    }) => {
      const logEntry: StudyLog = {
        id: `log-${Date.now()}`,
        taskId: payload.taskId,
        date: clock.studyDate,
        timestamp: new Date().toISOString(),
        effectiveMin: Math.max(0, Math.round(payload.effectiveMin)),
        unitsDone: Math.max(0, Math.round(payload.unitsDone)),
        venue: payload.venue,
        note: payload.note,
      };

      setState((prev) => ({
        ...prev,
        logs: [logEntry, ...prev.logs].slice(0, 200),
        tasks: prev.tasks.map((t) => {
          if (t.id !== payload.taskId) return t;
          const nextMin = t.completedEffectiveMin + logEntry.effectiveMin;
          const nextUnits = Math.min(
            t.totalUnits > 0 ? t.totalUnits : 99999,
            t.completedUnits + logEntry.unitsDone
          );
          const req = Math.round(
            t.baseEffectiveMin * (t.type === 'exam' ? Math.max(1, t.examMultiplier) : 1)
          );
          return {
            ...t,
            completedEffectiveMin: nextMin,
            completedUnits: nextUnits,
            completed: nextMin >= req ? true : t.completed,
          };
        }),
      }));
      showToast(`已打卡 +${logEntry.effectiveMin} 分钟，后续排程已实时重算`);
    },
    [clock.studyDate, showToast]
  );

  const addSubject = useCallback((subject: Subject) => {
    setState((prev) => ({ ...prev, subjects: [...prev.subjects, subject] }));
  }, []);

  const deleteSubject = useCallback((subjectId: string) => {
    setState((prev) => ({
      ...prev,
      subjects: prev.subjects.filter((s) => s.id !== subjectId),
      classes: prev.classes.filter((c) => c.subjectId !== subjectId),
    }));
  }, []);

  const addClassSlot = useCallback((slot: ClassSlot) => {
    setState((prev) => ({ ...prev, classes: [...prev.classes, slot] }));
  }, []);

  const deleteClassSlot = useCallback((classId: string) => {
    setState((prev) => ({
      ...prev,
      classes: prev.classes.filter((c) => c.id !== classId),
    }));
  }, []);

  const clearClasses = useCallback(() => {
    setState((prev) => ({ ...prev, classes: [] }));
    showToast('已清空示例课表，随时可录入你的正式课表');
  }, [showToast]);

  const addSubwayShift = useCallback((shift: SubwayShift) => {
    setState((prev) => ({
      ...prev,
      subwayShifts: [...prev.subwayShifts, shift].sort(
        (a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin
      ),
    }));
  }, []);

  const deleteSubwayShift = useCallback((shiftId: string) => {
    setState((prev) => ({
      ...prev,
      subwayShifts: prev.subwayShifts.filter((s) => s.id !== shiftId),
    }));
  }, []);

  const addPersonalEvent = useCallback((evt: PersonalEvent) => {
    setState((prev) => ({
      ...prev,
      personalEvents: [...(prev.personalEvents ?? []), evt].sort(
        (a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin
      ),
    }));
  }, []);

  const deletePersonalEvent = useCallback((eventId: string) => {
    setState((prev) => ({
      ...prev,
      personalEvents: (prev.personalEvents ?? []).filter((e) => e.id !== eventId),
    }));
  }, []);

  const importGoogleIcsText = useCallback(
    (icsText: string, sourceUrl?: string) => {
      const imported = parseGoogleCalendarIcs(icsText, clock.studyDate, 28);
      setState((prev) => {
        // Keep manually added events; replace previously synced Google ICS events cleanly
        const manualOnly = (prev.personalEvents ?? []).filter((e) => e.source !== 'google_ics');
        return {
          ...prev,
          personalEvents: [...manualOnly, ...imported].sort(
            (a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin
          ),
          reminders: {
            ...prev.reminders,
            googleIcsUrl: sourceUrl !== undefined ? sourceUrl : prev.reminders.googleIcsUrl,
            lastGoogleSyncAt: new Date().toISOString(),
          },
        };
      });
      showToast(`已从 Google 日历同步未来 28 天共 ${imported.length} 条行程，学习排程已自动避开`);
      return imported.length;
    },
    [clock.studyDate, showToast]
  );

  const updateReminders = useCallback(
    (updater: (prev: EmailReminderConfig) => EmailReminderConfig) => {
      setState((prev) => ({
        ...prev,
        reminders: updater(prev.reminders),
      }));
    },
    []
  );

  const resetToDemo = useCallback(() => {
    setState(createInitialAppState(clock.studyDate));
    showToast('已恢复默认示例数据');
  }, [clock.studyDate, showToast]);

  const clearDemoContent = useCallback(() => {
    setState((prev) => ({
      ...prev,
      classes: [],
      subwayShifts: [],
      personalEvents: [],
      tasks: [],
      dailyOverrides: {},
      logs: [],
    }));
    showToast('已清空示例课表、排班、行程与任务，保留你的作息和工读设置');
  }, [showToast]);

  const importStateJson = useCallback(
    (jsonStr: string) => {
      try {
        const parsed = JSON.parse(jsonStr) as AppState;
        if (!parsed.settings || !Array.isArray(parsed.tasks)) {
          throw new Error('格式不正确');
        }
        setState(parsed);
        showToast('备份恢复成功，排程已重新计算');
        return true;
      } catch {
        showToast('导入失败：JSON 格式无效');
        return false;
      }
    },
    [showToast]
  );

  return {
    state,
    solution,
    clock,
    toast,
    showToast,
    updateSettings,
    toggleLowEnergyMode,
    setLowEnergyCap,
    upsertTask,
    deleteTask,
    toggleTaskComplete,
    logStudyProgress,
    addSubject,
    deleteSubject,
    addClassSlot,
    deleteClassSlot,
    clearClasses,
    addSubwayShift,
    deleteSubwayShift,
    addPersonalEvent,
    deletePersonalEvent,
    importGoogleIcsText,
    updateReminders,
    resetToDemo,
    clearDemoContent,
    importStateJson,
  };
}

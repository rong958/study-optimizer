import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  WeeklyLockoutRule,
} from '../types/schedule';
import { getCurrentStudyClock } from '../utils/date';
import { parseNycuE3Ics } from '../utils/e3Parser';
import {
  isValidE3IcsUrl,
  mergeE3Tasks,
  sanitizeE3SyncError,
  shouldAutoSyncE3,
} from '../utils/e3Sync';
import { parseGoogleCalendarIcs } from '../utils/icsParser';
import { normalizeSubwayPresets } from '../utils/subwayPresets';

const STORAGE_KEY = 'study_optimizer_state_v1';

interface LegacyWeekendLockout {
  enabled: boolean;
  startDayOfWeek: number;
  startMin: number;
  endDayOfWeek: number;
  endMin: number;
}

function loadSavedState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialAppState();
    const parsed = JSON.parse(raw) as AppState & {
      settings?: UserRoutineSettings & { weekendLockout?: LegacyWeekendLockout };
    };
    if (!parsed || !parsed.settings || !Array.isArray(parsed.tasks)) {
      return createInitialAppState();
    }
    const defaults = createInitialAppState();

    // Seamlessly migrate v1 weekendLockout into flexible weeklyLockouts[]
    let weeklyLockouts: WeeklyLockoutRule[] = defaults.settings.weeklyLockouts;
    if (Array.isArray(parsed.settings.weeklyLockouts)) {
      weeklyLockouts = parsed.settings.weeklyLockouts;
    } else if (parsed.settings.weekendLockout) {
      const legacy = parsed.settings.weekendLockout;
      weeklyLockouts = [
        {
          id: 'rule-weekly-outing',
          label: '每周外出',
          enabled: legacy.enabled,
          startDayOfWeek: legacy.startDayOfWeek as WeeklyLockoutRule['startDayOfWeek'],
          startMin: legacy.startMin,
          endDayOfWeek: legacy.endDayOfWeek as WeeklyLockoutRule['endDayOfWeek'],
          endMin: legacy.endMin,
        },
      ];
    }

    return {
      ...defaults,
      ...parsed,
      version: 2,
      personalEvents: Array.isArray(parsed.personalEvents) ? parsed.personalEvents : [],
      skippedTaskDates: parsed.skippedTaskDates ?? {},
      reminders: {
        ...defaults.reminders,
        ...(parsed.reminders ?? {}),
      },
      settings: {
        ...DEFAULT_ROUTINE_SETTINGS,
        ...parsed.settings,
        studyWindows: {
          ...DEFAULT_ROUTINE_SETTINGS.studyWindows,
          ...(parsed.settings.studyWindows ?? {}),
        },
        dailyMealAndBreakMin:
          parsed.settings.dailyMealAndBreakMin ?? DEFAULT_ROUTINE_SETTINGS.dailyMealAndBreakMin,
        weeklyLockouts,
        campusShift: {
          ...DEFAULT_ROUTINE_SETTINGS.campusShift,
          ...(parsed.settings.campusShift ?? {}),
          enabled: parsed.settings.campusShift?.enabled ?? true,
          dateOverrides: parsed.settings.campusShift?.dateOverrides ?? {},
        },
        // Old saved data has no subwayPresets: normalize fills in defaults.
        subwayPresets: normalizeSubwayPresets(parsed.settings.subwayPresets),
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

  useEffect(() => {
    const timer = setInterval(() => setClock(getCurrentStudyClock()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  const showToast = useCallback((msg: string) => setToast(msg), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // 42-day horizon covers full current + next month visually in Month Calendar!
  const solution = useMemo(() => {
    return solveStudySchedule(state, {
      todayDate: clock.studyDate,
      nowMin: clock.currentMin,
      horizonDays: 42,
    });
  }, [state, clock.studyDate, clock.currentMin]);

  const updateSettings = useCallback(
    (updater: (prev: UserRoutineSettings) => UserRoutineSettings) => {
      setState((prev) => ({ ...prev, settings: updater(prev.settings) }));
    },
    []
  );

  const addWeeklyLockout = useCallback((rule: WeeklyLockoutRule) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        weeklyLockouts: [...prev.settings.weeklyLockouts, rule],
      },
    }));
  }, []);

  const updateWeeklyLockout = useCallback((id: string, patch: Partial<WeeklyLockoutRule>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        weeklyLockouts: prev.settings.weeklyLockouts.map((r) =>
          r.id === id ? { ...r, ...patch } : r
        ),
      },
    }));
  }, []);

  const deleteWeeklyLockout = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        weeklyLockouts: prev.settings.weeklyLockouts.filter((r) => r.id !== id),
      },
    }));
  }, []);

  const toggleLowEnergyMode = useCallback((date: string, capMin?: number) => {
    setState((prev) => {
      const current = prev.dailyOverrides[date];
      const nextEnabled = !current?.lowEnergyMode;
      return {
        ...prev,
        dailyOverrides: {
          ...prev.dailyOverrides,
          [date]: {
            date,
            lowEnergyMode: nextEnabled,
            lowEnergyCapMin: capMin ?? current?.lowEnergyCapMin ?? prev.settings.lowEnergyBaselineMin,
          },
        },
      };
    });
  }, []);

  const setLowEnergyCap = useCallback((date: string, capMin: number) => {
    setState((prev) => ({
      ...prev,
      dailyOverrides: {
        ...prev.dailyOverrides,
        [date]: { date, lowEnergyMode: true, lowEnergyCapMin: capMin },
      },
    }));
  }, []);

  const upsertTask = useCallback((task: StudyTask) => {
    setState((prev) => {
      const exists = prev.tasks.some((t) => t.id === task.id);
      return {
        ...prev,
        tasks: exists ? prev.tasks.map((t) => (t.id === task.id ? task : t)) : [...prev.tasks, task],
      };
    });
  }, []);

  const deleteTask = useCallback((taskId: string) => {
    setState((prev) => ({ ...prev, tasks: prev.tasks.filter((t) => t.id !== taskId) }));
  }, []);

  const toggleTaskComplete = useCallback((taskId: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, completed: !t.completed } : t)),
    }));
  }, []);

  /** One-tap human-friendly progress update: 1/4, 1/3, 1/2, 80% ("剩一些"), 100% ("做完") */
  const setTaskProgressFraction = useCallback(
    (taskId: string, fraction: number, dateStr: string) => {
      const clamped = Math.max(0, Math.min(1, fraction));
      setState((prev) => {
        const nextSkipped = { ...(prev.skippedTaskDates ?? {}) };
        // If user actually made progress on dateStr, unskip dateStr if previously skipped
        if (clamped > 0 && nextSkipped[taskId]) {
          nextSkipped[taskId] = nextSkipped[taskId].filter((d) => d !== dateStr);
        }
        return {
          ...prev,
          skippedTaskDates: nextSkipped,
          tasks: prev.tasks.map((t) => {
            if (t.id !== taskId) return t;
            const totalReq = Math.round(
              t.baseEffectiveMin * (t.type === 'exam' ? Math.max(1, t.examMultiplier) : 1)
            );
            const nextMin = Math.round(totalReq * clamped);
            const nextUnits = t.totalUnits > 0 ? Math.round(t.totalUnits * clamped) : t.completedUnits;
            return {
              ...t,
              completedEffectiveMin: nextMin,
              completedUnits: nextUnits,
              completed: clamped >= 1,
            };
          }),
        };
      });
      const label =
        clamped >= 1
          ? '全部做完 🎉'
          : clamped >= 0.78
            ? '剩一些 (80%)'
            : clamped >= 0.48
              ? '完成一半 (50%)'
              : clamped >= 0.3
                ? '完成三分之一 (33%)'
                : '重置为未开始';
      showToast(`进度已更新为「${label}」，后续排程已重算`);
    },
    [showToast]
  );

  /** Mark "今天没做 / 往后拖" on a specific date -> solver defers this task past dateStr */
  const deferTaskOnDate = useCallback((taskId: string, dateStr: string) => {
    setState((prev) => {
      const existing = prev.skippedTaskDates?.[taskId] ?? [];
      if (existing.includes(dateStr)) return prev;
      return {
        ...prev,
        skippedTaskDates: {
          ...(prev.skippedTaskDates ?? {}),
          [taskId]: [...existing, dateStr].sort(),
        },
      };
    });
  }, []);

  const clearTaskDeferralOnDate = useCallback((taskId: string, dateStr: string) => {
    setState((prev) => {
      const existing = prev.skippedTaskDates?.[taskId] ?? [];
      return {
        ...prev,
        skippedTaskDates: {
          ...(prev.skippedTaskDates ?? {}),
          [taskId]: existing.filter((d) => d !== dateStr),
        },
      };
    });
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
      showToast(`已打卡 +${logEntry.effectiveMin} 分钟，月历排程已更新`);
    },
    [clock.studyDate, showToast]
  );

  const addSubject = useCallback((subject: Subject) => {
    setState((prev) => ({ ...prev, subjects: [...prev.subjects, subject] }));
  }, []);

  const updateSubject = useCallback((id: string, patch: Partial<Subject>) => {
    setState((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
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

  const updateClassSlot = useCallback((id: string, patch: Partial<ClassSlot>) => {
    setState((prev) => ({
      ...prev,
      classes: prev.classes.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  }, []);

  const deleteClassSlot = useCallback((classId: string) => {
    setState((prev) => ({ ...prev, classes: prev.classes.filter((c) => c.id !== classId) }));
  }, []);

  const clearClasses = useCallback(() => {
    setState((prev) => ({ ...prev, classes: [] }));
    showToast('已清空课表，随时可自由添加');
  }, [showToast]);

  const addSubwayShift = useCallback((shift: SubwayShift) => {
    setState((prev) => ({
      ...prev,
      subwayShifts: [...prev.subwayShifts, shift].sort(
        (a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin
      ),
    }));
  }, []);

  const updateSubwayShift = useCallback((id: string, patch: Partial<SubwayShift>) => {
    setState((prev) => ({
      ...prev,
      subwayShifts: prev.subwayShifts
        .map((s) => (s.id === id ? { ...s, ...patch } : s))
        .sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin),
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

  const updatePersonalEvent = useCallback((id: string, patch: Partial<PersonalEvent>) => {
    setState((prev) => ({
      ...prev,
      personalEvents: (prev.personalEvents ?? [])
        .map((e) => (e.id === id ? { ...e, ...patch } : e))
        .sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin),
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
      const imported = parseGoogleCalendarIcs(icsText, clock.studyDate, 42);
      setState((prev) => {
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
      showToast(`已同步 Google 日历 ${imported.length} 条行程`);
      return imported.length;
    },
    [clock.studyDate, showToast]
  );

  const importNycuE3IcsText = useCallback(
    (icsText: string, sourceUrl?: string, opts?: { silent?: boolean }) => {
      // Parse synchronously using current state so toast reports the exact count immediately!
      const parsed = parseNycuE3Ics(icsText, clock.studyDate, state.subjects, {
        hwLeadDays: state.settings.defaultHomeworkLeadDays,
        examLeadDays: state.settings.defaultExamLeadDays,
        examMinPrepDays: state.settings.defaultExamMinPrepDays,
      });

      const nowIso = new Date().toISOString();
      setState((prev) => {
        const existingSubjIds = new Set(prev.subjects.map((s) => s.id));
        const subjectsToAdd = parsed.newSubjects.filter((s) => !existingSubjIds.has(s.id));
        // UID-keyed merge: rescheduled events update in place, local edits
        // (completed / progress / estimates / lead days) are preserved, and
        // tasks that vanish from E3 are never auto-deleted.
        const { tasks: mergedTasks } = mergeE3Tasks(prev.tasks, parsed.tasks);
        return {
          ...prev,
          subjects: [...prev.subjects, ...subjectsToAdd],
          tasks: mergedTasks,
          reminders: {
            ...prev.reminders,
            e3IcsUrl: sourceUrl !== undefined ? sourceUrl : prev.reminders.e3IcsUrl,
            lastE3SyncAt: nowIso,
            lastE3SyncAttemptAt: nowIso,
            lastE3SyncStatus: 'success' as const,
            lastE3SyncError: undefined,
          },
        };
      });

      const total = parsed.tasks.length;
      if (opts?.silent) {
        // Automatic on-load sync: status is shown in the E3 card, no toast.
      } else if (total === 0) {
        showToast('未在此 .ics 档中找到有效作业/测验事件（请确认汇出范围包含课程事件）');
      } else if (parsed.upcomingCount === 0 && parsed.pastCount > 0) {
        showToast(`已导入 NYCU E3 共 ${total} 项（均为本月已截止记录，已显示在月历上）`);
      } else {
        showToast(
          `已同步 NYCU E3 共 ${total} 项（${parsed.upcomingCount} 项待办 + ${parsed.pastCount} 项历史记录）`
        );
      }
      return total;
    },
    [
      clock.studyDate,
      state.subjects,
      state.settings.defaultHomeworkLeadDays,
      state.settings.defaultExamLeadDays,
      state.settings.defaultExamMinPrepDays,
      showToast,
    ]
  );

  // ---- E3 auto-sync -----------------------------------------------------
  // The subscription URL (with its authtoken) stays in localStorage only:
  // it is sent solely to our own /api/ics-proxy allowlist relay, and never
  // logged, toasted, or exported (see stripSecretsForExport).
  const e3SyncInFlightRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const importE3Ref = useRef(importNycuE3IcsText);
  importE3Ref.current = importNycuE3IcsText;

  const syncE3FromUrl = useCallback(
    async (
      rawUrl?: string,
      opts?: { force?: boolean; silent?: boolean }
    ): Promise<'success' | 'error' | 'skipped'> => {
      const url = (rawUrl ?? stateRef.current.reminders.e3IcsUrl ?? '').trim();
      if (!isValidE3IcsUrl(url)) {
        if (!opts?.silent) {
          showToast('请贴上阳明交大 E3 唯读行事历网址（https://e3p.nycu.edu.tw/...）');
        }
        return 'skipped';
      }
      if (e3SyncInFlightRef.current) return 'skipped';
      if (
        !opts?.force &&
        !shouldAutoSyncE3({ ...stateRef.current.reminders, e3IcsUrl: url })
      ) {
        return 'skipped';
      }
      e3SyncInFlightRef.current = true;
      try {
        const res = await fetch(`/api/ics-proxy?url=${encodeURIComponent(url)}`);
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || `HTTP ${res.status}`);
        }
        const text = await res.text();
        if (!text.includes('BEGIN:VCALENDAR')) {
          throw new Error('E3 回传内容不是行事历（链接可能已失效，请重新取得行事历网址）');
        }
        importE3Ref.current(text, url, { silent: opts?.silent });
        return 'success';
      } catch (err) {
        const message = sanitizeE3SyncError(err);
        setState((prev) => ({
          ...prev,
          reminders: {
            ...prev.reminders,
            // Remember the URL the user just entered even if this attempt
            // failed, so fixing/retrying does not require re-pasting.
            e3IcsUrl: url,
            lastE3SyncAttemptAt: new Date().toISOString(),
            lastE3SyncStatus: 'error' as const,
            lastE3SyncError: message,
          },
        }));
        if (!opts?.silent) {
          showToast(`E3 同步失败（${message}），可改用「上传 E3 .ics 档」`);
        }
        return 'error';
      } finally {
        e3SyncInFlightRef.current = false;
      }
    },
    [showToast]
  );

  // On page load: if a subscription URL is saved and the last attempt was
  // at least E3_AUTO_SYNC_MIN_INTERVAL_MS ago, sync once in the background.
  // Failure only updates the status shown in the E3 card; it never blocks use.
  const autoSyncStartedRef = useRef(false);
  useEffect(() => {
    if (autoSyncStartedRef.current) return;
    autoSyncStartedRef.current = true;
    if (shouldAutoSyncE3(stateRef.current.reminders)) {
      void syncE3FromUrl(undefined, { silent: true });
    }
    // Mount-only by design (autoSyncStartedRef also guards StrictMode remounts).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateReminders = useCallback(
    (updater: (prev: EmailReminderConfig) => EmailReminderConfig) => {
      setState((prev) => ({ ...prev, reminders: updater(prev.reminders) }));
    },
    []
  );

  const resetToDemo = useCallback(() => {
    setState(createInitialAppState(clock.studyDate));
    showToast('已恢复默认演示数据');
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
    showToast('已清空示例内容，开始记录你的新学期');
  }, [showToast]);

  const importStateJson = useCallback(
    (jsonStr: string) => {
      try {
        const parsed = JSON.parse(jsonStr) as AppState;
        if (!parsed.settings || !Array.isArray(parsed.tasks)) throw new Error('格式无效');
        setState((prev) => ({
          ...parsed,
          settings: {
            ...parsed.settings,
            // Backups from before editable presets have no subwayPresets.
            subwayPresets: normalizeSubwayPresets(parsed.settings.subwayPresets),
          },
          reminders: {
            ...prev.reminders,
            ...(parsed.reminders ?? {}),
            // Exported backups have private calendar URLs stripped; keep the
            // ones already saved in this browser instead of wiping sync setup.
            e3IcsUrl: parsed.reminders?.e3IcsUrl || prev.reminders.e3IcsUrl,
            googleIcsUrl: parsed.reminders?.googleIcsUrl || prev.reminders.googleIcsUrl,
          },
        }));
        showToast('备份恢复成功');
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
    addWeeklyLockout,
    updateWeeklyLockout,
    deleteWeeklyLockout,
    toggleLowEnergyMode,
    setLowEnergyCap,
    upsertTask,
    deleteTask,
    toggleTaskComplete,
    setTaskProgressFraction,
    deferTaskOnDate,
    clearTaskDeferralOnDate,
    logStudyProgress,
    addSubject,
    updateSubject,
    deleteSubject,
    addClassSlot,
    updateClassSlot,
    deleteClassSlot,
    clearClasses,
    addSubwayShift,
    updateSubwayShift,
    deleteSubwayShift,
    addPersonalEvent,
    updatePersonalEvent,
    deletePersonalEvent,
    importGoogleIcsText,
    importNycuE3IcsText,
    syncE3FromUrl,
    updateReminders,
    resetToDemo,
    clearDemoContent,
    importStateJson,
  };
}

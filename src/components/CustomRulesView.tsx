import { useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Download,
  GraduationCap,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AppState,
  ClassSlot,
  DayOfWeek,
  EmailReminderConfig,
  ScheduleSolution,
  StudyWillingnessWindows,
  Subject,
  SubwayPreset,
  SubwayShift,
  UserRoutineSettings,
  WeeklyLockoutRule,
} from '../types/schedule';
import {
  addDays,
  formatDurationZh,
  formatMinutes,
  formatTimeRange,
  getDayOfWeek,
  WEEKDAY_NAMES_ZH,
  WEEKDAY_SHORT_ZH,
} from '../utils/date';
import { stripSecretsForExport } from '../utils/e3Sync';
import {
  formatSubwayPresetLabel,
  isValidSubwayPresetTimes,
  normalizeSubwayPresets,
} from '../utils/subwayPresets';

interface CustomRulesViewProps {
  state: AppState;
  solution: ScheduleSolution;
  todayDate: string;
  onBackToMonth: () => void;
  onUpdateSettings: (updater: (prev: UserRoutineSettings) => UserRoutineSettings) => void;
  onAddWeeklyLockout: (rule: WeeklyLockoutRule) => void;
  onUpdateWeeklyLockout: (id: string, patch: Partial<WeeklyLockoutRule>) => void;
  onDeleteWeeklyLockout: (id: string) => void;
  onAddClass: (cls: ClassSlot) => void;
  onUpdateClass: (id: string, patch: Partial<ClassSlot>) => void;
  onDeleteClass: (id: string) => void;
  onClearClasses: () => void;
  onAddSubwayShift: (sh: SubwayShift) => void;
  onDeleteSubwayShift: (id: string) => void;
  onAddSubject: (subj: Subject) => void;
  onUpdateSubject: (id: string, patch: Partial<Subject>) => void;
  onUpdateReminders: (updater: (prev: EmailReminderConfig) => EmailReminderConfig) => void;
  onImportE3IcsText: (icsText: string, sourceUrl?: string) => number;
  onSyncE3Url: (url: string) => Promise<'success' | 'error' | 'skipped'>;
  onImportGoogleIcsText: (icsText: string, sourceUrl?: string) => number;
  onOpenRemindersModal: () => void;
  onExportIcs: () => void;
  onClearDemoContent: () => void;
  onResetToDemo: () => void;
  onImportJson: (jsonStr: string) => boolean;
  onShowToast: (msg: string) => void;
}

function minToTime(min: number): string {
  const w = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(w / 60)).padStart(2, '0')}:${String(w % 60).padStart(2, '0')}`;
}

function timeToMin(val: string): number {
  const [h, m] = val.split(':').map(Number);
  return h * 60 + m;
}

export function CustomRulesView({
  state,
  solution,
  todayDate,
  onBackToMonth,
  onUpdateSettings,
  onAddWeeklyLockout,
  onUpdateWeeklyLockout,
  onDeleteWeeklyLockout,
  onAddClass,
  onUpdateClass,
  onDeleteClass,
  onClearClasses,
  onAddSubwayShift,
  onDeleteSubwayShift,
  onAddSubject,
  onUpdateSubject,
  onUpdateReminders,
  onImportE3IcsText,
  onSyncE3Url,
  onImportGoogleIcsText,
  onOpenRemindersModal,
  onExportIcs,
  onClearDemoContent,
  onResetToDemo,
  onImportJson,
  onShowToast,
}: CustomRulesViewProps) {
  const [newSubjectName, setNewSubjectName] = useState('');
  const [subwayDate, setSubwayDate] = useState(todayDate);
  // Editable Subway presets: null = not editing; otherwise a draft copy so
  // invalid intermediate times never reach persisted state.
  const [subwayPresetDraft, setSubwayPresetDraft] = useState<SubwayPreset[] | null>(null);
  const [e3Url, setE3Url] = useState(state.reminders.e3IcsUrl ?? '');
  const [syncingE3, setSyncingE3] = useState(false);

  // Google Calendar collapsed by default per user request ("不要讓他佔太多位置")
  const [googleExpanded, setGoogleExpanded] = useState(false);
  const [googleUrl, setGoogleUrl] = useState(state.reminders.googleIcsUrl ?? '');
  const [syncingGoogle, setSyncingGoogle] = useState(false);

  const e3FileRef = useRef<HTMLInputElement>(null);
  const gcalFileRef = useRef<HTMLInputElement>(null);
  const jsonFileRef = useRef<HTMLInputElement>(null);

  const { settings, reminders } = state;
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));

  const toggleCampusDay = (dow: DayOfWeek) => {
    onUpdateSettings((prev) => {
      const exists = prev.campusShift.daysOfWeek.includes(dow);
      const next = exists
        ? prev.campusShift.daysOfWeek.filter((d) => d !== dow)
        : [...prev.campusShift.daysOfWeek, dow].sort();
      return { ...prev, campusShift: { ...prev.campusShift, daysOfWeek: next } };
    });
  };

  const subwayPresets = normalizeSubwayPresets(settings.subwayPresets);

  const saveSubwayPresetDraft = () => {
    if (!subwayPresetDraft) return;
    const invalid = subwayPresetDraft.some(
      (p) => !isValidSubwayPresetTimes(p.startMin, p.endMin)
    );
    if (invalid) {
      onShowToast('預排結束時間要晚於開始時間，沒有儲存');
      return;
    }
    onUpdateSettings((prev) => ({ ...prev, subwayPresets: subwayPresetDraft }));
    setSubwayPresetDraft(null);
    onShowToast('Subway 預排已更新');
  };

  const handleSyncE3Url = async () => {
    // Shared with on-load auto-sync in useStudyStore: validates the URL,
    // records success/failure status, and never logs the subscription URL.
    setSyncingE3(true);
    try {
      await onSyncE3Url(e3Url.trim());
    } finally {
      setSyncingE3(false);
    }
  };

  const handleSyncGoogleUrl = async () => {
    const trimmed = googleUrl.trim();
    if (!trimmed.startsWith('https://calendar.google.com/calendar/ical/')) {
      onShowToast('请贴上 Google 日历 iCal 私密网址');
      return;
    }
    setSyncingGoogle(true);
    try {
      const res = await fetch(`/api/ics-proxy?url=${encodeURIComponent(trimmed)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      onImportGoogleIcsText(text, trimmed);
    } catch {
      onShowToast('拉取失败，可改用上传 .ics 文件');
    } finally {
      setSyncingGoogle(false);
    }
  };

  const handleExportJson = () => {
    // Private calendar subscription URLs are stripped from exported backups.
    const blob = new Blob([JSON.stringify(stripSecretsForExport(state), null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `study-optimizer-backup-${todayDate}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const next10Days = Array.from({ length: 10 }, (_, i) => addDays(todayDate, i));

  return (
    <div className="space-y-6">
      {/* Clean Page Header (Matching Figma Screen 2) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            自定义课表、打工与时间规则
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            不再写死课表或周六日，每一段时间都可以直接点选修改或关闭
          </p>
        </div>
        <button
          onClick={onBackToMonth}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          返回月历总览
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-6 items-start">
        {/* LEFT COLUMN: Editable Classes + Unfixed Outings + Shifts */}
        <div className="space-y-5">
          {/* Card 1: Fully Editable Classes */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                📚 课表（点任意字段直接改时间）
              </h2>
              <div className="flex items-center gap-2">
                {state.classes.length > 0 && (
                  <button
                    onClick={onClearClasses}
                    className="text-xs text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    清空
                  </button>
                )}
                <button
                  onClick={() => {
                    const subj = state.subjects[0];
                    if (!subj) return;
                    onAddClass({
                      id: `cls-${Date.now()}`,
                      subjectId: subj.id,
                      dayOfWeek: 1,
                      startMin: 540,
                      endMin: 660,
                    });
                    onShowToast('已新增一节课，可直接修改星期与时间');
                  }}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加一节课
                </button>
              </div>
            </div>

            {state.classes.length === 0 ? (
              <div className="py-6 text-center text-sm text-slate-400 bg-slate-50 rounded-xl">
                目前没有课程，点右上角「+ 添加一节课」自由排课
              </div>
            ) : (
              <div className="space-y-2.5">
                {state.classes.map((cls) => {
                  const subj = subjectMap.get(cls.subjectId);
                  return (
                    <div
                      key={cls.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/70 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: subj?.color ?? '#2563EB' }}
                        />
                        <select
                          value={cls.subjectId}
                          onChange={(e) => onUpdateClass(cls.id, { subjectId: e.target.value })}
                          className="bg-transparent font-bold text-sm text-slate-900 focus:outline-none cursor-pointer"
                        >
                          {state.subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <select
                          value={cls.dayOfWeek}
                          onChange={(e) =>
                            onUpdateClass(cls.id, { dayOfWeek: Number(e.target.value) as DayOfWeek })
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium"
                        >
                          {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((d) => (
                            <option key={d} value={d}>
                              {WEEKDAY_NAMES_ZH[d]}
                            </option>
                          ))}
                        </select>
                        <input
                          type="time"
                          value={minToTime(cls.startMin)}
                          onChange={(e) =>
                            onUpdateClass(cls.id, { startMin: timeToMin(e.target.value) })
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                        <span className="text-slate-400">至</span>
                        <input
                          type="time"
                          value={minToTime(cls.endMin)}
                          onChange={(e) =>
                            onUpdateClass(cls.id, { endMin: timeToMin(e.target.value) })
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                        <button
                          onClick={() => onDeleteClass(cls.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                          title="删除"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Subject Difficulty Multipliers + Quick Add Subject */}
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <div className="text-xs font-semibold text-slate-600">
                科目难度倍率（自动估算作业耗时用）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {state.subjects.map((s) => {
                  const mult = s.difficultyMultiplier ?? 1.0;
                  const nextMult = mult < 0.9 ? 1.0 : mult < 1.2 ? 1.4 : 0.7;
                  const label = mult < 0.9 ? '轻松 0.7×' : mult > 1.2 ? '硬核 1.4×' : '常规 1.0×';
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onUpdateSubject(s.id, { difficultyMultiplier: nextMult })}
                      title="点此切换该科目难度倍率"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-xs cursor-pointer"
                    >
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      <span className="font-semibold text-slate-800">{s.name}</span>
                      <span
                        className={`text-[11px] font-bold tabular-nums ${
                          mult > 1.2
                            ? 'text-rose-600'
                            : mult < 0.9
                              ? 'text-emerald-600'
                              : 'text-slate-500'
                        }`}
                      >
                        {label}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  placeholder="新增科目名称（如：微积分 / 演算法）"
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newSubjectName.trim()) return;
                    const colors = ['#2563EB', '#0D9488', '#7C3AED', '#D97706', '#E11D48', '#059669'];
                    onAddSubject({
                      id: `subj-${Date.now()}`,
                      name: newSubjectName.trim(),
                      code: newSubjectName.trim().slice(0, 4).toUpperCase(),
                      color: colors[state.subjects.length % colors.length],
                      defaultUnit: '页',
                      defaultUnitsPerHour: 15,
                      difficultyMultiplier: 1.0,
                    });
                    setNewSubjectName('');
                    onShowToast('已新增科目');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  + 加科目
                </button>
              </div>
            </div>
          </section>

          {/* Card 2: Flexible Unfixed Weekly Outings & Campus Work (NO hardcoded Sat/Sun!) */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  🟣 自定义固定外出 / 休息时段（不写死周六日）
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  哪天外出、几点走几点回，全部自由编辑或关闭
                </p>
              </div>
              <button
                onClick={() =>
                  onAddWeeklyLockout({
                    id: `lock-${Date.now()}`,
                    label: '自定义外出',
                    enabled: true,
                    startDayOfWeek: 5,
                    startMin: 1140,
                    endDayOfWeek: 5,
                    endMin: 1320,
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                添加时段
              </button>
            </div>

            <div className="space-y-2.5">
              {settings.weeklyLockouts.map((rule) => (
                <div
                  key={rule.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-violet-50/50 border border-violet-200/70 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="text"
                      value={rule.label}
                      onChange={(e) => onUpdateWeeklyLockout(rule.id, { label: e.target.value })}
                      className="w-24 px-2 py-1 rounded-md border border-violet-200 bg-white font-bold text-violet-900"
                    />
                    <select
                      value={rule.startDayOfWeek}
                      onChange={(e) =>
                        onUpdateWeeklyLockout(rule.id, {
                          startDayOfWeek: Number(e.target.value) as DayOfWeek,
                        })
                      }
                      className="px-2 py-1 rounded-lg border border-slate-200 bg-white font-medium"
                    >
                      {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((d) => (
                        <option key={d} value={d}>
                          {WEEKDAY_NAMES_ZH[d]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="time"
                      value={minToTime(rule.startMin)}
                      onChange={(e) =>
                        onUpdateWeeklyLockout(rule.id, { startMin: timeToMin(e.target.value) })
                      }
                      className="px-2 py-1 rounded-lg border border-slate-200 bg-white tabular-nums"
                    />
                    <span className="text-slate-500">到</span>
                    <select
                      value={rule.endDayOfWeek}
                      onChange={(e) =>
                        onUpdateWeeklyLockout(rule.id, {
                          endDayOfWeek: Number(e.target.value) as DayOfWeek,
                        })
                      }
                      className="px-2 py-1 rounded-lg border border-slate-200 bg-white font-medium"
                    >
                      {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((d) => (
                        <option key={d} value={d}>
                          {WEEKDAY_NAMES_ZH[d]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="time"
                      value={minToTime(rule.endMin)}
                      onChange={(e) =>
                        onUpdateWeeklyLockout(rule.id, { endMin: timeToMin(e.target.value) })
                      }
                      className="px-2 py-1 rounded-lg border border-slate-200 bg-white tabular-nums"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-600">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) =>
                          onUpdateWeeklyLockout(rule.id, { enabled: e.target.checked })
                        }
                        className="w-4 h-4 accent-violet-600"
                      />
                      启用
                    </label>
                    <button
                      onClick={() => onDeleteWeeklyLockout(rule.id)}
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      title="删除此规则"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {/* Campus Work-Study Editable Row */}
              <div className="rounded-xl bg-amber-50/60 border border-amber-200/80 p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-amber-900 text-sm">🏢 校内工读（可穿插看书/小作业）</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-amber-900">
                    <input
                      type="checkbox"
                      checked={settings.campusShift.enabled}
                      onChange={(e) =>
                        onUpdateSettings((p) => ({
                          ...p,
                          campusShift: { ...p.campusShift, enabled: e.target.checked },
                        }))
                      }
                      className="w-4 h-4 accent-amber-600"
                    />
                    启用
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex gap-1">
                    {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((d) => {
                      const on = settings.campusShift.daysOfWeek.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => toggleCampusDay(d)}
                          className={`w-7 h-7 rounded-lg font-semibold cursor-pointer ${
                            on
                              ? 'bg-amber-500 text-white'
                              : 'bg-white text-slate-600 border border-amber-200'
                          }`}
                        >
                          {WEEKDAY_SHORT_ZH[d]}
                        </button>
                      );
                    })}
                  </div>

                  <input
                    type="time"
                    value={minToTime(settings.campusShift.startMin)}
                    onChange={(e) =>
                      onUpdateSettings((p) => ({
                        ...p,
                        campusShift: { ...p.campusShift, startMin: timeToMin(e.target.value) },
                      }))
                    }
                    className="px-2 py-1 rounded-lg border border-amber-200 bg-white tabular-nums"
                  />
                  <span>到</span>
                  <input
                    type="time"
                    value={minToTime(settings.campusShift.endMin)}
                    onChange={(e) =>
                      onUpdateSettings((p) => ({
                        ...p,
                        campusShift: { ...p.campusShift, endMin: timeToMin(e.target.value) },
                      }))
                    }
                    className="px-2 py-1 rounded-lg border border-amber-200 bg-white tabular-nums"
                  />
                  <span className="px-2 py-1 rounded-lg bg-amber-100 text-amber-900 font-semibold">
                    看书上限 {formatDurationZh(settings.campusShift.readingCapMin)}
                  </span>
                </div>
              </div>

              {/* Subway Flexible Quick Shift Bar */}
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-slate-900 text-sm">🥪 Subway 弹性排班（快速点选）</div>
                  {subwayPresetDraft === null && (
                    <button
                      type="button"
                      onClick={() => setSubwayPresetDraft(subwayPresets.map((p) => ({ ...p })))}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-slate-400 font-medium text-slate-600 cursor-pointer"
                    >
                      編輯預排
                    </button>
                  )}
                </div>
                {subwayPresetDraft === null ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={subwayDate}
                      onChange={(e) => setSubwayDate(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium tabular-nums"
                    >
                      {next10Days.map((d) => (
                        <option key={d} value={d}>
                          {d.slice(5)} {WEEKDAY_NAMES_ZH[getDayOfWeek(d)]}
                        </option>
                      ))}
                    </select>
                    {subwayPresets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onAddSubwayShift({
                            id: `sub-${Date.now()}`,
                            date: subwayDate,
                            startMin: p.startMin,
                            endMin: p.endMin,
                            note: formatSubwayPresetLabel(p),
                          });
                          onShowToast('已添加 Subway 班次');
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-400 font-medium text-slate-700 cursor-pointer"
                      >
                        + {formatSubwayPresetLabel(p)}
                      </button>
                    ))}
                    {subwayPresets.length === 0 && (
                      <span className="text-slate-500">還沒有預排，點「編輯預排」新增你常上的時段</span>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {subwayPresetDraft.map((p) => (
                      <div key={p.id} className="flex flex-wrap items-center gap-2">
                        <input
                          type="time"
                          value={minToTime(p.startMin)}
                          onChange={(e) =>
                            setSubwayPresetDraft((draft) =>
                              (draft ?? []).map((x) =>
                                x.id === p.id ? { ...x, startMin: timeToMin(e.target.value) } : x
                              )
                            )
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                        <span className="text-slate-500">到</span>
                        <input
                          type="time"
                          value={minToTime(p.endMin)}
                          onChange={(e) =>
                            setSubwayPresetDraft((draft) =>
                              (draft ?? []).map((x) =>
                                x.id === p.id ? { ...x, endMin: timeToMin(e.target.value) } : x
                              )
                            )
                          }
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
                        />
                        <span className="text-slate-500 tabular-nums">
                          {isValidSubwayPresetTimes(p.startMin, p.endMin)
                            ? formatSubwayPresetLabel(p)
                            : '結束要晚於開始'}
                        </span>
                        <button
                          type="button"
                          aria-label="刪除這個預排"
                          onClick={() =>
                            setSubwayPresetDraft((draft) =>
                              (draft ?? []).filter((x) => x.id !== p.id)
                            )
                          }
                          className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setSubwayPresetDraft((draft) => [
                            ...(draft ?? []),
                            { id: `preset-subway-${Date.now()}`, startMin: 540, endMin: 840 },
                          ])
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-dashed border-slate-300 hover:border-slate-400 font-medium text-slate-600 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> 新增預排
                      </button>
                      <button
                        type="button"
                        onClick={saveSubwayPresetDraft}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 font-medium text-white cursor-pointer"
                      >
                        儲存預排
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubwayPresetDraft(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-400 font-medium text-slate-600 cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}
                {state.subwayShifts.filter((s) => s.date >= todayDate).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {state.subwayShifts
                      .filter((s) => s.date >= todayDate)
                      .slice(0, 8)
                      .map((sh) => (
                        <span
                          key={sh.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-700 text-white tabular-nums"
                        >
                          {sh.date.slice(5)} {formatTimeRange(sh.startMin, sh.endMin)}
                          <button
                            onClick={() => onDeleteSubwayShift(sh.id)}
                            className="text-slate-300 hover:text-red-300 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: Dynamic Willingness Budget + Minimal Settings + NYCU E3 Sync */}
        <div className="space-y-5">
          {/* Card 2.5: Dynamic Study Willingness & Meal/Break Deduction (Live Weekly Net Budget!) */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  ⏱️ 一周净可用学习时间（动态调整）
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  上课与上班一律扣掉，随时点选你愿意看书的时段与吃饭扣除
                </p>
              </div>
            </div>

            {/* Live Computed 7-Day Net Budget Banner */}
            <div className="rounded-xl bg-blue-50/80 border border-blue-200/70 px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-blue-900">未来 7 天真实净可用</span>
              <span className="text-base font-bold text-blue-700 tabular-nums">
                {formatDurationZh(solution.metrics.next7DaysNetFreeMin)} 自由
                {solution.metrics.next7DaysCampusMin > 0 && (
                  <span className="text-xs font-semibold text-amber-700 ml-1.5">
                    + {formatDurationZh(solution.metrics.next7DaysCampusMin)} 工读
                  </span>
                )}
              </span>
            </div>

            {/* 4 Dynamic Time-of-Day Willingness Rows */}
            <div className="space-y-2 text-xs">
              {(
                [
                  { key: 'morning', label: '早上 (08:00–12:00)' },
                  { key: 'afternoon', label: '下午 (12:00–18:00)' },
                  { key: 'evening', label: '晚间 (18:00–23:00)' },
                  { key: 'lateNight', label: '深夜 (23:00–01:00)' },
                ] as Array<{ key: keyof StudyWillingnessWindows; label: string }>
              ).map(({ key, label }) => {
                const cur = settings.studyWindows?.[key] ?? (key === 'morning' ? 0 : 1);
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-2 py-1"
                  >
                    <span className="font-semibold text-slate-700">{label}</span>
                    <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
                      {[
                        { val: 0, text: '不学' },
                        { val: 0.6, text: '轻度' },
                        { val: 1, text: '主力' },
                      ].map((opt) => {
                        const active = Math.abs(cur - opt.val) < 0.15;
                        return (
                          <button
                            key={opt.text}
                            type="button"
                            onClick={() =>
                              onUpdateSettings((p) => ({
                                ...p,
                                studyWindows: { ...p.studyWindows, [key]: opt.val },
                              }))
                            }
                            className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                              active
                                ? opt.val === 0
                                  ? 'bg-white text-slate-600 shadow-2xs'
                                  : 'bg-blue-600 text-white shadow-2xs'
                                : 'text-slate-500 hover:text-slate-800'
                            }`}
                          >
                            {opt.text}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* User-Customizable Daily Meal / Errand Deduction (NO hardcoded meal clock!) */}
              <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                <div>
                  <div className="font-semibold text-slate-800">每天自订吃饭 / 杂事扣除</div>
                  <div className="text-[11px] text-slate-500">从每日可用自由时间直接扣除</div>
                </div>
                <select
                  value={settings.dailyMealAndBreakMin ?? 0}
                  onChange={(e) =>
                    onUpdateSettings((p) => ({
                      ...p,
                      dailyMealAndBreakMin: Number(e.target.value),
                    }))
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800 tabular-nums"
                >
                  {[0, 30, 60, 90, 120].map((m) => (
                    <option key={m} value={m}>
                      {m === 0 ? '不扣除 (0分)' : `扣 ${m} 分钟`}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Card 3: Routine & Gmail Switchable Reminder Settings */}
          <section className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">⚙️ 作息与提醒设置（自由调节）</h2>

            <div className="space-y-3.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-800">没早课时，最早开始看书</div>
                  <div className="text-xs text-slate-500">有早课会自动避开课前时段</div>
                </div>
                <input
                  type="time"
                  value={minToTime(settings.noMorningClassStartMin)}
                  onChange={(e) =>
                    onUpdateSettings((p) => ({
                      ...p,
                      noMorningClassStartMin: timeToMin(e.target.value),
                    }))
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-sm font-medium tabular-nums"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-800">晚上最晚学习截止</div>
                  <div className="text-xs text-slate-500">支持跨零点深夜学习</div>
                </div>
                <select
                  value={settings.latestStudyMin}
                  onChange={(e) =>
                    onUpdateSettings((p) => ({ ...p, latestStudyMin: Number(e.target.value) }))
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium tabular-nums"
                >
                  {[1380, 1410, 1440, 1470, 1500, 1530, 1560].map((m) => (
                    <option key={m} value={m}>
                      {formatMinutes(m, true)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-800">作业默认提前准备</div>
                  <div className="text-xs text-slate-500">月历自动画出蓝色准备条</div>
                </div>
                <select
                  value={settings.defaultHomeworkLeadDays}
                  onChange={(e) =>
                    onUpdateSettings((p) => ({
                      ...p,
                      defaultHomeworkLeadDays: Number(e.target.value),
                    }))
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium"
                >
                  {[3, 5, 7, 10, 14].map((d) => (
                    <option key={d} value={d}>
                      提前 {d} 天
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-800">考试默认提前备考</div>
                  <div className="text-xs text-slate-500">月历自动画出红色备考条 + 3 天</div>
                </div>
                <select
                  value={settings.defaultExamLeadDays}
                  onChange={(e) =>
                    onUpdateSettings((p) => ({ ...p, defaultExamLeadDays: Number(e.target.value) }))
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium"
                >
                  {[7, 10, 14, 21].map((d) => (
                    <option key={d} value={d}>
                      提前 {d} 天
                    </option>
                  ))}
                </select>
              </div>

              {/* Switchable Gmail Reminder Account */}
              <div className="border-t border-slate-100 pt-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 flex items-center gap-1.5">
                    <Mail className="w-4 h-4 text-blue-600" />
                    提醒收件信箱（可随时换账号）
                  </span>
                  <button
                    onClick={onOpenRemindersModal}
                    className="text-xs text-blue-600 hover:underline font-semibold cursor-pointer"
                  >
                    预览/发信 ›
                  </button>
                </div>
                <input
                  type="email"
                  placeholder="输入任意 Gmail 或 @nycu.edu.tw 信箱"
                  value={reminders.recipientEmail}
                  onChange={(e) =>
                    onUpdateReminders((prev) => ({ ...prev, recipientEmail: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
                />
              </div>
            </div>
          </section>

          {/* Card 4: Safe Read-Only NYCU E3 Calendar Sync (ZERO Passwords!) */}
          <section className="bg-white rounded-2xl border border-blue-200/80 p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4 text-blue-600" />
                  阳明交大 NYCU E3 作业同步
                </h2>
                <p className="text-xs text-emerald-700 font-medium flex items-center gap-1 mt-0.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  免输入学校密码 · 仅使用 E3 官方唯读行事历链接
                </p>
              </div>
              {reminders.lastE3SyncStatus === 'error' ? (
                <span className="text-[11px] text-red-700 bg-red-50 px-2 py-0.5 rounded-md font-medium shrink-0">
                  同步失敗
                </span>
              ) : reminders.lastE3SyncAt ? (
                <span className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md font-medium shrink-0">
                  已同步
                </span>
              ) : null}
            </div>

            <div className="flex gap-2">
              <input
                type="url"
                placeholder="贴上 E3「取得行事历网址」(https://e3p.nycu.edu.tw/...)"
                value={e3Url}
                onChange={(e) => setE3Url(e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-xs min-w-0"
              />
              <button
                type="button"
                onClick={handleSyncE3Url}
                disabled={syncingE3}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingE3 ? 'animate-spin' : ''}`} />
                同步 E3
              </button>
            </div>

            <p className="text-[11px] text-slate-500">
              {reminders.lastE3SyncStatus === 'error' ? (
                <span className="text-red-600">
                  上次同步失敗
                  {reminders.lastE3SyncAttemptAt
                    ? `（${new Date(reminders.lastE3SyncAttemptAt).toLocaleString('zh-TW')}）`
                    : ''}
                  {reminders.lastE3SyncError ? `：${reminders.lastE3SyncError}` : ''}
                  。不影響現有排程，可稍後再按「同步 E3」重試。
                </span>
              ) : reminders.lastE3SyncAt ? (
                <>
                  上次同步：{new Date(reminders.lastE3SyncAt).toLocaleString('zh-TW')}
                  。已存訂閱網址時，開頁會自動同步（30 分鐘內不重複拉取）。
                </>
              ) : (
                <>貼上訂閱網址並同步一次後，之後開頁會自動同步（30 分鐘內不重複拉取）。</>
              )}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>路径：E3 首页 → 行事历 → 汇出日历 → 取得行事历网址</span>
              <button
                type="button"
                onClick={() => e3FileRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                上传 E3 .ics 档
              </button>
              <input
                ref={e3FileRef}
                type="file"
                accept=".ics,text/calendar"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') onImportE3IcsText(reader.result);
                  };
                  reader.readAsText(file);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>
          </section>

          {/* Tucked-Away Collapsible Google Calendar Bar (Collapsed by default!) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <button
              type="button"
              onClick={() => setGoogleExpanded((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-xs font-medium text-slate-500 hover:bg-slate-50 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                {googleExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                其他日历导入：Google 日历同步（未使用可保持收起）
              </span>
              <span className="text-slate-400">{googleExpanded ? '收起' : '展开'}</span>
            </button>

            {googleExpanded && (
              <div className="px-4 pb-4 pt-1 space-y-2 border-t border-slate-100">
                <div className="flex gap-2">
                  <input
                    type="url"
                    placeholder="贴上 Google 日历 iCal 私密网址 (.ics)"
                    value={googleUrl}
                    onChange={(e) => setGoogleUrl(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleSyncGoogleUrl}
                    disabled={syncingGoogle}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    同步
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => gcalFileRef.current?.click()}
                  className="text-xs text-slate-600 hover:underline cursor-pointer"
                >
                  或上传 Google .ics 文件
                </button>
                <input
                  ref={gcalFileRef}
                  type="file"
                  accept=".ics,text/calendar"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === 'string') onImportGoogleIcsText(reader.result);
                    };
                    reader.readAsText(file);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>
            )}
          </div>

          {/* Quiet Data Utility Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={onExportIcs}
                className="inline-flex items-center gap-1 hover:text-blue-600 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                导出日历 (.ics)
              </button>
              <button onClick={handleExportJson} className="hover:text-blue-600 cursor-pointer">
                备份 JSON
              </button>
              <button
                onClick={() => jsonFileRef.current?.click()}
                className="hover:text-blue-600 cursor-pointer"
              >
                恢复备份
              </button>
              <input
                ref={jsonFileRef}
                type="file"
                accept="application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    if (typeof reader.result === 'string') onImportJson(reader.result);
                  };
                  reader.readAsText(file);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={onClearDemoContent}
                className="text-red-500 hover:underline cursor-pointer"
              >
                清空示例数据
              </button>
              <button onClick={onResetToDemo} className="hover:underline cursor-pointer">
                恢复演示
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

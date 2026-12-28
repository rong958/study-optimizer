import { useRef, useState } from 'react';
import {
  Briefcase,
  CalendarHeart,
  CalendarPlus,
  Clock,
  GraduationCap,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Utensils,
} from 'lucide-react';
import {
  AppState,
  ClassSlot,
  DayOfWeek,
  PersonalEvent,
  PersonalEventCategory,
  Subject,
  SubwayShift,
  UserRoutineSettings,
} from '../types/schedule';
import {
  addDays,
  formatDurationZh,
  formatShortDateZh,
  formatTimeRange,
  getDayOfWeek,
  WEEKDAY_NAMES_ZH,
  WEEKDAY_SHORT_ZH,
} from '../utils/date';

interface TimetableAndShiftsViewProps {
  state: AppState;
  todayDate: string;
  onAddSubwayShift: (shift: SubwayShift) => void;
  onDeleteSubwayShift: (id: string) => void;
  onAddPersonalEvent: (evt: PersonalEvent) => void;
  onDeletePersonalEvent: (id: string) => void;
  onImportGoogleIcsText: (icsText: string, sourceUrl?: string) => number;
  onShowToast: (msg: string) => void;
  onUpdateSettings: (updater: (prev: UserRoutineSettings) => UserRoutineSettings) => void;
  onAddClass: (cls: ClassSlot) => void;
  onDeleteClass: (id: string) => void;
  onClearClasses: () => void;
  onAddSubject: (subj: Subject) => void;
  onDeleteSubject: (id: string) => void;
}

const SUBWAY_PRESETS = [
  { label: '午班 11:00–16:00 (5h)', startMin: 660, endMin: 960 },
  { label: '下午班 13:00–17:30 (4.5h)', startMin: 780, endMin: 1050 },
  { label: '晚班 17:00–22:00 (5h)', startMin: 1020, endMin: 1320 },
  { label: '晚班 18:00–22:30 (4.5h)', startMin: 1080, endMin: 1350 },
];

const SUBJECT_COLORS = ['#2563EB', '#0D9488', '#7C3AED', '#D97706', '#DC2626', '#059669', '#DB2777'];

function timeStrToMin(val: string): number {
  const [h, m] = val.split(':').map(Number);
  return h * 60 + m;
}

export function TimetableAndShiftsView({
  state,
  todayDate,
  onAddSubwayShift,
  onDeleteSubwayShift,
  onAddPersonalEvent,
  onDeletePersonalEvent,
  onImportGoogleIcsText,
  onShowToast,
  onUpdateSettings,
  onAddClass,
  onDeleteClass,
  onClearClasses,
  onAddSubject,
  onDeleteSubject,
}: TimetableAndShiftsViewProps) {
  // Personal event & Google Calendar sync state
  const [evtTitle, setEvtTitle] = useState('');
  const [evtDate, setEvtDate] = useState(todayDate);
  const [evtStart, setEvtStart] = useState('18:30');
  const [evtEnd, setEvtEnd] = useState('20:30');
  const [evtCategory, setEvtCategory] = useState<PersonalEventCategory>('social');
  const [googleUrl, setGoogleUrl] = useState(state.reminders.googleIcsUrl ?? '');
  const [syncingGoogle, setSyncingGoogle] = useState(false);
  const icsFileRef = useRef<HTMLInputElement>(null);

  // Subway custom form state
  const [selectedSubwayDate, setSelectedSubwayDate] = useState(todayDate);
  const [customSubStart, setCustomSubStart] = useState('12:00');
  const [customSubEnd, setCustomSubEnd] = useState('17:00');

  // New class form state
  const [clsSubjectId, setClsSubjectId] = useState(state.subjects[0]?.id ?? '');
  const [clsDay, setClsDay] = useState<DayOfWeek>(1);
  const [clsStart, setClsStart] = useState('09:00');
  const [clsEnd, setClsEnd] = useState('11:00');
  const [clsLocation, setClsLocation] = useState('');

  // New subject form state
  const [subjName, setSubjName] = useState('');
  const [subjUnit, setSubjUnit] = useState('页');
  const [subjPace, setSubjPace] = useState(15);
  const [subjColor, setSubjColor] = useState(SUBJECT_COLORS[0]);

  const next14Days = Array.from({ length: 14 }, (_, i) => addDays(todayDate, i));
  const thisWeekSubwayCount = state.subwayShifts.filter(
    (s) => s.date >= todayDate && s.date < addDays(todayDate, 7)
  ).length;
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));

  const toggleCampusDay = (dow: DayOfWeek) => {
    onUpdateSettings((prev) => {
      const exists = prev.campusShift.daysOfWeek.includes(dow);
      const nextDays = exists
        ? prev.campusShift.daysOfWeek.filter((d) => d !== dow)
        : [...prev.campusShift.daysOfWeek, dow].sort();
      return {
        ...prev,
        campusShift: { ...prev.campusShift, daysOfWeek: nextDays },
      };
    });
  };

  const handleAddClass = (e: React.FormEvent) => {
    e.preventDefault();
    const s = timeStrToMin(clsStart);
    const en = timeStrToMin(clsEnd);
    if (!clsSubjectId || en <= s) return;
    onAddClass({
      id: `cls-${Date.now()}`,
      subjectId: clsSubjectId,
      dayOfWeek: clsDay,
      startMin: s,
      endMin: en,
      location: clsLocation.trim() || undefined,
    });
    setClsLocation('');
  };

  const handleAddSubject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjName.trim()) return;
    const newSubj: Subject = {
      id: `subj-${Date.now()}`,
      name: subjName.trim(),
      code: subjName.trim().slice(0, 4).toUpperCase(),
      color: subjColor,
      defaultUnit: subjUnit.trim() || '页',
      defaultUnitsPerHour: Math.max(1, subjPace),
    };
    onAddSubject(newSubj);
    if (!clsSubjectId) setClsSubjectId(newSubj.id);
    setSubjName('');
  };

  const handleAddPersonalEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const s = timeStrToMin(evtStart);
    const en = timeStrToMin(evtEnd);
    if (!evtTitle.trim() || en <= s) return;
    onAddPersonalEvent({
      id: `evt-${Date.now()}`,
      title: evtTitle.trim(),
      date: evtDate,
      startMin: s,
      endMin: en,
      category: evtCategory,
      source: 'manual',
    });
    setEvtTitle('');
  };

  const handleSyncGoogleUrl = async () => {
    const trimmed = googleUrl.trim();
    if (!trimmed.startsWith('https://calendar.google.com/calendar/ical/')) {
      onShowToast('请粘贴 Google 日历的 iCal 私密网址（以 https://calendar.google.com/calendar/ical/ 开头）');
      return;
    }
    setSyncingGoogle(true);
    try {
      const res = await fetch(`/api/google-ics?url=${encodeURIComponent(trimmed)}`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${res.status}`);
      }
      const icsText = await res.text();
      onImportGoogleIcsText(icsText, trimmed);
    } catch (err) {
      onShowToast(
        `直连拉取失败（${err instanceof Error ? err.message : '网络限制'}），可使用右侧「上传 .ics 文件」导入`
      );
    } finally {
      setSyncingGoogle(false);
    }
  };

  const handleIcsFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportGoogleIcsText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const upcomingEvents = (state.personalEvents ?? []).filter((e) => e.date >= todayDate);

  return (
    <div className="space-y-6">
      {/* SECTION 0: Personal Events & Google Calendar Sync */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CalendarHeart className="w-4 h-4 text-violet-600" />
              个人行程日历 & Google 日历同步（约饭 / 聚会 / 外出）
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              直接在这里排约饭外出，或一键同步 Google 日历；所有行程都会自动锁定时间并避开排学习（附带 15 分钟路程缓冲）。
            </p>
          </div>
          <span className="text-xs font-semibold px-3 py-1 rounded-full bg-violet-50 text-violet-800 self-start sm:self-center tabular-nums">
            未来已录入 {upcomingEvents.length} 条行程
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Manual Personal Event Quick Add */}
          <form
            onSubmit={handleAddPersonalEvent}
            className="rounded-xl bg-violet-50/50 border border-violet-200/70 p-3.5 space-y-2.5"
          >
            <div className="text-xs font-semibold text-violet-950">直接添加个人行程（约饭 / 外出）</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                placeholder="例如：和朋友吃晚饭"
                value={evtTitle}
                onChange={(e) => setEvtTitle(e.target.value)}
                className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
              />
              <select
                value={evtCategory}
                onChange={(e) => setEvtCategory(e.target.value as PersonalEventCategory)}
                className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
              >
                <option value="social">🍽️ 约饭聚会</option>
                <option value="errand">🏥 个人事务</option>
                <option value="activity">🎉 社团活动</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                value={evtDate}
                onChange={(e) => setEvtDate(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
              />
              <input
                type="time"
                value={evtStart}
                onChange={(e) => setEvtStart(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
              />
              <span className="text-slate-500">至</span>
              <input
                type="time"
                value={evtEnd}
                onChange={(e) => setEvtEnd(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white tabular-nums"
              />
              <button
                type="submit"
                className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                加入行程
              </button>
            </div>
          </form>

          {/* Google Calendar .ics Sync Card */}
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-blue-600" />
                同步 Google 日历（免重新输入）
              </span>
              {state.reminders.lastGoogleSyncAt && (
                <span className="text-[10px] text-emerald-700 font-medium">
                  已同步 · {state.reminders.lastGoogleSyncAt.slice(5, 16).replace('T', ' ')}
                </span>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="url"
                placeholder="粘贴 Google 日历「iCal 格式的私密网址」(.ics)"
                value={googleUrl}
                onChange={(e) => setGoogleUrl(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs min-w-0"
              />
              <button
                type="button"
                onClick={handleSyncGoogleUrl}
                disabled={syncingGoogle}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingGoogle ? 'animate-spin' : ''}`} />
                {syncingGoogle ? '拉取中' : '同步'}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                获取位置：Google 日历网页版 → 左侧日历「设置和共享」→「iCal 格式的私密网址」
              </span>
              <button
                type="button"
                onClick={() => icsFileRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-slate-400 text-slate-700 font-semibold shrink-0 cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                或导入 .ics 文件
              </button>
              <input
                ref={icsFileRef}
                type="file"
                accept=".ics,text/calendar"
                onChange={handleIcsFileUpload}
                className="hidden"
              />
            </div>
          </div>
        </div>

        {/* Upcoming Personal & Google Events List */}
        {upcomingEvents.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {upcomingEvents.slice(0, 14).map((ev) => (
              <div
                key={ev.id}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-violet-50 border border-violet-200/80 text-xs"
              >
                <span className="font-semibold text-violet-900">
                  {ev.source === 'google_ics' ? '📅' : '🍽️'} {ev.title}
                </span>
                <span className="text-violet-700 tabular-nums">
                  {ev.date.slice(5)} {formatTimeRange(ev.startMin, ev.endMin)}
                </span>
                {ev.source === 'google_ics' && (
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-white text-blue-700 border border-blue-200">
                    Google
                  </span>
                )}
                <button
                  onClick={() => onDeletePersonalEvent(ev.id)}
                  className="text-violet-400 hover:text-red-600 cursor-pointer"
                  title="删除行程"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION A: Subway Flexible Weekly Shift Quick Picker */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Utensils className="w-4 h-4 text-slate-700" />
              Subway 每周弹性排班（完全不能看书 · 自动留 45 分钟回血）
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              每周排班表出来后，选中日期点一下预设班次即可录入，整周学习计划实时重算。
            </p>
          </div>
          <span className="text-xs font-semibold px-3 py-1 rounded-full bg-slate-100 text-slate-700 self-start sm:self-center tabular-nums">
            未来 7 天已排 {thisWeekSubwayCount} 节 Subway（通常 2–3 节）
          </span>
        </div>

        {/* 14-day quick selector */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {next14Days.map((date) => {
            const shifts = state.subwayShifts.filter((s) => s.date === date);
            const selected = selectedSubwayDate === date;
            const dow = getDayOfWeek(date);
            const hasCampus = state.settings.campusShift.daysOfWeek.includes(dow);
            return (
              <div
                key={date}
                onClick={() => setSelectedSubwayDate(date)}
                className={`rounded-xl border p-2.5 transition-all cursor-pointer ${
                  selected
                    ? 'border-blue-500 bg-blue-50/40 ring-2 ring-blue-500/20'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">
                    {date.slice(5)} {WEEKDAY_NAMES_ZH[dow]}
                  </span>
                  {hasCampus && (
                    <span className="text-[10px] text-amber-700 font-medium">工读</span>
                  )}
                </div>
                {shifts.length === 0 ? (
                  <div className="text-[11px] text-slate-400 mt-2">无 Subway 班</div>
                ) : (
                  <div className="mt-1.5 space-y-1">
                    {shifts.map((sh) => (
                      <div
                        key={sh.id}
                        className="flex items-center justify-between gap-1 bg-slate-700 text-white rounded-md px-1.5 py-0.5 text-[10px] tabular-nums"
                      >
                        <span className="truncate">{formatTimeRange(sh.startMin, sh.endMin)}</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSubwayShift(sh.id);
                          }}
                          className="text-slate-300 hover:text-red-300 cursor-pointer"
                          title="删除此班次"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* One-Click Preset Bar for Selected Date */}
        <div className="bg-slate-50 rounded-xl p-3.5 space-y-3 border border-slate-200/70">
          <div className="text-xs font-semibold text-slate-700">
            给 <span className="text-blue-700">{formatShortDateZh(selectedSubwayDate, todayDate)}</span>{' '}
            一键添加 Subway 班次：
          </div>
          <div className="flex flex-wrap gap-2">
            {SUBWAY_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() =>
                  onAddSubwayShift({
                    id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    date: selectedSubwayDate,
                    startMin: p.startMin,
                    endMin: p.endMin,
                    note: p.label,
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-400 text-xs font-medium text-slate-800 shadow-2xs cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-blue-600" />
                {p.label}
              </button>
            ))}
          </div>

          {/* Custom time add */}
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-slate-500">或自定义时段：</span>
            <input
              type="time"
              value={customSubStart}
              onChange={(e) => setCustomSubStart(e.target.value)}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white tabular-nums"
            />
            <span>至</span>
            <input
              type="time"
              value={customSubEnd}
              onChange={(e) => setCustomSubEnd(e.target.value)}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white tabular-nums"
            />
            <button
              type="button"
              onClick={() => {
                const s = timeStrToMin(customSubStart);
                const e = timeStrToMin(customSubEnd);
                if (e <= s) return;
                onAddSubwayShift({
                  id: `sub-${Date.now()}`,
                  date: selectedSubwayDate,
                  startMin: s,
                  endMin: e,
                  note: '自定义 Subway 班',
                });
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-medium cursor-pointer"
            >
              添加到该日
            </button>
          </div>
        </div>
      </section>

      {/* SECTION B: Campus Work-Study (Fixed 3 Days 17:00-23:00 + OR Absorption Caps) */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-amber-600" />
              校内工读固定排班（17:00–23:00 · 智能吸收中小作业 / 穿插看书）
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              固定每周 3 天，求解器会优先把中低难度作业塞进工读顺手做完，省下课余时间攻克考试。
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-600">每周固定工读日（点选切换）：</div>
            <div className="flex gap-1.5">
              {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((dow) => {
                const active = state.settings.campusShift.daysOfWeek.includes(dow);
                return (
                  <button
                    key={dow}
                    type="button"
                    onClick={() => toggleCampusDay(dow)}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-500 text-white border-amber-600 shadow-2xs'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    周{WEEKDAY_SHORT_ZH[dow]}
                  </button>
                );
              })}
            </div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              当前固定班次时间：
              <span className="font-semibold text-slate-800 tabular-nums">
                {formatTimeRange(
                  state.settings.campusShift.startMin,
                  state.settings.campusShift.endMin
                )}
              </span>
            </div>
          </div>

          <div className="space-y-3 bg-amber-50/60 border border-amber-200/70 rounded-xl p-3.5">
            <div>
              <div className="flex justify-between text-xs font-medium text-amber-950">
                <span>单次工读有效看书上限</span>
                <span className="tabular-nums font-bold">
                  {formatDurationZh(state.settings.campusShift.readingCapMin)}
                </span>
              </div>
              <input
                type="range"
                min={45}
                max={120}
                step={15}
                value={state.settings.campusShift.readingCapMin}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    campusShift: { ...prev.campusShift, readingCapMin: Number(e.target.value) },
                  }))
                }
                className="w-full accent-amber-600 mt-1"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-amber-950">
                <span>可顺手清空的中小作业上限</span>
                <span className="tabular-nums font-bold">
                  {formatDurationZh(state.settings.campusShift.homeworkAbsorbCapMin)}
                </span>
              </div>
              <input
                type="range"
                min={60}
                max={150}
                step={15}
                value={state.settings.campusShift.homeworkAbsorbCapMin}
                onChange={(e) =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    campusShift: {
                      ...prev.campusShift,
                      homeworkAbsorbCapMin: Number(e.target.value),
                    },
                  }))
                }
                className="w-full accent-amber-600 mt-1"
              />
            </div>
          </div>
        </div>
      </section>

      {/* SECTION C: Weekly Class Timetable + Subjects */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Weekly Classes */}
        <section className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-blue-600" />
                每周课表（正式课表定下后随时录入/修改）
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                只要某天 12:00 前有课，系统自动锁死该日早课前全部时段不排看书。
              </p>
            </div>
            {state.classes.length > 0 && (
              <button
                type="button"
                onClick={onClearClasses}
                className="text-xs text-slate-500 hover:text-red-600 underline cursor-pointer"
              >
                清空全部课表
              </button>
            )}
          </div>

          {/* Add Class Form */}
          <form
            onSubmit={handleAddClass}
            className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200/70"
          >
            <select
              value={clsSubjectId}
              onChange={(e) => setClsSubjectId(e.target.value)}
              className="col-span-2 px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium"
            >
              {state.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={clsDay}
              onChange={(e) => setClsDay(Number(e.target.value) as DayOfWeek)}
              className="px-2 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium"
            >
              {([1, 2, 3, 4, 5, 6, 0] as DayOfWeek[]).map((d) => (
                <option key={d} value={d}>
                  {WEEKDAY_NAMES_ZH[d]}
                </option>
              ))}
            </select>

            <input
              type="time"
              value={clsStart}
              onChange={(e) => setClsStart(e.target.value)}
              className="px-2 py-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
            />
            <input
              type="time"
              value={clsEnd}
              onChange={(e) => setClsEnd(e.target.value)}
              className="px-2 py-2 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
            />

            <button
              type="submit"
              className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              添加
            </button>
          </form>

          {/* Class List */}
          {state.classes.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">
              当前课表为空（所有工作日默认按「无早课 · 13:00 后开始学习」排程）
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {[...state.classes]
                .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMin - b.startMin)
                .map((cls) => {
                  const subj = subjectMap.get(cls.subjectId);
                  return (
                    <div key={cls.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: subj?.color ?? '#2563EB' }}
                        />
                        <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                          {WEEKDAY_NAMES_ZH[cls.dayOfWeek]}
                        </span>
                        <span className="text-xs font-medium text-slate-800 tabular-nums shrink-0">
                          {formatTimeRange(cls.startMin, cls.endMin)}
                        </span>
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {subj?.name ?? '未知科目'}
                        </span>
                        {cls.startMin < state.settings.morningClassCutoffMin && (
                          <span className="hidden sm:inline text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                            触发早课前保护
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => onDeleteClass(cls.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        title="删除课程"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
            </div>
          )}
        </section>

        {/* Subjects & Reading Pace */}
        <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">科目与阅读速率</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              用于将「页数 / 份讲义 / 题量」自动换算为学习时长。
            </p>
          </div>

          <form onSubmit={handleAddSubject} className="space-y-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200/70">
            <input
              type="text"
              placeholder="新增科目名称（如：概率论）"
              value={subjName}
              onChange={(e) => setSubjName(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="单位 (页/份/题)"
                value={subjUnit}
                onChange={(e) => setSubjUnit(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
              />
              <input
                type="number"
                min={1}
                max={200}
                value={subjPace}
                onChange={(e) => setSubjPace(Number(e.target.value))}
                title="每小时完成单位数"
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs tabular-nums"
              />
            </div>
            <div className="flex items-center justify-between">
              <div className="flex gap-1.5">
                {SUBJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setSubjColor(c)}
                    className={`w-5 h-5 rounded-full cursor-pointer ${
                      subjColor === c ? 'ring-2 ring-offset-1 ring-slate-800' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-medium cursor-pointer"
              >
                添加科目
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {state.subjects.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-100 bg-slate-50/50"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: s.color }}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-800 truncate">{s.name}</div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      参考速率：{s.defaultUnitsPerHour} {s.defaultUnit}/小时
                    </div>
                  </div>
                </div>
                {state.subjects.length > 1 && (
                  <button
                    onClick={() => onDeleteSubject(s.id)}
                    className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

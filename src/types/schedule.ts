export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sun, 1 = Mon, ..., 6 = Sat

export type TaskType = 'homework' | 'exam';
export type TaskDifficulty = 'easy' | 'medium' | 'hard';
export type BlockVenue = 'free' | 'campus_homework' | 'campus_reading';
export type PersonalEventCategory = 'social' | 'errand' | 'activity' | 'google';

export interface Subject {
  id: string;
  name: string;
  code: string;
  color: string;
  defaultUnit: string;
  defaultUnitsPerHour: number;
  /** Subject difficulty multiplier: 0.7 (easy/GE), 1.0 (normal), 1.4 (hard core) */
  difficultyMultiplier?: number;
}

export interface ClassSlot {
  id: string;
  subjectId: string;
  dayOfWeek: DayOfWeek;
  startMin: number;
  endMin: number;
  location?: string;
}

export interface CampusShiftConfig {
  enabled: boolean;
  daysOfWeek: DayOfWeek[];
  startMin: number;
  endMin: number;
  readingCapMin: number;
  homeworkAbsorbCapMin: number;
  dateOverrides: Record<string, { disabled?: boolean; startMin?: number; endMin?: number }>;
}

export interface SubwayShift {
  id: string;
  date: string; // YYYY-MM-DD
  startMin: number;
  endMin: number;
  note?: string;
}

/** Editable preset shift window ("預排"); tapping one adds a SubwayShift. */
export interface SubwayPreset {
  id: string;
  startMin: number;
  endMin: number;
}

export interface PersonalEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startMin: number;
  endMin: number;
  category: PersonalEventCategory;
  source: 'manual' | 'google_ics';
  location?: string;
  allDay?: boolean;
}

/** Fully customizable weekly blocked/outing interval (supports same-day or cross-day like Sat 19:30 -> Sun 19:00) */
export interface WeeklyLockoutRule {
  id: string;
  label: string;
  enabled: boolean;
  startDayOfWeek: DayOfWeek;
  startMin: number;
  endDayOfWeek: DayOfWeek;
  endMin: number;
}

export interface EmailReminderConfig {
  recipientEmail: string;
  dailySendHour: number;
  dailySendMin: number;
  browserNotificationsEnabled: boolean;
  emailJsServiceId: string;
  emailJsTemplateId: string;
  emailJsPublicKey: string;
  googleIcsUrl: string;
  lastGoogleSyncAt?: string;
  e3IcsUrl: string;
  /** Last successful E3 sync (ISO timestamp) */
  lastE3SyncAt?: string;
  /** Last E3 sync attempt, success or failure — drives auto-sync throttling */
  lastE3SyncAttemptAt?: string;
  lastE3SyncStatus?: 'success' | 'error';
  /** Sanitized failure reason; never contains the subscription URL/token */
  lastE3SyncError?: string;
}

/** Dynamic time-of-day willingness efficiency (0 = won't study, 0.6 = light, 1.0 = prime focus) */
export interface StudyWillingnessWindows {
  morning: number; // 08:00–12:00 (default 0)
  afternoon: number; // 12:00–18:00 (default 1.0)
  evening: number; // 18:00–23:00 (default 1.0)
  lateNight: number; // 23:00–01:00+ (default 0.7)
}

export interface UserRoutineSettings {
  sleepTimeMin: number;
  latestStudyMin: number;
  noMorningClassStartMin: number;
  morningClassCutoffMin: number;
  postClassBreakMin: number;
  postSubwayRecoveryMin: number;
  postEventBufferMin: number;
  /** User-customizable daily meal/errand buffer deducted from free time (default 0, user chooses!) */
  dailyMealAndBreakMin: number;
  /** Dynamic willingness weights per part of day */
  studyWindows: StudyWillingnessWindows;
  comfortableDailyFreeStudyMin: number;
  hardMaxDailyFreeStudyMin: number;
  minSessionChunkMin: number;
  lowEnergyBaselineMin: number;
  defaultHomeworkLeadDays: number;
  defaultExamLeadDays: number;
  defaultExamMinPrepDays: number;
  /** Fully customizable weekly outing / unavailable time rules (replaces hardcoded Sat/Sun) */
  weeklyLockouts: WeeklyLockoutRule[];
  campusShift: CampusShiftConfig;
  /** User-editable Subway preset shift windows (see utils/subwayPresets) */
  subwayPresets: SubwayPreset[];
}

export interface StudyTask {
  id: string;
  title: string;
  type: TaskType;
  subjectId: string;
  coupledSubjectIds: string[];
  examMultiplier: number;
  baseEffectiveMin: number;
  completedEffectiveMin: number;
  dueDate: string;
  dueTimeMin: number;
  leadDays: number;
  minPrepDays: number;
  difficulty: TaskDifficulty;
  allowCampusWork: boolean;
  unitLabel: string;
  totalUnits: number;
  completedUnits: number;
  notes?: string;
  completed?: boolean;
  source?: 'manual' | 'nycu_e3';
  externalUid?: string;
}

export interface DailyOverride {
  date: string;
  lowEnergyMode: boolean;
  lowEnergyCapMin?: number;
}

export interface StudyLog {
  id: string;
  taskId: string;
  date: string;
  timestamp: string;
  effectiveMin: number;
  unitsDone: number;
  venue: 'free' | 'campus';
  note?: string;
}

export interface TimeInterval {
  startMin: number;
  endMin: number;
  kind:
    | 'class'
    | 'subway'
    | 'subway_recovery'
    | 'campus_shift'
    | 'personal_event'
    | 'weekend_lock'
    | 'sleep_rule'
    | 'free';
  label: string;
  metaId?: string;
}

export interface ScheduledBlock {
  id: string;
  taskId: string;
  date: string;
  startMin: number;
  endMin: number;
  venue: BlockVenue;
  effectiveMin: number;
  targetUnits?: number;
  unitLabel?: string;
  unitRangeLabel?: string;
  reasonTag: string;
  isLowEnergyReduced?: boolean;
}

export interface DaySummary {
  date: string;
  dayOfWeek: DayOfWeek;
  hasMorningClass: boolean;
  hasCampusShift: boolean;
  campusShiftInterval?: { startMin: number; endMin: number };
  campusUsedMin: number;
  campusAbsorbedHomeworkId?: string;
  subwayShifts: SubwayShift[];
  personalEvents: PersonalEvent[];
  weeklyLockoutsActive: Array<{ id: string; label: string; startMin: number; endMin: number }>;
  classes: ClassSlot[];
  isWeekendLockedPartial: boolean;
  lowEnergyMode: boolean;
  totalAvailableFreeMin: number;
  scheduledFreeMin: number;
  scheduledCampusEffectiveMin: number;
  freeIntervals: TimeInterval[];
  blockedIntervals: TimeInterval[];
  overloadLevel: 'normal' | 'tight' | 'overload';
}

export interface TaskScheduleSummary {
  taskId: string;
  requiredTotalEffectiveMin: number;
  remainingEffectiveMin: number;
  scheduledEffectiveMin: number;
  deficitMin: number;
  scheduledDistinctDays: number;
  requiredMinPrepDays: number;
  campusAbsorbed: boolean;
  sameDayCollisionWith: string[];
  windowStartDate: string;
  windowAvailableFreeMin: number;
  windowAvailableCampusMin: number;
  /** Competing work from other tasks due on or before this task's deadline (prevents double counting!) */
  competingTasksMin: number;
  /** True Net Slack = (availableFree + availableCampus) - remainingWork - competingTasks */
  slackMin: number;
  /** Backward-CPM Latest Start Date ("最晚必须动手日") YYYY-MM-DD */
  latestStartDate: string;
  /** Risk traffic light based on Net Slack & Latest Start Date */
  riskLevel: 'safe' | 'warn' | 'danger';
}

export interface DiagnosticAlert {
  id: string;
  severity: 'error' | 'warning' | 'info';
  code:
    | 'INFEASIBLE_DEFICIT'
    | 'EXAM_DAYS_SHORT'
    | 'SAME_DAY_EXAM_COLLISION'
    | 'PEAK_OVERLOAD'
    | 'LOW_ENERGY_ACTIVE'
    | 'OPTIMAL';
  title: string;
  detail: string;
  suggestion: string;
  taskIds: string[];
  deficitMin?: number;
  bottleneckDates?: string[];
}

export interface ScheduleSolution {
  status: 'optimal' | 'tight' | 'infeasible';
  generatedAt: string;
  todayDate: string;
  horizonDays: number;
  blocks: ScheduledBlock[];
  daySummaries: Record<string, DaySummary>;
  taskSummaries: Record<string, TaskScheduleSummary>;
  diagnostics: DiagnosticAlert[];
  metrics: {
    totalScheduledEffectiveMin: number;
    totalDeficitMin: number;
    maxDailyFreeMin: number;
    averageDailyFreeMin: number;
    campusAbsorbedHomeworkCount: number;
    campusEffectiveMinUsed: number;
    /** Next 7 days real net usable free study minutes (after classes, shifts, meals & willingness) */
    next7DaysNetFreeMin: number;
    /** Next 7 days usable campus study minutes */
    next7DaysCampusMin: number;
    solveTimeMs: number;
  };
}

export interface AppState {
  version: number;
  settings: UserRoutineSettings;
  subjects: Subject[];
  classes: ClassSlot[];
  subwayShifts: SubwayShift[];
  personalEvents: PersonalEvent[];
  tasks: StudyTask[];
  dailyOverrides: Record<string, DailyOverride>;
  /** Dates explicitly marked "没做 / 往后拖" per taskId -> solver defers work past those dates */
  skippedTaskDates?: Record<string, string[]>;
  logs: StudyLog[];
  reminders: EmailReminderConfig;
}

export interface DeferralImpactReport {
  taskId: string;
  referenceDate: string;
  daysLeftFromRef: number;
  availableFreeFromRefMin: number;
  availableCampusFromRefMin: number;
  netSlackFromRefMin: number;
  severity: 'safe' | 'quality_drop' | 'collision';
  affectedTaskTitles: string[];
  peakLoadBeforeMin: number;
  peakLoadAfterMin: number;
  deficitAfterMin: number;
  summary: string;
}

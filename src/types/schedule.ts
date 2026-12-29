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
  lastE3SyncAt?: string;
}

export interface UserRoutineSettings {
  sleepTimeMin: number;
  latestStudyMin: number;
  noMorningClassStartMin: number;
  morningClassCutoffMin: number;
  postClassBreakMin: number;
  postSubwayRecoveryMin: number;
  postEventBufferMin: number;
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
  slackMin: number;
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
  logs: StudyLog[];
  reminders: EmailReminderConfig;
}

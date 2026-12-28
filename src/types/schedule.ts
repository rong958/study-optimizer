export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sun, 1 = Mon, ..., 6 = Sat

export type TaskType = 'homework' | 'exam';
export type TaskDifficulty = 'easy' | 'medium' | 'hard';
export type BlockVenue = 'free' | 'campus_homework' | 'campus_reading';
export type PersonalEventCategory = 'social' | 'errand' | 'activity' | 'google';

export interface Subject {
  id: string;
  name: string;
  code: string;
  color: string; // Hex accent color
  defaultUnit: string; // e.g., '页', '份 PPT', '章', '题'
  defaultUnitsPerHour: number; // e.g., 15 pages/hour
}

export interface ClassSlot {
  id: string;
  subjectId: string;
  dayOfWeek: DayOfWeek;
  startMin: number; // Minutes from 00:00 (e.g., 540 = 09:00)
  endMin: number;
  location?: string;
}

export interface CampusShiftConfig {
  daysOfWeek: DayOfWeek[]; // e.g., [1, 3, 5] (Mon, Wed, Fri)
  startMin: number; // Default 1020 (17:00)
  endMin: number; // Default 1380 (23:00)
  readingCapMin: number; // Default 75 (1h 15m effective focused reading)
  homeworkAbsorbCapMin: number; // Default 90 (1.5h non-hard HW absorbed in full)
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
  startMin: number; // Minutes from 00:00 (can exceed 1440 for late night)
  endMin: number;
  category: PersonalEventCategory;
  source: 'manual' | 'google_ics';
  location?: string;
  allDay?: boolean;
}

export interface EmailReminderConfig {
  recipientEmail: string;
  dailySendHour: number; // Default 12 (12:30 before 13:00 study start)
  browserNotificationsEnabled: boolean;
  // Optional EmailJS credentials for direct in-browser real email sending
  emailJsServiceId: string;
  emailJsTemplateId: string;
  emailJsPublicKey: string;
  googleIcsUrl: string;
  lastGoogleSyncAt?: string;
}

export interface WeekendLockoutConfig {
  enabled: boolean;
  startDayOfWeek: DayOfWeek; // Default 6 (Sat)
  startMin: number; // Default 1170 (19:30)
  endDayOfWeek: DayOfWeek; // Default 0 (Sun)
  endMin: number; // Default 1140 (19:00)
}

export interface UserRoutineSettings {
  sleepTimeMin: number; // Default 1530 (01:30 next day)
  latestStudyMin: number; // Default 1500 (01:00 next day)
  noMorningClassStartMin: number; // Default 780 (13:00)
  morningClassCutoffMin: number; // Default 720 (12:00) — morning class blocks all pre-class study
  postClassBreakMin: number; // Default 30
  postSubwayRecoveryMin: number; // Default 45
  postEventBufferMin: number; // Default 15 (commute/transition buffer after hangouts/events)
  comfortableDailyFreeStudyMin: number; // Default 150 (2.5h)
  hardMaxDailyFreeStudyMin: number; // Default 270 (4.5h)
  minSessionChunkMin: number; // Default 45
  lowEnergyBaselineMin: number; // Default 30
  weekendLockout: WeekendLockoutConfig;
  campusShift: CampusShiftConfig;
}

export interface StudyTask {
  id: string;
  title: string;
  type: TaskType;
  subjectId: string;
  coupledSubjectIds: string[]; // Additional subjects for combined exam (1.5x–2.0x)
  examMultiplier: number; // 1.0 normal, 1.5–2.0 when multiple subjects share exam
  baseEffectiveMin: number; // Effective minutes before multiplier
  completedEffectiveMin: number; // Completed effective minutes
  dueDate: string; // YYYY-MM-DD
  dueTimeMin: number; // Default 1439 for HW, or exam start time like 540 (09:00)
  leadDays: number; // Default 7 for HW, 14 for exam
  minPrepDays: number; // Default 1 for HW, 3 for exam (2–5)
  difficulty: TaskDifficulty;
  allowCampusWork: boolean; // Can be placed inside Campus Work-Study shift
  unitLabel: string; // e.g. '页', '份 PPT', '题'
  totalUnits: number; // 0 if pure time tracking
  completedUnits: number;
  notes?: string;
  completed?: boolean;
}

export interface DailyOverride {
  date: string; // YYYY-MM-DD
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
  date: string; // Study-day date YYYY-MM-DD
  startMin: number; // Can be >= 1440 for 00:00–01:00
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
  // Exact time-budget metrics for deadline awareness & Email reminders
  windowAvailableFreeMin: number; // Total free study minutes remaining before due date
  windowAvailableCampusMin: number; // Total eligible campus work study minutes before due date
  slackMin: number; // Spare usable budget before deadline (can be negative if overbooked!)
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

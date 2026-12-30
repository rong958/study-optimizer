import { AppState, UserRoutineSettings } from '../types/schedule';
import { addDays, getCurrentStudyClock } from '../utils/date';
import { DEFAULT_SUBWAY_PRESETS } from '../utils/subwayPresets';

export const DEFAULT_ROUTINE_SETTINGS: UserRoutineSettings = {
  sleepTimeMin: 1530, // 01:30 next day
  latestStudyMin: 1500, // 01:00 next day
  noMorningClassStartMin: 780, // 13:00
  morningClassCutoffMin: 720, // 12:00
  postClassBreakMin: 30,
  postSubwayRecoveryMin: 45,
  postEventBufferMin: 15,
  dailyMealAndBreakMin: 0, // User customizes freely in Rules (no forced hardcoded meal times!)
  studyWindows: {
    morning: 0, // 08:00–12:00 (user confirmed doesn't study in morning, dynamically adjustable!)
    afternoon: 1, // 12:00–18:00
    evening: 1, // 18:00–23:00
    lateNight: 0.7, // 23:00–01:00+
  },
  comfortableDailyFreeStudyMin: 150, // 2.5h
  hardMaxDailyFreeStudyMin: 270, // 4.5h
  minSessionChunkMin: 45,
  lowEnergyBaselineMin: 30,
  defaultHomeworkLeadDays: 7,
  defaultExamLeadDays: 14,
  defaultExamMinPrepDays: 3,
  // Fully customizable weekly rules (user can change days, times, disable, or add new ones!)
  weeklyLockouts: [
    {
      id: 'rule-weekly-outing',
      label: '每周外出',
      enabled: true,
      startDayOfWeek: 6, // Saturday
      startMin: 1170, // 19:30
      endDayOfWeek: 0, // Sunday
      endMin: 1140, // 19:00
    },
  ],
  campusShift: {
    enabled: true,
    daysOfWeek: [1, 3, 5],
    startMin: 1020, // 17:00
    endMin: 1380, // 23:00
    readingCapMin: 75,
    homeworkAbsorbCapMin: 90,
    dateOverrides: {},
  },
  subwayPresets: DEFAULT_SUBWAY_PRESETS.map((p) => ({ ...p })),
};

export function createInitialAppState(baseTodayDate?: string): AppState {
  const today = baseTodayDate ?? getCurrentStudyClock().studyDate;

  return {
    version: 2,
    settings: structuredClone(DEFAULT_ROUTINE_SETTINGS),
    subjects: [
      {
        id: 'subj-or',
        name: '运筹学',
        code: 'OR201',
        color: '#2563EB',
        defaultUnit: '页',
        defaultUnitsPerHour: 15,
        difficultyMultiplier: 1.4,
      },
      {
        id: 'subj-stat',
        name: '统计学',
        code: 'STAT102',
        color: '#0D9488',
        defaultUnit: '份讲义',
        defaultUnitsPerHour: 1,
        difficultyMultiplier: 1.4,
      },
      {
        id: 'subj-econ',
        name: '经济学原理',
        code: 'ECON101',
        color: '#7C3AED',
        defaultUnit: '页',
        defaultUnitsPerHour: 20,
        difficultyMultiplier: 1.0,
      },
      {
        id: 'subj-acct',
        name: '会计学',
        code: 'ACCT105',
        color: '#D97706',
        defaultUnit: '题',
        defaultUnitsPerHour: 10,
        difficultyMultiplier: 1.0,
      },
    ],
    classes: [
      { id: 'cls-1', subjectId: 'subj-or', dayOfWeek: 1, startMin: 540, endMin: 660 },
      { id: 'cls-2', subjectId: 'subj-stat', dayOfWeek: 2, startMin: 600, endMin: 720 },
      { id: 'cls-3', subjectId: 'subj-econ', dayOfWeek: 3, startMin: 840, endMin: 960 },
      { id: 'cls-4', subjectId: 'subj-acct', dayOfWeek: 4, startMin: 540, endMin: 690 },
    ],
    subwayShifts: [
      { id: 'sub-1', date: addDays(today, 1), startMin: 780, endMin: 1080, note: 'Subway 5h' },
      { id: 'sub-2', date: addDays(today, 3), startMin: 1020, endMin: 1290, note: 'Subway 4.5h' },
      { id: 'sub-3', date: addDays(today, 6), startMin: 720, endMin: 990, note: 'Subway 4.5h' },
    ],
    personalEvents: [],
    tasks: [
      {
        id: 'task-hw-1',
        title: '线性规划作业 #3',
        type: 'homework',
        subjectId: 'subj-or',
        coupledSubjectIds: [],
        examMultiplier: 1,
        baseEffectiveMin: 75,
        completedEffectiveMin: 0,
        dueDate: addDays(today, 3),
        dueTimeMin: 1439,
        leadDays: 7,
        minPrepDays: 1,
        difficulty: 'medium',
        allowCampusWork: true,
        unitLabel: '题',
        totalUnits: 6,
        completedUnits: 0,
      },
      {
        id: 'task-hw-2',
        title: '统计数据分析报告',
        type: 'homework',
        subjectId: 'subj-stat',
        coupledSubjectIds: [],
        examMultiplier: 1,
        baseEffectiveMin: 180,
        completedEffectiveMin: 30,
        dueDate: addDays(today, 5),
        dueTimeMin: 1439,
        leadDays: 7,
        minPrepDays: 1,
        difficulty: 'hard',
        allowCampusWork: false,
        unitLabel: '部分',
        totalUnits: 6,
        completedUnits: 1,
      },
      {
        id: 'task-exam-1',
        title: '期中联考：运筹 + 统计',
        type: 'exam',
        subjectId: 'subj-or',
        coupledSubjectIds: ['subj-stat'],
        examMultiplier: 1.75,
        baseEffectiveMin: 240,
        completedEffectiveMin: 45,
        dueDate: addDays(today, 10),
        dueTimeMin: 540,
        leadDays: 14,
        minPrepDays: 3,
        difficulty: 'hard',
        allowCampusWork: true,
        unitLabel: '页',
        totalUnits: 110,
        completedUnits: 12,
      },
      {
        id: 'task-exam-2',
        title: '经济学原理小测',
        type: 'exam',
        subjectId: 'subj-econ',
        coupledSubjectIds: [],
        examMultiplier: 1,
        baseEffectiveMin: 180,
        completedEffectiveMin: 0,
        dueDate: addDays(today, 11),
        dueTimeMin: 600,
        leadDays: 14,
        minPrepDays: 3,
        difficulty: 'medium',
        allowCampusWork: true,
        unitLabel: '章',
        totalUnits: 6,
        completedUnits: 0,
      },
    ],
    dailyOverrides: {},
    logs: [],
    reminders: {
      recipientEmail: 'schoolboy.1314520@gmail.com',
      dailySendHour: 12,
      dailySendMin: 30,
      browserNotificationsEnabled: false,
      emailJsServiceId: '',
      emailJsTemplateId: '',
      emailJsPublicKey: '',
      googleIcsUrl: '',
      e3IcsUrl: '',
    },
  };
}

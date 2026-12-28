import { AppState, UserRoutineSettings } from '../types/schedule';
import { addDays, getCurrentStudyClock } from '../utils/date';

export const DEFAULT_ROUTINE_SETTINGS: UserRoutineSettings = {
  sleepTimeMin: 1530, // 01:30 next day
  latestStudyMin: 1500, // 01:00 next day
  noMorningClassStartMin: 780, // 13:00 (user selected!)
  morningClassCutoffMin: 720, // 12:00 (morning class locks pre-class study)
  postClassBreakMin: 30,
  postSubwayRecoveryMin: 45,
  postEventBufferMin: 15,
  comfortableDailyFreeStudyMin: 150, // 2.5h gentle anti-procrastination daily cap
  hardMaxDailyFreeStudyMin: 270, // 4.5h stretch max
  minSessionChunkMin: 45, // Anti-fragmentation
  lowEnergyBaselineMin: 30, // 30-min minimal baseline on bad-state days
  weekendLockout: {
    enabled: true,
    startDayOfWeek: 6, // Saturday
    startMin: 1170, // 19:30
    endDayOfWeek: 0, // Sunday
    endMin: 1140, // 19:00 (user selected!)
  },
  campusShift: {
    daysOfWeek: [1, 3, 5], // Mon, Wed, Fri fixed 3 days
    startMin: 1020, // 17:00
    endMin: 1380, // 23:00
    readingCapMin: 75, // ~1h15m focused reading inside 6h shift
    homeworkAbsorbCapMin: 90, // Absorbs non-hard small/medium HW in full
    dateOverrides: {},
  },
};

export function createInitialAppState(baseTodayDate?: string): AppState {
  const today = baseTodayDate ?? getCurrentStudyClock().studyDate;

  return {
    version: 1,
    settings: structuredClone(DEFAULT_ROUTINE_SETTINGS),
    subjects: [
      {
        id: 'subj-or',
        name: '作业研究 / 运筹学',
        code: 'OR201',
        color: '#2563EB',
        defaultUnit: '页',
        defaultUnitsPerHour: 15,
      },
      {
        id: 'subj-stat',
        name: '统计学',
        code: 'STAT102',
        color: '#0D9488',
        defaultUnit: '份讲义',
        defaultUnitsPerHour: 1,
      },
      {
        id: 'subj-econ',
        name: '经济学原理',
        code: 'ECON101',
        color: '#7C3AED',
        defaultUnit: '页',
        defaultUnitsPerHour: 20,
      },
      {
        id: 'subj-acct',
        name: '会计学',
        code: 'ACCT105',
        color: '#D97706',
        defaultUnit: '题',
        defaultUnitsPerHour: 10,
      },
    ],
    // Sample editable classes (user noted timetable isn't finalized yet -> easy 1-click clear or edit)
    classes: [
      { id: 'cls-1', subjectId: 'subj-or', dayOfWeek: 1, startMin: 540, endMin: 720, location: '暂定示例 · 教学楼 A' },
      { id: 'cls-2', subjectId: 'subj-stat', dayOfWeek: 2, startMin: 600, endMin: 720, location: '暂定示例 · 理学楼' },
      { id: 'cls-3', subjectId: 'subj-econ', dayOfWeek: 3, startMin: 840, endMin: 960, location: '暂定示例 · 商学院' },
      { id: 'cls-4', subjectId: 'subj-acct', dayOfWeek: 4, startMin: 540, endMin: 690, location: '暂定示例 · 教学楼 B' },
    ],
    // Sample flexible Subway shifts (2–3 days/week, 4–5h each)
    subwayShifts: [
      { id: 'sub-1', date: addDays(today, 1), startMin: 780, endMin: 1080, note: 'Subway 5h 班' },
      { id: 'sub-2', date: addDays(today, 3), startMin: 1020, endMin: 1290, note: 'Subway 4.5h 晚班' },
      { id: 'sub-3', date: addDays(today, 6), startMin: 720, endMin: 990, note: 'Subway 4.5h 午班' },
    ],
    // Sample personal/social events (manual or synced from Google Calendar .ics)
    personalEvents: [
      {
        id: 'evt-sample-1',
        title: '约朋友吃晚饭（示例行程）',
        date: addDays(today, 1),
        startMin: 1140, // 19:00
        endMin: 1260, // 21:00
        category: 'social',
        source: 'manual',
      },
    ],
    tasks: [
      {
        id: 'task-hw-1',
        title: '线性规划建模作业 #3',
        type: 'homework',
        subjectId: 'subj-or',
        coupledSubjectIds: [],
        examMultiplier: 1,
        baseEffectiveMin: 75, // Small/medium HW -> Campus Work-Study can absorb it!
        completedEffectiveMin: 0,
        dueDate: addDays(today, 4),
        dueTimeMin: 1439,
        leadDays: 7,
        minPrepDays: 1,
        difficulty: 'medium',
        allowCampusWork: true,
        unitLabel: '题',
        totalUnits: 6,
        completedUnits: 0,
        notes: '中等题量，非常适合在 17:00–23:00 校内工读期间顺手做完',
      },
      {
        id: 'task-hw-2',
        title: '统计回归数据分析报告',
        type: 'homework',
        subjectId: 'subj-stat',
        coupledSubjectIds: [],
        examMultiplier: 1,
        baseEffectiveMin: 180, // Hard/large HW -> needs dedicated free slots
        completedEffectiveMin: 30,
        dueDate: addDays(today, 6),
        dueTimeMin: 1439,
        leadDays: 7,
        minPrepDays: 1,
        difficulty: 'hard',
        allowCampusWork: false,
        unitLabel: '部分',
        totalUnits: 6,
        completedUnits: 1,
        notes: '需要跑软件写代码，安排在课余专心时段',
      },
      {
        id: 'task-exam-1',
        title: '期中联考：运筹学 + 统计学（同场考试）',
        type: 'exam',
        subjectId: 'subj-or',
        coupledSubjectIds: ['subj-stat'],
        examMultiplier: 1.75, // 2 subjects same exam -> 1.75x multiplier!
        baseEffectiveMin: 240, // 4h base * 1.75 = 7h total!
        completedEffectiveMin: 45,
        dueDate: addDays(today, 11),
        dueTimeMin: 540, // 09:00 exam
        leadDays: 14,
        minPrepDays: 3, // At least 3 distinct days across 2 weeks!
        difficulty: 'hard',
        allowCampusWork: true, // Reading portions can use campus shift
        unitLabel: '页',
        totalUnits: 110,
        completedUnits: 12,
        notes: '两科同场考试，工作量自动按 1.75 倍计算，提前两周分散至少 3 天预备',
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
        dueDate: addDays(today, 12), // Adjacent to exam-1 -> triggers automatic staggering!
        dueTimeMin: 600,
        leadDays: 14,
        minPrepDays: 3,
        difficulty: 'medium',
        allowCampusWork: true,
        unitLabel: '章',
        totalUnits: 6,
        completedUnits: 0,
        notes: '紧挨着期中联考，系统会自动错峰排布避免考前撞车',
      },
    ],
    dailyOverrides: {},
    logs: [],
    reminders: {
      recipientEmail: '',
      dailySendHour: 12,
      browserNotificationsEnabled: false,
      emailJsServiceId: '',
      emailJsTemplateId: '',
      emailJsPublicKey: '',
      googleIcsUrl: '',
    },
  };
}

import { useEffect, useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  Copy,
  Download,
  ExternalLink,
  Mail,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { AppState, EmailReminderConfig, ScheduleSolution } from '../types/schedule';
import { diffDays, formatDurationZh } from '../utils/date';
import {
  buildDailyEmailDigest,
  buildMailtoUrl,
  sendViaEmailJs,
} from '../utils/emailDigest';
import { stripSecretsForExport } from '../utils/e3Sync';

interface RemindersModalProps {
  state: AppState;
  solution: ScheduleSolution;
  onUpdateReminders: (updater: (prev: EmailReminderConfig) => EmailReminderConfig) => void;
  onExportIcs: () => void;
  onShowToast: (msg: string) => void;
  onClose: () => void;
}

export function RemindersModal({
  state,
  solution,
  onUpdateReminders,
  onExportIcs,
  onShowToast,
  onClose,
}: RemindersModalProps) {
  const [tab, setTab] = useState<'preview' | 'setup'>('preview');
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const digest = buildDailyEmailDigest(state, solution);
  const { reminders } = state;
  const activeTasks = state.tasks
    .filter((t) => !t.completed && diffDays(solution.todayDate, t.dueDate) >= 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const handleCopyDigest = async () => {
    try {
      await navigator.clipboard.writeText(`${digest.subject}\n\n${digest.plainText}`);
      setCopied(true);
      onShowToast('已复制今日作业截止与剩余时间摘要');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onShowToast('复制失败，请手动选中复制');
    }
  };

  const handleSendEmailJs = async () => {
    setSendError(null);
    if (!reminders.recipientEmail.trim()) {
      setSendError('请先填写接收提醒的邮箱地址');
      return;
    }
    if (!reminders.emailJsServiceId || !reminders.emailJsTemplateId || !reminders.emailJsPublicKey) {
      setTab('setup');
      setSendError('请先在「自动提醒配置」填入 EmailJS 参数，或直接使用本机邮件客户端发送');
      return;
    }
    setSending(true);
    const res = await sendViaEmailJs({
      serviceId: reminders.emailJsServiceId,
      templateId: reminders.emailJsTemplateId,
      publicKey: reminders.emailJsPublicKey,
      toEmail: reminders.recipientEmail,
      digest,
    });
    setSending(false);
    if (res.ok) {
      onShowToast(`已成功发送提醒邮件至 ${reminders.recipientEmail}`);
    } else {
      setSendError(`发送失败：${res.error}`);
    }
  };

  const handleEnableBrowserNotif = async () => {
    if (!('Notification' in window)) {
      onShowToast('当前浏览器不支持桌面通知，建议使用 .ics 日历闹钟或 Email 提醒');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      onUpdateReminders((prev) => ({ ...prev, browserNotificationsEnabled: true }));
      new Notification('时序优排 · 提醒已开启', {
        body: '浏览器打开期间将在学习开始前 15 分钟自动通知你。',
      });
      onShowToast('已开启浏览器桌面通知');
    } else {
      onShowToast('通知权限被拒绝，可在浏览器地址栏左侧重新开启');
    }
  };

  const handleDownloadSnapshot = () => {
    // This snapshot may be committed to the repo for the email workflow, so
    // private calendar subscription URLs must never be included.
    const blob = new Blob([JSON.stringify(stripSecretsForExport(state), null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'schedule-snapshot.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onShowToast('已下载 schedule-snapshot.json（放入仓库 data/ 目录即可供每日自动邮件读取）');
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl shadow-xl overflow-hidden max-h-[92dvh] flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base">作业截止与 Email 提醒中心</h3>
              <p className="text-xs text-slate-500">
                实时计算每项作业还差多久、截止前还剩多少可用时间，并通过邮件或系统日历提醒你
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-100 bg-slate-50/50 flex gap-2">
          <button
            onClick={() => setTab('preview')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              tab === 'preview'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            今日邮件摘要与剩余时间雷达
          </button>
          <button
            onClick={() => setTab('setup')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              tab === 'setup'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
            }`}
          >
            自动发邮件 & 日历闹钟配置
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {tab === 'preview' ? (
            <>
              {/* Deadline & Remaining Usable Time Radar Table */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                  截止倒计时 & 剩余可用时间预算
                </div>
                {activeTasks.length === 0 ? (
                  <div className="text-xs text-slate-400 bg-slate-50 rounded-xl p-4 text-center">
                    暂无进行中的作业或考试
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-2 font-semibold">作业 / 考试</th>
                          <th className="px-3 py-2 font-semibold">截止倒计时</th>
                          <th className="px-3 py-2 font-semibold">还差工时</th>
                          <th className="px-3 py-2 font-semibold">截止前可用时间</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeTasks.map((t) => {
                          const sum = solution.taskSummaries[t.id];
                          const daysLeft = diffDays(solution.todayDate, t.dueDate);
                          const remWork = sum?.remainingEffectiveMin ?? 0;
                          const availFree = sum?.windowAvailableFreeMin ?? 0;
                          const availCampus = sum?.windowAvailableCampusMin ?? 0;
                          const tight = sum && sum.deficitMin >= 15;
                          return (
                            <tr key={t.id} className={tight ? 'bg-red-50/50' : ''}>
                              <td className="px-3 py-2.5 font-medium text-slate-800">{t.title}</td>
                              <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                                <span
                                  className={`font-semibold ${
                                    daysLeft <= 2
                                      ? 'text-red-600'
                                      : daysLeft <= 5
                                        ? 'text-amber-600'
                                        : 'text-slate-700'
                                  }`}
                                >
                                  剩 {daysLeft} 天
                                </span>
                                <span className="text-slate-400 ml-1">({t.dueDate.slice(5)})</span>
                              </td>
                              <td className="px-3 py-2.5 font-bold text-blue-700 tabular-nums whitespace-nowrap">
                                {formatDurationZh(remWork)}
                              </td>
                              <td className="px-3 py-2.5 tabular-nums">
                                <span className="font-semibold text-slate-800">
                                  {formatDurationZh(availFree)} 自由
                                </span>
                                {availCampus > 0 && (
                                  <span className="text-amber-700">
                                    {' '}
                                    + {formatDurationZh(availCampus)} 工读
                                  </span>
                                )}
                                {tight && (
                                  <div className="text-red-600 font-semibold">
                                    缺口 {formatDurationZh(sum.deficitMin)}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Quick Recipient Input */}
              <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
                <label className="flex-1 block">
                  <span className="text-xs font-medium text-slate-600 block mb-1">
                    接收提醒的 Email 地址
                  </span>
                  <input
                    type="email"
                    placeholder="your-email@gmail.com"
                    value={reminders.recipientEmail}
                    onChange={(e) =>
                      onUpdateReminders((prev) => ({ ...prev, recipientEmail: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
                  />
                </label>

                <a
                  href={buildMailtoUrl(reminders.recipientEmail, digest)}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  打开邮件 App 发送
                </a>

                <button
                  type="button"
                  onClick={handleSendEmailJs}
                  disabled={sending}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sending ? '发送中…' : '网页直发邮件'}
                </button>
              </div>

              {sendError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {sendError}
                </div>
              )}

              {/* Email Text Preview */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600">邮件正文预览</span>
                  <button
                    type="button"
                    onClick={handleCopyDigest}
                    className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline font-medium cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? '已复制' : '一键复制全文'}
                  </button>
                </div>
                <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 text-xs text-slate-700 font-mono whitespace-pre-wrap max-h-56 overflow-y-auto leading-relaxed">
                  <div className="font-bold text-slate-900 mb-2">主题：{digest.subject}</div>
                  {digest.plainText}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-5 text-xs">
              {/* Path 1: System Calendar (.ics) with Deadline Countdowns */}
              <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 p-4 space-y-2.5">
                <div className="font-bold text-blue-950 text-sm flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  方式一（零配置・手机最稳）：系统日历双闹钟 (.ics)
                </div>
                <p className="text-blue-900/80 leading-relaxed">
                  导出文件不仅包含每次学习时段（提前 15 分钟闹钟），还会自动为你生成每项作业/考试的
                  <strong>「截止前 3 天 & 1 天中午 12:30 倒计时提醒」</strong>
                  （写明还差多少小时要做、剩多少可用时间），导入手机 Google Calendar 或 iPhone 日历即可原生响铃提醒。
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onExportIcs}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    立即导出增强版 .ics 提醒
                  </button>
                  <button
                    type="button"
                    onClick={handleEnableBrowserNotif}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-blue-200 hover:bg-blue-50 text-blue-800 font-semibold cursor-pointer"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    {reminders.browserNotificationsEnabled ? '浏览器通知已开启 ✓' : '开启浏览器桌面通知'}
                  </button>
                </div>
              </div>

              {/* Path 2: GitHub Actions Daily Auto-Email (Works even when PC is off!) */}
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4 space-y-2.5">
                <div className="font-bold text-emerald-950 text-sm flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  方式二（全自动・关电脑也准时发邮件）：GitHub Actions 每日定时邮件
                </div>
                <p className="text-emerald-900/85 leading-relaxed">
                  我已在仓库内置了每日定时邮件脚本与模板 <code>scripts/daily-reminder.workflow.yml</code>
                  ，启用后每天中午 <strong>12:30</strong>（刚好在你 13:00 开始学习前）自动计算并把「作业截止 + 还差工时 + 剩多少可用时间」发到你的邮箱！
                </p>
                <ol className="list-decimal list-inside space-y-1 text-emerald-900/90">
                  <li>
                    在 GitHub 仓库 <strong>Settings → Secrets → Actions</strong> 添加{' '}
                    <code>REMINDER_TO_EMAIL</code> 与 <code>RESEND_API_KEY</code>（或 Gmail{' '}
                    <code>SMTP_USER</code> / <code>SMTP_PASS</code> 应用专用密码）；
                  </li>
                  <li>
                    点击下方下载最新 <code>schedule-snapshot.json</code> 替换仓库里的{' '}
                    <code>data/schedule-snapshot.json</code> 即可自动生效。
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={handleDownloadSnapshot}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  下载 schedule-snapshot.json
                </button>
              </div>

              {/* Path 3: Direct In-Browser Email via EmailJS */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="font-bold text-slate-900 text-sm">
                  方式三（可选）：接入 EmailJS 实现网页内一键直发邮件
                </div>
                <p className="text-slate-500">
                  注册免费 EmailJS（每月 200 封免费）并创建一个含 <code>{'{{to_email}}'}</code>、
                  <code>{'{{subject}}'}</code>、<code>{'{{message}}'}</code> 的模板后，将 3 个 ID 填入下方：
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    placeholder="Service ID"
                    value={reminders.emailJsServiceId}
                    onChange={(e) =>
                      onUpdateReminders((prev) => ({
                        ...prev,
                        emailJsServiceId: e.target.value,
                      }))
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                  <input
                    type="text"
                    placeholder="Template ID"
                    value={reminders.emailJsTemplateId}
                    onChange={(e) =>
                      onUpdateReminders((prev) => ({
                        ...prev,
                        emailJsTemplateId: e.target.value,
                      }))
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                  <input
                    type="text"
                    placeholder="Public Key"
                    value={reminders.emailJsPublicKey}
                    onChange={(e) =>
                      onUpdateReminders((prev) => ({
                        ...prev,
                        emailJsPublicKey: e.target.value,
                      }))
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

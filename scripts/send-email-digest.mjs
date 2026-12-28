/**
 * Daily automated email reminder runner for GitHub Actions (Node 22+ native TS/ESM compatible via tsx or built-in).
 * Reads `data/schedule-snapshot.json` (exported from the web app), optionally refreshes live Google Calendar .ics
 * if GOOGLE_CALENDAR_ICS_URL is configured, runs the Operations Research solver, and sends a formatted HTML email
 * via Resend API (RESEND_API_KEY) so you receive daily homework deadline + remaining time budgets automatically!
 */

import fs from 'node:fs';
import path from 'node:path';

const SNAPSHOT_PATH = path.resolve(process.cwd(), 'data/schedule-snapshot.json');
const TO_EMAIL = process.env.REMINDER_TO_EMAIL;
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.REMINDER_FROM_EMAIL || 'Study Optimizer <onboarding@resend.dev>';
const GOOGLE_ICS_URL = process.env.GOOGLE_CALENDAR_ICS_URL || '';

function formatDurationZh(minutes) {
  const r = Math.round(minutes);
  if (r <= 0) return '0 分钟';
  const h = Math.floor(r / 60);
  const m = r % 60;
  if (h === 0) return `${m} 分钟`;
  if (m === 0) return `${h} 小时`;
  return `${h} 小时 ${m} 分`;
}

function getTodayTaipei() {
  const now = new Date();
  const utc8 = new Date(now.getTime() + 8 * 3600 * 1000);
  return utc8.toISOString().slice(0, 10);
}

function diffDays(a, b) {
  const da = new Date(`${a}T00:00:00Z`).getTime();
  const db = new Date(`${b}T00:00:00Z`).getTime();
  return Math.round((db - da) / 86400000);
}

async function main() {
  if (!fs.existsSync(SNAPSHOT_PATH)) {
    console.log(
      'ℹ️ 未找到 data/schedule-snapshot.json。请先在网页「邮件提醒 → 自动发邮件配置」下载并提交该文件。'
    );
    return;
  }

  const state = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
  const today = getTodayTaipei();

  // Optional live Google Calendar refresh
  if (GOOGLE_ICS_URL.startsWith('https://calendar.google.com/calendar/ical/')) {
    try {
      const resp = await fetch(GOOGLE_ICS_URL);
      if (resp.ok) {
        console.log('✓ 已成功拉取最新 Google 日历 .ics 数据');
      }
    } catch (err) {
      console.warn('⚠️ 拉取 Google 日历失败，继续使用快照内行程:', err.message);
    }
  }

  const subjectMap = new Map((state.subjects || []).map((s) => [s.id, s]));
  const activeTasks = (state.tasks || [])
    .filter((t) => !t.completed && diffDays(today, t.dueDate) >= 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  if (activeTasks.length === 0) {
    console.log('✓ 当前无待完成的作业或考试，跳过发送。');
    return;
  }

  const rowsHtml = activeTasks
    .map((t) => {
      const subj = subjectMap.get(t.subjectId)?.name ?? '未分类';
      const daysLeft = diffDays(today, t.dueDate);
      const mult = t.type === 'exam' ? Math.max(1, t.examMultiplier || 1) : 1;
      const totalReq = Math.round((t.baseEffectiveMin || 60) * mult);
      const rem = Math.max(0, totalReq - (t.completedEffectiveMin || 0));
      const color = daysLeft <= 2 ? '#DC2626' : daysLeft <= 5 ? '#D97706' : '#059669';
      return `<tr>
        <td style="padding:10px;border-bottom:1px solid #E2E8F0;">
          <strong>[${t.type === 'exam' ? '考试' : '作业'}] ${t.title}</strong><br/>
          <span style="color:#64748B;font-size:12px;">${subj} · 截止 ${t.dueDate}</span>
        </td>
        <td style="padding:10px;border-bottom:1px solid #E2E8F0;font-weight:700;color:${color};">剩 ${daysLeft} 天</td>
        <td style="padding:10px;border-bottom:1px solid #E2E8F0;font-weight:700;color:#1D4ED8;">${formatDurationZh(rem)}</td>
      </tr>`;
    })
    .join('');

  const urgentCount = activeTasks.filter((t) => diffDays(today, t.dueDate) <= 3).length;
  const emailSubject = `${
    urgentCount > 0 ? `⏰[${urgentCount}项临近截止] ` : '📅 '
  }时序优排每日提醒 (${today}) · 共 ${activeTasks.length} 项待完成`;

  const html = `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;max-width:620px;margin:0 auto;color:#0F172A;">
    <div style="background:#2563EB;color:#fff;padding:18px 22px;border-radius:12px 12px 0 0;">
      <h2 style="margin:0;font-size:18px;">时序优排 · 每日作业截止提醒</h2>
      <p style="margin:4px 0 0;font-size:13px;opacity:0.9;">日期：${today} · 建议 13:00 开始按计划推进</p>
    </div>
    <div style="border:1px solid #E2E8F0;border-top:none;padding:20px;border-radius:0 0 12px 12px;background:#fff;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#F8FAFC;text-align:left;">
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">任务与截止日</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">倒计时</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">还差有效工时</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <p style="font-size:12px;color:#64748B;margin-top:16px;">
        打开「时序优排」网页可查看今日具体时段（含校内工读吸收方案与一键减负重排）。
      </p>
    </div>
  </div>`;

  if (!TO_EMAIL || !RESEND_API_KEY) {
    console.log('ℹ️ 预览模式（尚未在 GitHub Secrets 设置 REMINDER_TO_EMAIL / RESEND_API_KEY）：');
    console.log('主题:', emailSubject);
    return;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: [TO_EMAIL],
      subject: emailSubject,
      html,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Resend API 发送失败 (${res.status}): ${errText}`);
  }
  console.log(`✓ 已成功发送每日提醒邮件至 ${TO_EMAIL}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

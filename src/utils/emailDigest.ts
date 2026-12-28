import { AppState, ScheduleSolution } from '../types/schedule';
import { diffDays, formatDurationZh, formatShortDateZh, formatTimeRange } from './date';

export interface EmailDigestPayload {
  subject: string;
  plainText: string;
  html: string;
}

/**
 * Generates a structured daily reminder email summarizing:
 * 1. Every upcoming homework/exam deadline, remaining work hours, and remaining usable time before deadline
 * 2. Today's exact scheduled study blocks (with duration + pages/units)
 * 3. Any infeasibility or collision warnings
 */
export function buildDailyEmailDigest(
  state: AppState,
  solution: ScheduleSolution
): EmailDigestPayload {
  const today = solution.todayDate;
  const subjectMap = new Map(state.subjects.map((s) => [s.id, s]));
  const taskMap = new Map(state.tasks.map((t) => [t.id, t]));

  const activeTasks = state.tasks
    .filter((t) => !t.completed && diffDays(today, t.dueDate) >= 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const todayBlocks = solution.blocks.filter((b) => b.date === today);
  const totalTodayMin = todayBlocks.reduce((s, b) => s + b.effectiveMin, 0);

  const urgentCount = activeTasks.filter((t) => diffDays(today, t.dueDate) <= 3).length;
  const alertPrefix =
    solution.status === 'infeasible'
      ? '🚨[时间缺口预警] '
      : urgentCount > 0
        ? `⏰[${urgentCount}项临近截止] `
        : '📅 ';

  const emailSubject = `${alertPrefix}时序优排今日提醒 (${today}) · 建议投入 ${formatDurationZh(totalTodayMin)}`;

  // Plain Text Body
  const textLines: string[] = [
    `你好！这是 ${formatShortDateZh(today, today)} 的作业截止与学习排程提醒：`,
    '',
    '══════════════════════════════════════',
    '📋 一、即将截止的作业与考试（剩余工时 vs 截止前可用时间）',
    '══════════════════════════════════════',
  ];

  if (activeTasks.length === 0) {
    textLines.push('目前没有待完成的作业或考试，轻松享受今天！');
  } else {
    for (const task of activeTasks) {
      const subj = subjectMap.get(task.subjectId)?.name ?? '未分类';
      const sum = solution.taskSummaries[task.id];
      const daysLeft = diffDays(today, task.dueDate);
      const remWork = sum?.remainingEffectiveMin ?? 0;
      const availFree = sum?.windowAvailableFreeMin ?? 0;
      const availCampus = sum?.windowAvailableCampusMin ?? 0;
      const totalAvail = availFree + availCampus;
      const statusFlag =
        sum && sum.deficitMin >= 15
          ? `⚠️ 缺口 ${formatDurationZh(sum.deficitMin)}！`
          : sum && sum.campusAbsorbed
            ? '🏢 已安排校内工读顺手清空'
            : totalAvail - remWork < 120
              ? '🟠 时间较紧'
              : '✅ 时间充裕';

      textLines.push(
        `• [${task.type === 'exam' ? '考试' : '作业'}] ${subj} - ${task.title}`,
        `  截止日期：${task.dueDate}（还剩 ${daysLeft} 天）`,
        `  还需投入：${formatDurationZh(remWork)}${
          task.totalUnits > 0
            ? `（还剩 ${Math.max(0, task.totalUnits - task.completedUnits)} ${task.unitLabel}）`
            : ''
        }`,
        `  截止前你还有：${formatDurationZh(availFree)} 自由时间${
          availCampus > 0 ? ` + ${formatDurationZh(availCampus)} 工读可用量` : ''
        } → ${statusFlag}`,
        ''
      );
    }
  }

  textLines.push(
    '══════════════════════════════════════',
    `🎯 二、今日最优学习时段（合计 ${formatDurationZh(totalTodayMin)}）`,
    '══════════════════════════════════════'
  );

  if (todayBlocks.length === 0) {
    textLines.push('今天没有必须排入的学习任务，可安心上课/打工/休息。');
  } else {
    for (const blk of todayBlocks) {
      const task = taskMap.get(blk.taskId);
      if (!task) continue;
      const venueStr =
        blk.venue === 'campus_homework'
          ? '[校内工读顺手清空]'
          : blk.venue === 'campus_reading'
            ? '[校内工读穿插看书]'
            : '[专心学习]';
      textLines.push(
        `• ${formatTimeRange(blk.startMin, blk.endMin)} ${venueStr} ${task.title}`,
        `  最少学习：${formatDurationZh(blk.effectiveMin)}${
          blk.unitRangeLabel ? ` · 进度目标：${blk.unitRangeLabel}` : ''
        }`
      );
    }
  }

  if (solution.diagnostics.some((d) => d.severity !== 'info')) {
    textLines.push(
      '',
      '══════════════════════════════════════',
      '⚠️ 三、运筹学风险预警',
      '══════════════════════════════════════'
    );
    for (const d of solution.diagnostics.filter((x) => x.severity !== 'info')) {
      textLines.push(`• ${d.title}`, `  ${d.detail}`, `  ${d.suggestion}`);
    }
  }

  // HTML Body (for EmailJS / Resend / GitHub Actions SMTP)
  const taskRowsHtml = activeTasks
    .map((task) => {
      const subj = subjectMap.get(task.subjectId)?.name ?? '未分类';
      const sum = solution.taskSummaries[task.id];
      const daysLeft = diffDays(today, task.dueDate);
      const remWork = sum?.remainingEffectiveMin ?? 0;
      const availFree = sum?.windowAvailableFreeMin ?? 0;
      const availCampus = sum?.windowAvailableCampusMin ?? 0;
      const badgeColor =
        sum && sum.deficitMin >= 15
          ? '#DC2626'
          : daysLeft <= 3
            ? '#D97706'
            : '#059669';
      return `
        <tr>
          <td style="padding:10px;border-bottom:1px solid #E2E8F0;">
            <strong>[${task.type === 'exam' ? '考试' : '作业'}] ${task.title}</strong><br/>
            <span style="color:#64748B;font-size:12px;">${subj} · 截止 ${task.dueDate}（剩 ${daysLeft} 天）</span>
          </td>
          <td style="padding:10px;border-bottom:1px solid #E2E8F0;font-weight:600;color:#1D4ED8;">
            ${formatDurationZh(remWork)}
          </td>
          <td style="padding:10px;border-bottom:1px solid #E2E8F0;color:${badgeColor};font-weight:600;">
            ${formatDurationZh(availFree)} 自由${availCampus > 0 ? ` + ${formatDurationZh(availCampus)} 工读` : ''}
            ${sum && sum.deficitMin >= 15 ? `<br/>⚠️ 缺口 ${formatDurationZh(sum.deficitMin)}` : ''}
          </td>
        </tr>`;
    })
    .join('');

  const todayBlocksHtml =
    todayBlocks.length === 0
      ? '<p style="color:#64748B;">今天暂无必须执行的学习块，好好休息或打工吧。</p>'
      : todayBlocks
          .map((blk) => {
            const task = taskMap.get(blk.taskId);
            if (!task) return '';
            return `<li style="margin-bottom:8px;">
              <strong>${formatTimeRange(blk.startMin, blk.endMin)}</strong> · ${task.title}
              <br/><span style="color:#475569;font-size:13px;">最少有效学习 ${formatDurationZh(blk.effectiveMin)}${
                blk.unitRangeLabel ? ` · 目标：${blk.unitRangeLabel}` : ''
              }</span>
            </li>`;
          })
          .join('');

  const html = `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;max-width:640px;margin:0 auto;color:#0F172A;line-height:1.6;">
    <div style="background:#2563EB;color:#fff;padding:18px 22px;border-radius:12px 12px 0 0;">
      <h2 style="margin:0;font-size:18px;">时序优排 · 每日作业截止与学习提醒</h2>
      <p style="margin:4px 0 0;font-size:13px;opacity:0.9;">${formatShortDateZh(today, today)} · 今日建议有效投入 ${formatDurationZh(totalTodayMin)}</p>
    </div>
    <div style="border:1px solid #E2E8F0;border-top:none;padding:20px;border-radius:0 0 12px 12px;background:#fff;">
      <h3 style="margin-top:0;font-size:15px;">📋 即将截止的作业与考试（还差多少 vs 剩多少可用时间）</h3>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#F8FAFC;text-align:left;">
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">任务与截止日</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">还差工时</th>
            <th style="padding:8px 10px;border-bottom:1px solid #CBD5E1;">截止前可用时间</th>
          </tr>
        </thead>
        <tbody>${taskRowsHtml || '<tr><td colspan="3" style="padding:12px;color:#64748B;">暂无未完成任务</td></tr>'}</tbody>
      </table>

      <h3 style="margin-top:22px;font-size:15px;">🎯 今日排程清单</h3>
      <ul style="padding-left:18px;">${todayBlocksHtml}</ul>
    </div>
  </div>`;

  return {
    subject: emailSubject,
    plainText: textLines.join('\n'),
    html,
  };
}

export function buildMailtoUrl(recipient: string, digest: EmailDigestPayload): string {
  const to = encodeURIComponent(recipient.trim());
  const subject = encodeURIComponent(digest.subject);
  const body = encodeURIComponent(digest.plainText);
  return `mailto:${to}?subject=${subject}&body=${body}`;
}

/** Sends a real email directly from the browser using user's EmailJS free-tier credentials */
export async function sendViaEmailJs(params: {
  serviceId: string;
  templateId: string;
  publicKey: string;
  toEmail: string;
  digest: EmailDigestPayload;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: params.serviceId.trim(),
        template_id: params.templateId.trim(),
        user_id: params.publicKey.trim(),
        template_params: {
          to_email: params.toEmail.trim(),
          subject: params.digest.subject,
          message: params.digest.plainText,
          message_html: params.digest.html,
        },
      }),
    });
    if (!res.ok) {
      const txt = await res.text();
      return { ok: false, error: txt || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '网络请求失败' };
  }
}

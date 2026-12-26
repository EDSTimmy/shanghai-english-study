import { invoke } from '@tauri-apps/api/core';
import { PhraseRecord } from '../db/repository';
import { isTauriRuntime } from '../services/llmService';

function esc(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMeaningsHtml(p: PhraseRecord): string {
  if (Array.isArray(p.meanings) && p.meanings.length > 0) {
    return p.meanings
      .map((m) => {
        const posBadge =
          m.pos && m.pos !== 'other'
            ? `<span class="pos-badge">${esc(m.pos)}</span>`
            : '';
        return `<div class="meaning-line">${posBadge}${esc(m.meaningZh)}</div>`;
      })
      .join('');
  }
  return `<div class="meaning-line">${esc(p.meaningZh)}</div>`;
}

function wrapA4Html(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm 15mm; }
  body { font-family: "Inter", "Noto Sans SC", "Microsoft YaHei", sans-serif; color: #111827; line-height: 1.6; font-size: 13px; max-width: 820px; margin: 0 auto; padding: 16px; }
  h1 { font-size: 20px; margin: 0 0 6px; border-bottom: 2px solid #059669; padding-bottom: 6px; }
  .meta { color: #4b5563; font-size: 12px; margin-bottom: 14px; }
  .pos-badge { display: inline-block; padding: 0 6px; border-radius: 5px; background: #ecfdf5; color: #047857; font-size: 11px; font-weight: 700; margin-right: 5px; font-family: ui-monospace, monospace; }
  .meaning-line { margin-bottom: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #d1d5db; padding: 7px 10px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; font-weight: 700; }
  .blank-line { display: inline-block; border-bottom: 1px solid #374151; min-width: 140px; }
  @media print { .no-print { display: none; } body { padding: 0; } }
</style>
</head>
<body>
<div class="no-print" style="text-align:right;margin-bottom:10px;">
  <button onclick="window.print()" style="padding:6px 14px;border-radius:999px;background:#059669;color:#fff;border:none;cursor:pointer;font-weight:600;">打印 / 另存为 PDF</button>
</div>
${bodyHtml}
</body>
</html>`;
}

/**
 * 构建可打印/另存 PDF 的词组词汇背诵清单或中译英默写检测卷 HTML（按词性展示结构化中文释义）
 */
export function buildPhraseSheetHtml(
  phrases: PhraseRecord[],
  mode: 'dictation_en' | 'study_full',
  title = '沪英研习 · 上海高考重点词组与词汇整理清单',
): string {
  const rows = phrases
    .map((p, idx) => {
      const meaningsHtml = renderMeaningsHtml(p);
      const maskedPattern = p.usagePattern
        ? p.usagePattern.replace(
            new RegExp(p.expression.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'),
            '____',
          )
        : '';

      if (mode === 'dictation_en') {
        const wrongCount = p.reviewStats?.wrongCount ?? 0;
        const rightMeta = wrongCount > 0 ? `遗忘 ${wrongCount} 次` : esc(p.topicTag);
        return `<tr>
          <td>${idx + 1}</td>
          <td>${meaningsHtml}${maskedPattern ? `<small style="color:#6b7280">${esc(maskedPattern)}</small>` : ''}</td>
          <td><span class="blank-line">&nbsp;</span></td>
          <td>${rightMeta}</td>
        </tr>`;
      }

      return `<tr>
        <td>${idx + 1}</td>
        <td><strong>${esc(p.expression)}</strong>${p.phonetic ? `<br/><small style="color:#6b7280">${esc(p.phonetic)}</small>` : ''}</td>
        <td>${meaningsHtml}${p.usagePattern ? `<small style="color:#047857;display:block;margin-top:3px;">结构：${esc(p.usagePattern)}</small>` : ''}${p.examTrap ? `<small style="color:#b91c1c;display:block;margin-top:2px;">排雷：${esc(p.examTrap)}</small>` : ''}</td>
        <td>${p.exampleEn ? `${esc(p.exampleEn)}<br/><small style="color:#4b5563">${esc(p.exampleZh)}</small>` : '—'}</td>
      </tr>`;
    })
    .join('');

  const body = `
    <h1>${esc(title)}</h1>
    <div class="meta">模式：${mode === 'dictation_en' ? '中译英默写检测卷' : '完整英汉背诵与排雷清单'} ｜ 共 ${phrases.length} 条 ｜ 导出时间：${new Date().toLocaleString('zh-CN')}</div>
    <table>
      <thead>
        <tr>
          <th style="width:40px">#</th>
          ${mode === 'dictation_en' ? '<th>中文释义与结构提示</th><th style="width:200px">英文词组默写</th><th style="width:120px">复习标记/标签</th>' : '<th style="width:170px">英语词组/词汇</th><th>词性释义 / 结构 / 排雷</th><th style="width:260px">语境例句</th>'}
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
  return wrapA4Html(title, body);
}

/**
 * 导出 HTML 报告（Tauri 客户端写入本地并打开，浏览器环境触发下载）
 */
export async function exportPrintableHtml(filename: string, htmlContent: string): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('export_html_report', { filename, htmlContent });
  }
  const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

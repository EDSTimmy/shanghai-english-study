import React, { useId } from 'react';
import { PhraseMeaningEntry, PhrasePos, PhraseRecord } from '../db/repository';
import { computeForgettingCurvePoints, computePhraseReviewPriority } from '../engine/fsrs';

export const POS_BADGE_STYLES: Record<PhrasePos, string> = {
  'phr.': 'bg-primaryContainer text-onPrimaryContainer',
  'v.': 'fl-badge-sage',
  'n.': 'fl-badge-sky',
  'adj.': 'fl-badge-violet',
  'adv.': 'fl-badge-amber',
  'prep.': 'fl-badge-sky',
  'conj.': 'fl-badge-violet',
  'pron.': 'fl-badge-sage',
  idiom: 'fl-badge-rose',
  other: 'bg-surfaceContainerHighest text-onSurfaceVariant',
};

export function formatPosBadgeText(pos: PhrasePos): string {
  return pos === 'other' ? '其他' : pos;
}

/**
 * 判断词组是否属于「还未复习」（尚未进行过任何一次复习且未标记掌握）
 */
export function isPhraseUnreviewed(p: PhraseRecord): boolean {
  if (!p.expression.trim()) return false;
  if (p.mastered) return false;
  return (p.reviewStats?.totalReviews ?? 0) === 0;
}

export function countUnreviewedPhrases(phrases: PhraseRecord[]): number {
  let count = 0;
  for (const p of phrases) {
    if (isPhraseUnreviewed(p)) count += 1;
  }
  return count;
}

/**
 * 与 reviewScheduler.buildReviewQueue(scope: 'due') 保持完全一致的到期判定逻辑
 * 仅对已至少复习过 1 次且未掌握的词组进行 FSRS 到期 / 临界遗忘窗判定
 */
export function isPhraseDueForReview(p: PhraseRecord, now = Date.now()): boolean {
  if (!p.expression.trim()) return false;
  if (p.mastered) return false;
  if ((p.reviewStats?.totalReviews ?? 0) === 0) return false;
  if (p.fsrs.nextReviewAt <= now) return true;
  const prio = computePhraseReviewPriority(p.fsrs, p.reviewStats?.wrongCount ?? 0, now);
  return prio.inCriticalWindow;
}

export function countDuePhrases(phrases: PhraseRecord[], now = Date.now()): number {
  let count = 0;
  for (const p of phrases) {
    if (isPhraseDueForReview(p, now)) count += 1;
  }
  return count;
}

export function getPhraseStatusMeta(
  p: PhraseRecord,
  now = Date.now(),
): {
  status: 'mastered' | 'unreviewed' | 'due' | 'learning';
  label: string;
  badgeClass: string;
} {
  if (p.mastered) {
    return {
      status: 'mastered',
      label: '已牢记',
      badgeClass: 'fl-badge-sage',
    };
  }
  if (isPhraseUnreviewed(p)) {
    return {
      status: 'unreviewed',
      label: '还未复习',
      badgeClass: 'fl-badge-violet',
    };
  }
  if (isPhraseDueForReview(p, now)) {
    return {
      status: 'due',
      label: '今日到期',
      badgeClass: 'fl-badge-amber',
    };
  }
  return {
    status: 'learning',
    label: '复习中',
    badgeClass: 'fl-badge-sky',
  };
}

export function formatPhraseSourceLabel(source: PhraseRecord['source']): string {
  if (source === 'dictionary') return '词典收藏';
  if (source === 'syllabus') return '考纲精选';
  return '手动录入';
}

export const PosBadge: React.FC<{ pos: PhrasePos; compact?: boolean }> = ({ pos, compact = false }) => (
  <span
    className={`inline-flex items-center justify-center shrink-0 rounded-md font-mono font-bold leading-none ${
      compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
    } ${POS_BADGE_STYLES[pos] ?? POS_BADGE_STYLES.other}`}
  >
    {formatPosBadgeText(pos)}
  </span>
);

export const PhraseMeaningsRows: React.FC<{
  meanings: PhraseMeaningEntry[];
  fallbackMeaningZh?: string;
  compact?: boolean;
  size?: 'xs' | 'sm' | 'md';
  maxRows?: number;
}> = ({ meanings, fallbackMeaningZh, compact = false, size = 'sm', maxRows }) => {
  const list =
    Array.isArray(meanings) && meanings.length > 0
      ? meanings
      : fallbackMeaningZh
        ? [{ pos: 'other' as PhrasePos, meaningZh: fallbackMeaningZh }]
        : [];
  const visible = typeof maxRows === 'number' ? list.slice(0, maxRows) : list;
  const hiddenCount = list.length - visible.length;

  const textCls =
    size === 'md'
      ? 'text-[15px] sm:text-base font-semibold leading-snug text-onSurface'
      : size === 'xs'
        ? 'text-xs leading-snug text-onSurface/90'
        : 'text-sm font-medium leading-snug text-onSurface';

  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      {visible.map((m, idx) => (
        <div key={`${m.pos}_${idx}`} className="flex items-start gap-2">
          <div className="pt-0.5 shrink-0">
            <PosBadge pos={m.pos} compact={compact} />
          </div>
          <span className={`${textCls} break-words`}>{m.meaningZh}</span>
        </div>
      ))}
      {hiddenCount > 0 && (
        <div className="text-[11px] text-onSurfaceVariant pl-1">+{hiddenCount} 项词性释义</div>
      )}
    </div>
  );
};

function catmullRomToBezierPath(
  pts: Array<{ x: number; y: number }>,
  minY: number,
  maxY: number,
): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  const clampY = (y: number) => Math.min(maxY, Math.max(minY, y));
  const cmds: string[] = [`M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`];

  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);

    cmds.push(
      `C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    );
  }
  return cmds.join(' ');
}

export const ForgettingCurveSvg: React.FC<{
  stability: number;
  targetRetention?: number;
  maxDays?: number;
  title?: string;
}> = ({ stability, targetRetention = 0.88, maxDays = 14, title = '记忆保持率预测曲线' }) => {
  const gradId = useId().replace(/:/g, '_');
  const safeStability = Math.max(0.5, stability || 1.5);
  const points = computeForgettingCurvePoints(safeStability, maxDays);

  const width = 340;
  const height = 124;
  const padL = 32;
  const padR = 14;
  const padT = 12;
  const padB = 24;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const coords = points.map((pt) => {
    const x = padL + (pt.day / maxDays) * plotW;
    const y = padT + (1 - pt.retention) * plotH;
    return { ...pt, x, y };
  });

  const linePath = catmullRomToBezierPath(coords, padT, padT + plotH);
  const areaPath = `${linePath} L ${(padL + plotW).toFixed(2)} ${(padT + plotH).toFixed(2)} L ${padL.toFixed(2)} ${(padT + plotH).toFixed(2)} Z`;

  const targetY = padT + (1 - targetRetention) * plotH;
  const midIdx = Math.floor(coords.length / 2);
  const midPt = coords[midIdx];
  const endPt = coords[coords.length - 1];

  return (
    <div className="bg-surfaceContainer rounded-[20px] p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-[13px] font-semibold text-onSurface">{title}</span>
        <span className="text-[11px] font-mono text-primary font-semibold tabular-nums">
          平均稳定度 S = {safeStability.toFixed(1)} 天
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible select-none"
        role="img"
        aria-label={title}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgb(var(--md-primary))" stopOpacity="0.28" />
            <stop offset="100%" stopColor="rgb(var(--md-primary))" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* 横向辅助参考线 */}
        <line
          x1={padL}
          y1={padT}
          x2={padL + plotW}
          y2={padT}
          stroke="rgb(var(--md-outline-variant))"
          strokeOpacity="0.35"
          strokeWidth="1"
        />
        <line
          x1={padL}
          y1={padT + plotH}
          x2={padL + plotW}
          y2={padT + plotH}
          stroke="rgb(var(--md-outline-variant))"
          strokeOpacity="0.5"
          strokeWidth="1"
        />

        {/* 目标留存率阈值虚线 */}
        <line
          x1={padL}
          y1={targetY}
          x2={padL + plotW}
          y2={targetY}
          stroke="rgb(var(--md-primary))"
          strokeOpacity="0.5"
          strokeDasharray="4 4"
          strokeWidth="1.2"
        />
        <text
          x={padL - 5}
          y={targetY + 3}
          textAnchor="end"
          fontSize="9"
          fill="rgb(var(--md-primary))"
          fontWeight="700"
        >
          {Math.round(targetRetention * 100)}%
        </text>
        <text
          x={padL - 5}
          y={padT + 4}
          textAnchor="end"
          fontSize="9"
          fill="rgb(var(--md-on-surface-variant))"
        >
          100%
        </text>
        <text
          x={padL - 5}
          y={padT + plotH + 3}
          textAnchor="end"
          fontSize="9"
          fill="rgb(var(--md-on-surface-variant))"
        >
          0%
        </text>

        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke="rgb(var(--md-primary))"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* 采样端点 */}
        {[coords[0], midPt, endPt].filter(Boolean).map((pt) => (
          <g key={pt.day}>
            <circle
              cx={pt.x}
              cy={pt.y}
              r="3.5"
              fill="rgb(var(--md-surface-container))"
              stroke="rgb(var(--md-primary))"
              strokeWidth="2.2"
            />
            <text
              x={pt.x}
              y={padT + plotH + 15}
              textAnchor={pt.day === 0 ? 'start' : pt.day === maxDays ? 'end' : 'middle'}
              fontSize="9.5"
              fill="rgb(var(--md-on-surface-variant))"
              fontWeight="500"
            >
              {pt.day === 0 ? '今日' : `${pt.day}天后 (${Math.round(pt.retention * 100)}%)`}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};

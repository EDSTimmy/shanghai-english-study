export type FsrsRating = 1 | 2 | 3 | 4; // 1=Again(忘了/重来), 2=Hard(模糊/巩固), 3=Good(记得), 4=Easy(秒杀)

export interface FsrsCardState {
  difficulty: number;   // D ∈ [1, 10]
  stability: number;    // S (days)
  reps: number;
  lapses: number;
  lastReviewAt: number; // epoch ms
  nextReviewAt: number; // epoch ms
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function computeRetrievability(stability: number, elapsedDays: number): number {
  if (stability <= 0) return 0;
  if (elapsedDays <= 0) return 1;
  return Math.pow(1 + elapsedDays / (9 * stability), -1);
}

export function initFsrsCard(initialDifficulty = 5, now = Date.now()): FsrsCardState {
  const stability = clamp(2.6 - (initialDifficulty - 5) * 0.25, 0.8, 5);
  return {
    difficulty: clamp(initialDifficulty, 1, 10),
    stability: Number(stability.toFixed(2)),
    reps: 1,
    lapses: 0,
    lastReviewAt: now,
    nextReviewAt: now + Math.round(stability * DAY_MS),
  };
}

/**
 * 基于 FSRS 幂律遗忘模型更新卡片记忆状态，支持自定义目标留存率 targetRetention（如 0.85 / 0.88 / 0.90）
 */
export function reviewFsrsCard(
  prev: FsrsCardState,
  rating: FsrsRating,
  now = Date.now(),
  targetRetention = 0.88,
): FsrsCardState {
  const retention = clamp(targetRetention, 0.7, 0.98);
  const elapsedDays = Math.max(0, (now - prev.lastReviewAt) / DAY_MS);
  const r = computeRetrievability(prev.stability, elapsedDays);

  const difficultyDelta = (3 - rating) * 0.72;
  const nextDifficulty = clamp(
    prev.difficulty * 0.85 + (prev.difficulty + difficultyDelta) * 0.15 + difficultyDelta * 0.4,
    1,
    10,
  );

  let nextStability = prev.stability;
  let nextLapses = prev.lapses;

  if (rating === 1) {
    nextLapses += 1;
    nextStability = clamp(prev.stability * 0.42, 0.4, 3);
  } else {
    const hardPenalty = rating === 2 ? 0.75 : 1;
    const easyBonus = rating === 4 ? 1.35 : 1;
    const recallGain =
      Math.exp(1.1) *
      (11 - nextDifficulty) *
      Math.pow(Math.max(prev.stability, 0.5), -0.18) *
      (Math.exp((1 - r) * 1.45) - 1);
    nextStability = clamp(
      prev.stability * (1 + recallGain * hardPenalty * easyBonus),
      0.6,
      365,
    );
  }

  // 根据 R(t) = (1 + t / (9S))^-1 反推目标留存率对应的最佳复习间隔 t = S * 9 * (1/R - 1)
  const nextIntervalDays =
    rating === 1
      ? Math.min(0.5, Math.max(0.2, nextStability * 0.5))
      : Math.max(1, Math.round(nextStability * 9 * (1 / retention - 1)));

  return {
    difficulty: Number(nextDifficulty.toFixed(2)),
    stability: Number(nextStability.toFixed(2)),
    reps: prev.reps + 1,
    lapses: nextLapses,
    lastReviewAt: now,
    nextReviewAt: now + Math.round(nextIntervalDays * DAY_MS),
  };
}

/**
 * 预览不同评分下的下次复习时间可读标签，方便闪卡操作按钮展示预期间隔
 */
export function previewNextIntervalLabel(
  card: FsrsCardState,
  rating: FsrsRating,
  targetRetention = 0.88,
  now = Date.now(),
): string {
  if (rating === 1) return '稍后回炉';
  const next = reviewFsrsCard(card, rating, now, targetRetention);
  const diffDays = (next.nextReviewAt - now) / DAY_MS;
  if (diffDays < 1) return '今日复习';
  const days = Math.max(1, Math.round(diffDays));
  if (days < 30) return `${days} 天后`;
  if (days < 365) return `${Math.max(1, Math.round(days / 30))} 个月后`;
  const years = Math.max(1, Math.round(days / 365));
  return `${years} 年后`;
}

/**
 * 生成指定稳定度下从第 0 天到 maxDays 天的遗忘曲线采样点，用于渲染轻量 SVG 曲线
 */
export function computeForgettingCurvePoints(
  stability: number,
  maxDays = 14,
): Array<{ day: number; retention: number }> {
  const days = Math.max(1, Math.floor(maxDays));
  const points: Array<{ day: number; retention: number }> = [];
  for (let day = 0; day <= days; day += 1) {
    points.push({
      day,
      retention: Number(computeRetrievability(stability, day).toFixed(4)),
    });
  }
  return points;
}

export function computeFsrsPriorityScore(card: FsrsCardState, now = Date.now()): {
  retrievability: number;
  priority: number;
  inCriticalWindow: boolean;
} {
  const elapsedDays = Math.max(0, (now - card.lastReviewAt) / DAY_MS);
  const r = computeRetrievability(card.stability, elapsedDays);
  const inCriticalWindow = r >= 0.68 && r <= 0.88;

  let priority = 0;
  if (r < 0.68) {
    priority = 0.88 + (0.68 - r) * 0.12;
  } else if (inCriticalWindow) {
    priority = 1 - Math.abs(r - 0.76) * 1.2;
  } else {
    priority = Math.max(0.05, (1 - r) * 2.2);
  }

  return {
    retrievability: Number(r.toFixed(3)),
    priority: Number(clamp(priority, 0, 1).toFixed(3)),
    inCriticalWindow,
  };
}

/**
 * 词组复习综合优先级：结合 FSRS 临界遗忘区 (0.68..0.88)、到期状态以及历史遗忘次数 (wrongCount / lapses) 加权，
 * 让到期与易忘高频词组优先进入主动提取队列。
 */
export function computePhraseReviewPriority(
  card: FsrsCardState,
  wrongCount = 0,
  now = Date.now(),
): {
  retrievability: number;
  priority: number;
  inCriticalWindow: boolean;
  isDue: boolean;
} {
  const base = computeFsrsPriorityScore(card, now);
  const isDue = card.nextReviewAt <= now;
  const dueBoost = isDue ? 0.18 : 0;
  const wrongBoost = Math.min(0.42, Math.max(0, wrongCount) * 0.11);
  const lapseBoost = Math.min(0.24, Math.max(0, card.lapses) * 0.08);
  return {
    ...base,
    priority: Number(clamp(base.priority + dueBoost + wrongBoost + lapseBoost, 0, 1.8).toFixed(3)),
    isDue,
  };
}

/**
 * 兼容旧命名的别名封装
 */
export function computePhrasePriorityScore(
  card: FsrsCardState,
  wrongCount = 0,
  now = Date.now(),
): {
  retrievability: number;
  priority: number;
  inCriticalWindow: boolean;
  isDue: boolean;
} {
  return computePhraseReviewPriority(card, wrongCount, now);
}

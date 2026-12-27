import { PhraseRecord, PhraseReviewStats } from '../db/repository';
import {
  computePhraseReviewPriority,
  FsrsRating,
  reviewFsrsCard,
} from './fsrs';

export type ReviewDirectionMode = 'en_to_zh' | 'zh_to_en' | 'mixed';
export type ReviewCardDirection = 'en_to_zh' | 'zh_to_en';
export type ReviewScope = 'unreviewed' | 'due' | 'weak' | 'all' | 'custom' | 'favorites';

export interface ReviewQueueItem {
  phraseId: string;
  direction: ReviewCardDirection;
  relearnCount: number;
  missedInSession: boolean;
  initialPriority: number;
}

export interface ReviewSessionHistoryEntry {
  phraseId: string;
  expression: string;
  meaningZh: string;
  firstTryCorrect: boolean;
  relearnCount: number;
  finalRating: FsrsRating;
}

export interface ReviewSessionState {
  queue: ReviewQueueItem[];
  completed: ReviewSessionHistoryEntry[];
  directionMode: ReviewDirectionMode;
  startedAt: number;
  totalInitialCount: number;
}

export interface BuildReviewQueueOptions {
  scope: ReviewScope;
  customIds?: string[];
  direction: ReviewDirectionMode;
  limit: number;
  now?: number;
}

/**
 * 为主动提取模式生成词组首字母骨架提示，例如 "account for" -> "a______ f__"
 */
export function buildPhraseSkeletonHint(expression: string): string {
  return (expression || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (word.length <= 1) return word;
      if (word.length === 2) return `${word[0]}_`;
      return `${word[0]}${'_'.repeat(Math.min(7, word.length - 1))}`;
    })
    .join(' ');
}

/**
 * 为单张词卡分配主动提取方向：混合模式下自动与上次复习方向交替，促进双向记忆联结
 */
export function assignCardDirection(
  phrase: PhraseRecord,
  mode: ReviewDirectionMode,
  index: number,
): ReviewCardDirection {
  if (mode === 'en_to_zh' || mode === 'zh_to_en') {
    return mode;
  }
  const lastDir = phrase.reviewStats?.lastDirection;
  if (lastDir === 'en_to_zh') return 'zh_to_en';
  if (lastDir === 'zh_to_en') return 'en_to_zh';
  return index % 2 === 0 ? 'en_to_zh' : 'zh_to_en';
}

/**
 * 基于遗忘曲线临界窗、到期时间与薄弱程度构建科学复习队列
 */
export function buildReviewQueue(
  phrases: PhraseRecord[],
  opts: BuildReviewQueueOptions,
): ReviewQueueItem[] {
  const now = opts.now ?? Date.now();
  const limit = Math.max(0, Math.floor(opts.limit));
  if (limit === 0) return [];

  const nonEmpty = phrases.filter((p) => p.expression.trim().length > 0);
  if (nonEmpty.length === 0) return [];

  const metricsMap = new Map<
    string,
    ReturnType<typeof computePhraseReviewPriority>
  >();
  for (const p of nonEmpty) {
    metricsMap.set(
      p.id,
      computePhraseReviewPriority(p.fsrs, p.reviewStats?.wrongCount ?? 0, now),
    );
  }

  let selected: PhraseRecord[] = [];

  if (opts.scope === 'unreviewed') {
    selected = nonEmpty
      .filter((p) => !p.mastered && (p.reviewStats?.totalReviews ?? 0) === 0)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      .slice(0, limit);
  } else if (opts.scope === 'due') {
    const dueOrCritical = nonEmpty
      .filter((p) => {
        if (p.mastered) return false;
        if ((p.reviewStats?.totalReviews ?? 0) === 0) return false;
        const m = metricsMap.get(p.id)!;
        return p.fsrs.nextReviewAt <= now || m.inCriticalWindow;
      })
      .sort((a, b) => {
        const ma = metricsMap.get(a.id)!;
        const mb = metricsMap.get(b.id)!;
        return (
          mb.priority - ma.priority ||
          a.fsrs.nextReviewAt - b.fsrs.nextReviewAt ||
          (b.reviewStats?.wrongCount ?? 0) - (a.reviewStats?.wrongCount ?? 0)
        );
      });

    selected = dueOrCritical.slice(0, limit);
  } else if (opts.scope === 'weak') {
    selected = [...nonEmpty]
      .sort((a, b) => {
        const weakA = (a.reviewStats?.wrongCount ?? 0) + a.fsrs.lapses * 1.5;
        const weakB = (b.reviewStats?.wrongCount ?? 0) + b.fsrs.lapses * 1.5;
        if (Math.abs(weakB - weakA) > 1e-9) return weakB - weakA;
        const ra = metricsMap.get(a.id)!.retrievability;
        const rb = metricsMap.get(b.id)!.retrievability;
        if (Math.abs(ra - rb) > 1e-9) return ra - rb;
        return Number(a.mastered) - Number(b.mastered);
      })
      .slice(0, limit);
  } else if (opts.scope === 'all') {
    selected = [...nonEmpty]
      .sort((a, b) => {
        const ma = metricsMap.get(a.id)!;
        const mb = metricsMap.get(b.id)!;
        if (ma.isDue !== mb.isDue) return ma.isDue ? -1 : 1;
        if (Math.abs(ma.retrievability - mb.retrievability) > 1e-9) {
          return ma.retrievability - mb.retrievability;
        }
        return a.fsrs.nextReviewAt - b.fsrs.nextReviewAt;
      })
      .slice(0, limit);
  } else if (opts.scope === 'favorites') {
    selected = nonEmpty
      .filter((p) => Boolean(p.starred))
      .sort(
        (a, b) =>
          (b.starredAt ?? b.updatedAt) - (a.starredAt ?? a.updatedAt) ||
          a.id.localeCompare(b.id),
      )
      .slice(0, limit);
  } else {
    // custom
    if (opts.customIds) {
      const byId = new Map(nonEmpty.map((p) => [p.id, p]));
      const seen = new Set<string>();
      for (const id of opts.customIds) {
        if (seen.has(id)) continue;
        const hit = byId.get(id);
        if (hit) {
          seen.add(id);
          selected.push(hit);
        }
      }
      selected = selected.slice(0, limit);
    } else {
      selected = nonEmpty.slice(0, limit);
    }
  }

  return selected.map((phrase, idx) => ({
    phraseId: phrase.id,
    direction: assignCardDirection(phrase, opts.direction, idx),
    relearnCount: 0,
    missedInSession: false,
    initialPriority: metricsMap.get(phrase.id)?.priority ?? 0.5,
  }));
}

/**
 * 创建一次新的主动提取复习会话状态
 */
export function createReviewSession(
  phrases: PhraseRecord[],
  opts: BuildReviewQueueOptions,
): ReviewSessionState {
  const now = opts.now ?? Date.now();
  const queue = buildReviewQueue(phrases, { ...opts, now });
  return {
    queue,
    completed: [],
    directionMode: opts.direction,
    startedAt: now,
    totalInitialCount: queue.length,
  };
}

/**
 * 推进复习会话：处理「记住 (✓)」或「忘了 (✕)」，同步更新 FSRS 状态、复习统计与本轮短期回炉队列
 */
export function advanceReviewSession(
  state: ReviewSessionState,
  phrase: PhraseRecord,
  action: 'know' | 'forget',
  opts?: {
    usedHint?: boolean;
    targetRetention?: number;
    now?: number;
  },
): {
  nextState: ReviewSessionState;
  updatedPhrase: PhraseRecord;
  finished: boolean;
} {
  if (state.queue.length === 0) {
    return {
      nextState: state,
      updatedPhrase: phrase,
      finished: true,
    };
  }

  const now = opts?.now ?? Date.now();
  const targetRetention = opts?.targetRetention ?? 0.88;
  const [head, ...rest] = state.queue;
  const prevStats: PhraseReviewStats = phrase.reviewStats ?? {
    totalReviews: 0,
    correctCount: 0,
    wrongCount: 0,
    consecutiveCorrect: 0,
    enToZhCorrect: 0,
    zhToEnCorrect: 0,
  };

  if (action === 'forget') {
    const rating: FsrsRating = 1;
    const nextFsrs = reviewFsrsCard(phrase.fsrs, rating, now, targetRetention);
    const nextStats: PhraseReviewStats = {
      ...prevStats,
      totalReviews: prevStats.totalReviews + 1,
      wrongCount: prevStats.wrongCount + 1,
      consecutiveCorrect: 0,
      lastDirection: head.direction,
    };
    const updatedPhrase: PhraseRecord = {
      ...phrase,
      fsrs: nextFsrs,
      reviewStats: nextStats,
      mastered: false,
      updatedAt: now,
    };

    let nextQueue: ReviewQueueItem[];
    let nextCompleted = state.completed;

    if (head.relearnCount < 3) {
      const relearnItem: ReviewQueueItem = {
        ...head,
        missedInSession: true,
        relearnCount: head.relearnCount + 1,
      };
      const insertAt = Math.min(rest.length, 2 + head.relearnCount);
      nextQueue = [
        ...rest.slice(0, insertAt),
        relearnItem,
        ...rest.slice(insertAt),
      ];
    } else {
      nextQueue = rest;
      nextCompleted = [
        ...state.completed,
        {
          phraseId: phrase.id,
          expression: phrase.expression,
          meaningZh: phrase.meaningZh,
          firstTryCorrect: false,
          relearnCount: head.relearnCount + 1,
          finalRating: 1,
        },
      ];
    }

    return {
      nextState: {
        ...state,
        queue: nextQueue,
        completed: nextCompleted,
      },
      updatedPhrase,
      finished: nextQueue.length === 0,
    };
  }

  // action === 'know'
  let rating: FsrsRating;
  if (head.missedInSession) {
    rating = 2; // 本轮错后回炉记住，给保守巩固评分
  } else if (opts?.usedHint) {
    rating = 2;
  } else if (prevStats.consecutiveCorrect >= 3) {
    rating = 4;
  } else {
    rating = 3;
  }

  const nextFsrs = reviewFsrsCard(phrase.fsrs, rating, now, targetRetention);
  const nextStats: PhraseReviewStats = {
    totalReviews: prevStats.totalReviews + 1,
    correctCount: prevStats.correctCount + 1,
    wrongCount: prevStats.wrongCount,
    consecutiveCorrect: prevStats.consecutiveCorrect + 1,
    lastDirection: head.direction,
    enToZhCorrect: prevStats.enToZhCorrect + (head.direction === 'en_to_zh' ? 1 : 0),
    zhToEnCorrect: prevStats.zhToEnCorrect + (head.direction === 'zh_to_en' ? 1 : 0),
  };

  const mastered =
    !head.missedInSession &&
    rating >= 3 &&
    nextFsrs.stability >= 18 &&
    nextStats.consecutiveCorrect >= 2;

  const updatedPhrase: PhraseRecord = {
    ...phrase,
    fsrs: nextFsrs,
    reviewStats: nextStats,
    mastered,
    updatedAt: now,
  };

  const nextQueue = rest;
  const nextCompleted: ReviewSessionHistoryEntry[] = [
    ...state.completed,
    {
      phraseId: phrase.id,
      expression: phrase.expression,
      meaningZh: phrase.meaningZh,
      firstTryCorrect: !head.missedInSession,
      relearnCount: head.relearnCount,
      finalRating: rating,
    },
  ];

  return {
    nextState: {
      ...state,
      queue: nextQueue,
      completed: nextCompleted,
    },
    updatedPhrase,
    finished: nextQueue.length === 0,
  };
}

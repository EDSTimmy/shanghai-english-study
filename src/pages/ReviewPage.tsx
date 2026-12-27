import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  BookA,
  BookMarked,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  GraduationCap,
  HelpCircle,
  Languages,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  PhraseRecord,
  ReviewPreference,
  ReviewSessionRecord,
} from '../db/repository';
import {
  computeRetrievability,
  FsrsRating,
  previewNextIntervalLabel,
} from '../engine/fsrs';
import {
  advanceReviewSession,
  buildPhraseSkeletonHint,
  createReviewSession,
  ReviewDirectionMode,
  ReviewScope,
  ReviewSessionState,
} from '../engine/reviewScheduler';
import { playEnglishPronunciation } from '../services/dictService';
import { M3RippleLayer, useM3Ripple } from '../components/M3Ripple';
import {
  ExpressiveScallopBadge,
  M3ConnectedButtonGroup,
  M3ModalBottomSheet,
  PrismCapsuleBar,
} from '../components/PrismUI';
import {
  countDuePhrases,
  countUnreviewedPhrases,
  ForgettingCurveSvg,
  formatPhraseSourceLabel,
  PhraseMeaningsRows,
} from '../components/PhraseVisuals';

export interface ReviewNavIntent {
  nonce: number;
  scope?: ReviewScope;
  customIds?: string[];
  direction?: ReviewDirectionMode;
  openStats?: boolean;
}

interface ReviewPageProps {
  phrases: PhraseRecord[];
  reviewPreference: ReviewPreference;
  isTabActive?: boolean;
  navIntent?: ReviewNavIntent | null;
  onUpdatePhrase: (p: PhraseRecord) => Promise<void>;
  onSaveReviewRecord: (rec: ReviewSessionRecord) => Promise<void>;
  onGoDictionary: () => void;
  onGoAddPhrase: () => void;
  onGoPhrases?: () => void;
  onQuickLookup: (word: string) => void;
  onLoadDemoPhrases: () => Promise<void>;
}

interface SettledReport {
  session: ReviewSessionState;
  record: ReviewSessionRecord;
  postPhrases: Record<string, PhraseRecord>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maskExpressionInUsagePattern(pattern: string, expression: string): string {
  const raw = (pattern || '').trim();
  const expr = (expression || '').trim();
  if (!raw || !expr) return raw;
  let masked = raw.replace(new RegExp(escapeRegExp(expr), 'gi'), '____');
  const stopTokens = new Set([
    'that',
    'this',
    'with',
    'from',
    'into',
    'onto',
    'upon',
    'have',
    'been',
    'being',
    'will',
    'would',
    'should',
    'could',
    'doing',
    'something',
    'somebody',
  ]);
  const words = expr
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 4 && !stopTokens.has(w));
  for (const w of words) {
    const stem = w.length >= 6 && w.endsWith('e') ? w.slice(0, -1) : w;
    masked = masked.replace(new RegExp(`\\b${escapeRegExp(stem)}[a-z]*\\b`, 'gi'), '____');
  }
  return masked;
}

const RippleButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { className?: string }
> = ({ className = '', children, onPointerDown, ...rest }) => {
  const { ripples, onPointerDown: triggerRipple } = useM3Ripple();
  return (
    <button
      type="button"
      {...rest}
      onPointerDown={(e) => {
        triggerRipple(e);
        onPointerDown?.(e);
      }}
      className={`m3-state ${className}`}
    >
      <M3RippleLayer ripples={ripples} />
      {children}
    </button>
  );
};

const ReviewPageInner: React.FC<ReviewPageProps> = ({
  phrases,
  reviewPreference,
  isTabActive = true,
  navIntent,
  onUpdatePhrase,
  onSaveReviewRecord,
  onGoDictionary,
  onGoAddPhrase,
  onGoPhrases,
  onQuickLookup,
  onLoadDemoPhrases,
}) => {
  const [scope, setScope] = useState<ReviewScope>('unreviewed');
  const [customIds, setCustomIds] = useState<string[] | undefined>(undefined);
  const [directionMode, setDirectionMode] = useState<ReviewDirectionMode>(
    reviewPreference.defaultDirection,
  );
  const [session, setSession] = useState<ReviewSessionState | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [usedHint, setUsedHint] = useState(false);
  const [forgotPendingNext, setForgotPendingNext] = useState(false);
  const [settled, setSettled] = useState<SettledReport | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [statsSheetOpen, setStatsSheetOpen] = useState(false);

  const phrasesRef = useRef(phrases);
  phrasesRef.current = phrases;
  const sessionUpdatedMapRef = useRef<Record<string, PhraseRecord>>({});
  const lastNavNonceRef = useRef<number>(0);
  const prevPhraseCountRef = useRef<number>(phrases.length);
  const prevDefaultDirRef = useRef<ReviewDirectionMode>(reviewPreference.defaultDirection);
  const prevSessionLimitRef = useRef<number>(reviewPreference.sessionLimit);

  const phraseMap = useMemo(() => new Map(phrases.map((p) => [p.id, p])), [phrases]);

  const stats = useMemo(() => {
    const now = Date.now();
    const unreviewedCount = countUnreviewedPhrases(phrases);
    const dueCount = countDuePhrases(phrases, now);
    const masteredCount = phrases.filter((p) => p.mastered).length;
    const totalCount = phrases.length;
    const learningCount = Math.max(0, totalCount - masteredCount - dueCount - unreviewedCount);
    const avgStability =
      totalCount > 0
        ? phrases.reduce((sum, p) => sum + Math.max(0.5, p.fsrs.stability), 0) / totalCount
        : 2.0;
    return { unreviewedCount, dueCount, masteredCount, learningCount, totalCount, avgStability };
  }, [phrases]);

  const startSession = useCallback(
    (
      nextScope: ReviewScope,
      nextDir: ReviewDirectionMode,
      nextCustomIds?: string[],
      sourceList?: PhraseRecord[],
    ) => {
      const list = sourceList ?? phrasesRef.current;
      const limit =
        nextScope === 'custom' && nextCustomIds?.length
          ? Math.max(nextCustomIds.length, reviewPreference.sessionLimit || 20)
          : reviewPreference.sessionLimit || 20;
      const next = createReviewSession(list, {
        scope: nextScope,
        customIds: nextCustomIds,
        direction: nextDir,
        limit,
      });
      sessionUpdatedMapRef.current = {};
      setScope(nextScope);
      setDirectionMode(nextDir);
      setCustomIds(nextCustomIds);
      setSession(next);
      setSettled(null);
      setRevealed(false);
      setUsedHint(false);
      setForgotPendingNext(false);
    },
    [reviewPreference.sessionLimit],
  );

  // 初始化队列，以及从空词组导入后或新加词组到期待学时自动构建
  useEffect(() => {
    const prevCount = prevPhraseCountRef.current;
    prevPhraseCountRef.current = phrases.length;

    if (phrases.length === 0) {
      setSession(null);
      setSettled(null);
      return;
    }

    if (!session && !settled) {
      startSession(scope, directionMode, customIds, phrases);
      return;
    }

    if (prevCount === 0 && phrases.length > 0 && !settled) {
      startSession('unreviewed', directionMode, undefined, phrases);
      return;
    }

    if (
      scope === 'unreviewed' &&
      !settled &&
      session &&
      session.queue.length === 0 &&
      stats.unreviewedCount > 0
    ) {
      startSession('unreviewed', directionMode, undefined, phrases);
      return;
    }

    if (
      scope === 'due' &&
      !settled &&
      session &&
      session.queue.length === 0 &&
      stats.dueCount > 0
    ) {
      startSession('due', directionMode, undefined, phrases);
    }
  }, [
    phrases,
    session,
    settled,
    scope,
    directionMode,
    customIds,
    stats.unreviewedCount,
    stats.dueCount,
    startSession,
  ]);

  // 响应设置页偏好更改（默认遮挡方向与单轮题量）
  useEffect(() => {
    const dirChanged = prevDefaultDirRef.current !== reviewPreference.defaultDirection;
    const limitChanged = prevSessionLimitRef.current !== reviewPreference.sessionLimit;
    prevDefaultDirRef.current = reviewPreference.defaultDirection;
    prevSessionLimitRef.current = reviewPreference.sessionLimit;

    if (!dirChanged && !limitChanged) return;
    const targetDir = dirChanged ? reviewPreference.defaultDirection : directionMode;
    if (dirChanged) setDirectionMode(targetDir);

    if (phrasesRef.current.length > 0 && !settled && (!session || session.completed.length === 0)) {
      startSession(scope, targetDir, customIds);
    }
  }, [
    reviewPreference.defaultDirection,
    reviewPreference.sessionLimit,
    directionMode,
    scope,
    customIds,
    settled,
    session,
    startSession,
  ]);

  // 响应外部跳转意图（打开记忆曲线 Sheet 或启动指定词组复习）
  useEffect(() => {
    if (!navIntent || navIntent.nonce === lastNavNonceRef.current) return;
    lastNavNonceRef.current = navIntent.nonce;
    if (navIntent.openStats) {
      setStatsSheetOpen(true);
      return;
    }
    const nextScope = navIntent.scope ?? (navIntent.customIds?.length ? 'custom' : 'due');
    const nextDir = navIntent.direction ?? directionMode;
    startSession(nextScope, nextDir, navIntent.customIds);
  }, [navIntent, directionMode, startSession]);

  // 若后台删除了当前队列中的某些词条，静默剔除失效项
  useEffect(() => {
    if (!session || session.queue.length === 0) return;
    const hasMissing = session.queue.some((item) => !phraseMap.has(item.phraseId));
    if (!hasMissing) return;
    const nextQueue = session.queue.filter((item) => phraseMap.has(item.phraseId));
    setSession((prev) => (prev ? { ...prev, queue: nextQueue } : prev));
    setRevealed(false);
    setUsedHint(false);
    setForgotPendingNext(false);
  }, [phraseMap, session]);

  const currentItem = session?.queue[0] ?? null;
  const currentPhrase = currentItem ? phraseMap.get(currentItem.phraseId) ?? null : null;

  const commitReviewStep = useCallback(
    (action: 'know' | 'forget') => {
      if (!session || !currentItem || !currentPhrase) return;
      const now = Date.now();
      const targetRetention = reviewPreference.targetRetention || 0.88;
      const { nextState, updatedPhrase, finished } = advanceReviewSession(
        session,
        currentPhrase,
        action,
        {
          usedHint,
          targetRetention,
          now,
        },
      );

      sessionUpdatedMapRef.current[updatedPhrase.id] = updatedPhrase;
      setSession(nextState);
      setRevealed(false);
      setUsedHint(false);
      setForgotPendingNext(false);
      void onUpdatePhrase(updatedPhrase);

      if (finished) {
        const total = nextState.completed.length;
        const firstTryCorrectCount = nextState.completed.filter((c) => c.firstTryCorrect).length;
        const accuracy = total > 0 ? Number((firstTryCorrectCount / total).toFixed(3)) : 0;
        const rec: ReviewSessionRecord = {
          id: `rev_${now}_${Math.random().toString(36).slice(2, 6)}`,
          scope,
          directionMode: nextState.directionMode,
          total,
          firstTryCorrectCount,
          accuracy,
          durationMs: Math.max(1000, now - nextState.startedAt),
          createdAt: now,
        };
        setSettled({
          session: nextState,
          record: rec,
          postPhrases: { ...sessionUpdatedMapRef.current },
        });
        sessionUpdatedMapRef.current = {};
        void onSaveReviewRecord(rec);
      }
    },
    [
      session,
      currentItem,
      currentPhrase,
      reviewPreference.targetRetention,
      usedHint,
      onUpdatePhrase,
      scope,
      onSaveReviewRecord,
    ],
  );

  const handleClickForget = useCallback(() => {
    if (!currentItem || !currentPhrase || settled) return;
    if (!revealed) {
      setRevealed(true);
      setForgotPendingNext(true);
      return;
    }
    commitReviewStep('forget');
  }, [currentItem, currentPhrase, settled, revealed, commitReviewStep]);

  const handleClickKnow = useCallback(() => {
    if (!currentItem || !currentPhrase || settled || forgotPendingNext) return;
    commitReviewStep('know');
  }, [currentItem, currentPhrase, settled, forgotPendingNext, commitReviewStep]);

  // 键盘快捷键绑定：Space 揭晓 / 下一张，← 或 1 没记住，→ 或 2 记住了
  useEffect(() => {
    if (!isTabActive || settled || !currentItem || !currentPhrase) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (typeof document !== 'undefined' && document.querySelector('[role="dialog"]')) {
        return;
      }

      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        if (forgotPendingNext) {
          commitReviewStep('forget');
        } else if (!revealed) {
          setRevealed(true);
        }
      } else if (e.key === 'ArrowLeft' || e.key === '1') {
        e.preventDefault();
        if (!forgotPendingNext) {
          handleClickForget();
        }
      } else if (e.key === 'ArrowRight' || e.key === '2') {
        e.preventDefault();
        if (forgotPendingNext) {
          commitReviewStep('forget');
        } else {
          handleClickKnow();
        }
      } else if (e.key === 'Enter' && forgotPendingNext) {
        e.preventDefault();
        commitReviewStep('forget');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isTabActive,
    settled,
    currentItem,
    currentPhrase,
    forgotPendingNext,
    revealed,
    commitReviewStep,
    handleClickForget,
    handleClickKnow,
  ]);

  const handleLoadDemo = async () => {
    setDemoBusy(true);
    try {
      await onLoadDemoPhrases();
    } finally {
      setDemoBusy(false);
    }
  };

  // ---------------- 记忆曲线与词库分布 M3ModalBottomSheet ----------------
  const renderStatsSheet = () => (
    <M3ModalBottomSheet
      open={statsSheetOpen}
      onClose={() => setStatsSheetOpen(false)}
      title="记忆曲线与词库分布"
      maxWidthClass="sm:max-w-lg"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-surfaceContainer rounded-[20px] p-4">
            <div className="text-[12px] text-onSurfaceVariant">平均记忆稳定度</div>
            <div className="text-2xl font-bold text-primary tabular-nums mt-1">
              {stats.avgStability.toFixed(1)}{' '}
              <span className="text-[12px] font-medium text-onSurfaceVariant">天</span>
            </div>
          </div>
          <div className="bg-surfaceContainer rounded-[20px] p-4">
            <div className="text-[12px] text-onSurfaceVariant">FSRS 目标保持率</div>
            <div className="text-2xl font-bold text-onSurface tabular-nums mt-1">
              {Math.round((reviewPreference.targetRetention || 0.88) * 100)}%
            </div>
          </div>
        </div>

        <div className="bg-surfaceContainer rounded-[20px] p-4 space-y-3">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-semibold text-onSurface">词库掌握分布</span>
            <span className="text-[12px] text-onSurfaceVariant tabular-nums">
              共 {stats.totalCount} 条词组
            </span>
          </div>
          <PrismCapsuleBar
            segments={[
              {
                id: 'mastered',
                value: stats.masteredCount,
                colorClass: 'bg-[rgb(var(--sem-sage-fg))]',
                label: '已牢记',
                displayValue: `${stats.masteredCount} 条`,
              },
              {
                id: 'learning',
                value: stats.learningCount,
                colorClass: 'bg-primary',
                label: '复习中',
                displayValue: `${stats.learningCount} 条`,
              },
              {
                id: 'due',
                value: stats.dueCount,
                colorClass: 'bg-[rgb(var(--sem-amber-fg))]',
                label: '今日到期',
                displayValue: `${stats.dueCount} 条`,
              },
              {
                id: 'unreviewed',
                value: stats.unreviewedCount,
                colorClass: 'bg-[rgb(var(--sem-violet-fg))]',
                label: '还未复习',
                displayValue: `${stats.unreviewedCount} 条`,
              },
            ]}
          />
        </div>

        <ForgettingCurveSvg
          stability={stats.avgStability}
          targetRetention={reviewPreference.targetRetention || 0.88}
          title="词库平均记忆保持率曲线"
        />
      </div>
    </M3ModalBottomSheet>
  );

  // ---------------- 顶部 Expressive 控制台 ----------------
  const renderTopControlBar = () => (
    <div className="bg-surfaceContainerLow rounded-[24px] p-4 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <RippleButton
          onClick={() => setStatsSheetOpen(true)}
          className="flex items-center gap-3 text-left rounded-[20px] pr-2 py-1 min-w-0"
          title="点击查看记忆曲线与词库分布"
        >
          <ExpressiveScallopBadge
            variant="scallop8"
            size={48}
            fillClassName="text-primaryContainer"
            iconClassName="text-onPrimaryContainer"
            className="relative z-10"
          >
            <GraduationCap className="w-[22px] h-[22px]" />
          </ExpressiveScallopBadge>
          <div className="relative z-10 min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[28px] font-bold tabular-nums text-onSurface leading-none">
                {scope === 'unreviewed' ? stats.unreviewedCount : stats.dueCount}
              </span>
              <span className="text-[12px] font-medium text-onSurfaceVariant">
                {scope === 'unreviewed' ? '还未复习' : '今日到期'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
              {scope === 'unreviewed' ? (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums fl-badge-amber">
                  今日到期 {stats.dueCount}
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums fl-badge-violet">
                  还未复习 {stats.unreviewedCount}
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums fl-badge-sage">
                已牢记 {stats.masteredCount}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-surfaceContainerHigh text-onSurfaceVariant text-[11px] font-medium tabular-nums inline-flex items-center gap-1">
                <span>共 {stats.totalCount}</span>
                <Activity className="w-3 h-3 text-primary" />
              </span>
            </div>
          </div>
        </RippleButton>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { id: 'unreviewed', label: '还未复习' },
              { id: 'due', label: '今日到期' },
              { id: 'weak', label: '易错强化' },
              { id: 'all', label: '全部巩固' },
            ] as const
          ).map((sc) => {
            const active = scope === sc.id;
            return (
              <RippleButton
                key={sc.id}
                aria-pressed={active}
                onClick={() => startSession(sc.id, directionMode)}
                className={`min-h-[36px] px-3 rounded-full text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-secondaryContainer text-onSecondaryContainer font-semibold'
                    : 'bg-surfaceContainerHigh text-onSurfaceVariant'
                }`}
              >
                <span className="relative z-10">{sc.label}</span>
              </RippleButton>
            );
          })}
          {scope === 'custom' && (
            <span className="min-h-[36px] px-3 rounded-full text-[12px] font-semibold bg-primary text-onPrimary inline-flex items-center">
              专项 ({customIds?.length ?? 0})
            </span>
          )}
        </div>
      </div>

      {/* M3 Expressive 连接式形态变形按钮组 */}
      <M3ConnectedButtonGroup<ReviewDirectionMode>
        tone="primary"
        stackIcon
        value={directionMode}
        onChange={(nextDir) => startSession(scope, nextDir, customIds)}
        options={[
          { value: 'en_to_zh', label: '遮中文', icon: EyeOff },
          { value: 'zh_to_en', label: '遮英文', icon: Languages },
          { value: 'mixed', label: '双向混合', icon: ArrowLeftRight },
        ]}
      />
    </div>
  );

  // ---------------- 空词组引导视图 ----------------
  if (phrases.length === 0) {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        <div className="bg-surfaceContainerLow rounded-[24px] p-6 sm:p-8 text-center space-y-5">
          <div className="flex justify-center">
            <ExpressiveScallopBadge
              variant="scallop12"
              size={72}
              fillClassName="text-primaryContainer"
              iconClassName="text-onPrimaryContainer"
            >
              <GraduationCap className="w-8 h-8" />
            </ExpressiveScallopBadge>
          </div>
          <div className="space-y-2">
            <h2 className="text-[20px] font-bold tracking-tight text-onSurface">
              开启科学抗遗忘词组复习
            </h2>
            <p className="text-[13px] text-onSurfaceVariant leading-relaxed max-w-md mx-auto">
              词组本当前为空。支持多词性释义录入与 FSRS 幂律遗忘曲线智能调度，添加词组或导入精选体验包即可开始。
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <RippleButton
              onClick={onGoDictionary}
              className="min-h-[48px] px-4 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center justify-center gap-2"
            >
              <span className="relative z-10 inline-flex items-center gap-2">
                <BookA className="w-4 h-4 shrink-0" />
                去词典查词收藏
              </span>
            </RippleButton>
            <RippleButton
              onClick={onGoAddPhrase}
              className="min-h-[48px] px-4 rounded-full bg-secondaryContainer text-onSecondaryContainer text-[13px] font-semibold inline-flex items-center justify-center gap-2"
            >
              <span className="relative z-10 inline-flex items-center gap-2">
                <Plus className="w-4 h-4 shrink-0" />
                手动添加词组
              </span>
            </RippleButton>
            <RippleButton
              disabled={demoBusy}
              onClick={() => void handleLoadDemo()}
              className="min-h-[48px] px-4 rounded-full bg-surfaceContainerHigh text-onSurface text-[13px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <span className="relative z-10 inline-flex items-center gap-2">
                {demoBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Sparkles className="w-4 h-4 text-primary shrink-0" />
                )}
                导入 15 条词组
              </span>
            </RippleButton>
          </div>
        </div>
        {renderStatsSheet()}
      </div>
    );
  }

  // ---------------- 本轮结算报告视图 ----------------
  if (settled) {
    const completed = settled.session.completed;
    const total = completed.length;
    const firstTryCount = completed.filter((c) => c.firstTryCorrect).length;
    const accuracyPct = total > 0 ? Math.round((firstTryCount / total) * 100) : 0;
    const relearnTotal = completed.reduce((acc, c) => acc + c.relearnCount, 0);
    const missedIds = Array.from(
      new Set(completed.filter((c) => !c.firstTryCorrect).map((c) => c.phraseId)),
    );

    const postList = completed
      .map((c) => settled.postPhrases[c.phraseId] ?? phraseMap.get(c.phraseId))
      .filter((p): p is PhraseRecord => Boolean(p));
    const avgPostStability =
      postList.length > 0
        ? postList.reduce((sum, p) => sum + Math.max(0.5, p.fsrs.stability), 0) / postList.length
        : stats.avgStability;

    return (
      <div className="max-w-3xl mx-auto space-y-3.5">
        {renderTopControlBar()}

        <div className="bg-surfaceContainer rounded-[24px] p-5 sm:p-6 space-y-4 animate-fade-in">
          <div className="flex items-center gap-3.5">
            <ExpressiveScallopBadge
              variant="scallop12"
              size={56}
              fillClassName="text-primaryContainer"
              iconClassName="text-onPrimaryContainer"
            >
              <CheckCircle2 className="w-6 h-6" />
            </ExpressiveScallopBadge>
            <div className="min-w-0">
              <h2 className="text-[18px] font-bold text-onSurface">本轮科学复习完成</h2>
              <p className="text-[12px] text-onSurfaceVariant mt-0.5 leading-snug">
                用时 {Math.max(1, Math.round(settled.record.durationMs / 1000))} 秒 · 目标保持率{' '}
                {Math.round((reviewPreference.targetRetention || 0.88) * 100)}%
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-surfaceContainerHigh rounded-[16px] p-3 text-center">
              <div className="text-[11px] text-onSurfaceVariant">本轮词数</div>
              <div className="text-xl font-bold tabular-nums text-onSurface mt-0.5">{total}</div>
            </div>
            <div className="bg-surfaceContainerHigh rounded-[16px] p-3 text-center">
              <div className="text-[11px] text-onSurfaceVariant">一次记住率</div>
              <div className="text-xl font-bold tabular-nums text-[rgb(var(--sem-sage-fg))] mt-0.5">
                {accuracyPct}%
              </div>
            </div>
            <div className="bg-surfaceContainerHigh rounded-[16px] p-3 text-center">
              <div className="text-[11px] text-onSurfaceVariant">回炉次数</div>
              <div className="text-xl font-bold tabular-nums text-[rgb(var(--sem-amber-fg))] mt-0.5">
                {relearnTotal}
              </div>
            </div>
          </div>

          <ForgettingCurveSvg
            stability={avgPostStability}
            targetRetention={reviewPreference.targetRetention || 0.88}
            title="本轮词组平均遗忘曲线预测"
          />

          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-onSurfaceVariant px-1">本轮复习明细</div>
            <div className="m3-seg-list max-h-72 overflow-y-auto">
              {completed.map((item, idx) => (
                <div
                  key={`${item.phraseId}_${idx}`}
                  className="m3-seg-item bg-surfaceContainerLow px-4 py-3 flex items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[14px] font-semibold text-onSurface truncate m3-selectable">
                        {item.expression}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          item.firstTryCorrect ? 'fl-badge-sage' : 'fl-badge-amber'
                        }`}
                      >
                        {item.firstTryCorrect
                          ? '一次通过'
                          : item.finalRating === 1
                            ? '待继续巩固'
                            : `回炉 ${item.relearnCount} 次`}
                      </span>
                    </div>
                    <div className="text-[12px] text-onSurfaceVariant truncate mt-0.5">
                      {item.meaningZh}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <RippleButton
                      onClick={() => void playEnglishPronunciation(item.expression, 'us')}
                      className="w-10 h-10 rounded-full bg-surfaceContainerHigh text-primary inline-flex items-center justify-center"
                      title="朗读"
                      aria-label={`朗读 ${item.expression}`}
                    >
                      <Volume2 className="relative z-10 w-4 h-4" />
                    </RippleButton>
                    <RippleButton
                      onClick={() => onQuickLookup(item.expression)}
                      className="min-h-[36px] px-3 rounded-full bg-surfaceContainerHigh text-[12px] font-medium text-onSurfaceVariant"
                    >
                      <span className="relative z-10">词典</span>
                    </RippleButton>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap pt-1">
            <RippleButton
              onClick={() =>
                startSession(
                  scope === 'custom'
                    ? stats.unreviewedCount > 0
                      ? 'unreviewed'
                      : 'due'
                    : scope,
                  directionMode,
                )
              }
              className="min-h-[48px] px-5 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center gap-1.5"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4" /> 开启下一轮复习
              </span>
            </RippleButton>
            {missedIds.length > 0 && (
              <RippleButton
                onClick={() => startSession('custom', directionMode, missedIds)}
                className="min-h-[48px] px-5 rounded-full fl-badge-amber text-[13px] font-semibold inline-flex items-center gap-1.5"
              >
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Flame className="w-4 h-4" /> 重练失误词 ({missedIds.length})
                </span>
              </RippleButton>
            )}
            <RippleButton
              onClick={() => (onGoPhrases ? onGoPhrases() : onGoAddPhrase())}
              className="min-h-[48px] px-5 rounded-full bg-surfaceContainerHigh text-onSurface text-[13px] font-medium inline-flex items-center gap-1.5"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <BookMarked className="w-4 h-4" /> 返回词组本
              </span>
            </RippleButton>
          </div>
        </div>
        {renderStatsSheet()}
      </div>
    );
  }

  // ---------------- 当前队列已清空状态 ----------------
  if (!currentItem || !currentPhrase) {
    return (
      <div className="max-w-3xl mx-auto space-y-3.5">
        {renderTopControlBar()}

        <div className="bg-surfaceContainer rounded-[24px] p-5 sm:p-7 space-y-4">
          <div className="flex items-center gap-3.5">
            <ExpressiveScallopBadge
              variant="scallop12"
              size={56}
              fillClassName="text-primaryContainer"
              iconClassName="text-onPrimaryContainer"
            >
              <CheckCircle2 className="w-6 h-6" />
            </ExpressiveScallopBadge>
            <div className="min-w-0">
              <h2 className="text-[18px] font-bold text-onSurface">
                {scope === 'unreviewed'
                  ? '还未复习的词组已全部学完'
                  : scope === 'due'
                    ? '今日到期复习已全部清空'
                    : '当前队列暂无待复习词组'}
              </h2>
              <p className="text-[13px] text-onSurfaceVariant mt-0.5 leading-snug">
                {scope === 'unreviewed'
                  ? `共 ${stats.totalCount} 条词组均已至少学习过一遍并进入 FSRS 记忆循环，已牢记 ${stats.masteredCount} 条。`
                  : scope === 'due'
                    ? `已学词组均保持良好记忆稳态，已牢记 ${stats.masteredCount} 条${stats.unreviewedCount > 0 ? `，另有 ${stats.unreviewedCount} 条还未复习新词` : ''}。`
                    : '可切换至「还未复习」、「今日到期」或「全部巩固」，或去词典收藏更多表达。'}
              </p>
            </div>
          </div>

          <ForgettingCurveSvg
            stability={stats.avgStability}
            targetRetention={reviewPreference.targetRetention || 0.88}
            title="当前词库平均记忆保持率曲线"
          />

          <div className="flex items-center gap-2.5 flex-wrap pt-1">
            {scope === 'unreviewed' ? (
              <>
                {stats.dueCount > 0 && (
                  <RippleButton
                    onClick={() => startSession('due', directionMode)}
                    className="min-h-[48px] px-5 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center gap-1.5"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <GraduationCap className="w-4 h-4" /> 去今日到期复习（{stats.dueCount}）
                    </span>
                  </RippleButton>
                )}
                <RippleButton
                  onClick={() => startSession('all', directionMode)}
                  className={`min-h-[48px] px-5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 ${
                    stats.dueCount > 0
                      ? 'bg-secondaryContainer text-onSecondaryContainer'
                      : 'bg-primary text-onPrimary'
                  }`}
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4" /> 全部巩固
                  </span>
                </RippleButton>
                <RippleButton
                  onClick={() => startSession('weak', directionMode)}
                  className={`min-h-[48px] px-5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 ${
                    stats.dueCount > 0
                      ? 'bg-surfaceContainerHigh text-onSurface'
                      : 'bg-secondaryContainer text-onSecondaryContainer'
                  }`}
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Flame className="w-4 h-4" /> 易错强化
                  </span>
                </RippleButton>
              </>
            ) : scope === 'due' ? (
              <>
                {stats.unreviewedCount > 0 && (
                  <RippleButton
                    onClick={() => startSession('unreviewed', directionMode)}
                    className="min-h-[48px] px-5 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center gap-1.5"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <GraduationCap className="w-4 h-4" /> 学习还未复习新词（{stats.unreviewedCount}）
                    </span>
                  </RippleButton>
                )}
                <RippleButton
                  onClick={() => startSession('all', directionMode)}
                  className={`min-h-[48px] px-5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 ${
                    stats.unreviewedCount > 0
                      ? 'bg-secondaryContainer text-onSecondaryContainer'
                      : 'bg-primary text-onPrimary'
                  }`}
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4" /> 提前巩固全部词组
                  </span>
                </RippleButton>
                <RippleButton
                  onClick={() => startSession('weak', directionMode)}
                  className={`min-h-[48px] px-5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 ${
                    stats.unreviewedCount > 0
                      ? 'bg-surfaceContainerHigh text-onSurface'
                      : 'bg-secondaryContainer text-onSecondaryContainer'
                  }`}
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Flame className="w-4 h-4" /> 易错专练
                  </span>
                </RippleButton>
              </>
            ) : (
              <>
                <RippleButton
                  onClick={() => startSession('all', directionMode)}
                  className="min-h-[48px] px-5 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center gap-1.5"
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4" /> 提前巩固全部词组
                  </span>
                </RippleButton>
                <RippleButton
                  onClick={() => startSession('weak', directionMode)}
                  className="min-h-[48px] px-5 rounded-full bg-secondaryContainer text-onSecondaryContainer text-[13px] font-semibold inline-flex items-center gap-1.5"
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Flame className="w-4 h-4" /> 易错专练
                  </span>
                </RippleButton>
              </>
            )}
          </div>
        </div>
        {renderStatsSheet()}
      </div>
    );
  }

  // ---------------- 中央沉浸式闪卡复习视图 ----------------
  const targetRetention = reviewPreference.targetRetention || 0.88;
  const elapsedDays = Math.max(0, (Date.now() - currentPhrase.fsrs.lastReviewAt) / DAY_MS);
  const retrievability = computeRetrievability(currentPhrase.fsrs.stability, elapsedDays);
  const retrievabilityPct = Math.round(retrievability * 100);

  const initialTotal = Math.max(1, session?.totalInitialCount ?? 1);
  const completedCount = session?.completed.length ?? 0;
  const currentStepDisplay = Math.min(initialTotal, completedCount + 1);
  const remainingQueueCount = session?.queue.length ?? 0;
  const progressPct = Math.min(100, Math.round((completedCount / initialTotal) * 100));

  const expectedKnowRating: FsrsRating =
    currentItem.missedInSession || usedHint
      ? 2
      : (currentPhrase.reviewStats?.consecutiveCorrect ?? 0) >= 3
        ? 4
        : 3;

  const forgetIntervalLabel = previewNextIntervalLabel(
    currentPhrase.fsrs,
    1,
    targetRetention,
  );
  const knowIntervalLabel = previewNextIntervalLabel(
    currentPhrase.fsrs,
    expectedKnowRating,
    targetRetention,
  );

  const maskedPattern = currentPhrase.usagePattern
    ? maskExpressionInUsagePattern(currentPhrase.usagePattern, currentPhrase.expression)
    : '';

  const cardRenderKey = `${currentItem.phraseId}_${currentItem.relearnCount}_${completedCount}`;

  return (
    <div className="max-w-3xl mx-auto space-y-3.5">
      {renderTopControlBar()}

      {/* 中央沉浸式闪卡 */}
      <div
        key={cardRenderKey}
        className="bg-surfaceContainer rounded-[24px] p-5 space-y-4 animate-fade-in"
      >
        {/* 进度条 + 序号 + R / S 纯 Tonal 胶囊 */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[14px] font-bold tabular-nums text-onSurface">
                {currentStepDisplay} / {initialTotal}
              </span>
              <span className="text-[12px] text-onSurfaceVariant tabular-nums">
                剩余 {remainingQueueCount} 张
              </span>
              {currentItem.relearnCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full fl-badge-amber text-[11px] font-semibold">
                  回炉 ×{currentItem.relearnCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
              <span className="px-2.5 py-0.5 rounded-full bg-surfaceContainerHigh font-mono tabular-nums text-primary font-semibold">
                R {retrievabilityPct}%
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-surfaceContainerHigh font-mono tabular-nums text-onSurfaceVariant">
                S {currentPhrase.fsrs.stability.toFixed(1)}d
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-secondaryContainer text-onSecondaryContainer font-medium">
                {formatPhraseSourceLabel(currentPhrase.source)}
              </span>
            </div>
          </div>

          <div className="h-1.5 w-full rounded-full bg-surfaceContainerHighest overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300 ease-m3"
              style={{ width: `${Math.max(4, progressPct)}%` }}
            />
          </div>
        </div>

        {/* 方向 A：遮中文 (英→中) */}
        {currentItem.direction === 'en_to_zh' ? (
          <div className="space-y-3.5">
            <div className="bg-surfaceContainerLow rounded-[20px] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[12px] font-semibold text-primary">
                  看英文回忆词性与中文释义
                </span>
                {currentPhrase.topicTag && (
                  <span className="text-[11px] text-onSurfaceVariant">#{currentPhrase.topicTag}</span>
                )}
              </div>

              <div className="text-[28px] sm:text-4xl font-bold tracking-tight text-onSurface break-words leading-tight m3-selectable">
                {currentPhrase.expression}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {currentPhrase.phonetic && (
                  <span className="text-[13px] font-mono text-onSurfaceVariant mr-1 m3-selectable">
                    {currentPhrase.phonetic}
                  </span>
                )}
                <RippleButton
                  onClick={() => void playEnglishPronunciation(currentPhrase.expression, 'uk')}
                  className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium inline-flex items-center gap-1.5"
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 text-primary" /> 英音
                  </span>
                </RippleButton>
                <RippleButton
                  onClick={() => void playEnglishPronunciation(currentPhrase.expression, 'us')}
                  className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium inline-flex items-center gap-1.5"
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 text-primary" /> 美音
                  </span>
                </RippleButton>
              </div>
            </div>

            {!revealed ? (
              <RippleButton
                onClick={() => setRevealed(true)}
                className="w-full min-h-[140px] rounded-[20px] bg-surfaceContainerHigh p-5 flex flex-col items-center justify-center gap-2.5 text-center"
              >
                <div className="relative z-10 w-12 h-12 rounded-full bg-primaryContainer text-onPrimaryContainer flex items-center justify-center">
                  <Eye className="w-5 h-5" />
                </div>
                <div className="relative z-10 text-[15px] font-semibold text-onSurface">
                  轻触揭晓词性与中文释义
                </div>
                <div className="relative z-10 text-[12px] text-onSurfaceVariant">
                  先在脑中提取释义，再核对答案
                </div>
              </RippleButton>
            ) : (
              <div className="bg-surfaceContainerLow rounded-[20px] p-4 sm:p-5 space-y-3.5 animate-fade-in">
                <div className="space-y-1.5 m3-selectable">
                  <div className="text-[12px] font-semibold text-primary">词性与中文释义</div>
                  <PhraseMeaningsRows
                    meanings={currentPhrase.meanings}
                    fallbackMeaningZh={currentPhrase.meaningZh}
                    size="md"
                  />
                </div>

                {currentPhrase.usagePattern && (
                  <div className="bg-surfaceContainer rounded-[16px] p-3 space-y-0.5 m3-selectable">
                    <div className="text-[11px] font-semibold text-[rgb(var(--sem-sage-fg))]">
                      用法结构 / 搭配
                    </div>
                    <div className="text-[13px] font-mono text-onSurface">
                      {currentPhrase.usagePattern}
                    </div>
                  </div>
                )}

                {currentPhrase.examTrap && (
                  <div className="rounded-[16px] fl-badge-amber p-3 text-[12px] leading-relaxed m3-selectable">
                    <span className="font-bold mr-1">排雷提示：</span>
                    {currentPhrase.examTrap}
                  </div>
                )}

                {currentPhrase.exampleEn && (
                  <div className="bg-surfaceContainer rounded-[16px] p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-primary">语境例句</span>
                      <RippleButton
                        onClick={() => void playEnglishPronunciation(currentPhrase.exampleEn, 'us')}
                        className="min-h-[32px] px-2.5 rounded-full bg-surfaceContainerHigh text-primary text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        <span className="relative z-10 inline-flex items-center gap-1">
                          <Volume2 className="w-3.5 h-3.5" /> 朗读
                        </span>
                      </RippleButton>
                    </div>
                    <p className="text-[13px] text-onSurface leading-relaxed m3-selectable">
                      {currentPhrase.exampleEn}
                    </p>
                    {currentPhrase.exampleZh && (
                      <p className="text-[12px] text-onSurfaceVariant m3-selectable">
                        {currentPhrase.exampleZh}
                      </p>
                    )}
                  </div>
                )}

                {currentPhrase.userNote && (
                  <div className="rounded-[16px] bg-surfaceContainer px-3.5 py-2.5 text-[12px] text-onSurfaceVariant m3-selectable">
                    <strong className="text-onSurface">个人笔记：</strong>
                    {currentPhrase.userNote}
                  </div>
                )}

                <div className="flex justify-end">
                  <RippleButton
                    onClick={() => onQuickLookup(currentPhrase.expression)}
                    className="min-h-[36px] px-3 rounded-full text-[12px] font-semibold text-primary inline-flex items-center gap-1"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1">
                      <BookA className="w-3.5 h-3.5" /> 词典详情
                    </span>
                  </RippleButton>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* 方向 B：遮英文 (中→英) */
          <div className="space-y-3.5">
            <div className="bg-surfaceContainerLow rounded-[20px] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[12px] font-semibold text-primary">
                  看中文释义主动提取英文表达
                </span>
                {currentPhrase.topicTag && (
                  <span className="text-[11px] text-onSurfaceVariant">#{currentPhrase.topicTag}</span>
                )}
              </div>

              <div className="m3-selectable">
                <PhraseMeaningsRows
                  meanings={currentPhrase.meanings}
                  fallbackMeaningZh={currentPhrase.meaningZh}
                  size="md"
                />
              </div>

              {maskedPattern && (
                <div className="bg-surfaceContainer rounded-[16px] p-3 space-y-0.5">
                  <div className="text-[11px] font-semibold text-[rgb(var(--sem-sage-fg))]">
                    结构提示（已隐藏目标词）
                  </div>
                  <div className="text-[13px] font-mono text-onSurfaceVariant">{maskedPattern}</div>
                </div>
              )}
            </div>

            {!revealed ? (
              <div className="space-y-2.5">
                <RippleButton
                  onClick={() => setRevealed(true)}
                  className="w-full min-h-[140px] rounded-[20px] bg-surfaceContainerHigh p-5 flex flex-col items-center justify-center gap-2.5 text-center"
                >
                  <div className="relative z-10 w-12 h-12 rounded-full bg-primaryContainer text-onPrimaryContainer flex items-center justify-center">
                    <Eye className="w-5 h-5" />
                  </div>
                  <div className="relative z-10 text-[15px] font-semibold text-onSurface">
                    轻触揭晓英文表达
                  </div>
                  <div className="relative z-10 text-[12px] text-onSurfaceVariant">
                    尝试在脑中拼写完整搭配后核对
                  </div>
                </RippleButton>

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <RippleButton
                    onClick={() => setUsedHint(true)}
                    className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 ${
                      usedHint
                        ? 'fl-badge-amber'
                        : 'bg-surfaceContainerHigh text-onSurfaceVariant'
                    }`}
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <HelpCircle className="w-4 h-4" />
                      {usedHint ? '已显示骨架提示' : '字母骨架提示'}
                    </span>
                  </RippleButton>
                  {usedHint && (
                    <span className="px-3.5 py-1.5 rounded-[12px] fl-badge-amber font-mono text-sm font-bold tracking-wider m3-selectable">
                      {buildPhraseSkeletonHint(currentPhrase.expression)}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-surfaceContainerLow rounded-[20px] p-4 sm:p-5 space-y-3.5 animate-fade-in">
                <div className="space-y-2.5">
                  <div className="text-[12px] font-semibold text-primary">英文表达</div>
                  <div className="text-[26px] sm:text-3xl font-bold tracking-tight text-onSurface break-words m3-selectable">
                    {currentPhrase.expression}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {currentPhrase.phonetic && (
                      <span className="text-[13px] font-mono text-onSurfaceVariant mr-1 m3-selectable">
                        {currentPhrase.phonetic}
                      </span>
                    )}
                    <RippleButton
                      onClick={() => void playEnglishPronunciation(currentPhrase.expression, 'uk')}
                      className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium inline-flex items-center gap-1.5"
                    >
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        <Volume2 className="w-4 h-4 text-primary" /> 英音
                      </span>
                    </RippleButton>
                    <RippleButton
                      onClick={() => void playEnglishPronunciation(currentPhrase.expression, 'us')}
                      className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium inline-flex items-center gap-1.5"
                    >
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        <Volume2 className="w-4 h-4 text-primary" /> 美音
                      </span>
                    </RippleButton>
                  </div>
                </div>

                {currentPhrase.usagePattern && (
                  <div className="bg-surfaceContainer rounded-[16px] p-3 space-y-0.5 m3-selectable">
                    <div className="text-[11px] font-semibold text-[rgb(var(--sem-sage-fg))]">
                      完整用法结构
                    </div>
                    <div className="text-[13px] font-mono text-onSurface">
                      {currentPhrase.usagePattern}
                    </div>
                  </div>
                )}

                {currentPhrase.examTrap && (
                  <div className="rounded-[16px] fl-badge-amber p-3 text-[12px] leading-relaxed m3-selectable">
                    <span className="font-bold mr-1">排雷提示：</span>
                    {currentPhrase.examTrap}
                  </div>
                )}

                {currentPhrase.exampleEn && (
                  <div className="bg-surfaceContainer rounded-[16px] p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-primary">语境例句</span>
                      <RippleButton
                        onClick={() => void playEnglishPronunciation(currentPhrase.exampleEn, 'us')}
                        className="min-h-[32px] px-2.5 rounded-full bg-surfaceContainerHigh text-primary text-[11px] font-medium inline-flex items-center gap-1"
                      >
                        <span className="relative z-10 inline-flex items-center gap-1">
                          <Volume2 className="w-3.5 h-3.5" /> 朗读
                        </span>
                      </RippleButton>
                    </div>
                    <p className="text-[13px] text-onSurface leading-relaxed m3-selectable">
                      {currentPhrase.exampleEn}
                    </p>
                    {currentPhrase.exampleZh && (
                      <p className="text-[12px] text-onSurfaceVariant m3-selectable">
                        {currentPhrase.exampleZh}
                      </p>
                    )}
                  </div>
                )}

                {currentPhrase.userNote && (
                  <div className="rounded-[16px] bg-surfaceContainer px-3.5 py-2.5 text-[12px] text-onSurfaceVariant m3-selectable">
                    <strong className="text-onSurface">个人笔记：</strong>
                    {currentPhrase.userNote}
                  </div>
                )}

                <div className="flex justify-end">
                  <RippleButton
                    onClick={() => onQuickLookup(currentPhrase.expression)}
                    className="min-h-[36px] px-3 rounded-full text-[12px] font-semibold text-primary inline-flex items-center gap-1"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1">
                      <BookA className="w-3.5 h-3.5" /> 词典详情
                    </span>
                  </RippleButton>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 下方操作栏：防误滑保护 + ✕ 没记住 / ✓ 记住了 */}
        {forgotPendingNext ? (
          <div className="space-y-2.5 pt-1 animate-fade-in">
            <div className="rounded-[16px] fl-badge-rose px-4 py-2.5 text-[13px] font-semibold text-center">
              已记为没记住，将在稍后回炉重测
            </div>
            <RippleButton
              onClick={() => commitReviewStep('forget')}
              className="w-full min-h-[56px] px-5 rounded-[20px] bg-primary text-onPrimary text-[15px] font-bold inline-flex items-center justify-center gap-2"
            >
              <span className="relative z-10 inline-flex items-center gap-2">
                <span>记一下，下一张</span>
                <ArrowRight className="w-5 h-5" />
              </span>
            </RippleButton>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 pt-1">
            <RippleButton
              onClick={handleClickForget}
              className="min-h-[64px] py-3 px-4 rounded-[20px] fl-badge-rose flex flex-col items-center justify-center gap-1"
            >
              <div className="relative z-10 flex items-center gap-1.5 text-[15px] font-bold">
                <X className="w-5 h-5 stroke-[2.6]" />
                <span>没记住</span>
              </div>
              <span className="relative z-10 text-[11px] opacity-80 font-medium">
                {forgetIntervalLabel}
                <span className="hidden sm:inline"> · ← / 1</span>
              </span>
            </RippleButton>

            <RippleButton
              onClick={handleClickKnow}
              className="min-h-[64px] py-3 px-4 rounded-[20px] fl-badge-sage flex flex-col items-center justify-center gap-1"
            >
              <div className="relative z-10 flex items-center gap-1.5 text-[15px] font-bold">
                <Check className="w-5 h-5 stroke-[2.6]" />
                <span>记住了</span>
              </div>
              <span className="relative z-10 text-[11px] opacity-80 font-medium">
                {knowIntervalLabel}
                <span className="hidden sm:inline"> · → / 2</span>
              </span>
            </RippleButton>
          </div>
        )}
      </div>

      {renderStatsSheet()}
    </div>
  );
};

export const ReviewPage = React.memo(ReviewPageInner);

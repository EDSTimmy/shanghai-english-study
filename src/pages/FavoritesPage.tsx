import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  BookMarked,
  EyeOff,
  Flame,
  GraduationCap,
  Languages,
  Play,
  RotateCcw,
  Search,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import {
  PhraseRecord,
  ReviewPreference,
  ReviewSessionRecord,
} from '../db/repository';
import {
  advanceReviewSession,
  createReviewSession,
  ReviewDirectionMode,
  ReviewSessionState,
} from '../engine/reviewScheduler';
import { playEnglishPronunciation } from '../services/dictService';
import { registerBackHandler } from '../utils/backNavigation';
import { M3RippleLayer, useM3Ripple } from '../components/M3Ripple';
import { ExpressiveScallopBadge, M3ConnectedButtonGroup } from '../components/PrismUI';
import {
  getPhraseStatusMeta,
  isPhraseDueForReview,
  isPhraseUnreviewed,
  PhraseMeaningsRows,
} from '../components/PhraseVisuals';
import {
  ReviewFlashcard,
  ReviewSettledReport,
  SettledReport,
  StarToggleButton,
  useReviewKeyboardShortcuts,
} from '../components/ReviewCardDeck';

interface FavoritesPageProps {
  phrases: PhraseRecord[];
  reviewPreference: ReviewPreference;
  isTabActive?: boolean;
  onUpdatePhrase: (p: PhraseRecord) => Promise<void>;
  onSaveReviewRecord: (rec: ReviewSessionRecord) => Promise<void>;
  onToggleStarPhrase: (phraseId: string) => Promise<void>;
  onQuickLookup: (word: string) => void;
  onOpenPhraseByKey: (normKey: string) => void;
  onGoReview: () => void;
  onGoPhrases: () => void;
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

const FavoriteListItem = React.memo<{
  phrase: PhraseRecord;
  onOpen: (normKey: string) => void;
  onUnstar: (phrase: PhraseRecord) => void;
}>(({ phrase: p, onOpen, onUnstar }) => {
  const itemRipple = useM3Ripple();
  const audioRipple = useM3Ripple();
  const statusMeta = getPhraseStatusMeta(p);

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={itemRipple.onPointerDown}
      onClick={() => onOpen(p.normalizedKey || p.expression)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(p.normalizedKey || p.expression);
        }
      }}
      className="m3-seg-item m3-state px-4 py-3.5 cursor-pointer transition-colors [contain:layout_style] bg-surfaceContainerLow space-y-2"
    >
      <M3RippleLayer ripples={itemRipple.ripples} />
      <div className="relative z-10 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-[15px] font-semibold text-onSurface truncate">
              {p.expression}
            </span>
            {p.phonetic && (
              <span className="text-[11px] font-mono text-onSurfaceVariant truncate">
                {p.phonetic}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0 -mr-1">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              audioRipple.onPointerDown(e);
            }}
            onClick={(e) => {
              e.stopPropagation();
              void playEnglishPronunciation(p.expression, 'us');
            }}
            className="w-9 h-9 rounded-full m3-state inline-flex items-center justify-center text-primary shrink-0"
            title="朗读"
            aria-label={`朗读 ${p.expression}`}
          >
            <M3RippleLayer ripples={audioRipple.ripples} />
            <Volume2 className="relative z-10 w-[18px] h-[18px]" />
          </button>
          <StarToggleButton
            starred
            size="sm"
            stopPropagation
            ariaLabel={`取消收藏 ${p.expression}`}
            title="移出收藏"
            onToggle={() => onUnstar(p)}
          />
        </div>
      </div>

      <div className="relative z-10">
        <PhraseMeaningsRows
          meanings={p.meanings}
          fallbackMeaningZh={p.meaningZh}
          compact
          size="xs"
          maxRows={3}
        />
      </div>

      <div className="relative z-10 flex items-center gap-1.5 flex-wrap pt-0.5">
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusMeta.badgeClass}`}
        >
          {statusMeta.label}
        </span>
        {p.topicTag && (
          <span className="text-[11px] text-onSurfaceVariant truncate">#{p.topicTag}</span>
        )}
      </div>
    </div>
  );
});

const FavoritesPageInner: React.FC<FavoritesPageProps> = ({
  phrases,
  reviewPreference,
  isTabActive = true,
  onUpdatePhrase,
  onSaveReviewRecord,
  onToggleStarPhrase,
  onQuickLookup,
  onOpenPhraseByKey,
  onGoReview,
  onGoPhrases,
}) => {
  const [searchText, setSearchText] = useState('');
  const [directionMode, setDirectionMode] = useState<ReviewDirectionMode>(
    reviewPreference.defaultDirection,
  );
  const [quizMode, setQuizMode] = useState(false);
  const [quizScope, setQuizScope] = useState<'favorites' | 'custom'>('favorites');
  const [quizIds, setQuizIds] = useState<string[]>([]);
  const [quizLabel, setQuizLabel] = useState('收藏小测验');
  const [session, setSession] = useState<ReviewSessionState | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [usedHint, setUsedHint] = useState(false);
  const [forgotPendingNext, setForgotPendingNext] = useState(false);
  const [settled, setSettled] = useState<SettledReport | null>(null);
  const [toast, setToast] = useState<{ msg: string; undoId?: string } | null>(null);

  const phrasesRef = useRef(phrases);
  phrasesRef.current = phrases;
  const sessionUpdatedMapRef = useRef<Record<string, PhraseRecord>>({});
  const toastTimerRef = useRef<number | null>(null);
  const prevDefaultDirRef = useRef<ReviewDirectionMode>(reviewPreference.defaultDirection);

  const phraseMap = useMemo(() => new Map(phrases.map((p) => [p.id, p])), [phrases]);

  const starredPhrases = useMemo(
    () =>
      phrases
        .filter((p) => Boolean(p.starred))
        .sort(
          (a, b) =>
            (b.starredAt ?? b.updatedAt) - (a.starredAt ?? a.updatedAt) ||
            a.id.localeCompare(b.id),
        ),
    [phrases],
  );

  const statusStats = useMemo(() => {
    const now = Date.now();
    let unreviewed = 0;
    let due = 0;
    let mastered = 0;
    let avgStabilitySum = 0;
    for (const p of starredPhrases) {
      avgStabilitySum += Math.max(0.5, p.fsrs.stability);
      if (p.mastered) {
        mastered += 1;
      } else if (isPhraseUnreviewed(p)) {
        unreviewed += 1;
      } else if (isPhraseDueForReview(p, now)) {
        due += 1;
      }
    }
    const avgStability = starredPhrases.length > 0 ? avgStabilitySum / starredPhrases.length : 2.0;
    return { unreviewed, due, mastered, avgStability };
  }, [starredPhrases]);

  const filteredStarred = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return starredPhrases;
    return starredPhrases.filter((p) => {
      const meaningsHay = p.meanings.map((m) => `${m.pos} ${m.meaningZh}`).join(' ');
      const hay =
        `${p.expression} ${p.meaningZh} ${meaningsHay} ${p.usagePattern} ${p.exampleEn} ${p.exampleZh} ${p.topicTag} ${p.examTrap} ${p.userNote ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [starredPhrases, searchText]);

  const showToast = useCallback((msg: string, undoId?: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ msg, undoId });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const changed = prevDefaultDirRef.current !== reviewPreference.defaultDirection;
    prevDefaultDirRef.current = reviewPreference.defaultDirection;
    if (changed && !quizMode) {
      setDirectionMode(reviewPreference.defaultDirection);
    }
  }, [reviewPreference.defaultDirection, quizMode]);

  const exitQuizMode = useCallback(() => {
    setQuizMode(false);
    setSession(null);
    setSettled(null);
    setRevealed(false);
    setUsedHint(false);
    setForgotPendingNext(false);
    sessionUpdatedMapRef.current = {};
  }, []);

  useEffect(() => {
    if (!isTabActive || !quizMode) return;
    return registerBackHandler(60, () => {
      exitQuizMode();
      return true;
    });
  }, [isTabActive, quizMode, exitQuizMode]);

  const startQuiz = useCallback(
    (
      nextScope: 'favorites' | 'custom',
      targetIds: string[],
      nextDir: ReviewDirectionMode,
      label = '收藏小测验',
    ) => {
      const ids = Array.from(new Set(targetIds.filter(Boolean)));
      if (ids.length === 0) return;
      const next = createReviewSession(phrasesRef.current, {
        scope: nextScope,
        customIds: ids,
        direction: nextDir,
        limit: Math.max(1, ids.length),
      });
      if (next.queue.length === 0) return;
      sessionUpdatedMapRef.current = {};
      setQuizScope(nextScope);
      setQuizIds(ids);
      setQuizLabel(label);
      setDirectionMode(nextDir);
      setSession(next);
      setSettled(null);
      setRevealed(false);
      setUsedHint(false);
      setForgotPendingNext(false);
      setQuizMode(true);
    },
    [],
  );

  // 若后台彻底删除了队列中的某个词条，静默剔除；单纯取消收藏不会打断当前测验卡片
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
          scope: 'favorites',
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

  const handleReveal = useCallback(() => setRevealed(true), []);
  const handleUseHint = useCallback(() => setUsedHint(true), []);
  const handleConfirmForgotNext = useCallback(() => commitReviewStep('forget'), [commitReviewStep]);

  useReviewKeyboardShortcuts({
    enabled: Boolean(isTabActive && quizMode && !settled && currentItem && currentPhrase),
    forgotPendingNext,
    revealed,
    onReveal: handleReveal,
    onForget: handleClickForget,
    onKnow: handleClickKnow,
    onConfirmForgotNext: handleConfirmForgotNext,
  });

  const handleUnstarFromList = useCallback(
    (phrase: PhraseRecord) => {
      void onToggleStarPhrase(phrase.id);
      showToast(`已移出收藏：${phrase.expression}`, phrase.id);
    },
    [onToggleStarPhrase, showToast],
  );

  const handleUndoUnstar = useCallback(() => {
    if (!toast?.undoId) return;
    const undoId = toast.undoId;
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
    void onToggleStarPhrase(undoId);
  }, [toast, onToggleStarPhrase]);

  const renderToast = () =>
    toast ? (
      <div className="rounded-[16px] bg-secondaryContainer text-onSecondaryContainer px-4 py-2.5 text-[13px] font-medium flex items-center justify-between gap-2">
        <span className="truncate">{toast.msg}</span>
        {toast.undoId && (
          <RippleButton
            onClick={handleUndoUnstar}
            className="min-h-[32px] px-3 rounded-full bg-primary text-onPrimary text-[12px] font-semibold shrink-0"
          >
            <span className="relative z-10">撤销</span>
          </RippleButton>
        )}
      </div>
    ) : null;

  // ---------------- 收藏小测验视图 ----------------
  if (quizMode) {
    const activeTotal = settled
      ? settled.session.completed.length
      : session?.totalInitialCount ?? quizIds.length;
    const missedIds = settled
      ? Array.from(
          new Set(settled.session.completed.filter((c) => !c.firstTryCorrect).map((c) => c.phraseId)),
        )
      : [];

    return (
      <div className="max-w-3xl mx-auto space-y-3.5">
        <div className="bg-surfaceContainerLow rounded-[24px] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <RippleButton
              onClick={exitQuizMode}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-surfaceContainerHigh text-[13px] font-medium text-onSurface"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <ArrowLeft className="w-4 h-4" /> 返回收藏
              </span>
            </RippleButton>
            <span className="min-h-[32px] px-3 rounded-full fl-badge-amber text-[12px] font-semibold inline-flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5" fill="currentColor" strokeWidth={2.2} />
              {quizLabel} · 共 {activeTotal} 词
            </span>
          </div>

          <M3ConnectedButtonGroup<ReviewDirectionMode>
            tone="primary"
            stackIcon
            value={directionMode}
            onChange={(nextDir) => {
              const ids = quizIds.length > 0 ? quizIds : starredPhrases.map((p) => p.id);
              startQuiz(quizScope, ids, nextDir, quizLabel);
            }}
            options={[
              { value: 'en_to_zh', label: '遮中文', icon: EyeOff },
              { value: 'zh_to_en', label: '遮英文', icon: Languages },
              { value: 'mixed', label: '双向混合', icon: ArrowLeftRight },
            ]}
          />
        </div>

        {settled ? (
          <ReviewSettledReport
            title="本轮收藏小测验完成"
            detailTitle="本轮测验明细"
            curveTitle="本轮收藏词组平均遗忘曲线预测"
            settled={settled}
            phraseMap={phraseMap}
            fallbackStability={statusStats.avgStability}
            targetRetention={reviewPreference.targetRetention || 0.88}
            onQuickLookup={onQuickLookup}
            onToggleStar={onToggleStarPhrase}
            actions={
              <>
                {starredPhrases.length > 0 && (
                  <RippleButton
                    onClick={() =>
                      startQuiz(
                        'favorites',
                        starredPhrases.map((p) => p.id),
                        directionMode,
                        '收藏小测验',
                      )
                    }
                    className="min-h-[48px] px-5 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center gap-1.5"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <RotateCcw className="w-4 h-4" /> 再测一轮收藏
                    </span>
                  </RippleButton>
                )}
                {missedIds.length > 0 && (
                  <RippleButton
                    onClick={() => startQuiz('custom', missedIds, directionMode, '失误重练')}
                    className="min-h-[48px] px-5 rounded-full fl-badge-amber text-[13px] font-semibold inline-flex items-center gap-1.5"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Flame className="w-4 h-4" /> 重练失误词 ({missedIds.length})
                    </span>
                  </RippleButton>
                )}
                <RippleButton
                  onClick={exitQuizMode}
                  className="min-h-[48px] px-5 rounded-full bg-surfaceContainerHigh text-onSurface text-[13px] font-medium inline-flex items-center gap-1.5"
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <ArrowLeft className="w-4 h-4" /> 返回收藏列表
                  </span>
                </RippleButton>
              </>
            }
          />
        ) : session && currentItem && currentPhrase ? (
          <ReviewFlashcard
            session={session}
            currentItem={currentItem}
            currentPhrase={currentPhrase}
            targetRetention={reviewPreference.targetRetention || 0.88}
            revealed={revealed}
            usedHint={usedHint}
            forgotPendingNext={forgotPendingNext}
            onReveal={handleReveal}
            onUseHint={handleUseHint}
            onForget={handleClickForget}
            onKnow={handleClickKnow}
            onConfirmForgotNext={handleConfirmForgotNext}
            onQuickLookup={onQuickLookup}
            onToggleStar={onToggleStarPhrase}
          />
        ) : (
          <div className="bg-surfaceContainer rounded-[24px] p-6 text-center space-y-4">
            <div className="text-[14px] text-onSurfaceVariant">当前测验队列已清空</div>
            <RippleButton
              onClick={exitQuizMode}
              className="min-h-[44px] px-5 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center gap-1.5"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <ArrowLeft className="w-4 h-4" /> 返回收藏列表
              </span>
            </RippleButton>
          </div>
        )}
      </div>
    );
  }

  // ---------------- 空收藏引导视图 ----------------
  if (starredPhrases.length === 0) {
    return (
      <div className="max-w-2xl mx-auto space-y-4">
        {renderToast()}
        <div className="bg-surfaceContainerLow rounded-[24px] p-6 sm:p-8 text-center space-y-5">
          <div className="flex justify-center">
            <ExpressiveScallopBadge
              variant="scallop12"
              size={72}
              fillClassName="text-primaryContainer"
              iconClassName="text-onPrimaryContainer"
            >
              <Star className="w-8 h-8" />
            </ExpressiveScallopBadge>
          </div>
          <div className="space-y-2">
            <h2 className="text-[20px] font-bold tracking-tight text-onSurface">
              还没有收藏的词组
            </h2>
            <p className="text-[13px] text-onSurfaceVariant leading-relaxed max-w-md mx-auto">
              在「复习」卡片右上角或「词组」详情中轻触五角星，即可将易错或重点词组加入收藏，随时在此发起专项小测验。
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 max-w-md mx-auto">
            <RippleButton
              onClick={onGoReview}
              className="min-h-[48px] px-4 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center justify-center gap-2"
            >
              <span className="relative z-10 inline-flex items-center gap-2">
                <GraduationCap className="w-4 h-4 shrink-0" /> 去科学复习
              </span>
            </RippleButton>
            <RippleButton
              onClick={onGoPhrases}
              className="min-h-[48px] px-4 rounded-full bg-secondaryContainer text-onSecondaryContainer text-[13px] font-semibold inline-flex items-center justify-center gap-2"
            >
              <span className="relative z-10 inline-flex items-center gap-2">
                <BookMarked className="w-4 h-4 shrink-0" /> 浏览词组本
              </span>
            </RippleButton>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- 收藏列表与小测验启动台 ----------------
  const isFiltered =
    searchText.trim().length > 0 &&
    filteredStarred.length > 0 &&
    filteredStarred.length < starredPhrases.length;

  return (
    <div className="max-w-3xl mx-auto space-y-3.5">
      {renderToast()}

      {/* 收藏小测验启动台 */}
      <div className="bg-surfaceContainerLow rounded-[24px] p-4 space-y-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <ExpressiveScallopBadge
            variant="scallop8"
            size={48}
            fillClassName="text-primaryContainer"
            iconClassName="text-onPrimaryContainer"
          >
            <Star className="w-[22px] h-[22px]" fill="currentColor" strokeWidth={2} />
          </ExpressiveScallopBadge>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[28px] font-bold tabular-nums text-onSurface leading-none">
                {starredPhrases.length}
              </span>
              <span className="text-[12px] font-medium text-onSurfaceVariant">已收藏词组</span>
            </div>
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums fl-badge-violet">
                还未复习 {statusStats.unreviewed}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums fl-badge-amber">
                今日到期 {statusStats.due}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums fl-badge-sage">
                已牢记 {statusStats.mastered}
              </span>
            </div>
          </div>
        </div>

        <M3ConnectedButtonGroup<ReviewDirectionMode>
          tone="primary"
          stackIcon
          value={directionMode}
          onChange={setDirectionMode}
          options={[
            { value: 'en_to_zh', label: '遮中文', icon: EyeOff },
            { value: 'zh_to_en', label: '遮英文', icon: Languages },
            { value: 'mixed', label: '双向混合', icon: ArrowLeftRight },
          ]}
        />

        <div className="flex items-center gap-2.5 flex-wrap">
          <RippleButton
            onClick={() =>
              startQuiz(
                'favorites',
                starredPhrases.map((p) => p.id),
                directionMode,
                '收藏小测验',
              )
            }
            className="flex-1 min-w-[200px] min-h-[48px] px-5 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center justify-center gap-2"
          >
            <span className="relative z-10 inline-flex items-center gap-2">
              <Play className="w-4 h-4 fill-current" />
              发起收藏小测验（{starredPhrases.length} 词）
            </span>
          </RippleButton>
          {isFiltered && (
            <RippleButton
              onClick={() =>
                startQuiz(
                  'custom',
                  filteredStarred.map((p) => p.id),
                  directionMode,
                  '筛选收藏测验',
                )
              }
              className="min-h-[48px] px-4 rounded-full bg-secondaryContainer text-onSecondaryContainer text-[13px] font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                测验当前筛选（{filteredStarred.length} 词）
              </span>
            </RippleButton>
          )}
        </div>
      </div>

      {/* M3 全圆角搜索框 */}
      <div className="h-[52px] rounded-full bg-surfaceContainerHigh px-4 flex items-center gap-3">
        <Search className="w-5 h-5 text-onSurfaceVariant shrink-0 pointer-events-none" />
        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="搜索已收藏的词组、释义、用法或标签..."
          className="w-full bg-transparent text-[14px] text-onSurface placeholder:text-onSurfaceVariant focus:outline-none"
        />
        {searchText && (
          <button
            type="button"
            onClick={() => setSearchText('')}
            aria-label="清空收藏搜索"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-onSurfaceVariant m3-state shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 已收藏列表 */}
      {filteredStarred.length === 0 ? (
        <div className="bg-surfaceContainerLow rounded-[24px] py-10 px-5 text-center text-[13px] text-onSurfaceVariant">
          未找到匹配「{searchText.trim()}」的收藏词组
        </div>
      ) : (
        <div className="m3-seg-list">
          {filteredStarred.map((p) => (
            <FavoriteListItem
              key={p.id}
              phrase={p}
              onOpen={onOpenPhraseByKey}
              onUnstar={handleUnstarFromList}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const FavoritesPage = React.memo(FavoritesPageInner);

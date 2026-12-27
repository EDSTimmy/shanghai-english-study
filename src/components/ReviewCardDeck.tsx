import React, { useEffect } from 'react';
import {
  ArrowRight,
  BookA,
  Check,
  CheckCircle2,
  Eye,
  HelpCircle,
  Star,
  Volume2,
  X,
} from 'lucide-react';
import { PhraseRecord, ReviewSessionRecord } from '../db/repository';
import {
  computeRetrievability,
  FsrsRating,
  previewNextIntervalLabel,
} from '../engine/fsrs';
import {
  buildPhraseSkeletonHint,
  ReviewQueueItem,
  ReviewSessionState,
} from '../engine/reviewScheduler';
import { playEnglishPronunciation } from '../services/dictService';
import { M3RippleLayer, useM3Ripple } from './M3Ripple';
import { ExpressiveScallopBadge } from './PrismUI';
import {
  ForgettingCurveSvg,
  formatPhraseSourceLabel,
  PhraseMeaningsRows,
} from './PhraseVisuals';

export interface SettledReport {
  session: ReviewSessionState;
  record: ReviewSessionRecord;
  postPhrases: Record<string, PhraseRecord>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function maskExpressionInUsagePattern(pattern: string, expression: string): string {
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

const DeckRippleButton: React.FC<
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

export interface StarToggleButtonProps {
  starred: boolean;
  onToggle: () => void;
  ariaLabel: string;
  title?: string;
  size?: 'sm' | 'md';
  stopPropagation?: boolean;
}

export const StarToggleButton: React.FC<StarToggleButtonProps> = ({
  starred,
  onToggle,
  ariaLabel,
  title,
  size = 'md',
  stopPropagation = false,
}) => {
  const { ripples, onPointerDown } = useM3Ripple();
  const dimCls = size === 'sm' ? 'w-9 h-9' : 'w-10 h-10';
  const iconCls = size === 'sm' ? 'w-4 h-4' : 'w-[18px] h-[18px]';
  const toneCls = starred
    ? 'fl-badge-amber'
    : 'bg-surfaceContainerHigh text-onSurfaceVariant';

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={starred}
      title={title ?? ariaLabel}
      onPointerDown={(e) => {
        if (stopPropagation) e.stopPropagation();
        onPointerDown(e);
      }}
      onClick={(e) => {
        if (stopPropagation) e.stopPropagation();
        onToggle();
      }}
      className={`${dimCls} rounded-full m3-state inline-flex items-center justify-center shrink-0 transition-colors ${toneCls}`}
    >
      <M3RippleLayer ripples={ripples} />
      <Star
        className={`relative z-10 ${iconCls}`}
        fill={starred ? 'currentColor' : 'none'}
        strokeWidth={starred ? 2.2 : 2}
      />
    </button>
  );
};

export function useReviewKeyboardShortcuts(opts: {
  enabled: boolean;
  forgotPendingNext: boolean;
  revealed: boolean;
  onReveal: () => void;
  onForget: () => void;
  onKnow: () => void;
  onConfirmForgotNext: () => void;
}) {
  const {
    enabled,
    forgotPendingNext,
    revealed,
    onReveal,
    onForget,
    onKnow,
    onConfirmForgotNext,
  } = opts;

  useEffect(() => {
    if (!enabled) return;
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
          onConfirmForgotNext();
        } else if (!revealed) {
          onReveal();
        }
      } else if (e.key === 'ArrowLeft' || e.key === '1') {
        e.preventDefault();
        if (!forgotPendingNext) {
          onForget();
        }
      } else if (e.key === 'ArrowRight' || e.key === '2') {
        e.preventDefault();
        if (forgotPendingNext) {
          onConfirmForgotNext();
        } else {
          onKnow();
        }
      } else if (e.key === 'Enter' && forgotPendingNext) {
        e.preventDefault();
        onConfirmForgotNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    enabled,
    forgotPendingNext,
    revealed,
    onReveal,
    onForget,
    onKnow,
    onConfirmForgotNext,
  ]);
}

export interface ReviewFlashcardProps {
  session: ReviewSessionState;
  currentItem: ReviewQueueItem;
  currentPhrase: PhraseRecord;
  targetRetention: number;
  revealed: boolean;
  usedHint: boolean;
  forgotPendingNext: boolean;
  onReveal: () => void;
  onUseHint: () => void;
  onForget: () => void;
  onKnow: () => void;
  onConfirmForgotNext: () => void;
  onQuickLookup: (word: string) => void;
  onToggleStar: (phraseId: string) => void | Promise<void>;
}

export const ReviewFlashcard: React.FC<ReviewFlashcardProps> = ({
  session,
  currentItem,
  currentPhrase,
  targetRetention,
  revealed,
  usedHint,
  forgotPendingNext,
  onReveal,
  onUseHint,
  onForget,
  onKnow,
  onConfirmForgotNext,
  onQuickLookup,
  onToggleStar,
}) => {
  const safeRetention = targetRetention || 0.88;
  const elapsedDays = Math.max(0, (Date.now() - currentPhrase.fsrs.lastReviewAt) / DAY_MS);
  const retrievability = computeRetrievability(currentPhrase.fsrs.stability, elapsedDays);
  const retrievabilityPct = Math.round(retrievability * 100);

  const initialTotal = Math.max(1, session.totalInitialCount);
  const completedCount = session.completed.length;
  const currentStepDisplay = Math.min(initialTotal, completedCount + 1);
  const remainingQueueCount = session.queue.length;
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
    safeRetention,
  );
  const knowIntervalLabel = previewNextIntervalLabel(
    currentPhrase.fsrs,
    expectedKnowRating,
    safeRetention,
  );

  const maskedPattern = currentPhrase.usagePattern
    ? maskExpressionInUsagePattern(currentPhrase.usagePattern, currentPhrase.expression)
    : '';

  // cardRenderKey 刻意不包含 starred，避免切换收藏星标时重置揭示态或重播进场动画
  const cardRenderKey = `${currentItem.phraseId}_${currentItem.relearnCount}_${completedCount}`;
  const isStarred = Boolean(currentPhrase.starred);

  return (
    <div
      key={cardRenderKey}
      className="bg-surfaceContainer rounded-[24px] p-5 space-y-4 animate-fade-in"
    >
      {/* 进度条 + 序号 + R / S 纯 Tonal 胶囊 + 五角星收藏按钮 */}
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
            <StarToggleButton
              starred={isStarred}
              size="sm"
              ariaLabel={isStarred ? '取消收藏' : '收藏词组'}
              title={isStarred ? '取消收藏' : '加入收藏'}
              onToggle={() => void onToggleStar(currentPhrase.id)}
            />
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
              <DeckRippleButton
                onClick={() => void playEnglishPronunciation(currentPhrase.expression, 'uk')}
                className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium inline-flex items-center gap-1.5"
              >
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Volume2 className="w-4 h-4 text-primary" /> 英音
                </span>
              </DeckRippleButton>
              <DeckRippleButton
                onClick={() => void playEnglishPronunciation(currentPhrase.expression, 'us')}
                className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium inline-flex items-center gap-1.5"
              >
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Volume2 className="w-4 h-4 text-primary" /> 美音
                </span>
              </DeckRippleButton>
            </div>
          </div>

          {!revealed ? (
            <DeckRippleButton
              onClick={onReveal}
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
            </DeckRippleButton>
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
                    <DeckRippleButton
                      onClick={() => void playEnglishPronunciation(currentPhrase.exampleEn, 'us')}
                      className="min-h-[32px] px-2.5 rounded-full bg-surfaceContainerHigh text-primary text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <span className="relative z-10 inline-flex items-center gap-1">
                        <Volume2 className="w-3.5 h-3.5" /> 朗读
                      </span>
                    </DeckRippleButton>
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
                <DeckRippleButton
                  onClick={() => onQuickLookup(currentPhrase.expression)}
                  className="min-h-[36px] px-3 rounded-full text-[12px] font-semibold text-primary inline-flex items-center gap-1"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <BookA className="w-3.5 h-3.5" /> 词典详情
                  </span>
                </DeckRippleButton>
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
              <DeckRippleButton
                onClick={onReveal}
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
              </DeckRippleButton>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <DeckRippleButton
                  onClick={onUseHint}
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
                </DeckRippleButton>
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
                  <DeckRippleButton
                    onClick={() => void playEnglishPronunciation(currentPhrase.expression, 'uk')}
                    className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium inline-flex items-center gap-1.5"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Volume2 className="w-4 h-4 text-primary" /> 英音
                    </span>
                  </DeckRippleButton>
                  <DeckRippleButton
                    onClick={() => void playEnglishPronunciation(currentPhrase.expression, 'us')}
                    className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium inline-flex items-center gap-1.5"
                  >
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Volume2 className="w-4 h-4 text-primary" /> 美音
                    </span>
                  </DeckRippleButton>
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
                    <DeckRippleButton
                      onClick={() => void playEnglishPronunciation(currentPhrase.exampleEn, 'us')}
                      className="min-h-[32px] px-2.5 rounded-full bg-surfaceContainerHigh text-primary text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <span className="relative z-10 inline-flex items-center gap-1">
                        <Volume2 className="w-3.5 h-3.5" /> 朗读
                      </span>
                    </DeckRippleButton>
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
                <DeckRippleButton
                  onClick={() => onQuickLookup(currentPhrase.expression)}
                  className="min-h-[36px] px-3 rounded-full text-[12px] font-semibold text-primary inline-flex items-center gap-1"
                >
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <BookA className="w-3.5 h-3.5" /> 词典详情
                  </span>
                </DeckRippleButton>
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
          <DeckRippleButton
            onClick={onConfirmForgotNext}
            className="w-full min-h-[56px] px-5 rounded-[20px] bg-primary text-onPrimary text-[15px] font-bold inline-flex items-center justify-center gap-2"
          >
            <span className="relative z-10 inline-flex items-center gap-2">
              <span>记一下，下一张</span>
              <ArrowRight className="w-5 h-5" />
            </span>
          </DeckRippleButton>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 pt-1">
          <DeckRippleButton
            onClick={onForget}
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
          </DeckRippleButton>

          <DeckRippleButton
            onClick={onKnow}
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
          </DeckRippleButton>
        </div>
      )}
    </div>
  );
};

export interface ReviewSettledReportProps {
  title?: string;
  detailTitle?: string;
  curveTitle?: string;
  settled: SettledReport;
  phraseMap: Map<string, PhraseRecord>;
  fallbackStability: number;
  targetRetention: number;
  onQuickLookup: (word: string) => void;
  onToggleStar: (phraseId: string) => void | Promise<void>;
  actions: React.ReactNode;
}

export const ReviewSettledReport: React.FC<ReviewSettledReportProps> = ({
  title = '本轮科学复习完成',
  detailTitle = '本轮复习明细',
  curveTitle = '本轮词组平均遗忘曲线预测',
  settled,
  phraseMap,
  fallbackStability,
  targetRetention,
  onQuickLookup,
  onToggleStar,
  actions,
}) => {
  const completed = settled.session.completed;
  const total = completed.length;
  const firstTryCount = completed.filter((c) => c.firstTryCorrect).length;
  const accuracyPct = total > 0 ? Math.round((firstTryCount / total) * 100) : 0;
  const relearnTotal = completed.reduce((acc, c) => acc + c.relearnCount, 0);

  const postList = completed
    .map((c) => settled.postPhrases[c.phraseId] ?? phraseMap.get(c.phraseId))
    .filter((p): p is PhraseRecord => Boolean(p));
  const avgPostStability =
    postList.length > 0
      ? postList.reduce((sum, p) => sum + Math.max(0.5, p.fsrs.stability), 0) / postList.length
      : fallbackStability;

  return (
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
          <h2 className="text-[18px] font-bold text-onSurface">{title}</h2>
          <p className="text-[12px] text-onSurfaceVariant mt-0.5 leading-snug">
            用时 {Math.max(1, Math.round(settled.record.durationMs / 1000))} 秒 · 目标保持率{' '}
            {Math.round((targetRetention || 0.88) * 100)}%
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
        targetRetention={targetRetention || 0.88}
        title={curveTitle}
      />

      <div className="space-y-2">
        <div className="text-[13px] font-semibold text-onSurfaceVariant px-1">{detailTitle}</div>
        <div className="m3-seg-list max-h-72 overflow-y-auto">
          {completed.map((item, idx) => {
            const livePhrase = phraseMap.get(item.phraseId);
            const isStarred = Boolean(livePhrase?.starred);
            return (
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
                  {livePhrase && (
                    <StarToggleButton
                      starred={isStarred}
                      size="sm"
                      ariaLabel={isStarred ? `取消收藏 ${item.expression}` : `收藏 ${item.expression}`}
                      title={isStarred ? '取消收藏' : '加入收藏'}
                      onToggle={() => void onToggleStar(item.phraseId)}
                    />
                  )}
                  <DeckRippleButton
                    onClick={() => void playEnglishPronunciation(item.expression, 'us')}
                    className="w-9 h-9 rounded-full bg-surfaceContainerHigh text-primary inline-flex items-center justify-center"
                    title="朗读"
                    aria-label={`朗读 ${item.expression}`}
                  >
                    <Volume2 className="relative z-10 w-4 h-4" />
                  </DeckRippleButton>
                  <DeckRippleButton
                    onClick={() => onQuickLookup(item.expression)}
                    className="min-h-[36px] px-3 rounded-full bg-surfaceContainerHigh text-[12px] font-medium text-onSurfaceVariant"
                  >
                    <span className="relative z-10">词典</span>
                  </DeckRippleButton>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-2.5 flex-wrap pt-1">{actions}</div>
    </div>
  );
};

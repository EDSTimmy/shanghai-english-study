import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookA,
  Edit3,
  GraduationCap,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  formatMeaningsSummary,
  mergePhrasesIntoBook,
  normalizePhraseKey,
  normalizePhraseRecord,
  PhraseMeaningEntry,
  PhrasePos,
  PhraseRecord,
  POS_OPTIONS,
} from '../db/repository';
import { computeRetrievability, initFsrsCard } from '../engine/fsrs';
import { playEnglishPronunciation } from '../services/dictService';
import { registerBackHandler } from '../utils/backNavigation';
import { FlSelect } from '../components/FlSelect';
import { M3RippleLayer, useM3Ripple } from '../components/M3Ripple';
import { M3ModalBottomSheet, PrismSubpageView } from '../components/PrismUI';
import { buildPhraseSheetHtml, exportPrintableHtml } from '../components/PrintExportHelper';
import {
  formatPhraseSourceLabel,
  getPhraseStatusMeta,
  isPhraseDueForReview,
  isPhraseUnreviewed,
  PhraseMeaningsRows,
} from '../components/PhraseVisuals';
import { StarToggleButton } from '../components/ReviewCardDeck';

export interface PhraseNavIntent {
  nonce: number;
  phraseId?: string;
  phraseKey?: string;
  openCreate?: boolean;
  openFilter?: boolean;
  resetToList?: boolean;
  fromCrossTab?: boolean;
}

interface PhrasesPageProps {
  phrases: PhraseRecord[];
  isSplitLayout: boolean;
  isTabActive: boolean;
  navIntent?: PhraseNavIntent | null;
  onSubpageModeChange?: (inSubpage: boolean) => void;
  onSavePhrase: (p: PhraseRecord) => Promise<void>;
  onDeletePhrase: (id: string) => Promise<void>;
  onToggleStarPhrase?: (phraseId: string) => Promise<void>;
  onStartReviewPhrases: (phraseIds: string[]) => void;
  onQuickLookup: (word: string) => void;
}

type StatusFilter = 'all' | 'unreviewed' | 'due' | 'learning' | 'mastered';

interface MeaningDraftRow {
  rowId: string;
  pos: PhrasePos;
  meaningZh: string;
}

interface PhraseEditorDraft {
  expression: string;
  phonetic: string;
  meanings: MeaningDraftRow[];
  usagePattern: string;
  exampleEn: string;
  exampleZh: string;
  topicTag: string;
  userNote: string;
  examTrap: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const POS_SUGGEST_ORDER: PhrasePos[] = [
  'phr.',
  'v.',
  'n.',
  'adj.',
  'adv.',
  'prep.',
  'conj.',
  'pron.',
  'idiom',
  'other',
];

function nextRowId(): string {
  return `mrow_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function createEmptyDraft(): PhraseEditorDraft {
  return {
    expression: '',
    phonetic: '',
    meanings: [{ rowId: nextRowId(), pos: 'phr.', meaningZh: '' }],
    usagePattern: '',
    exampleEn: '',
    exampleZh: '',
    topicTag: '高频词组',
    userNote: '',
    examTrap: '',
  };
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

const LIST_BATCH_SIZE = 40;

const PhraseListItem = React.memo<{
  phrase: PhraseRecord;
  selected: boolean;
  onSelect: (id: string) => void;
}>(({ phrase: p, selected, onSelect }) => {
  const itemRipple = useM3Ripple();
  const audioRipple = useM3Ripple();
  const statusMeta = getPhraseStatusMeta(p);
  const totalReviews = p.reviewStats?.totalReviews ?? 0;
  const accuracyPct =
    totalReviews > 0
      ? Math.round(((p.reviewStats?.correctCount ?? 0) / totalReviews) * 100)
      : null;

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={itemRipple.onPointerDown}
      onClick={() => onSelect(p.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(p.id);
        }
      }}
      className={`m3-seg-item m3-state px-4 py-3.5 cursor-pointer transition-colors [contain:layout_style] space-y-2 ${
        selected ? 'bg-secondaryContainer text-onSecondaryContainer' : 'bg-surfaceContainerLow'
      }`}
    >
      <M3RippleLayer ripples={itemRipple.ripples} />
      <div className="relative z-10 flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`text-[15px] font-semibold truncate ${
                selected ? 'text-onSecondaryContainer' : 'text-onSurface'
              }`}
            >
              {p.expression}
            </span>
            {p.starred && (
              <Star
                className="w-3.5 h-3.5 text-[rgb(var(--sem-amber-fg))] shrink-0"
                fill="currentColor"
                aria-label="已收藏"
              />
            )}
            {p.phonetic && (
              <span
                className={`text-[11px] font-mono truncate ${
                  selected ? 'text-onSecondaryContainer/80' : 'text-onSurfaceVariant'
                }`}
              >
                {p.phonetic}
              </span>
            )}
          </div>
        </div>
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
          className={`m3-icon-btn shrink-0 -mr-2 ${
            selected ? 'text-onSecondaryContainer' : 'text-primary'
          }`}
          title="朗读"
          aria-label={`朗读 ${p.expression}`}
        >
          <M3RippleLayer ripples={audioRipple.ripples} />
          <Volume2 className="relative z-10 w-[18px] h-[18px]" />
        </button>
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
        <span
          className={`text-[11px] truncate ${
            selected ? 'text-onSecondaryContainer/80' : 'text-onSurfaceVariant'
          }`}
        >
          #{p.topicTag}
        </span>
        <span
          className={`ml-auto text-[11px] tabular-nums ${
            selected ? 'text-onSecondaryContainer/80' : 'text-onSurfaceVariant'
          }`}
        >
          {accuracyPct !== null
            ? `复习 ${totalReviews} 次 · ${accuracyPct}%`
            : `S ${p.fsrs.stability.toFixed(1)}天`}
        </span>
      </div>
    </div>
  );
});

const PhrasesPageInner: React.FC<PhrasesPageProps> = ({
  phrases,
  isSplitLayout,
  isTabActive,
  navIntent,
  onSubpageModeChange,
  onSavePhrase,
  onDeletePhrase,
  onToggleStarPhrase,
  onStartReviewPhrases,
  onQuickLookup,
}) => {
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [posFilter, setPosFilter] = useState<PhrasePos | 'all'>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(phrases[0]?.id ?? null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [subpageDirection, setSubpageDirection] = useState<'push' | 'pop' | 'none'>('none');
  const [listCollapsed, setListCollapsed] = useState(false);
  const [visibleCount, setVisibleCount] = useState(LIST_BATCH_SIZE);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PhraseEditorDraft>(() => createEmptyDraft());
  const [modalError, setModalError] = useState('');
  const [toast, setToast] = useState('');

  const rootRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const deferredCreateTimerRef = useRef<number | null>(null);
  const mobileDetailRef = useRef(mobileDetailOpen);
  mobileDetailRef.current = mobileDetailOpen;
  const lastNavNonceRef = useRef<number>(0);

  const scrollPanelToTop = useCallback(() => {
    const scroller = rootRef.current?.closest('.fl-gpu-scroll') as HTMLElement | null;
    if (scroller && scroller.scrollTop > 0) {
      scroller.scrollTop = 0;
    }
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2600);
  };

  const openCreateModal = useCallback(() => {
    setEditingId(null);
    setDraft(createEmptyDraft());
    setModalError('');
    setEditorOpen(true);
  }, []);

  const openEditModal = (p: PhraseRecord) => {
    setEditingId(p.id);
    const rows: MeaningDraftRow[] =
      Array.isArray(p.meanings) && p.meanings.length > 0
        ? p.meanings.map((m) => ({
            rowId: nextRowId(),
            pos: m.pos,
            meaningZh: m.meaningZh,
          }))
        : [{ rowId: nextRowId(), pos: 'other', meaningZh: p.meaningZh }];
    setDraft({
      expression: p.expression,
      phonetic: p.phonetic || '',
      meanings: rows,
      usagePattern: p.usagePattern || '',
      exampleEn: p.exampleEn || '',
      exampleZh: p.exampleZh || '',
      topicTag: p.topicTag || '高频词组',
      userNote: p.userNote || '',
      examTrap: p.examTrap || '',
    });
    setModalError('');
    setEditorOpen(true);
  };

  const handleSelectPhraseItem = useCallback(
    (id: string) => {
      setSelectedId(id);
      if (!isSplitLayout) {
        setSubpageDirection('push');
        setMobileDetailOpen(true);
        scrollPanelToTop();
      }
    },
    [isSplitLayout, scrollPanelToTop],
  );

  useEffect(() => {
    return () => {
      if (deferredCreateTimerRef.current !== null) {
        window.clearTimeout(deferredCreateTimerRef.current);
      }
    };
  }, []);

  // 在首帧绘制前同步处理外部导航意图，避免切换动画中途发生二次渲染与叠层动画冲突
  useLayoutEffect(() => {
    if (!navIntent || navIntent.nonce === lastNavNonceRef.current) return;
    lastNavNonceRef.current = navIntent.nonce;

    if (deferredCreateTimerRef.current !== null) {
      window.clearTimeout(deferredCreateTimerRef.current);
      deferredCreateTimerRef.current = null;
    }

    if (navIntent.openFilter) {
      setFilterSheetOpen(true);
      return;
    }
    if (navIntent.resetToList) {
      setSubpageDirection('none');
      setMobileDetailOpen(false);
      return;
    }
    if (navIntent.openCreate) {
      setSubpageDirection('none');
      setMobileDetailOpen(false);
      const canAnimate =
        typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
      const reduceMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (navIntent.fromCrossTab && canAnimate && !reduceMotion) {
        deferredCreateTimerRef.current = window.setTimeout(
          () => {
            deferredCreateTimerRef.current = null;
            openCreateModal();
          },
          isSplitLayout ? 120 : 220,
        );
      } else {
        openCreateModal();
      }
      return;
    }
    if (navIntent.phraseId) {
      setSelectedId(navIntent.phraseId);
      if (!isSplitLayout) {
        setSubpageDirection(navIntent.fromCrossTab ? 'none' : 'push');
        setMobileDetailOpen(true);
        scrollPanelToTop();
      }
      return;
    }
    if (navIntent.phraseKey) {
      const targetKey = normalizePhraseKey(navIntent.phraseKey);
      const hit = phrases.find(
        (p) => normalizePhraseKey(p.normalizedKey || p.expression) === targetKey,
      );
      if (hit) {
        setSelectedId(hit.id);
        if (!isSplitLayout) {
          setSubpageDirection(navIntent.fromCrossTab ? 'none' : 'push');
          setMobileDetailOpen(true);
          scrollPanelToTop();
        }
      }
    }
  }, [navIntent, isSplitLayout, phrases, openCreateModal, scrollPanelToTop]);

  useLayoutEffect(() => {
    if (!isTabActive) return;
    onSubpageModeChange?.(!isSplitLayout && mobileDetailOpen);
  }, [isTabActive, isSplitLayout, mobileDetailOpen, onSubpageModeChange]);

  useEffect(() => {
    if (!isTabActive) return;
    return registerBackHandler(60, () => {
      if (!isSplitLayout && mobileDetailRef.current) {
        setSubpageDirection('pop');
        setMobileDetailOpen(false);
        return true;
      }
      return false;
    });
  }, [isTabActive, isSplitLayout]);

  const topicTags = useMemo(() => {
    const s = new Set<string>();
    for (const p of phrases) {
      if (p.topicTag?.trim()) s.add(p.topicTag.trim());
    }
    return Array.from(s).sort();
  }, [phrases]);

  const activeFilterCount =
    (posFilter !== 'all' ? 1 : 0) + (topicFilter !== 'all' ? 1 : 0);

  const statusCounts = useMemo(() => {
    const now = Date.now();
    let unreviewed = 0;
    let due = 0;
    let learning = 0;
    let mastered = 0;
    for (const p of phrases) {
      if (p.mastered) {
        mastered += 1;
      } else if (isPhraseUnreviewed(p)) {
        unreviewed += 1;
      } else if (isPhraseDueForReview(p, now)) {
        due += 1;
      } else {
        learning += 1;
      }
    }
    return { all: phrases.length, unreviewed, due, learning, mastered };
  }, [phrases]);

  const filtered = useMemo(() => {
    const now = Date.now();
    const q = searchText.trim().toLowerCase();
    return phrases
      .filter((p) => {
        if (statusFilter === 'mastered' && !p.mastered) return false;
        if (statusFilter === 'unreviewed' && !isPhraseUnreviewed(p)) return false;
        if (statusFilter === 'due' && !isPhraseDueForReview(p, now)) return false;
        if (
          statusFilter === 'learning' &&
          (p.mastered || isPhraseUnreviewed(p) || isPhraseDueForReview(p, now))
        ) {
          return false;
        }
        if (posFilter !== 'all' && !p.meanings.some((m) => m.pos === posFilter)) return false;
        if (topicFilter !== 'all' && p.topicTag !== topicFilter) return false;
        if (q) {
          const meaningsHay = p.meanings.map((m) => `${m.pos} ${m.meaningZh}`).join(' ');
          const hay =
            `${p.expression} ${p.meaningZh} ${meaningsHay} ${p.usagePattern} ${p.exampleEn} ${p.exampleZh} ${p.topicTag} ${p.examTrap} ${p.userNote ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [phrases, searchText, statusFilter, posFilter, topicFilter]);

  const visibleFiltered = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount],
  );
  const hasMorePhrases = filtered.length > visibleCount;

  useEffect(() => {
    setVisibleCount(LIST_BATCH_SIZE);
  }, [searchText, statusFilter, posFilter, topicFilter]);

  useEffect(() => {
    if (!isTabActive || !hasMorePhrases) return;
    if (!isSplitLayout && mobileDetailOpen) return;
    const sentinel = loadMoreRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((cur) => cur + LIST_BATCH_SIZE);
        }
      },
      { rootMargin: '240px 0px' },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [isTabActive, hasMorePhrases, isSplitLayout, mobileDetailOpen, visibleCount]);

  const activePhrase = useMemo(
    () => phrases.find((p) => p.id === selectedId) ?? filtered[0] ?? null,
    [phrases, selectedId, filtered],
  );

  const duplicatePhrase = useMemo(() => {
    const key = normalizePhraseKey(draft.expression);
    if (!key) return null;
    return (
      phrases.find(
        (p) => normalizePhraseKey(p.normalizedKey || p.expression) === key && p.id !== editingId,
      ) ?? null
    );
  }, [draft.expression, phrases, editingId]);

  const handleAddMeaningRow = () => {
    const usedPos = new Set(draft.meanings.map((m) => m.pos));
    const nextPos = POS_SUGGEST_ORDER.find((p) => !usedPos.has(p)) ?? 'other';
    setDraft((prev) => ({
      ...prev,
      meanings: [...prev.meanings, { rowId: nextRowId(), pos: nextPos, meaningZh: '' }],
    }));
  };

  const handleRemoveMeaningRow = (rowId: string) => {
    setDraft((prev) => {
      if (prev.meanings.length <= 1) return prev;
      return {
        ...prev,
        meanings: prev.meanings.filter((r) => r.rowId !== rowId),
      };
    });
  };

  const handleSaveEditor = async () => {
    const expr = draft.expression.trim();
    if (!expr) {
      setModalError('请填写英文词组或词汇内容');
      return;
    }

    const validMeanings: PhraseMeaningEntry[] = draft.meanings
      .map((r) => ({ pos: r.pos, meaningZh: r.meaningZh.trim() }))
      .filter((r) => r.meaningZh.length > 0);

    if (validMeanings.length === 0) {
      setModalError('请至少填写一组有效的词性与中文释义');
      return;
    }

    const now = Date.now();
    const normKey = normalizePhraseKey(expr);
    const existing = editingId ? phrases.find((p) => p.id === editingId) ?? null : null;

    if (existing && !duplicatePhrase) {
      const normalized = normalizePhraseRecord({
        ...existing,
        expression: expr,
        normalizedKey: normKey,
        phonetic: draft.phonetic.trim(),
        meanings: validMeanings,
        meaningZh: formatMeaningsSummary(validMeanings),
        usagePattern: draft.usagePattern.trim(),
        examTrap: draft.examTrap.trim(),
        exampleEn: draft.exampleEn.trim(),
        exampleZh: draft.exampleZh.trim(),
        topicTag: draft.topicTag.trim() || '手动整理',
        userNote: draft.userNote.trim() || undefined,
        updatedAt: now,
      });
      await onSavePhrase(normalized);
      setSelectedId(normalized.id);
      setEditorOpen(false);
      showToast(`已更新词组：${normalized.expression}`);
      return;
    }

    if (duplicatePhrase && !existing) {
      const { nextPhrases, affectedIds } = mergePhrasesIntoBook(
        phrases,
        [
          {
            expression: expr,
            phonetic: draft.phonetic.trim(),
            meanings: validMeanings,
            usagePattern: draft.usagePattern.trim(),
            exampleEn: draft.exampleEn.trim(),
            exampleZh: draft.exampleZh.trim(),
            topicTag: draft.topicTag.trim() || duplicatePhrase.topicTag,
            userNote: draft.userNote.trim() || undefined,
            source: duplicatePhrase.source,
          },
        ],
        now,
      );
      const mergedRec = nextPhrases.find((p) => affectedIds.includes(p.id));
      if (mergedRec) {
        await onSavePhrase(mergedRec);
        setSelectedId(mergedRec.id);
        setEditorOpen(false);
        showToast(`已合并新释义到已有词组：${mergedRec.expression}`);
        return;
      }
    }

    const created = normalizePhraseRecord({
      id: existing ? existing.id : `ph_${now}_${Math.random().toString(36).slice(2, 6)}`,
      expression: expr,
      normalizedKey: normKey,
      phonetic: draft.phonetic.trim(),
      meanings: validMeanings,
      meaningZh: formatMeaningsSummary(validMeanings),
      usagePattern: draft.usagePattern.trim(),
      examTrap: draft.examTrap.trim(),
      exampleEn: draft.exampleEn.trim(),
      exampleZh: draft.exampleZh.trim(),
      topicTag: draft.topicTag.trim() || '手动整理',
      source: existing ? existing.source : 'manual',
      userNote: draft.userNote.trim() || undefined,
      fsrs: existing ? existing.fsrs : initFsrsCard(5.2, now),
      reviewStats: existing?.reviewStats,
      mastered: existing?.mastered ?? false,
      starred: existing?.starred ?? false,
      starredAt: existing?.starredAt,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    await onSavePhrase(created);
    setSelectedId(created.id);
    setEditorOpen(false);
    showToast(existing ? `已更新词组：${created.expression}` : `已新增词组：${created.expression}`);
  };

  const handleExportSheet = async (mode: 'dictation_en' | 'study_full') => {
    const target = filtered.length > 0 ? filtered : phrases;
    if (target.length === 0) return;
    const html = buildPhraseSheetHtml(target, mode);
    const fname =
      mode === 'dictation_en'
        ? `沪英研习_词组默写卷_${target.length}条.html`
        : `沪英研习_重点词组清单_${target.length}条.html`;
    try {
      const saved = await exportPrintableHtml(fname, html);
      showToast(`已导出打印卷：${saved}`);
    } catch (e) {
      showToast(`导出失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const renderDetailCard = (p: PhraseRecord) => {
    const statusMeta = getPhraseStatusMeta(p);
    const elapsedDays = Math.max(0, (Date.now() - p.fsrs.lastReviewAt) / DAY_MS);
    const rPct = Math.round(computeRetrievability(p.fsrs.stability, elapsedDays) * 100);
    const totalReviews = p.reviewStats?.totalReviews ?? 0;
    const correctCount = p.reviewStats?.correctCount ?? 0;
    const accuracyPct = totalReviews > 0 ? Math.round((correctCount / totalReviews) * 100) : null;

    return (
      <div className="bg-surfaceContainerLow rounded-[24px] p-4 sm:p-5 space-y-4">
        {/* 顶栏操作 */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          {!isSplitLayout ? (
            <RippleButton
              onClick={() => {
                setSubpageDirection('pop');
                setMobileDetailOpen(false);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-surfaceContainerHigh text-[13px] font-medium text-onSurface"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <ArrowLeft className="w-4 h-4" /> 返回列表
              </span>
            </RippleButton>
          ) : (
            <RippleButton
              onClick={() => setListCollapsed((v) => !v)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-surfaceContainerHigh text-[13px] font-medium text-onSurfaceVariant"
              title={listCollapsed ? '展开左侧词组列表' : '折叠左侧词组列表'}
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {listCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
                {listCollapsed ? '展开列表' : '专注阅读'}
              </span>
            </RippleButton>
          )}

          <div className="flex items-center gap-1.5 flex-wrap">
            <RippleButton
              onClick={() => onQuickLookup(p.expression)}
              className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-[12px] font-semibold text-primary inline-flex items-center gap-1"
            >
              <span className="relative z-10 inline-flex items-center gap-1">
                <BookA className="w-4 h-4" /> 词典详查
              </span>
            </RippleButton>
            <RippleButton
              onClick={() => onStartReviewPhrases([p.id])}
              className="min-h-[40px] px-3.5 rounded-full bg-primary text-onPrimary text-[12px] font-semibold inline-flex items-center gap-1"
            >
              <span className="relative z-10 inline-flex items-center gap-1">
                <GraduationCap className="w-4 h-4" /> 复习此卡
              </span>
            </RippleButton>
            {onToggleStarPhrase && (
              <StarToggleButton
                starred={Boolean(p.starred)}
                ariaLabel={p.starred ? '取消收藏' : '收藏词组'}
                title={p.starred ? '取消收藏' : '加入收藏'}
                onToggle={() => void onToggleStarPhrase(p.id)}
              />
            )}
            <RippleButton
              onClick={() => openEditModal(p)}
              className="w-10 h-10 rounded-full bg-surfaceContainerHigh text-onSurfaceVariant inline-flex items-center justify-center"
              title="编辑词组"
              aria-label="编辑词组"
            >
              <Edit3 className="relative z-10 w-4 h-4" />
            </RippleButton>
            <RippleButton
              onClick={() => {
                void onDeletePhrase(p.id);
                if (!isSplitLayout) {
                  setSubpageDirection('pop');
                  setMobileDetailOpen(false);
                }
                showToast(`已删除词组：${p.expression}`);
              }}
              className="w-10 h-10 rounded-full fl-badge-rose inline-flex items-center justify-center"
              title="删除词组"
              aria-label="删除词组"
            >
              <Trash2 className="relative z-10 w-4 h-4" />
            </RippleButton>
          </div>
        </div>

        {/* 主标题、音标与朗读 */}
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <h2 className="text-[24px] font-bold text-onSurface tracking-tight break-words m3-selectable">
                {p.expression}
              </h2>
              {p.phonetic && (
                <div className="text-[13px] font-mono text-onSurfaceVariant mt-0.5 m3-selectable">
                  {p.phonetic}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <RippleButton
                onClick={() => void playEnglishPronunciation(p.expression, 'uk')}
                className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-[12px] font-medium text-onSurface inline-flex items-center gap-1"
              >
                <span className="relative z-10 inline-flex items-center gap-1">
                  <Volume2 className="w-4 h-4 text-primary" /> 英
                </span>
              </RippleButton>
              <RippleButton
                onClick={() => void playEnglishPronunciation(p.expression, 'us')}
                className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-[12px] font-medium text-onSurface inline-flex items-center gap-1"
              >
                <span className="relative z-10 inline-flex items-center gap-1">
                  <Volume2 className="w-4 h-4 text-primary" /> 美
                </span>
              </RippleButton>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${statusMeta.badgeClass}`}>
              {statusMeta.label}
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-surfaceContainerHigh text-onSurfaceVariant">
              #{p.topicTag}
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-secondaryContainer text-onSecondaryContainer">
              {formatPhraseSourceLabel(p.source)}
            </span>
          </div>
        </div>

        {/* 多词性中文释义与用法 */}
        <div className="bg-surfaceContainer rounded-[16px] p-4 space-y-3">
          <div className="space-y-1.5 m3-selectable">
            <div className="text-[12px] font-semibold text-primary">词性与中文释义</div>
            <PhraseMeaningsRows meanings={p.meanings} fallbackMeaningZh={p.meaningZh} size="md" />
          </div>

          {p.usagePattern && (
            <div className="bg-surfaceContainerHigh rounded-[12px] p-3 m3-selectable">
              <div className="text-[11px] font-semibold text-[rgb(var(--sem-sage-fg))]">
                固定搭配 / 用法结构
              </div>
              <div className="text-[13px] text-onSurface mt-0.5 font-mono">{p.usagePattern}</div>
            </div>
          )}

          {p.examTrap && (
            <div className="rounded-[12px] fl-badge-amber p-3 m3-selectable">
              <div className="text-[11px] font-bold">易错排雷警示</div>
              <div className="text-[12px] mt-0.5 leading-relaxed">{p.examTrap}</div>
            </div>
          )}
        </div>

        {/* 语境例句 */}
        {p.exampleEn && (
          <div className="bg-surfaceContainer rounded-[16px] p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-primary">语境例句</span>
              <RippleButton
                onClick={() => void playEnglishPronunciation(p.exampleEn, 'us')}
                className="min-h-[36px] px-3 rounded-full bg-surfaceContainerHigh text-primary text-[11px] font-medium inline-flex items-center gap-1"
              >
                <span className="relative z-10 inline-flex items-center gap-1">
                  <Volume2 className="w-3.5 h-3.5" /> 朗读例句
                </span>
              </RippleButton>
            </div>
            <p className="text-[14px] text-onSurface leading-relaxed m3-selectable">{p.exampleEn}</p>
            {p.exampleZh && (
              <p className="text-[12px] text-onSurfaceVariant m3-selectable">{p.exampleZh}</p>
            )}
          </div>
        )}

        {/* 个人笔记 */}
        {p.userNote && (
          <div className="bg-surfaceContainer rounded-[16px] p-4 text-[13px] text-onSurfaceVariant leading-relaxed m3-selectable">
            <strong className="text-onSurface">个人笔记：</strong>
            {p.userNote}
          </div>
        )}

        {/* FSRS 记忆指标 */}
        <div className="bg-surfaceContainer rounded-[16px] p-4 space-y-2.5">
          <div className="text-[12px] font-semibold text-primary">FSRS 记忆曲线与复习统计</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-[12px] bg-surfaceContainerHigh p-3">
              <div className="text-[11px] text-onSurfaceVariant">记忆留存率</div>
              <div className="text-[14px] font-bold font-mono text-primary tabular-nums mt-0.5">
                R = {rPct}%
              </div>
            </div>
            <div className="rounded-[12px] bg-surfaceContainerHigh p-3">
              <div className="text-[11px] text-onSurfaceVariant">记忆稳定度</div>
              <div className="text-[14px] font-bold font-mono text-onSurface tabular-nums mt-0.5">
                S = {p.fsrs.stability.toFixed(1)} 天
              </div>
            </div>
            <div className="rounded-[12px] bg-surfaceContainerHigh p-3">
              <div className="text-[11px] text-onSurfaceVariant">复习统计</div>
              <div className="text-[14px] font-bold text-onSurface tabular-nums mt-0.5">
                {totalReviews} 次{accuracyPct !== null ? ` · ${accuracyPct}%` : ''}
              </div>
            </div>
            <div className="rounded-[12px] bg-surfaceContainerHigh p-3">
              <div className="text-[11px] text-onSurfaceVariant">下次复习</div>
              <div className="text-[14px] font-semibold text-onSurface tabular-nums mt-0.5">
                {new Date(p.fsrs.nextReviewAt).toLocaleDateString('zh-CN')}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderListPane = () => (
    <div className="space-y-3">
      {/* 标准 M3 全圆角 Search Bar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 h-[52px] rounded-full bg-surfaceContainerHigh px-4 flex items-center gap-3">
          <Search className="w-5 h-5 text-onSurfaceVariant shrink-0 pointer-events-none" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="搜索词组、释义、用法或标签..."
            className="w-full bg-transparent text-[14px] text-onSurface placeholder:text-onSurfaceVariant focus:outline-none"
          />
          {searchText && (
            <button
              type="button"
              onClick={() => setSearchText('')}
              aria-label="清空搜索"
              className="w-8 h-8 rounded-full inline-flex items-center justify-center text-onSurfaceVariant m3-state shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        {isSplitLayout && (
          <RippleButton
            onClick={openCreateModal}
            className="h-[52px] px-5 rounded-full bg-primaryContainer text-onPrimaryContainer text-[13px] font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> 添加词组
            </span>
          </RippleButton>
        )}
      </div>

      {/* 横滑全圆角状态 Filter Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
        {(
          [
            { id: 'all', label: `全部 ${statusCounts.all}`, activeCls: 'bg-secondaryContainer text-onSecondaryContainer' },
            { id: 'unreviewed', label: `还未复习 ${statusCounts.unreviewed}`, activeCls: 'fl-badge-violet' },
            { id: 'due', label: `今日到期 ${statusCounts.due}`, activeCls: 'fl-badge-amber' },
            { id: 'learning', label: `复习中 ${statusCounts.learning}`, activeCls: 'fl-badge-sky' },
            { id: 'mastered', label: `已牢记 ${statusCounts.mastered}`, activeCls: 'fl-badge-sage' },
          ] as const
        ).map((tab) => (
          <RippleButton
            key={tab.id}
            onClick={() => setStatusFilter(tab.id)}
            className={`shrink-0 min-h-[36px] px-3.5 rounded-full text-[12px] font-semibold transition-colors ${
              statusFilter === tab.id
                ? tab.activeCls
                : 'bg-surfaceContainerHigh text-onSurfaceVariant'
            }`}
          >
            <span className="relative z-10 tabular-nums">{tab.label}</span>
          </RippleButton>
        ))}
      </div>

      {/* 紧凑 Tonal Action Chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
        <RippleButton
          onClick={() => setFilterSheetOpen(true)}
          className={`shrink-0 min-h-[36px] px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 ${
            activeFilterCount > 0
              ? 'bg-secondaryContainer text-onSecondaryContainer font-semibold'
              : 'bg-surfaceContainerLow text-onSurfaceVariant'
          }`}
        >
          <span className="relative z-10 inline-flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {activeFilterCount > 0 ? `筛选 (${activeFilterCount})` : '筛选'}
          </span>
        </RippleButton>

        {filtered.length > 0 && (
          <>
            <RippleButton
              onClick={() => onStartReviewPhrases(filtered.map((p) => p.id))}
              className="shrink-0 min-h-[36px] px-3.5 rounded-full bg-primary text-onPrimary text-[12px] font-semibold inline-flex items-center gap-1.5"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <GraduationCap className="w-3.5 h-3.5" /> 复习当前列表 ({filtered.length})
              </span>
            </RippleButton>
            <RippleButton
              onClick={() => void handleExportSheet('study_full')}
              className="shrink-0 min-h-[36px] px-3 rounded-full bg-surfaceContainerLow text-onSurface text-[12px] font-medium inline-flex items-center gap-1"
            >
              <span className="relative z-10 inline-flex items-center gap-1">
                <Printer className="w-3.5 h-3.5 text-primary" /> 导出背诵表
              </span>
            </RippleButton>
            <RippleButton
              onClick={() => void handleExportSheet('dictation_en')}
              className="shrink-0 min-h-[36px] px-3 rounded-full bg-surfaceContainerLow text-onSurface text-[12px] font-medium inline-flex items-center gap-1"
            >
              <span className="relative z-10 inline-flex items-center gap-1">
                <Printer className="w-3.5 h-3.5 text-primary" /> 导出默写卷
              </span>
            </RippleButton>
          </>
        )}
      </div>

      {/* M3 Expressive Segmented List */}
      {filtered.length === 0 ? (
        <div className="bg-surfaceContainerLow rounded-[24px] py-12 px-5 text-center text-[13px] text-onSurfaceVariant space-y-2">
          <div>当前筛选条件下暂无词组</div>
          <div className="text-[12px]">点击右下角「添加词组」，或前往「词典」查词一键收藏。</div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="m3-seg-list">
            {visibleFiltered.map((p) => (
              <PhraseListItem
                key={p.id}
                phrase={p}
                selected={isSplitLayout && activePhrase?.id === p.id}
                onSelect={handleSelectPhraseItem}
              />
            ))}
          </div>
          {hasMorePhrases && (
            <div ref={loadMoreRef} className="flex justify-center pt-1">
              <RippleButton
                onClick={() => setVisibleCount((cur) => cur + LIST_BATCH_SIZE)}
                className="min-h-[40px] px-4 rounded-full bg-surfaceContainerHigh text-onSurfaceVariant text-[12px] font-semibold"
              >
                <span className="relative z-10">
                  加载更多（剩余 {filtered.length - visibleFiltered.length} 条）
                </span>
              </RippleButton>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div ref={rootRef} className="space-y-3">
      {toast && (
        <div className="rounded-[16px] bg-secondaryContainer text-onSecondaryContainer px-4 py-2.5 text-[13px] font-medium">
          {toast}
        </div>
      )}

      {isSplitLayout ? (
        <div className={`grid gap-4 items-start ${listCollapsed ? 'grid-cols-1' : 'grid-cols-12'}`}>
          {!listCollapsed && <div className="col-span-5 xl:col-span-4">{renderListPane()}</div>}
          <div className={listCollapsed ? 'col-span-1' : 'col-span-7 xl:col-span-8'}>
            {activePhrase ? (
              renderDetailCard(activePhrase)
            ) : (
              <div className="bg-surfaceContainerLow rounded-[24px] p-10 text-center text-[13px] text-onSurfaceVariant">
                从左侧选择一条词组查看多词性释义、FSRS 记忆指标与用法例句。
              </div>
            )}
          </div>
        </div>
      ) : (
        <PrismSubpageView
          viewKey={mobileDetailOpen ? `detail_${activePhrase?.id}` : 'list'}
          direction={subpageDirection}
        >
          {mobileDetailOpen && activePhrase ? renderDetailCard(activePhrase) : renderListPane()}
        </PrismSubpageView>
      )}

      {/* 词性 / 话题筛选 M3ModalBottomSheet */}
      <M3ModalBottomSheet
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        title="筛选词性与话题"
        trailing={
          activeFilterCount > 0 ? (
            <RippleButton
              onClick={() => {
                setPosFilter('all');
                setTopicFilter('all');
              }}
              className="min-h-[40px] px-3 rounded-full text-[13px] font-semibold text-primary"
            >
              <span className="relative z-10">重置</span>
            </RippleButton>
          ) : null
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold text-onSurfaceVariant block px-1">
              词性筛选
            </span>
            <FlSelect
              title="选择词性"
              value={posFilter}
              onChange={(v) => setPosFilter(v as PhrasePos | 'all')}
              options={[
                { value: 'all', label: '全部词性' },
                ...POS_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-[13px] font-semibold text-onSurfaceVariant block px-1">
              话题标签
            </span>
            <FlSelect
              title="选择话题标签"
              searchable={topicTags.length > 6}
              value={topicFilter}
              onChange={setTopicFilter}
              options={[
                { value: 'all', label: '全部话题标签' },
                ...topicTags.map((t) => ({ value: t, label: `#${t}` })),
              ]}
            />
          </div>

          <RippleButton
            onClick={() => setFilterSheetOpen(false)}
            className="w-full min-h-[48px] rounded-full bg-primary text-onPrimary text-[14px] font-semibold"
          >
            <span className="relative z-10">应用筛选（共 {filtered.length} 条）</span>
          </RippleButton>
        </div>
      </M3ModalBottomSheet>

      {/* 添加 / 编辑词组 M3ModalBottomSheet */}
      <M3ModalBottomSheet
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editingId ? '编辑词组卡片' : '手动添加词组'}
        maxWidthClass="sm:max-w-xl"
        trailing={
          <RippleButton
            onClick={() => void handleSaveEditor()}
            className="min-h-[40px] px-4 rounded-full bg-primary text-onPrimary text-[13px] font-semibold"
          >
            <span className="relative z-10">保存</span>
          </RippleButton>
        }
      >
        <div className="space-y-4 text-xs pb-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1.5 sm:col-span-2 block">
              <span className="text-[12px] text-onSurfaceVariant font-semibold px-1">英文内容 *</span>
              <input
                value={draft.expression}
                onChange={(e) => {
                  setModalError('');
                  setDraft({ ...draft, expression: e.target.value });
                }}
                placeholder="如 account / account for"
                className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
            <label className="space-y-1.5 block">
              <span className="text-[12px] text-onSurfaceVariant font-semibold px-1">音标（选填）</span>
              <input
                value={draft.phonetic}
                onChange={(e) => setDraft({ ...draft, phonetic: e.target.value })}
                placeholder="/əˈkaʊnt/"
                className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm font-mono text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
          </div>

          {duplicatePhrase && (
            <div className="rounded-[16px] fl-badge-amber px-4 py-2.5 text-[12px]">
              词组本中已存在「{duplicatePhrase.expression}」，保存将自动保留其原有记忆曲线并增量合并词性释义。
            </div>
          )}

          {/* 动态「词性 + 中文释义」多行列表 */}
          <div className="space-y-2.5">
            <span className="text-[12px] text-onSurfaceVariant font-semibold block px-1">
              词性与中文释义 *（支持多组）
            </span>

            <div className="space-y-2.5">
              {draft.meanings.map((row, idx) => (
                <div key={row.rowId} className="flex items-center gap-2">
                  <div className="w-[128px] sm:w-[148px] shrink-0">
                    <FlSelect
                      title="选择词性"
                      value={row.pos}
                      onChange={(v) => {
                        setDraft((prev) => ({
                          ...prev,
                          meanings: prev.meanings.map((it) =>
                            it.rowId === row.rowId ? { ...it, pos: v as PhrasePos } : it,
                          ),
                        }));
                      }}
                      options={POS_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                    />
                  </div>
                  <input
                    value={row.meaningZh}
                    onChange={(e) => {
                      setModalError('');
                      const val = e.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        meanings: prev.meanings.map((it) =>
                          it.rowId === row.rowId ? { ...it, meaningZh: val } : it,
                        ),
                      }));
                    }}
                    placeholder={`第 ${idx + 1} 组中文释义`}
                    className="flex-1 min-w-0 px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                  <RippleButton
                    disabled={draft.meanings.length <= 1}
                    onClick={() => handleRemoveMeaningRow(row.rowId)}
                    title="删除此组词性释义"
                    aria-label="删除此组词性释义"
                    className="w-11 h-11 rounded-[14px] bg-surfaceContainerHigh text-[rgb(var(--sem-rose-fg))] inline-flex items-center justify-center disabled:opacity-30 shrink-0"
                  >
                    <Trash2 className="relative z-10 w-4 h-4" />
                  </RippleButton>
                </div>
              ))}
            </div>

            <RippleButton
              onClick={handleAddMeaningRow}
              className="min-h-[40px] px-4 rounded-full bg-secondaryContainer text-onSecondaryContainer text-[12px] font-semibold inline-flex items-center gap-1.5"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> 添加一组词性释义
              </span>
            </RippleButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="space-y-1.5 sm:col-span-2 block">
              <span className="text-[12px] text-onSurfaceVariant px-1">常见搭配 / 用法结构</span>
              <input
                value={draft.usagePattern}
                onChange={(e) => setDraft({ ...draft, usagePattern: e.target.value })}
                placeholder="如 account for + n. / be committed to + doing"
                className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
            <label className="space-y-1.5 sm:col-span-2 block">
              <span className="text-[12px] text-onSurfaceVariant px-1">英文例句</span>
              <input
                value={draft.exampleEn}
                onChange={(e) => setDraft({ ...draft, exampleEn: e.target.value })}
                placeholder="输入地道英文例句"
                className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
            <label className="space-y-1.5 sm:col-span-2 block">
              <span className="text-[12px] text-onSurfaceVariant px-1">例句翻译</span>
              <input
                value={draft.exampleZh}
                onChange={(e) => setDraft({ ...draft, exampleZh: e.target.value })}
                placeholder="输入中文译文"
                className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
            <label className="space-y-1.5 block">
              <span className="text-[12px] text-onSurfaceVariant px-1">分组标签</span>
              <input
                value={draft.topicTag}
                onChange={(e) => setDraft({ ...draft, topicTag: e.target.value })}
                placeholder="如 高频词组 / 熟词僻义"
                className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
            <label className="space-y-1.5 block">
              <span className="text-[12px] text-onSurfaceVariant px-1">个人笔记</span>
              <input
                value={draft.userNote}
                onChange={(e) => setDraft({ ...draft, userNote: e.target.value })}
                placeholder="记录个人记忆技巧"
                className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
          </div>

          {modalError && (
            <div className="rounded-[16px] bg-errorContainer text-onErrorContainer px-4 py-2.5 text-[12px]">
              {modalError}
            </div>
          )}
        </div>
      </M3ModalBottomSheet>
    </div>
  );
};

export const PhrasesPage = React.memo(PhrasesPageInner);

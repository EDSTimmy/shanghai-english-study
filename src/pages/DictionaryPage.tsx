import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  Check,
  Clock,
  Flame,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { buildDictDeepExplainPrompt } from '../data/shanghaiEnglishRules';
import { CORE_OFFLINE_DICT } from '../data/coreOfflineDict';
import {
  normalizePhraseKey,
  parseZhDefinitionsToMeanings,
  PhraseMeaningEntry,
  PhrasePos,
  PhraseRecord,
  PhraseSourceType,
} from '../db/repository';
import {
  DictAiDeepExplain,
  DictSuggestItem,
  lookupWordHybrid,
  normalizeDictKey,
  playEnglishPronunciation,
  suggestWordsHybrid,
  UnifiedDictEntry,
} from '../services/dictService';
import {
  AiSettings,
  ClipboardTaskPacket,
  extractAndRepairJson,
  formatErrorMessage,
  formatSelectionSummary,
  resolveDefaultAiSelection,
  runUnifiedAiTask,
} from '../services/llmService';
import { ClipboardBridgeSheet } from '../components/ClipboardBridgeSheet';
import { M3RippleLayer, useM3Ripple } from '../components/M3Ripple';

export interface DictionaryNavIntent {
  nonce: number;
  query: string;
  focusSearch?: boolean;
}

export interface DictionaryPhrasePayload {
  expression: string;
  phonetic?: string;
  meanings: PhraseMeaningEntry[];
  usagePattern?: string;
  exampleEn?: string;
  exampleZh?: string;
  topicTag?: string;
  source?: PhraseSourceType;
}

interface DictionaryPageProps {
  aiSettings: AiSettings;
  dictCache: Record<string, UnifiedDictEntry>;
  phrases: PhraseRecord[];
  navIntent?: DictionaryNavIntent | null;
  onSaveDictCache: (entry: UnifiedDictEntry) => Promise<void>;
  onDeleteDictCache: (wordKey: string) => Promise<void>;
  onDeleteDictCacheBatch?: (wordKeys: string[]) => Promise<void>;
  onSaveToPhraseBook: (
    items: DictionaryPhrasePayload[],
  ) => Promise<{ addedCount: number; mergedCount: number }>;
  onOpenPhraseByKey: (normKey: string) => void;
}

function mapEnPosToPhrasePos(rawPos: string, expression: string): PhrasePos {
  const norm = (rawPos || '').trim().toLowerCase();
  if (norm === 'noun' || norm === 'n' || norm === 'n.') return 'n.';
  if (norm === 'verb' || norm === 'v' || norm === 'v.') return 'v.';
  if (norm === 'adjective' || norm === 'adj' || norm === 'adj.') return 'adj.';
  if (norm === 'adverb' || norm === 'adv' || norm === 'adv.') return 'adv.';
  if (norm === 'preposition' || norm === 'prep' || norm === 'prep.') return 'prep.';
  if (norm === 'conjunction' || norm === 'conj' || norm === 'conj.') return 'conj.';
  if (norm === 'pronoun' || norm === 'pron' || norm === 'pron.') return 'pron.';
  if (norm === 'idiom' || norm === 'phrase' || norm === 'phr.') return 'phr.';
  return expression.trim().includes(' ') ? 'phr.' : 'other';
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

const DictionaryPageInner: React.FC<DictionaryPageProps> = ({
  aiSettings,
  dictCache,
  phrases,
  navIntent,
  onSaveDictCache,
  onDeleteDictCache,
  onDeleteDictCacheBatch,
  onSaveToPhraseBook,
  onOpenPhraseByKey,
}) => {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<DictSuggestItem[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [activeEntry, setActiveEntry] = useState<UnifiedDictEntry | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [clipboardPacket, setClipboardPacket] = useState<ClipboardTaskPacket | null>(null);
  const suggestTimerRef = useRef<number | null>(null);
  const lastNavNonceRef = useRef<number>(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const phraseKeySet = useMemo(() => {
    const s = new Set<string>();
    for (const p of phrases) s.add(normalizePhraseKey(p.normalizedKey || p.expression));
    return s;
  }, [phrases]);

  const recentEntries = useMemo(
    () =>
      Object.values(dictCache)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 14),
    [dictCache],
  );

  const allHotLookups = useMemo(
    () =>
      Object.values(dictCache)
        .filter((e) => e.lookupCount >= 2 && !phraseKeySet.has(normalizePhraseKey(e.word)))
        .sort((a, b) => b.lookupCount - a.lookupCount),
    [dictCache, phraseKeySet],
  );

  const hotLookups = useMemo(() => allHotLookups.slice(0, 6), [allHotLookups]);

  const activeSelectionSummary = useMemo(
    () => formatSelectionSummary(resolveDefaultAiSelection(aiSettings, true), aiSettings),
    [aiSettings],
  );

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? '' : cur)), 2600);
  };

  const deleteDictCacheKeys = async (keys: string[]) => {
    const unique = Array.from(new Set(keys.filter(Boolean)));
    if (unique.length === 0) return;
    if (onDeleteDictCacheBatch) {
      await onDeleteDictCacheBatch(unique);
    } else {
      for (const k of unique) {
        await onDeleteDictCache(k);
      }
    }
  };

  const handleDeleteHotLookup = async (item: UnifiedDictEntry) => {
    await onDeleteDictCache(item.wordKey);
    showToast(`已删除高频搜索：${item.word}`);
  };

  const handleClearHotLookups = async () => {
    if (allHotLookups.length === 0) return;
    await deleteDictCacheKeys(allHotLookups.map((item) => item.wordKey));
    showToast('已清空高频搜索记录');
  };

  const handleDeleteRecentEntry = async (item: UnifiedDictEntry) => {
    await onDeleteDictCache(item.wordKey);
    showToast(`已删除查词记录：${item.word}`);
  };

  const handleClearRecentEntries = async () => {
    const allKeys = Object.keys(dictCache);
    if (allKeys.length === 0) return;
    await deleteDictCacheKeys(allKeys);
    showToast('已清空最近查词缓存');
  };

  const handleLookup = async (rawWord: string, forceOnline = false) => {
    const cleaned = rawWord.trim();
    if (!cleaned) return;
    setQuery(cleaned);
    setShowSuggest(false);
    setErrorMsg('');
    setLoading(true);
    try {
      const key = normalizeDictKey(cleaned);
      const entry = await lookupWordHybrid(cleaned, {
        proxyUrl: aiSettings.proxyUrl,
        cached: dictCache[key] ?? null,
        forceOnline,
      });
      setActiveEntry(entry);
      await onSaveDictCache(entry);
    } catch (e) {
      setErrorMsg(formatErrorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!navIntent || navIntent.nonce === lastNavNonceRef.current) {
      return;
    }
    lastNavNonceRef.current = navIntent.nonce;
    if (navIntent.query?.trim()) {
      void handleLookup(navIntent.query);
      return;
    }
    if (navIntent.focusSearch) {
      setQuery('');
      setSuggestions([]);
      setShowSuggest(false);
      setActiveEntry(null);
      setErrorMsg('');
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navIntent]);

  useEffect(() => {
    if (suggestTimerRef.current) window.clearTimeout(suggestTimerRef.current);
    const cleaned = query.trim();
    if (!cleaned) {
      setSuggestions([]);
      return;
    }
    suggestTimerRef.current = window.setTimeout(async () => {
      const list = await suggestWordsHybrid(cleaned);
      setSuggestions(list);
    }, 180);
    return () => {
      if (suggestTimerRef.current) window.clearTimeout(suggestTimerRef.current);
    };
  }, [query]);

  const handleAddMainToPhraseBook = async (entry: UnifiedDictEntry) => {
    const key = normalizePhraseKey(entry.word);
    if (phraseKeySet.has(key)) {
      onOpenPhraseByKey(key);
      return;
    }

    let meanings: PhraseMeaningEntry[] =
      entry.zhDefinitions.length > 0
        ? parseZhDefinitionsToMeanings(entry.zhDefinitions, entry.word)
        : [];

    if (meanings.length === 0 && entry.enDefinitions.length > 0) {
      meanings = entry.enDefinitions
        .map((ed) => ({
          pos: mapEnPosToPhrasePos(ed.pos, entry.word),
          meaningZh: ed.definitions.filter(Boolean).slice(0, 2).join('；'),
        }))
        .filter((m) => m.meaningZh.length > 0);
    }

    if (meanings.length === 0) {
      meanings = [
        {
          pos: entry.word.trim().includes(' ') ? 'phr.' : 'other',
          meaningZh: '（待补充释义）',
        },
      ];
    }

    const phonetic = entry.usPhonetic
      ? `/${entry.usPhonetic}/`
      : entry.ukPhonetic
        ? `/${entry.ukPhonetic}/`
        : '';

    const res = await onSaveToPhraseBook([
      {
        expression: entry.word,
        phonetic,
        meanings,
        usagePattern: entry.usagePattern || '',
        exampleEn: entry.sentences[0]?.en || entry.aiDeepExplain?.gaokao_translation_demo?.en || '',
        exampleZh: entry.sentences[0]?.zh || entry.aiDeepExplain?.gaokao_translation_demo?.zh || '',
        topicTag: entry.examTags[0] || '词典收藏',
        source: 'dictionary',
      },
    ]);
    showToast(
      res.addedCount > 0 ? `已收藏到词组：${entry.word}` : `已合并更新词性释义：${entry.word}`,
    );
  };

  const handleAddSubPhrase = async (
    expr: string,
    meaningZh: string,
    usage = '',
    exEn = '',
    exZh = '',
    tag = '词典固定搭配',
  ) => {
    const cleanMeaning = (meaningZh || '').trim() || '（待补充释义）';
    const res = await onSaveToPhraseBook([
      {
        expression: expr,
        phonetic: '',
        meanings: [{ pos: 'phr.', meaningZh: cleanMeaning }],
        usagePattern: usage,
        exampleEn: exEn,
        exampleZh: exZh,
        topicTag: tag,
        source: 'dictionary',
      },
    ]);
    showToast(res.addedCount > 0 ? `已收藏搭配：${expr}` : `词组中已有，已合并更新：${expr}`);
  };

  const applyAiDeepJson = async (rawText: string, source: 'api' | 'clipboard') => {
    const parsed = extractAndRepairJson<DictAiDeepExplain>(rawText, source);
    const targetWord = (activeEntry?.word || parsed.word || query).trim();
    const key = normalizeDictKey(targetWord);
    const base: UnifiedDictEntry = activeEntry ?? {
      word: targetWord,
      wordKey: key,
      ukPhonetic: parsed.phonetic?.replace(/\//g, '') ?? '',
      usPhonetic: parsed.phonetic?.replace(/\//g, '') ?? '',
      examTags: ['AI 高考语境深解'],
      zhDefinitions: parsed.core_summary ? [parsed.core_summary] : [],
      enDefinitions: [],
      wordForms: [],
      phrases: (parsed.collocations ?? []).map((c) => ({
        expression: c.expression,
        meaningZh: c.meaning_zh,
      })),
      sentences: parsed.gaokao_translation_demo
        ? [
            {
              en: parsed.gaokao_translation_demo.en,
              zh: parsed.gaokao_translation_demo.zh,
              source: 'AI 上海高考例句',
            },
          ]
        : [],
      synonyms: [],
      antonyms: [],
      sources: ['AI 语境深解'],
      lookupCount: 1,
      updatedAt: Date.now(),
    };
    const updated: UnifiedDictEntry = {
      ...base,
      aiDeepExplain: parsed,
      sources: Array.from(new Set([...base.sources, 'AI 语境深解'])),
      updatedAt: Date.now(),
    };
    setActiveEntry(updated);
    await onSaveDictCache(updated);
    showToast('已完成上海高考 AI 语境深解并缓存到本地');
  };

  const handleRunAiDeepExplain = async () => {
    const target = (activeEntry?.word || query).trim();
    if (!target) return;
    const sel = resolveDefaultAiSelection(aiSettings, true);
    const prompt = buildDictDeepExplainPrompt(
      target,
      activeEntry?.zhDefinitions.slice(0, 2).join('；'),
    );
    if (sel.provider === 'clipboard') {
      setClipboardPacket({
        title: `词典 AI 语境深解：${target}`,
        promptText: prompt,
        attachmentHint: '无需附带图片，复制 Prompt 发给任意 AI 并将返回的 JSON 粘贴回下方。',
      });
      return;
    }
    setAiBusy(true);
    setErrorMsg('');
    try {
      const resp = await runUnifiedAiTask({
        settings: aiSettings,
        selection: sel,
        promptText: prompt,
        expectJson: true,
      });
      await applyAiDeepJson(resp.text, 'api');
    } catch (e) {
      setErrorMsg(`AI 深解失败：${formatErrorMessage(e)}`);
    } finally {
      setAiBusy(false);
    }
  };

  const mainInBook = activeEntry ? phraseKeySet.has(normalizePhraseKey(activeEntry.word)) : false;

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {/* 标准 M3 全圆角 Search Bar */}
      <div className="space-y-3 relative z-20">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1">
            <div className="h-[56px] rounded-full bg-surfaceContainerHigh px-4 flex items-center gap-3">
              <Search className="w-5 h-5 text-onSurfaceVariant shrink-0 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onFocus={() => setShowSuggest(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShowSuggest(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleLookup(query);
                  }
                }}
                placeholder="输入英文单词、词组或中文反查..."
                className="w-full bg-transparent text-[15px] text-onSurface placeholder:text-onSurfaceVariant focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSuggestions([]);
                  }}
                  aria-label="清空输入"
                  className="w-9 h-9 rounded-full inline-flex items-center justify-center text-onSurfaceVariant m3-state shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* 联想列表：纯 Tonal surfaceContainerHigh，无边框无白线 */}
            {showSuggest && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+8px)] rounded-[24px] bg-surfaceContainerHigh overflow-hidden z-30 max-h-72 overflow-y-auto p-1.5 space-y-0.5">
                {suggestions.map((sug) => (
                  <RippleButton
                    key={sug.entry}
                    onClick={() => void handleLookup(sug.entry)}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-[16px] text-left flex items-center justify-between gap-3"
                  >
                    <div className="relative z-10 min-w-0 flex-1">
                      <span className="text-[14px] font-semibold text-onSurface">{sug.entry}</span>
                      <span className="text-[12px] text-onSurfaceVariant ml-2 truncate">
                        {sug.explain}
                      </span>
                    </div>
                    {sug.fromOffline && (
                      <span className="relative z-10 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-secondaryContainer text-onSecondaryContainer shrink-0">
                        核心
                      </span>
                    )}
                  </RippleButton>
                ))}
              </div>
            )}
          </div>

          <RippleButton
            disabled={loading || !query.trim()}
            onClick={() => void handleLookup(query)}
            className="min-h-[48px] h-[56px] px-5 rounded-full bg-primary text-onPrimary text-[14px] font-semibold disabled:opacity-50 shrink-0 inline-flex items-center gap-1.5"
          >
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              查词
            </span>
          </RippleButton>
        </div>

        {/* 离线高频快查标签 */}
        {!activeEntry && (
          <div className="bg-surfaceContainerLow rounded-[24px] p-4 space-y-2.5">
            <div className="text-[12px] font-semibold text-onSurfaceVariant">
              高频词组与熟词僻义快查（离线可用）
            </div>
            <div className="flex flex-wrap gap-2">
              {CORE_OFFLINE_DICT.slice(0, 14).map((it) => (
                <RippleButton
                  key={it.word}
                  onClick={() => void handleLookup(it.word)}
                  className="min-h-[36px] px-3.5 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium"
                >
                  <span className="relative z-10">{it.word}</span>
                </RippleButton>
              ))}
            </div>
          </div>
        )}
      </div>

      {toastMsg && (
        <div className="rounded-[16px] bg-secondaryContainer text-onSecondaryContainer px-4 py-2.5 text-[13px] font-medium flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" /> {toastMsg}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-[16px] bg-errorContainer text-onErrorContainer px-4 py-3 text-[13px] flex items-center justify-between gap-3 flex-wrap">
          <span>{errorMsg}</span>
          {query.trim() && (
            <RippleButton
              disabled={aiBusy}
              onClick={() => void handleRunAiDeepExplain()}
              className="min-h-[40px] px-4 rounded-full bg-primary text-onPrimary text-[12px] font-semibold shrink-0"
            >
              <span className="relative z-10">用 AI 语境深解</span>
            </RippleButton>
          )}
        </div>
      )}

      {/* 多次查询待收藏（高频搜索） */}
      {hotLookups.length > 0 && (
        <div className="bg-surfaceContainerLow rounded-[24px] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[rgb(var(--sem-amber-fg))] inline-flex items-center gap-1 shrink-0">
              <Flame className="w-4 h-4" /> 多次查询待收藏
            </span>
            <RippleButton
              onClick={() => void handleClearHotLookups()}
              aria-label="清空高频搜索"
              title="清空高频搜索"
              className="min-h-[32px] px-2.5 rounded-full text-[11px] font-medium text-onSurfaceVariant hover:text-onSurface inline-flex items-center gap-1 shrink-0"
            >
              <span className="relative z-10 inline-flex items-center gap-1">
                <Trash2 className="w-3.5 h-3.5" /> 清空
              </span>
            </RippleButton>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {hotLookups.map((item) => (
              <div
                key={item.wordKey}
                className="inline-flex items-center rounded-full fl-badge-amber overflow-hidden"
              >
                <RippleButton
                  onClick={() => void handleLookup(item.word)}
                  className="min-h-[36px] pl-3 pr-1.5 text-[12px] font-semibold"
                >
                  <span className="relative z-10">
                    {item.word} ×{item.lookupCount}
                  </span>
                </RippleButton>
                <RippleButton
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteHotLookup(item);
                  }}
                  aria-label={`删除高频搜索 ${item.word}`}
                  title={`删除 ${item.word}`}
                  className="min-h-[36px] w-8 pr-1 inline-flex items-center justify-center opacity-80 hover:opacity-100 shrink-0"
                >
                  <X className="relative z-10 w-3.5 h-3.5" />
                </RippleButton>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 主词条详情卡片 */}
      {activeEntry && (
        <div className="bg-surfaceContainerLow rounded-[24px] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3.5">
            <div className="space-y-2.5 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-[26px] font-bold tracking-tight text-onSurface m3-selectable">
                  {activeEntry.word}
                </h2>
                {activeEntry.lookupCount >= 3 && !mainInBook && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold fl-badge-amber">
                    已查 {activeEntry.lookupCount} 次
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <RippleButton
                  onClick={() => void playEnglishPronunciation(activeEntry.word, 'uk')}
                  className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-[12px] font-medium text-onSurface inline-flex items-center gap-1.5"
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 text-primary" />
                    英 {activeEntry.ukPhonetic ? `/${activeEntry.ukPhonetic}/` : '朗读'}
                  </span>
                </RippleButton>
                <RippleButton
                  onClick={() => void playEnglishPronunciation(activeEntry.word, 'us')}
                  className="min-h-[40px] px-3.5 rounded-full bg-surfaceContainerHigh text-[12px] font-medium text-onSurface inline-flex items-center gap-1.5"
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Volume2 className="w-4 h-4 text-primary" />
                    美 {activeEntry.usPhonetic ? `/${activeEntry.usPhonetic}/` : '朗读'}
                  </span>
                </RippleButton>
                {activeEntry.examTags.map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-secondaryContainer text-onSecondaryContainer"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            {/* 操作按钮组 + 极简生效通道摘要 */}
            <div className="flex flex-col sm:items-end gap-2 shrink-0">
              <div className="flex items-center gap-2 flex-wrap">
                <RippleButton
                  onClick={() => void handleAddMainToPhraseBook(activeEntry)}
                  className={`min-h-[48px] px-4 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 ${
                    mainInBook
                      ? 'bg-secondaryContainer text-onSecondaryContainer'
                      : 'bg-primary text-onPrimary'
                  }`}
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    {mainInBook ? (
                      <BookMarked className="w-4 h-4" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    {mainInBook ? '查看词组' : '收藏词组'}
                  </span>
                </RippleButton>
                <RippleButton
                  disabled={aiBusy}
                  onClick={() => void handleRunAiDeepExplain()}
                  className="min-h-[48px] px-4 rounded-full fl-badge-violet text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    {aiBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    AI 语境深解
                  </span>
                </RippleButton>
                <RippleButton
                  disabled={loading}
                  title="强制在线刷新最新词典释义"
                  aria-label="强制在线刷新"
                  onClick={() => void handleLookup(activeEntry.word, true)}
                  className="m3-icon-btn bg-surfaceContainerHigh text-onSurfaceVariant"
                >
                  <RefreshCw className={`relative z-10 w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
                </RippleButton>
              </div>
              <span className="px-3 py-1 rounded-full bg-surfaceContainer text-[11px] font-medium text-onSurfaceVariant truncate max-w-full">
                {activeSelectionSummary}
              </span>
            </div>
          </div>

          {/* 核心释义 */}
          {activeEntry.zhDefinitions.length > 0 && (
            <div className="bg-surfaceContainer rounded-[16px] p-4 space-y-2 m3-selectable">
              <div className="text-[12px] font-semibold text-primary">
                核心释义（{activeEntry.sources.join(' + ')}）
              </div>
              {activeEntry.zhDefinitions.map((def, i) => (
                <div key={i} className="text-[14px] text-onSurface leading-relaxed">
                  {def}
                </div>
              ))}
              {activeEntry.usagePattern && (
                <div className="text-[12px] font-semibold text-[rgb(var(--sem-sage-fg))] pt-1">
                  常见结构：{activeEntry.usagePattern}
                </div>
              )}
              {activeEntry.examTrap && (
                <div className="text-[12px] font-semibold text-[rgb(var(--sem-amber-fg))] pt-0.5">
                  上海高考排雷：{activeEntry.examTrap}
                </div>
              )}
            </div>
          )}

          {/* 词形变化 */}
          {activeEntry.wordForms.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap text-[12px]">
              <span className="text-onSurfaceVariant font-semibold">词形变化</span>
              {activeEntry.wordForms.map((wf, i) => (
                <span
                  key={i}
                  className="px-3 py-1 rounded-full bg-surfaceContainerHigh text-onSurface"
                >
                  {wf.name} <strong className="text-primary">{wf.value}</strong>
                </span>
              ))}
            </div>
          )}

          {/* AI 语境深解面板 */}
          {activeEntry.aiDeepExplain && (
            <div className="rounded-[20px] bg-surfaceContainer p-4 space-y-3.5">
              <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[rgb(var(--sem-violet-fg))]">
                <Sparkles className="w-4 h-4" /> AI 语境深解
              </div>
              {activeEntry.aiDeepExplain.core_summary && (
                <p className="text-[13px] text-onSurface leading-relaxed m3-selectable">
                  {activeEntry.aiDeepExplain.core_summary}
                </p>
              )}

              {activeEntry.aiDeepExplain.polysemy_traps?.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[12px] font-semibold text-[rgb(var(--sem-amber-fg))]">
                    高频熟词僻义陷阱
                  </div>
                  {activeEntry.aiDeepExplain.polysemy_traps.map((t, idx) => (
                    <div
                      key={idx}
                      className="rounded-[16px] bg-surfaceContainerHigh p-3 text-[12px] space-y-1 m3-selectable"
                    >
                      <div className="font-semibold text-onSurface">{t.sense}</div>
                      <div className="text-[rgb(var(--sem-amber-fg))]">{t.hint}</div>
                      {t.example_en && (
                        <div className="text-onSurfaceVariant">
                          {t.example_en} — {t.example_zh}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {activeEntry.aiDeepExplain.collocations?.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[12px] font-semibold text-[rgb(var(--sem-sage-fg))]">
                    高考固定搭配
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeEntry.aiDeepExplain.collocations.map((col, idx) => {
                      const saved = phraseKeySet.has(normalizePhraseKey(col.expression));
                      return (
                        <div
                          key={idx}
                          className="rounded-[16px] bg-surfaceContainerHigh p-3 text-[12px] space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-onSurface m3-selectable">
                              {col.expression}
                            </span>
                            <RippleButton
                              onClick={() =>
                                void handleAddSubPhrase(
                                  col.expression,
                                  col.meaning_zh,
                                  col.usage_pattern,
                                  col.example_en,
                                  col.example_zh,
                                  col.topic_tag || 'AI 高考搭配',
                                )
                              }
                              className={`min-h-[32px] px-3 rounded-full text-[11px] font-semibold shrink-0 ${
                                saved ? 'fl-badge-sage' : 'bg-primary text-onPrimary'
                              }`}
                            >
                              <span className="relative z-10">{saved ? '已收藏' : '收藏'}</span>
                            </RippleButton>
                          </div>
                          <div className="text-onSurfaceVariant m3-selectable">{col.meaning_zh}</div>
                          {col.usage_pattern && (
                            <div className="text-[11px] text-primary m3-selectable">
                              {col.usage_pattern}
                            </div>
                          )}
                          {col.exam_trap && (
                            <div className="text-[11px] text-[rgb(var(--sem-amber-fg))] m3-selectable">
                              排雷：{col.exam_trap}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeEntry.aiDeepExplain.confusables?.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[12px] font-semibold text-[rgb(var(--sem-sky-fg))]">
                    形近 / 近义易混辨析
                  </div>
                  {activeEntry.aiDeepExplain.confusables.map((cf, idx) => (
                    <div key={idx} className="text-[12px] text-onSurface m3-selectable">
                      <strong className="text-[rgb(var(--sem-sky-fg))]">{cf.term}</strong>：{cf.diff}
                    </div>
                  ))}
                </div>
              )}

              {activeEntry.aiDeepExplain.gaokao_translation_demo?.en && (
                <div className="rounded-[16px] bg-surfaceContainerHigh p-3 text-[12px] space-y-1 m3-selectable">
                  <div className="font-semibold text-primary">中译英应用示范</div>
                  <div className="text-onSurfaceVariant">
                    {activeEntry.aiDeepExplain.gaokao_translation_demo.zh}
                  </div>
                  <div className="text-onSurface font-medium">
                    {activeEntry.aiDeepExplain.gaokao_translation_demo.en}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 相关固定短语 */}
          {activeEntry.phrases.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-[13px] font-semibold text-onSurface">常见固定词组与搭配</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeEntry.phrases.map((ph, i) => {
                  const saved = phraseKeySet.has(normalizePhraseKey(ph.expression));
                  return (
                    <div
                      key={i}
                      className="bg-surfaceContainer rounded-[16px] p-3 flex items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-onSurface truncate m3-selectable">
                          {ph.expression}
                        </div>
                        <div className="text-[12px] text-onSurfaceVariant truncate">
                          {ph.meaningZh}
                        </div>
                      </div>
                      <RippleButton
                        onClick={() => void handleAddSubPhrase(ph.expression, ph.meaningZh)}
                        className={`min-h-[36px] px-3 rounded-full text-[11px] font-semibold shrink-0 ${
                          saved ? 'fl-badge-sage' : 'bg-secondaryContainer text-onSecondaryContainer'
                        }`}
                      >
                        <span className="relative z-10">{saved ? '已收藏' : '收藏'}</span>
                      </RippleButton>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 英英释义 */}
          {activeEntry.enDefinitions.length > 0 && (
            <div className="space-y-2">
              <div className="text-[13px] font-semibold text-onSurface">
                英英权威释义 (Free Dictionary)
              </div>
              <div className="space-y-2">
                {activeEntry.enDefinitions.map((ed, idx) => (
                  <div
                    key={idx}
                    className="bg-surfaceContainer rounded-[16px] p-4 text-[12px] space-y-1.5 m3-selectable"
                  >
                    <span className="inline-block px-2.5 py-0.5 rounded-md bg-secondaryContainer text-onSecondaryContainer font-semibold">
                      {ed.pos || 'def'}
                    </span>
                    <ul className="list-disc pl-4 space-y-1 text-onSurface/90">
                      {ed.definitions.map((d, j) => (
                        <li key={j}>{d}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 双语例句 */}
          {activeEntry.sentences.length > 0 && (
            <div className="space-y-2">
              <div className="text-[13px] font-semibold text-onSurface">权威双语例句</div>
              <div className="space-y-2">
                {activeEntry.sentences.map((s, idx) => (
                  <div
                    key={idx}
                    className="bg-surfaceContainer rounded-[16px] p-4 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[14px] text-onSurface leading-relaxed m3-selectable">
                        {s.en}
                      </p>
                      <RippleButton
                        title="朗读例句"
                        aria-label="朗读例句"
                        onClick={() => void playEnglishPronunciation(s.en, 'us')}
                        className="m3-icon-btn bg-surfaceContainerHigh text-primary shrink-0 -my-1 -mr-1"
                      >
                        <Volume2 className="relative z-10 w-[18px] h-[18px]" />
                      </RippleButton>
                    </div>
                    <p className="text-[12px] text-onSurfaceVariant m3-selectable">{s.zh}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 同反义词 */}
          {(activeEntry.synonyms.length > 0 || activeEntry.antonyms.length > 0) && (
            <div className="flex flex-wrap gap-2 items-center text-[12px]">
              {activeEntry.synonyms.length > 0 && (
                <>
                  <span className="text-onSurfaceVariant font-semibold">近义词</span>
                  {activeEntry.synonyms.map((s) => (
                    <RippleButton
                      key={s}
                      onClick={() => void handleLookup(s)}
                      className="min-h-[36px] px-3 rounded-full bg-surfaceContainerHigh text-onSurface text-[12px] font-medium"
                    >
                      <span className="relative z-10">{s}</span>
                    </RippleButton>
                  ))}
                </>
              )}
              {activeEntry.antonyms.length > 0 && (
                <>
                  <span className="text-onSurfaceVariant font-semibold ml-1">反义词</span>
                  {activeEntry.antonyms.map((a) => (
                    <RippleButton
                      key={a}
                      onClick={() => void handleLookup(a)}
                      className="min-h-[36px] px-3 rounded-full fl-badge-rose text-[12px] font-medium"
                    >
                      <span className="relative z-10">{a}</span>
                    </RippleButton>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* 最近查词历史 */}
      {recentEntries.length > 0 && (
        <div className="bg-surfaceContainerLow rounded-[24px] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[12px] font-semibold text-onSurfaceVariant flex items-center gap-1.5">
              <Clock className="w-4 h-4" /> 最近查词缓存（离线可用）
            </div>
            <RippleButton
              onClick={() => void handleClearRecentEntries()}
              aria-label="清空查词缓存"
              title="清空查词缓存"
              className="min-h-[32px] px-2.5 rounded-full text-[11px] font-medium text-onSurfaceVariant hover:text-onSurface inline-flex items-center gap-1 shrink-0"
            >
              <span className="relative z-10 inline-flex items-center gap-1">
                <Trash2 className="w-3.5 h-3.5" /> 清空
              </span>
            </RippleButton>
          </div>
          <div className="flex flex-wrap gap-2">
            {recentEntries.map((item) => {
              const isSelected = activeEntry?.wordKey === item.wordKey;
              return (
                <div
                  key={item.wordKey}
                  className={`inline-flex items-center rounded-full overflow-hidden ${
                    isSelected
                      ? 'bg-secondaryContainer text-onSecondaryContainer'
                      : 'bg-surfaceContainerHigh text-onSurface'
                  }`}
                >
                  <RippleButton
                    onClick={() => void handleLookup(item.word)}
                    className={`min-h-[36px] pl-3.5 pr-1.5 text-[12px] ${
                      isSelected ? 'font-semibold' : 'font-medium'
                    }`}
                  >
                    <span className="relative z-10">{item.word}</span>
                  </RippleButton>
                  <RippleButton
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteRecentEntry(item);
                    }}
                    aria-label={`删除查词历史 ${item.word}`}
                    title={`删除 ${item.word}`}
                    className="min-h-[36px] w-8 pr-1 inline-flex items-center justify-center opacity-70 hover:opacity-100 shrink-0"
                  >
                    <X className="relative z-10 w-3.5 h-3.5" />
                  </RippleButton>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ClipboardBridgeSheet
        open={Boolean(clipboardPacket)}
        packet={clipboardPacket}
        onClose={() => setClipboardPacket(null)}
        onSubmitJsonText={async (raw) => {
          await applyAiDeepJson(raw, 'clipboard');
        }}
      />
    </div>
  );
};

export const DictionaryPage = React.memo(DictionaryPageInner);

import { invoke } from '@tauri-apps/api/core';
import {
  OfflineDictEntry,
  searchOfflineDictExact,
  suggestOfflineDict,
} from '../data/coreOfflineDict';
import { isTauriRuntime } from './llmService';

export interface DictWordForm {
  name: string;
  value: string;
}

export interface DictPhraseItem {
  expression: string;
  meaningZh: string;
}

export interface DictSentenceItem {
  en: string;
  zh: string;
  source?: string;
}

export interface DictEnglishDef {
  pos: string;
  definitions: string[];
  synonyms: string[];
  antonyms: string[];
}

export interface DictAiDeepExplain {
  word: string;
  phonetic?: string;
  core_summary: string;
  polysemy_traps: Array<{ sense: string; hint: string; example_en: string; example_zh: string }>;
  collocations: Array<{
    expression: string;
    meaning_zh: string;
    usage_pattern: string;
    exam_trap: string;
    example_en: string;
    example_zh: string;
    topic_tag: string;
  }>;
  confusables: Array<{ term: string; diff: string }>;
  gaokao_translation_demo?: { zh: string; en: string };
}

export interface UnifiedDictEntry {
  word: string;
  wordKey: string;
  ukPhonetic: string;
  usPhonetic: string;
  examTags: string[];
  zhDefinitions: string[];
  enDefinitions: DictEnglishDef[];
  wordForms: DictWordForm[];
  phrases: DictPhraseItem[];
  sentences: DictSentenceItem[];
  synonyms: string[];
  antonyms: string[];
  usagePattern?: string;
  examTrap?: string;
  sources: string[];
  aiDeepExplain?: DictAiDeepExplain;
  lookupCount: number;
  updatedAt: number;
}

export interface DictSuggestItem {
  entry: string;
  explain: string;
  fromOffline?: boolean;
}

export function normalizeDictKey(raw: string): string {
  return (raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function offlineToUnified(entry: OfflineDictEntry, lookupCount = 1): UnifiedDictEntry {
  return {
    word: entry.word,
    wordKey: normalizeDictKey(entry.word),
    ukPhonetic: entry.ukPhonetic ?? '',
    usPhonetic: entry.usPhonetic ?? '',
    examTags: [...entry.examTags],
    zhDefinitions: [...entry.zhDefinitions],
    enDefinitions: [],
    wordForms: [],
    phrases: entry.phrases ? [...entry.phrases] : [],
    sentences: entry.sentences ? entry.sentences.map((s) => ({ ...s, source: '上海高考高频核心库' })) : [],
    synonyms: entry.synonyms ? [...entry.synonyms] : [],
    antonyms: [],
    usagePattern: entry.usagePattern,
    examTrap: entry.examTrap,
    sources: ['内置上海高考离线核心库'],
    lookupCount,
    updatedAt: Date.now(),
  };
}

interface OnlineDictPayload {
  word: string;
  ukPhonetic: string;
  usPhonetic: string;
  examTags: string[];
  zhDefinitions: string[];
  enDefinitions: DictEnglishDef[];
  wordForms: DictWordForm[];
  phrases: DictPhraseItem[];
  sentences: DictSentenceItem[];
  synonyms: string[];
  antonyms: string[];
  sources: string[];
}

export async function lookupWordHybrid(
  rawQuery: string,
  opts: {
    proxyUrl?: string;
    cached?: UnifiedDictEntry | null;
    forceOnline?: boolean;
  } = {},
): Promise<UnifiedDictEntry> {
  const cleaned = rawQuery.trim();
  const key = normalizeDictKey(cleaned);
  if (!key) {
    throw new Error('请输入英文单词、词组或中文');
  }

  const offlineHit = searchOfflineDictExact(cleaned);
  const prevCount = opts.cached?.lookupCount ?? 0;

  // 若命中已有缓存且未强制刷新在线数据，直接返回并累加查询计数
  if (opts.cached && !opts.forceOnline && opts.cached.sources.some((s) => s !== '内置上海高考离线核心库')) {
    return {
      ...opts.cached,
      lookupCount: prevCount + 1,
      updatedAt: Date.now(),
    };
  }

  // 尝试 Rust 原生在线双词典聚合（无 CORS，国内有道直连 + FreeDict）
  if (isTauriRuntime()) {
    try {
      const online = await invoke<OnlineDictPayload>('lookup_dictionary_online', {
        query: cleaned,
        proxyUrl: opts.proxyUrl?.trim() || null,
      });

      const mergedSources = Array.from(
        new Set([...(offlineHit ? ['内置上海高考离线核心库'] : []), ...online.sources]),
      );
      const mergedTags = Array.from(
        new Set([...(offlineHit?.examTags ?? []), ...online.examTags]),
      );
      const mergedZh = Array.from(
        new Set([...(offlineHit?.zhDefinitions ?? []), ...online.zhDefinitions]),
      );
      const mergedPhrases: DictPhraseItem[] = [...(offlineHit?.phrases ?? [])];
      for (const p of online.phrases) {
        if (!mergedPhrases.some((x) => x.expression.toLowerCase() === p.expression.toLowerCase())) {
          mergedPhrases.push(p);
        }
      }
      const mergedSentences: DictSentenceItem[] = [
        ...(offlineHit?.sentences?.map((s) => ({ ...s, source: '上海高考高频核心库' })) ?? []),
        ...online.sentences,
      ].slice(0, 6);

      return {
        word: online.word || offlineHit?.word || cleaned,
        wordKey: key,
        ukPhonetic: online.ukPhonetic || offlineHit?.ukPhonetic || '',
        usPhonetic: online.usPhonetic || offlineHit?.usPhonetic || '',
        examTags: mergedTags,
        zhDefinitions: mergedZh,
        enDefinitions: online.enDefinitions,
        wordForms: online.wordForms,
        phrases: mergedPhrases.slice(0, 12),
        sentences: mergedSentences,
        synonyms: Array.from(new Set([...(offlineHit?.synonyms ?? []), ...online.synonyms])).slice(0, 12),
        antonyms: online.antonyms.slice(0, 8),
        usagePattern: offlineHit?.usagePattern ?? opts.cached?.usagePattern,
        examTrap: offlineHit?.examTrap ?? opts.cached?.examTrap,
        sources: mergedSources,
        aiDeepExplain: opts.cached?.aiDeepExplain,
        lookupCount: prevCount + 1,
        updatedAt: Date.now(),
      };
    } catch (onlineErr) {
      if (offlineHit) {
        return {
          ...offlineToUnified(offlineHit, prevCount + 1),
          aiDeepExplain: opts.cached?.aiDeepExplain,
        };
      }
      if (opts.cached) {
        return { ...opts.cached, lookupCount: prevCount + 1, updatedAt: Date.now() };
      }
      throw onlineErr;
    }
  }

  // 非 Tauri（纯浏览器预览/测试环境）回退离线核心库或缓存
  if (offlineHit) {
    return offlineToUnified(offlineHit, prevCount + 1);
  }
  if (opts.cached) {
    return { ...opts.cached, lookupCount: prevCount + 1, updatedAt: Date.now() };
  }
  throw new Error(`离线词库未收录「${cleaned}」，请联网或使用「AI 语境深解」查询。`);
}

export async function suggestWordsHybrid(prefix: string): Promise<DictSuggestItem[]> {
  const cleaned = prefix.trim();
  if (!cleaned) return [];
  const offline = suggestOfflineDict(cleaned, 6).map((it) => ({ ...it, fromOffline: true }));
  if (!isTauriRuntime()) return offline;
  try {
    const online = await invoke<DictSuggestItem[]>('suggest_dictionary_online', { prefix: cleaned });
    const seen = new Set(offline.map((x) => x.entry.toLowerCase()));
    const merged: DictSuggestItem[] = [...offline];
    for (const item of online) {
      if (!seen.has(item.entry.toLowerCase())) {
        seen.add(item.entry.toLowerCase());
        merged.push(item);
      }
    }
    return merged.slice(0, 10);
  } catch {
    return offline;
  }
}

const AUDIO_MEM_CACHE = new Map<string, string>();
let activeAudioEl: HTMLAudioElement | null = null;

/**
 * 播放英文真人发音（Rust 原生拉取 MP3 内存缓存防重复下载，离线自动降级 Web Speech TTS）
 */
export async function playEnglishPronunciation(
  word: string,
  accent: 'uk' | 'us' = 'us',
): Promise<void> {
  const cleaned = word.trim();
  if (!cleaned) return;
  const cacheKey = `${accent}:${cleaned.toLowerCase()}`;

  const stopPrev = () => {
    if (activeAudioEl) {
      activeAudioEl.pause();
      activeAudioEl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };

  stopPrev();

  const playDataUrl = async (dataUrl: string) => {
    const audio = new Audio(dataUrl);
    activeAudioEl = audio;
    await audio.play();
  };

  const cached = AUDIO_MEM_CACHE.get(cacheKey);
  if (cached) {
    try {
      await playDataUrl(cached);
      return;
    } catch {
      // fall through to TTS
    }
  }

  if (isTauriRuntime()) {
    try {
      const dataUrl = await invoke<string>('fetch_dict_audio_base64', {
        word: cleaned,
        accent,
      });
      if (AUDIO_MEM_CACHE.size > 120) {
        const first = AUDIO_MEM_CACHE.keys().next().value;
        if (first) AUDIO_MEM_CACHE.delete(first);
      }
      AUDIO_MEM_CACHE.set(cacheKey, dataUrl);
      await playDataUrl(dataUrl);
      return;
    } catch {
      // 网络离线时自动降级到浏览器 TTS
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const utter = new SpeechSynthesisUtterance(cleaned);
    utter.lang = accent === 'uk' ? 'en-GB' : 'en-US';
    utter.rate = 0.94;
    window.speechSynthesis.speak(utter);
  }
}

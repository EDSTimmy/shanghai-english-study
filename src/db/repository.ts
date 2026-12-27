import Database from '@tauri-apps/plugin-sql';
import { FsrsCardState, initFsrsCard } from '../engine/fsrs';
import { UnifiedDictEntry } from '../services/dictService';
import { AiSettings, isTauriRuntime } from '../services/llmService';
import { ThemePreference, normalizeThemePreference } from '../theme/materialYou';

export type PhrasePos =
  | 'phr.'
  | 'v.'
  | 'n.'
  | 'adj.'
  | 'adv.'
  | 'prep.'
  | 'conj.'
  | 'pron.'
  | 'idiom'
  | 'other';

export interface PosOption {
  value: PhrasePos;
  label: string;
  shortLabel: string;
}

export const POS_OPTIONS: PosOption[] = [
  { value: 'phr.', label: 'phr. 固定词组/短语', shortLabel: '词组' },
  { value: 'v.', label: 'v. 动词', shortLabel: '动词' },
  { value: 'n.', label: 'n. 名词', shortLabel: '名词' },
  { value: 'adj.', label: 'adj. 形容词', shortLabel: '形容词' },
  { value: 'adv.', label: 'adv. 副词', shortLabel: '副词' },
  { value: 'prep.', label: 'prep. 介词', shortLabel: '介词' },
  { value: 'conj.', label: 'conj. 连词', shortLabel: '连词' },
  { value: 'pron.', label: 'pron. 代词', shortLabel: '代词' },
  { value: 'idiom', label: 'idiom 习语/句型', shortLabel: '习语' },
  { value: 'other', label: 'other 其他', shortLabel: '其他' },
];

const VALID_POS_SET = new Set<PhrasePos>(POS_OPTIONS.map((o) => o.value));

export interface PhraseMeaningEntry {
  pos: PhrasePos;
  meaningZh: string;
}

export type PhraseSourceType = 'dictionary' | 'manual' | 'syllabus';

export interface PhraseReviewStats {
  totalReviews: number;
  correctCount: number;
  wrongCount: number;
  consecutiveCorrect: number;
  lastDirection?: 'en_to_zh' | 'zh_to_en';
  enToZhCorrect: number;
  zhToEnCorrect: number;
}

export interface PhraseRecord {
  id: string;
  expression: string;
  normalizedKey: string;
  phonetic: string;
  meanings: PhraseMeaningEntry[];
  /** 由 meanings 汇总同步生成的扁平中文释义，便于检索与卡片摘要 */
  meaningZh: string;
  usagePattern: string;
  examTrap: string;
  exampleEn: string;
  exampleZh: string;
  topicTag: string;
  source: PhraseSourceType;
  userNote?: string;
  fsrs: FsrsCardState;
  reviewStats: PhraseReviewStats;
  mastered: boolean;
  starred?: boolean;
  starredAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface ReviewPreference {
  defaultDirection: 'en_to_zh' | 'zh_to_en' | 'mixed';
  sessionLimit: number;
  targetRetention: number;
  defaultsMigratedV2?: boolean;
}

export interface ReviewSessionRecord {
  id: string;
  scope: 'unreviewed' | 'due' | 'weak' | 'all' | 'custom' | 'favorites';
  directionMode: 'en_to_zh' | 'zh_to_en' | 'mixed';
  total: number;
  firstTryCorrectCount: number;
  accuracy: number;
  durationMs: number;
  createdAt: number;
}

export interface AppSettingsState {
  ai: AiSettings;
  theme: ThemePreference;
  review: ReviewPreference;
}

export interface DbChangeFingerprint {
  dataVersion: number;
  combined: string;
}

export interface AppSnapshot {
  settings: AppSettingsState;
  phrases: PhraseRecord[];
  reviewRecords: ReviewSessionRecord[];
  dictCache: Record<string, UnifiedDictEntry>;
  deletedTombstones: Record<string, number>;
}

export const DEFAULT_APP_SETTINGS: AppSettingsState = {
  ai: {
    mode: 'api',
    apiKey: '',
    model: 'gemini-4-hydrogen',
    proxyUrl: '',
    geminiThinkingLevel: 'high',
    deepseekApiKey: '',
    deepseekModel: 'deepseek-flash',
    deepseekBaseUrl: 'https://api.deepseek.com',
    deepseekThinking: true,
    deepseekReasoningEffort: 'high',
    antigravityHost: '',
    antigravityToken: '',
    antigravityModel: 'gemini-4-hydrogen',
    antigravityEffort: 'high',
    antigravityModelsCache: [],
  },
  theme: {
    seedId: 'cobalt',
    mode: 'dark',
    style: 'tonal_spot',
    tabAnimation: 'slide',
  },
  review: {
    defaultDirection: 'mixed',
    sessionLimit: 20,
    targetRetention: 0.88,
    defaultsMigratedV2: true,
  },
};

export function createDefaultReviewStats(): PhraseReviewStats {
  return {
    totalReviews: 0,
    correctCount: 0,
    wrongCount: 0,
    consecutiveCorrect: 0,
    enToZhCorrect: 0,
    zhToEnCorrect: 0,
  };
}

export function normalizePhraseKey(expr: string): string {
  return (expr || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[.,;:!?"'()[\]]+|[.,;:!?"'()[\]]+$/g, '');
}

function defaultPosForExpression(expression?: string): PhrasePos {
  return (expression ?? '').trim().includes(' ') ? 'phr.' : 'other';
}

function mapRawPosToken(rawToken: string): PhrasePos | null {
  const t = rawToken.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!t) return null;
  if (
    t === 'phr.' ||
    t === 'phr' ||
    t === 'phrase' ||
    t === 'v.phr.' ||
    t === 'prep.phr.' ||
    t === 'adj.phr.' ||
    t === 'adv.phr.' ||
    t === 'n.phr.' ||
    t === 'conj.phr.'
  ) {
    return 'phr.';
  }
  if (
    t === 'vt.' ||
    t === 'vt' ||
    t === 'vi.' ||
    t === 'vi' ||
    t === 'v.' ||
    t === 'v' ||
    t === 'v.t.' ||
    t === 'v.i.' ||
    t === 'aux.v.' ||
    t === 'modal v.' ||
    t === 'linking v.'
  ) {
    return 'v.';
  }
  if (t === 'n.' || t === 'n' || t === 'pl.n.' || t === 'c.n.' || t === 'u.n.') {
    return 'n.';
  }
  if (t === 'adj.' || t === 'adj' || t === 'a.') {
    return 'adj.';
  }
  if (t === 'adv.' || t === 'adv' || t === 'ad.') {
    return 'adv.';
  }
  if (t === 'prep.' || t === 'prep') {
    return 'prep.';
  }
  if (t === 'conj.' || t === 'conj') {
    return 'conj.';
  }
  if (t === 'pron.' || t === 'pron') {
    return 'pron.';
  }
  if (t === 'idiom' || t === 'idiom.' || t === 'pattern' || t === 'pattern.') {
    return 'idiom';
  }
  if (
    t === 'other' ||
    t === 'num.' ||
    t === 'art.' ||
    t === 'int.' ||
    t === 'interj.' ||
    t === 'abbr.'
  ) {
    return 'other';
  }
  return null;
}

const SINGLE_POS_TOKEN_RE =
  /^(?:v\.phr\.|prep\.phr\.|adj\.phr\.|adv\.phr\.|n\.phr\.|conj\.phr\.|phr\.|phrase\b|v\.t\.|v\.i\.|aux\.v\.|modal\s+v\.|linking\s+v\.|vt\.|vi\.|v\.|pl\.n\.|c\.n\.|u\.n\.|n\.|adj\.|adv\.|prep\.|conj\.|pron\.|idiom\.?|pattern\.?|num\.|art\.|interj\.|int\.|abbr\.|other\b|ad\.|a\.)/i;

const BRACKET_POS_TOKEN_RE =
  /^(?:v\.phr|prep\.phr|adj\.phr|adv\.phr|n\.phr|conj\.phr|phr|phrase|vt|vi|v|n|adj|adv|prep|conj|pron|idiom|pattern|other)\.?(?=\s*(?:[/&、]|[\])）]))/i;

const INLINE_SPLIT_RE =
  /(?:\r?\n|[;；|]\s*(?=[[（(]?\s*(?:v\.phr\.|prep\.phr\.|adj\.phr\.|adv\.phr\.|n\.phr\.|conj\.phr\.|phr\.|vt\.|vi\.|v\.|n\.|adj\.|adv\.|prep\.|conj\.|pron\.|idiom\.?|pattern\.?)\s*[\])）]?\s*))/i;

function extractLeadingPosList(segment: string): { posList: PhrasePos[]; rest: string } {
  let cursor = segment.trim();
  const hasOpenBracket = /^[[(（]/.test(cursor);
  if (hasOpenBracket) {
    cursor = cursor.slice(1).trimStart();
  }

  const posList: PhrasePos[] = [];
  let matchedAny = false;

  while (cursor.length > 0) {
    const tokenRe = hasOpenBracket ? BRACKET_POS_TOKEN_RE : SINGLE_POS_TOKEN_RE;
    const m = cursor.match(tokenRe) ?? cursor.match(SINGLE_POS_TOKEN_RE);
    if (!m) break;

    const rawToken = m[0];
    const mapped = mapRawPosToken(rawToken);
    if (!mapped) break;

    const afterToken = cursor.slice(rawToken.length);
    // 防止英文单词（如 a.m.）误匹配为经典词性缩写 a./ad.
    if ((rawToken.toLowerCase() === 'a.' || rawToken.toLowerCase() === 'ad.') && !hasOpenBracket) {
      const lookahead = afterToken.trimStart();
      if (lookahead && !/^[/&、]/.test(lookahead) && !/^[\u4e00-\u9fff（(《“]/.test(lookahead)) {
        break;
      }
    }

    // 非括号模式下，要求词性标记后接空白、并列分隔符或直接接中文释义
    if (!hasOpenBracket && afterToken.length > 0 && !/^[\s/&、\u4e00-\u9fff（(《“]/.test(afterToken)) {
      break;
    }

    matchedAny = true;
    if (!posList.includes(mapped)) posList.push(mapped);
    cursor = afterToken.trimStart();

    if (/^[/&、]/.test(cursor)) {
      cursor = cursor.slice(1).trimStart();
      continue;
    }
    break;
  }

  if (!matchedAny) {
    return { posList: [], rest: segment.trim() };
  }

  if (hasOpenBracket) {
    cursor = cursor.replace(/^[\])）]\s*/, '');
  }
  return { posList, rest: cursor.trim() };
}

function mergeMeaningEntries(
  baseList: PhraseMeaningEntry[],
  extraList: PhraseMeaningEntry[],
): PhraseMeaningEntry[] {
  const byPos = new Map<PhrasePos, string[]>();
  const posOrder: PhrasePos[] = [];

  const pushEntry = (pos: PhrasePos, rawText: string) => {
    const clean = rawText.trim();
    if (!clean) return;
    if (!byPos.has(pos)) {
      byPos.set(pos, []);
      posOrder.push(pos);
    }
    const existingSenses = byPos.get(pos)!;
    const subSenses = clean
      .split(/[;；]/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of subSenses) {
      const low = s.toLowerCase();
      if (!existingSenses.some((ex) => ex.toLowerCase() === low)) {
        existingSenses.push(s);
      }
    }
  };

  for (const item of baseList) {
    pushEntry(item.pos, item.meaningZh);
  }
  for (const item of extraList) {
    pushEntry(item.pos, item.meaningZh);
  }

  return posOrder
    .map((pos) => ({
      pos,
      meaningZh: (byPos.get(pos) ?? []).join('；'),
    }))
    .filter((entry) => entry.meaningZh.length > 0);
}

/**
 * 将词典原始中文释义行解析为按词性分组的规范 PhraseMeaningEntry[]
 */
export function parseZhDefinitionsToMeanings(
  lines: string[],
  expression?: string,
): PhraseMeaningEntry[] {
  const fallbackPos = defaultPosForExpression(expression);
  const parsed: PhraseMeaningEntry[] = [];

  for (const line of lines) {
    if (!line || !line.trim()) continue;
    const segments = line
      .split(INLINE_SPLIT_RE)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const seg of segments) {
      const { posList, rest } = extractLeadingPosList(seg);
      const meaningText = rest.replace(/^[:：]\s*/, '').trim();
      if (!meaningText) continue;
      if (posList.length === 0) {
        parsed.push({ pos: fallbackPos, meaningZh: meaningText });
      } else {
        for (const pos of posList) {
          parsed.push({ pos, meaningZh: meaningText });
        }
      }
    }
  }

  return mergeMeaningEntries([], parsed);
}

/**
 * 将结构化词性释义列表格式化为简洁摘要，如 "v. 解释原因；n. 账户"
 */
export function formatMeaningsSummary(meanings: PhraseMeaningEntry[]): string {
  const parts: string[] = [];
  for (const m of meanings) {
    const text = (m.meaningZh ?? '').trim();
    if (!text) continue;
    parts.push(m.pos === 'other' ? text : `${m.pos} ${text}`);
  }
  return parts.join('；');
}

function normalizePosValue(rawPos: unknown, expression?: string): PhrasePos {
  if (typeof rawPos === 'string') {
    const trimmed = rawPos.trim() as PhrasePos;
    if (VALID_POS_SET.has(trimmed)) return trimmed;
    const mapped = mapRawPosToken(trimmed);
    if (mapped) return mapped;
  }
  return defaultPosForExpression(expression);
}

function normalizeSourceType(rawSource: unknown): PhraseSourceType {
  if (rawSource === 'dictionary' || rawSource === 'manual' || rawSource === 'syllabus') {
    return rawSource;
  }
  return 'manual';
}

function isValidFsrsState(fsrs: unknown): fsrs is FsrsCardState {
  if (!fsrs || typeof fsrs !== 'object') return false;
  const f = fsrs as Record<string, unknown>;
  return (
    typeof f.difficulty === 'number' &&
    Number.isFinite(f.difficulty) &&
    typeof f.stability === 'number' &&
    Number.isFinite(f.stability) &&
    typeof f.reps === 'number' &&
    typeof f.lapses === 'number' &&
    typeof f.lastReviewAt === 'number' &&
    typeof f.nextReviewAt === 'number'
  );
}

function normalizeReviewStats(rawStats: unknown): PhraseReviewStats {
  const base = createDefaultReviewStats();
  if (!rawStats || typeof rawStats !== 'object') return base;
  const s = rawStats as Partial<PhraseReviewStats>;
  const nonNegInt = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  return {
    totalReviews: nonNegInt(s.totalReviews),
    correctCount: nonNegInt(s.correctCount),
    wrongCount: nonNegInt(s.wrongCount),
    consecutiveCorrect: nonNegInt(s.consecutiveCorrect),
    lastDirection:
      s.lastDirection === 'en_to_zh' || s.lastDirection === 'zh_to_en'
        ? s.lastDirection
        : undefined,
    enToZhCorrect: nonNegInt(s.enToZhCorrect),
    zhToEnCorrect: nonNegInt(s.zhToEnCorrect),
  };
}

/**
 * 将任意新旧版本的词条对象无损规范化为标准 PhraseRecord（平滑忽略旧错题耦合字段）
 */
export function normalizePhraseRecord(
  raw: Partial<PhraseRecord> & Record<string, unknown>,
): PhraseRecord {
  const now = Date.now();
  const expression = String(raw.expression ?? '').trim();
  const normalizedKey = normalizePhraseKey(
    typeof raw.normalizedKey === 'string' && raw.normalizedKey ? raw.normalizedKey : expression,
  );
  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : now;
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;

  let meanings: PhraseMeaningEntry[] = [];
  if (Array.isArray(raw.meanings) && raw.meanings.length > 0) {
    const rawEntries: PhraseMeaningEntry[] = [];
    for (const item of raw.meanings) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as { pos?: unknown; meaningZh?: unknown };
      const text = String(entry.meaningZh ?? '').trim();
      if (!text) continue;
      rawEntries.push({
        pos: normalizePosValue(entry.pos, expression),
        meaningZh: text,
      });
    }
    meanings = mergeMeaningEntries([], rawEntries);
  }

  if (meanings.length === 0 && typeof raw.meaningZh === 'string' && raw.meaningZh.trim()) {
    const parsed = parseZhDefinitionsToMeanings([raw.meaningZh], expression);
    if (parsed.length > 0) {
      // 兼容旧版 category 字段（如 pattern -> idiom）
      const legacyCategory = typeof raw.category === 'string' ? raw.category : '';
      meanings = parsed.map((m) => {
        if (m.pos === 'other' && legacyCategory) {
          if (legacyCategory === 'pattern') return { ...m, pos: 'idiom' as PhrasePos };
          if (legacyCategory === 'phrase' || legacyCategory === 'collocation') {
            return { ...m, pos: 'phr.' as PhrasePos };
          }
        }
        return m;
      });
    } else {
      meanings = [{ pos: defaultPosForExpression(expression), meaningZh: raw.meaningZh.trim() }];
    }
  }

  if (meanings.length === 0) {
    meanings = [{ pos: defaultPosForExpression(expression), meaningZh: '（待补充释义）' }];
  }

  const meaningZh = formatMeaningsSummary(meanings);
  const fsrs = isValidFsrsState(raw.fsrs) ? { ...raw.fsrs } : initFsrsCard(5.2, createdAt);
  const reviewStats = normalizeReviewStats(raw.reviewStats);
  const starred = Boolean(raw.starred);
  const starredAt = starred
    ? typeof raw.starredAt === 'number' && Number.isFinite(raw.starredAt)
      ? raw.starredAt
      : updatedAt
    : undefined;

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `ph_${createdAt}_${Math.random().toString(36).slice(2, 6)}`,
    expression,
    normalizedKey,
    phonetic: typeof raw.phonetic === 'string' ? raw.phonetic.trim() : '',
    meanings,
    meaningZh,
    usagePattern: typeof raw.usagePattern === 'string' ? raw.usagePattern.trim() : '',
    examTrap: typeof raw.examTrap === 'string' ? raw.examTrap.trim() : '',
    exampleEn: typeof raw.exampleEn === 'string' ? raw.exampleEn.trim() : '',
    exampleZh: typeof raw.exampleZh === 'string' ? raw.exampleZh.trim() : '',
    topicTag:
      typeof raw.topicTag === 'string' && raw.topicTag.trim() ? raw.topicTag.trim() : '高频词汇',
    source: normalizeSourceType(raw.source),
    userNote:
      typeof raw.userNote === 'string' && raw.userNote.trim() ? raw.userNote.trim() : undefined,
    fsrs,
    reviewStats,
    mastered: Boolean(raw.mastered),
    starred,
    starredAt,
    createdAt,
    updatedAt,
  };
}

/**
 * 词典收藏与批量导入时的无损合并工具：
 * 按 normalizedKey 去重，保留原有 FSRS 记忆曲线与复习统计，增量追加新词性与新释义
 */
export function mergePhrasesIntoBook(
  existing: PhraseRecord[],
  incomingList: Array<{
    expression: string;
    phonetic?: string;
    meanings: PhraseMeaningEntry[];
    usagePattern?: string;
    exampleEn?: string;
    exampleZh?: string;
    topicTag?: string;
    userNote?: string;
    source?: PhraseSourceType;
  }>,
  now = Date.now(),
): {
  nextPhrases: PhraseRecord[];
  affectedIds: string[];
  addedCount: number;
  mergedCount: number;
} {
  const byKey = new Map<string, PhraseRecord>();
  for (const raw of existing) {
    const norm = normalizePhraseRecord(raw as PhraseRecord & Record<string, unknown>);
    if (norm.normalizedKey) byKey.set(norm.normalizedKey, norm);
  }

  const affectedIds: string[] = [];
  let addedCount = 0;
  let mergedCount = 0;

  for (const inc of incomingList) {
    const expr = (inc.expression ?? '').trim();
    const key = normalizePhraseKey(expr);
    if (!key) continue;

    const cleanMeanings = mergeMeaningEntries(
      [],
      (inc.meanings ?? [])
        .filter((m) => Boolean(m?.meaningZh?.trim()))
        .map((m) => ({
          pos: normalizePosValue(m.pos, expr),
          meaningZh: m.meaningZh.trim(),
        })),
    );
    const effectiveMeanings =
      cleanMeanings.length > 0
        ? cleanMeanings
        : [{ pos: defaultPosForExpression(expr), meaningZh: '（待补充释义）' }];

    const hit = byKey.get(key);
    if (hit) {
      const mergedMeanings = mergeMeaningEntries(hit.meanings, effectiveMeanings);
      const updated: PhraseRecord = {
        ...hit,
        phonetic: hit.phonetic || inc.phonetic?.trim() || '',
        meanings: mergedMeanings,
        meaningZh: formatMeaningsSummary(mergedMeanings),
        usagePattern: hit.usagePattern || inc.usagePattern?.trim() || '',
        exampleEn: hit.exampleEn || inc.exampleEn?.trim() || '',
        exampleZh: hit.exampleZh || inc.exampleZh?.trim() || '',
        topicTag: hit.topicTag || inc.topicTag?.trim() || '高频词汇',
        userNote: hit.userNote || inc.userNote?.trim() || undefined,
        updatedAt: now,
      };
      byKey.set(key, updated);
      affectedIds.push(updated.id);
      mergedCount += 1;
    } else {
      const pid = `ph_${now}_${Math.random().toString(36).slice(2, 6)}`;
      const created = normalizePhraseRecord({
        id: pid,
        expression: expr,
        normalizedKey: key,
        phonetic: inc.phonetic?.trim() ?? '',
        meanings: effectiveMeanings,
        usagePattern: inc.usagePattern?.trim() ?? '',
        examTrap: '',
        exampleEn: inc.exampleEn?.trim() ?? '',
        exampleZh: inc.exampleZh?.trim() ?? '',
        topicTag: inc.topicTag?.trim() || '词典收藏',
        source: inc.source ?? 'dictionary',
        userNote: inc.userNote?.trim() || undefined,
        fsrs: initFsrsCard(5.2, now),
        reviewStats: createDefaultReviewStats(),
        mastered: false,
        createdAt: now,
        updatedAt: now,
      });
      byKey.set(key, created);
      affectedIds.push(created.id);
      addedCount += 1;
    }
  }

  const nextPhrases = Array.from(byKey.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  return { nextPhrases, affectedIds, addedCount, mergedCount };
}

export interface MergeSummary {
  addedPhrases: number;
  updatedPhrases: number;
  mergedDictEntries: number;
}

function normalizeReviewRecord(raw: unknown): ReviewSessionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : '';
  if (!id) return null;
  const scope =
    r.scope === 'unreviewed' ||
    r.scope === 'due' ||
    r.scope === 'weak' ||
    r.scope === 'all' ||
    r.scope === 'custom' ||
    r.scope === 'favorites'
      ? r.scope
      : 'all';
  const directionMode =
    r.directionMode === 'en_to_zh' || r.directionMode === 'zh_to_en' || r.directionMode === 'mixed'
      ? r.directionMode
      : 'en_to_zh';
  const total = typeof r.total === 'number' && Number.isFinite(r.total) ? Math.max(0, r.total) : 0;
  const firstTry =
    typeof r.firstTryCorrectCount === 'number'
      ? r.firstTryCorrectCount
      : typeof r.correct === 'number'
        ? r.correct
        : 0;
  const accuracy =
    typeof r.accuracy === 'number' && Number.isFinite(r.accuracy)
      ? r.accuracy
      : total > 0
        ? firstTry / total
        : 0;
  const durationMs =
    typeof r.durationMs === 'number' && Number.isFinite(r.durationMs) ? Math.max(0, r.durationMs) : 0;
  const createdAt =
    typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : Date.now();
  return {
    id,
    scope,
    directionMode,
    total,
    firstTryCorrectCount: firstTry,
    accuracy: Number(accuracy.toFixed(3)),
    durationMs,
    createdAt,
  };
}

function normalizeSettings(raw?: Partial<AppSettingsState> | null): AppSettingsState {
  const rawAi = (raw?.ai ?? {}) as Partial<AiSettings>;
  const rawTheme = (raw?.theme ?? {}) as Partial<ThemePreference>;
  const rawReview = (raw?.review ?? {}) as Partial<ReviewPreference>;
  return {
    ai: {
      mode: rawAi.mode ?? DEFAULT_APP_SETTINGS.ai.mode,
      apiKey: rawAi.apiKey ?? DEFAULT_APP_SETTINGS.ai.apiKey,
      model: rawAi.model ?? DEFAULT_APP_SETTINGS.ai.model,
      proxyUrl: rawAi.proxyUrl ?? DEFAULT_APP_SETTINGS.ai.proxyUrl,
      geminiThinkingLevel:
        rawAi.geminiThinkingLevel ?? DEFAULT_APP_SETTINGS.ai.geminiThinkingLevel,
      deepseekApiKey: rawAi.deepseekApiKey ?? DEFAULT_APP_SETTINGS.ai.deepseekApiKey,
      deepseekModel: rawAi.deepseekModel ?? DEFAULT_APP_SETTINGS.ai.deepseekModel,
      deepseekBaseUrl: rawAi.deepseekBaseUrl ?? DEFAULT_APP_SETTINGS.ai.deepseekBaseUrl,
      deepseekThinking: rawAi.deepseekThinking ?? DEFAULT_APP_SETTINGS.ai.deepseekThinking,
      deepseekReasoningEffort:
        rawAi.deepseekReasoningEffort ?? DEFAULT_APP_SETTINGS.ai.deepseekReasoningEffort,
      antigravityHost: rawAi.antigravityHost ?? DEFAULT_APP_SETTINGS.ai.antigravityHost,
      antigravityToken: rawAi.antigravityToken ?? DEFAULT_APP_SETTINGS.ai.antigravityToken,
      antigravityModel:
        typeof rawAi.antigravityModel === 'string' && rawAi.antigravityModel.trim()
          ? rawAi.antigravityModel.trim()
          : DEFAULT_APP_SETTINGS.ai.antigravityModel,
      antigravityEffort:
        typeof rawAi.antigravityEffort === 'string' && rawAi.antigravityEffort.trim()
          ? rawAi.antigravityEffort.trim()
          : DEFAULT_APP_SETTINGS.ai.antigravityEffort,
      antigravityModelsCache:
        Array.isArray(rawAi.antigravityModelsCache)
          ? rawAi.antigravityModelsCache
          : DEFAULT_APP_SETTINGS.ai.antigravityModelsCache,
    },
    theme: normalizeThemePreference(rawTheme as Partial<ThemePreference> & { seedId?: string; mode?: string; style?: string }),
    review: {
      defaultDirection:
        raw?.review && rawReview.defaultsMigratedV2
          ? rawReview.defaultDirection === 'en_to_zh' ||
            rawReview.defaultDirection === 'zh_to_en' ||
            rawReview.defaultDirection === 'mixed'
            ? rawReview.defaultDirection
            : DEFAULT_APP_SETTINGS.review.defaultDirection
          : DEFAULT_APP_SETTINGS.review.defaultDirection,
      sessionLimit:
        typeof rawReview.sessionLimit === 'number' && rawReview.sessionLimit > 0
          ? Math.round(rawReview.sessionLimit)
          : DEFAULT_APP_SETTINGS.review.sessionLimit,
      targetRetention:
        typeof rawReview.targetRetention === 'number' &&
        rawReview.targetRetention >= 0.7 &&
        rawReview.targetRetention <= 0.98
          ? rawReview.targetRetention
          : DEFAULT_APP_SETTINGS.review.targetRetention,
      defaultsMigratedV2: true,
    },
  };
}

function filterPhraseTombstones(raw?: Record<string, number> | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!k.startsWith('phrase:')) continue;
    const ts = Number(v);
    if (Number.isFinite(ts) && ts > 0) out[k] = ts;
  }
  return out;
}

export function mergeSnapshots(
  local: AppSnapshot,
  incoming: Partial<AppSnapshot>,
  opts: { importSettings?: boolean } = {},
): { merged: AppSnapshot; summary: MergeSummary } {
  const tombstones = filterPhraseTombstones(local.deletedTombstones);
  for (const [k, ts] of Object.entries(filterPhraseTombstones(incoming.deletedTombstones))) {
    if (ts > (tombstones[k] ?? 0)) tombstones[k] = ts;
  }

  let addedPhrases = 0;
  let updatedPhrases = 0;
  const phraseByKey = new Map<string, PhraseRecord>();
  for (const rawP of local.phrases) {
    const p = normalizePhraseRecord(rawP as PhraseRecord & Record<string, unknown>);
    if (p.normalizedKey) phraseByKey.set(p.normalizedKey, p);
  }

  for (const rawInc of incoming.phrases ?? []) {
    const p = normalizePhraseRecord(rawInc as PhraseRecord & Record<string, unknown>);
    if (!p.normalizedKey) continue;
    const tomb = tombstones[`phrase:${p.id}`] ?? 0;
    if (tomb >= (p.updatedAt ?? p.createdAt) && tomb > 0) continue;

    const prev = phraseByKey.get(p.normalizedKey);
    if (!prev) {
      phraseByKey.set(p.normalizedKey, p);
      addedPhrases += 1;
    } else {
      const winner = (p.updatedAt ?? 0) > (prev.updatedAt ?? 0) ? p : prev;
      const other = winner === p ? prev : p;
      const mergedMeanings = mergeMeaningEntries(winner.meanings, other.meanings);
      const mergedStats =
        winner.reviewStats.totalReviews >= other.reviewStats.totalReviews
          ? winner.reviewStats
          : other.reviewStats;
      phraseByKey.set(p.normalizedKey, {
        ...winner,
        meanings: mergedMeanings,
        meaningZh: formatMeaningsSummary(mergedMeanings),
        phonetic: winner.phonetic || other.phonetic,
        usagePattern: winner.usagePattern || other.usagePattern,
        examTrap: winner.examTrap || other.examTrap,
        exampleEn: winner.exampleEn || other.exampleEn,
        exampleZh: winner.exampleZh || other.exampleZh,
        userNote: winner.userNote || other.userNote,
        reviewStats: mergedStats,
      });
      if (winner === p) updatedPhrases += 1;
    }
  }

  for (const [k, p] of Array.from(phraseByKey.entries())) {
    const tomb = tombstones[`phrase:${p.id}`] ?? 0;
    if (tomb >= (p.updatedAt ?? p.createdAt) && tomb > 0) {
      phraseByKey.delete(k);
    }
  }

  const dictCache: Record<string, UnifiedDictEntry> = { ...(local.dictCache ?? {}) };
  let mergedDictEntries = 0;
  for (const [k, entry] of Object.entries(incoming.dictCache ?? {})) {
    if (!entry) continue;
    const prev = dictCache[k];
    if (!prev || (entry.updatedAt ?? 0) > (prev.updatedAt ?? 0)) {
      dictCache[k] = {
        ...entry,
        lookupCount: Math.max(entry.lookupCount ?? 1, prev?.lookupCount ?? 1),
      };
      mergedDictEntries += 1;
    }
  }

  const reviewMap = new Map<string, ReviewSessionRecord>();
  for (const r of local.reviewRecords ?? []) reviewMap.set(r.id, r);
  for (const rawR of incoming.reviewRecords ?? []) {
    const r = normalizeReviewRecord(rawR);
    if (r && !reviewMap.has(r.id)) reviewMap.set(r.id, r);
  }

  const merged: AppSnapshot = {
    settings:
      opts.importSettings && incoming.settings
        ? normalizeSettings(incoming.settings)
        : local.settings,
    phrases: Array.from(phraseByKey.values()).sort((a, b) => b.updatedAt - a.updatedAt),
    reviewRecords: Array.from(reviewMap.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 80),
    dictCache,
    deletedTombstones: tombstones,
  };

  return {
    merged,
    summary: {
      addedPhrases,
      updatedPhrases,
      mergedDictEntries,
    },
  };
}

const LOCAL_STORAGE_KEY = 'engstudy_snapshot_v1';

class EngStudyRepository {
  private dbPromise: Promise<Database | null> | null = null;
  private initialized = false;

  private async getDb(): Promise<Database | null> {
    if (!isTauriRuntime()) return null;
    if (!this.dbPromise) {
      this.dbPromise = Database.load('sqlite:engstudy.db').catch(() => null);
    }
    const db = await this.dbPromise;
    if (db && !this.initialized) {
      this.initialized = true;
      await db.execute('PRAGMA journal_mode=WAL;').catch(() => {});
      await db.execute('CREATE TABLE IF NOT EXISTS app_settings (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
      await db.execute(
        'CREATE TABLE IF NOT EXISTS phrases (id TEXT PRIMARY KEY, normalized_key TEXT UNIQUE, category TEXT, topic_tag TEXT, mistake_hit_count INTEGER DEFAULT 0, updated_at INTEGER, payload TEXT NOT NULL)',
      );
      await db.execute(
        'CREATE TABLE IF NOT EXISTS quiz_records (id TEXT PRIMARY KEY, mode TEXT, created_at INTEGER, payload TEXT NOT NULL)',
      );
      await db.execute(
        'CREATE TABLE IF NOT EXISTS dict_cache (word_key TEXT PRIMARY KEY, lookup_count INTEGER DEFAULT 1, updated_at INTEGER, payload TEXT NOT NULL)',
      );
      await db.execute(
        'CREATE TABLE IF NOT EXISTS deleted_tombstones (entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, deleted_at INTEGER NOT NULL, PRIMARY KEY(entity_type, entity_id))',
      );
    }
    return db;
  }

  private readFallback(): AppSnapshot {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AppSnapshot> & { quizRecords?: unknown[] };
        const phrases = Array.isArray(parsed.phrases)
          ? parsed.phrases.map((p) => normalizePhraseRecord(p as PhraseRecord & Record<string, unknown>))
          : [];
        const rawReviews = Array.isArray(parsed.reviewRecords)
          ? parsed.reviewRecords
          : Array.isArray(parsed.quizRecords)
            ? parsed.quizRecords
            : [];
        const reviewRecords = rawReviews
          .map(normalizeReviewRecord)
          .filter((r): r is ReviewSessionRecord => Boolean(r));
        return {
          settings: normalizeSettings(parsed.settings),
          phrases,
          reviewRecords,
          dictCache: parsed.dictCache ?? {},
          deletedTombstones: filterPhraseTombstones(parsed.deletedTombstones),
        };
      }
    } catch {
      // ignore
    }
    return {
      settings: DEFAULT_APP_SETTINGS,
      phrases: [],
      reviewRecords: [],
      dictCache: {},
      deletedTombstones: {},
    };
  }

  private writeFallback(patch: Partial<AppSnapshot>): void {
    try {
      const cur = this.readFallback();
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify({ ...cur, ...patch }));
    } catch {
      // ignore quota error
    }
  }

  /**
   * 轻量数据库变化指纹检测（<0.2ms）：仅查询 PRAGMA data_version 与 phrases 表记录数及载荷总字节
   */
  async getDbChangeFingerprint(): Promise<DbChangeFingerprint | null> {
    const db = await this.getDb();
    if (!db) return null;
    try {
      const dvRows = await db.select<Array<{ data_version?: number }>>('PRAGMA data_version');
      const dataVersion = Number(dvRows[0]?.data_version ?? 0);
      const agg = await db.select<Array<{ pc: number; pl: number }>>(
        `SELECT
          (SELECT COUNT(*) FROM phrases) AS pc,
          (SELECT COALESCE(SUM(LENGTH(payload)), 0) FROM phrases) AS pl`,
      );
      const a = agg[0];
      const combined = `${dataVersion}|${a?.pc ?? 0}:${a?.pl ?? 0}`;
      return { dataVersion, combined };
    } catch {
      return null;
    }
  }

  async loadAll(): Promise<AppSnapshot> {
    const db = await this.getDb();
    if (!db) return this.readFallback();

    const settingsRows = await db.select<Array<{ payload: string }>>(
      "SELECT payload FROM app_settings WHERE id = 'global'",
    );
    const loadedSettings = settingsRows[0]?.payload
      ? (JSON.parse(settingsRows[0].payload) as Partial<AppSettingsState>)
      : {};
    const settings = normalizeSettings(loadedSettings);

    const phraseRows = await db.select<Array<{ payload: string }>>(
      'SELECT payload FROM phrases ORDER BY updated_at DESC',
    );
    const phrases = phraseRows.map((r) =>
      normalizePhraseRecord(JSON.parse(r.payload) as PhraseRecord & Record<string, unknown>),
    );

    const reviewRows = await db.select<Array<{ payload: string }>>(
      'SELECT payload FROM quiz_records ORDER BY created_at DESC LIMIT 80',
    );
    const reviewRecords = reviewRows
      .map((r) => normalizeReviewRecord(JSON.parse(r.payload)))
      .filter((r): r is ReviewSessionRecord => Boolean(r));

    const dictRows = await db.select<Array<{ word_key: string; payload: string }>>(
      'SELECT word_key, payload FROM dict_cache ORDER BY updated_at DESC LIMIT 400',
    );
    const dictCache: Record<string, UnifiedDictEntry> = {};
    for (const r of dictRows) dictCache[r.word_key] = JSON.parse(r.payload) as UnifiedDictEntry;

    const tombRows = await db.select<Array<{ entity_type: string; entity_id: string; deleted_at: number }>>(
      "SELECT entity_type, entity_id, deleted_at FROM deleted_tombstones WHERE entity_type = 'phrase'",
    );
    const deletedTombstones: Record<string, number> = {};
    for (const r of tombRows) deletedTombstones[`${r.entity_type}:${r.entity_id}`] = Number(r.deleted_at);

    return {
      settings,
      phrases,
      reviewRecords,
      dictCache,
      deletedTombstones,
    };
  }

  /**
   * 原样导出本地完整数据库快照（不做脱敏、不截断复习记录与词典缓存条数）
   */
  async exportRawSnapshot(fallback?: AppSnapshot): Promise<AppSnapshot> {
    const db = await this.getDb();
    if (!db) {
      return fallback ? { ...fallback } : this.readFallback();
    }

    const settingsRows = await db.select<Array<{ payload: string }>>(
      "SELECT payload FROM app_settings WHERE id = 'global'",
    );
    const settings = settingsRows[0]?.payload
      ? normalizeSettings(JSON.parse(settingsRows[0].payload) as Partial<AppSettingsState>)
      : fallback?.settings
        ? normalizeSettings(fallback.settings)
        : DEFAULT_APP_SETTINGS;

    const phraseRows = await db.select<Array<{ payload: string }>>(
      'SELECT payload FROM phrases ORDER BY updated_at DESC',
    );
    const phrases = phraseRows.map((r) =>
      normalizePhraseRecord(JSON.parse(r.payload) as PhraseRecord & Record<string, unknown>),
    );

    const reviewRows = await db.select<Array<{ payload: string }>>(
      'SELECT payload FROM quiz_records ORDER BY created_at DESC',
    );
    const reviewRecords = reviewRows
      .map((r) => normalizeReviewRecord(JSON.parse(r.payload)))
      .filter((r): r is ReviewSessionRecord => Boolean(r));

    const dictRows = await db.select<Array<{ word_key: string; payload: string }>>(
      'SELECT word_key, payload FROM dict_cache ORDER BY updated_at DESC',
    );
    const dictCache: Record<string, UnifiedDictEntry> = {};
    for (const r of dictRows) dictCache[r.word_key] = JSON.parse(r.payload) as UnifiedDictEntry;

    const tombRows = await db.select<
      Array<{ entity_type: string; entity_id: string; deleted_at: number }>
    >('SELECT entity_type, entity_id, deleted_at FROM deleted_tombstones');
    const deletedTombstones: Record<string, number> = {};
    for (const r of tombRows) {
      deletedTombstones[`${r.entity_type}:${r.entity_id}`] = Number(r.deleted_at);
    }

    return {
      settings,
      phrases,
      reviewRecords,
      dictCache,
      deletedTombstones,
    };
  }

  async saveSettings(settings: AppSettingsState): Promise<void> {
    const clean = normalizeSettings(settings);
    const db = await this.getDb();
    if (!db) {
      this.writeFallback({ settings: clean });
      return;
    }
    await db.execute(
      "INSERT OR REPLACE INTO app_settings (id, payload) VALUES ('global', $1)",
      [JSON.stringify(clean)],
    );
  }

  async savePhrase(p: PhraseRecord): Promise<void> {
    const norm = normalizePhraseRecord(p as PhraseRecord & Record<string, unknown>);
    const db = await this.getDb();
    if (!db) {
      const cur = this.readFallback();
      const next = [
        norm,
        ...cur.phrases.filter((x) => x.id !== norm.id && x.normalizedKey !== norm.normalizedKey),
      ];
      this.writeFallback({ phrases: next });
      return;
    }
    await db.execute('DELETE FROM phrases WHERE normalized_key = $1 AND id != $2', [
      norm.normalizedKey,
      norm.id,
    ]);
    await db.execute(
      'INSERT OR REPLACE INTO phrases (id, normalized_key, category, topic_tag, mistake_hit_count, updated_at, payload) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [
        norm.id,
        norm.normalizedKey,
        norm.meanings[0]?.pos ?? 'phr.',
        norm.topicTag,
        norm.reviewStats.wrongCount,
        norm.updatedAt,
        JSON.stringify(norm),
      ],
    );
  }

  async savePhrasesBatch(list: PhraseRecord[]): Promise<void> {
    for (const p of list) {
      await this.savePhrase(p);
    }
  }

  async deletePhrase(id: string, deletedAt = Date.now()): Promise<void> {
    const db = await this.getDb();
    if (!db) {
      const cur = this.readFallback();
      this.writeFallback({
        phrases: cur.phrases.filter((x) => x.id !== id),
        deletedTombstones: { ...cur.deletedTombstones, [`phrase:${id}`]: deletedAt },
      });
      return;
    }
    await db.execute('DELETE FROM phrases WHERE id = $1', [id]);
    await db.execute(
      "INSERT OR REPLACE INTO deleted_tombstones (entity_type, entity_id, deleted_at) VALUES ('phrase', $1, $2)",
      [id, deletedAt],
    );
  }

  async saveReviewRecord(rec: ReviewSessionRecord): Promise<void> {
    const db = await this.getDb();
    if (!db) {
      const cur = this.readFallback();
      this.writeFallback({
        reviewRecords: [rec, ...cur.reviewRecords.filter((x) => x.id !== rec.id)].slice(0, 80),
      });
      return;
    }
    await db.execute(
      'INSERT OR REPLACE INTO quiz_records (id, mode, created_at, payload) VALUES ($1, $2, $3, $4)',
      [rec.id, rec.scope, rec.createdAt, JSON.stringify(rec)],
    );
  }

  async saveDictCacheEntry(entry: UnifiedDictEntry): Promise<void> {
    const db = await this.getDb();
    if (!db) {
      const cur = this.readFallback();
      this.writeFallback({ dictCache: { ...cur.dictCache, [entry.wordKey]: entry } });
      return;
    }
    await db.execute(
      'INSERT OR REPLACE INTO dict_cache (word_key, lookup_count, updated_at, payload) VALUES ($1, $2, $3, $4)',
      [entry.wordKey, entry.lookupCount, entry.updatedAt, JSON.stringify(entry)],
    );
  }

  async deleteDictCacheEntry(wordKey: string): Promise<void> {
    await this.deleteDictCacheEntries([wordKey]);
  }

  async deleteDictCacheEntries(wordKeys: string[]): Promise<void> {
    const uniqueKeys = Array.from(new Set(wordKeys.filter(Boolean)));
    if (uniqueKeys.length === 0) return;
    const db = await this.getDb();
    if (!db) {
      const cur = this.readFallback();
      const nextCache = { ...cur.dictCache };
      for (const k of uniqueKeys) {
        delete nextCache[k];
      }
      this.writeFallback({ dictCache: nextCache });
      return;
    }
    for (const k of uniqueKeys) {
      await db.execute('DELETE FROM dict_cache WHERE word_key = $1', [k]);
    }
  }

  async replaceFullData(snap: AppSnapshot): Promise<void> {
    const db = await this.getDb();
    if (!db) {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snap));
      return;
    }
    await db.execute('DELETE FROM phrases');
    await db.execute("DELETE FROM deleted_tombstones WHERE entity_type = 'phrase'");

    await this.saveSettings(snap.settings);
    for (const p of snap.phrases) await this.savePhrase(p);
    for (const r of snap.reviewRecords ?? []) await this.saveReviewRecord(r);
    for (const entry of Object.values(snap.dictCache ?? {})) {
      if (entry) await this.saveDictCacheEntry(entry);
    }
    for (const [k, deletedAt] of Object.entries(filterPhraseTombstones(snap.deletedTombstones))) {
      const idx = k.indexOf(':');
      if (idx > 0) {
        await db.execute(
          'INSERT OR REPLACE INTO deleted_tombstones (entity_type, entity_id, deleted_at) VALUES ($1, $2, $3)',
          [k.slice(0, idx), k.slice(idx + 1), deletedAt],
        );
      }
    }
  }
}

export const repository = new EngStudyRepository();

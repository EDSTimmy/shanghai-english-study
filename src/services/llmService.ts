import { invoke } from '@tauri-apps/api/core';

export type AiMode = 'api' | 'deepseek' | 'antigravity' | 'clipboard';
export type AiProviderId = 'api' | 'deepseek' | 'antigravity';
export type AiSelectionProviderId = AiProviderId | 'clipboard';
export type GeminiThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh';
export type DeepSeekReasoningEffort = 'none' | 'low' | 'high' | 'max';

export interface AgyModelInfo {
  modelId: string;
  name: string;
}

export interface AiModelSelection {
  provider: AiSelectionProviderId;
  model: string;
  effort: string;
}

export interface AiSettings {
  mode: AiMode;
  apiKey: string;
  model: string;
  proxyUrl: string;
  geminiThinkingLevel?: 'high' | 'xhigh';
  deepseekApiKey?: string;
  deepseekModel?: string;
  deepseekBaseUrl?: string;
  deepseekThinking?: boolean;
  deepseekReasoningEffort?: DeepSeekReasoningEffort;
  antigravityHost?: string;
  antigravityToken?: string;
  antigravityModel?: string;
  antigravityEffort?: string;
  antigravityModelsCache?: AgyModelInfo[];
}

export interface ClipboardTaskPacket {
  title: string;
  promptText: string;
  attachmentHint: string;
}

export interface EffortOptionItem {
  id: string;
  label: string;
  shortLabel: string;
  hint?: string;
}

export interface ModelOptionItem {
  id: string;
  label: string;
  hint?: string;
  efforts: EffortOptionItem[];
}

export interface ProviderCatalogEntry {
  id: AiSelectionProviderId;
  label: string;
  subtitle: string;
  configured: boolean;
  models: ModelOptionItem[];
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);
}

export function formatErrorMessage(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message || String(err);
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message?: unknown }).message ?? err);
  }
  return String(err ?? '未知错误');
}

export function modelSupportsXHigh(model: string): boolean {
  const m = (model || '').trim().toLowerCase();
  return m === 'gemini-4-hydrogen' || m === 'gemini-4-neon';
}

export function resolveEffectiveThinkingLevel(
  model: string,
  requested?: GeminiThinkingLevel,
): GeminiThinkingLevel {
  const level = requested ?? 'high';
  if (level === 'xhigh' && !modelSupportsXHigh(model)) {
    return 'high';
  }
  return level;
}

export function normalizeDeepSeekModel(model?: string): string {
  const m = (model || '').trim().toLowerCase();
  if (m === 'deepseek-v4-pro' || m === 'deepseek-reasoner') return 'deepseek-v4-pro';
  return 'deepseek-flash';
}

export function resolveDeepSeekReasoningEffort(
  effort?: string,
  legacyEnableThinking?: boolean,
): DeepSeekReasoningEffort {
  if (effort) {
    const norm = effort.trim().toLowerCase();
    if (norm === 'none' || norm === 'off' || norm === 'disabled') return 'none';
    if (norm === 'low' || norm === 'minimal') return 'low';
    if (norm === 'max' || norm === 'ultra') return 'max';
    return 'high';
  }
  return legacyEnableThinking === false ? 'none' : 'high';
}

export function hasDeepSeekKey(settings: Pick<AiSettings, 'deepseekApiKey'>): boolean {
  return Boolean((settings.deepseekApiKey ?? '').trim());
}

export function hasAntigravityConfig(
  settings: Pick<AiSettings, 'antigravityHost' | 'antigravityToken'>,
): boolean {
  return Boolean((settings.antigravityHost ?? '').trim() && (settings.antigravityToken ?? '').trim());
}

export const GEMINI_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen · 推荐 / 免费可用', freeTier: true },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash · 快速多模态', freeTier: true },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite · 极速轻量', freeTier: true },
  { id: 'gemini-4-argon', label: 'Gemini 4 Argon · 高阶语篇理解', freeTier: false },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon · 旗舰深解', freeTier: false },
] as const;

export const DEEPSEEK_MODELS = [
  { id: 'deepseek-flash', label: 'DeepSeek-V4.1-Flash · 快速词义与搭配深解' },
  { id: 'deepseek-v4-pro', label: 'DeepSeek-V4-Pro · 纯文本深度推理' },
] as const;

export const DEEPSEEK_EFFORTS: EffortOptionItem[] = [
  { id: 'none', label: '关闭思考 (none)', shortLabel: '无思考', hint: '关闭思维链直出，响应最快' },
  { id: 'low', label: '低思考 (low)', shortLabel: 'Low', hint: '轻量推理，适合词典深解/日常释义' },
  { id: 'high', label: '高思考 (high)', shortLabel: 'High', hint: '默认推荐，完整熟词僻义与辨析' },
  { id: 'max', label: '极限思考 (max)', shortLabel: 'Max', hint: '超长深度思考，适合疑难辨析' },
];

export const DEFAULT_AGY_MODELS_FALLBACK: AgyModelInfo[] = [
  { modelId: 'gemini-4-hydrogen-low', name: 'Gemini 4 Hydrogen (Low)' },
  { modelId: 'gemini-4-hydrogen-medium', name: 'Gemini 4 Hydrogen (Medium)' },
  { modelId: 'gemini-4-hydrogen-high', name: 'Gemini 4 Hydrogen (High)' },
  { modelId: 'gemini-4-hydrogen-xhigh', name: 'Gemini 4 Hydrogen (XHigh)' },
  { modelId: 'gemini-4-neon-low', name: 'Gemini 4 Neon (Low)' },
  { modelId: 'gemini-4-neon-medium', name: 'Gemini 4 Neon (Medium)' },
  { modelId: 'gemini-4-neon-high', name: 'Gemini 4 Neon (High)' },
  { modelId: 'gemini-4-neon-xhigh', name: 'Gemini 4 Neon (XHigh)' },
  { modelId: 'gemini-4-carbon-low', name: 'Gemini 4 Carbon (Low)' },
  { modelId: 'gemini-4-carbon-medium', name: 'Gemini 4 Carbon (Medium)' },
  { modelId: 'gemini-4-carbon-high', name: 'Gemini 4 Carbon (High)' },
  { modelId: 'gemini-pro-orchestrator-neon', name: 'Orchestrator (Neon)' },
  { modelId: 'gemini-pro-orchestrator', name: 'Orchestrator (Carbon)' },
  { modelId: 'claude-sonnet-5-5-low', name: 'Claude Sonnet 5.5 (Low)' },
  { modelId: 'claude-sonnet-5-5-medium', name: 'Claude Sonnet 5.5 (Medium)' },
  { modelId: 'claude-sonnet-5-5-high', name: 'Claude Sonnet 5.5 (High)' },
  { modelId: 'claude-opus-5-5-low', name: 'Claude Opus 5.5 (Low)' },
  { modelId: 'claude-opus-5-5-medium', name: 'Claude Opus 5.5 (Medium)' },
  { modelId: 'claude-opus-5-5-high', name: 'Claude Opus 5.5 (High)' },
];

const EFFORT_LABELS: Record<string, { label: string; shortLabel: string }> = {
  none: { label: 'None · 关闭思考', shortLabel: '无思考' },
  low: { label: 'Low · 快速思考', shortLabel: 'Low' },
  medium: { label: 'Medium · 均衡思考', shortLabel: 'Medium' },
  high: { label: 'High · 深度思考', shortLabel: 'High' },
  xhigh: { label: 'XHigh · 极限深度', shortLabel: 'XHigh' },
  max: { label: 'Max · 极限思考', shortLabel: 'Max' },
  default: { label: '标准默认（模型内置）', shortLabel: '默认' },
};

const AGY_EFFORT_ORDER: readonly string[] = [
  'none',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'default',
];

const AGY_MODEL_PRIORITY: readonly string[] = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-pro-orchestrator-neon',
  'gemini-pro-orchestrator',
  'claude-sonnet-5-5',
  'claude-opus-5-5',
];

export function parseAgyModelsToCatalog(list: AgyModelInfo[]): ModelOptionItem[] {
  const source = list.length > 0 ? list : DEFAULT_AGY_MODELS_FALLBACK;
  const groups = new Map<string, { label: string; efforts: EffortOptionItem[] }>();

  for (const item of source) {
    const rawId = (item.modelId || '').trim();
    if (!rawId) continue;
    const rawName = (item.name || '').trim();
    const m = rawId.match(/^(.*)-(low|medium|high|xhigh)$/i);

    if (m && m[1]) {
      const baseId = m[1];
      const eff = m[2].toLowerCase();
      const baseLabel =
        rawName.replace(/\s*\((low|medium|high|xhigh)\)\s*$/i, '').trim() || baseId;
      if (!groups.has(baseId)) {
        groups.set(baseId, { label: baseLabel, efforts: [] });
      }
      const meta = EFFORT_LABELS[eff] ?? { label: eff, shortLabel: eff };
      const g = groups.get(baseId)!;
      if (!g.efforts.some((e) => e.id === eff)) {
        g.efforts.push({ id: eff, label: meta.label, shortLabel: meta.shortLabel });
      }
    } else {
      const baseId = rawId;
      const baseLabel = rawName || rawId;
      if (!groups.has(baseId)) {
        groups.set(baseId, { label: baseLabel, efforts: [] });
      }
      const g = groups.get(baseId)!;
      if (!g.efforts.some((e) => e.id === 'default')) {
        g.efforts.push({
          id: 'default',
          label: '标准默认（模型内置）',
          shortLabel: '默认',
        });
      }
    }
  }

  const models: ModelOptionItem[] = Array.from(groups.entries()).map(([id, g]) => ({
    id,
    label: g.label,
    efforts: [...g.efforts].sort((a, b) => {
      const ia = AGY_EFFORT_ORDER.indexOf(a.id);
      const ib = AGY_EFFORT_ORDER.indexOf(b.id);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    }),
  }));

  models.sort((a, b) => {
    const pa = AGY_MODEL_PRIORITY.indexOf(a.id);
    const pb = AGY_MODEL_PRIORITY.indexOf(b.id);
    if (pa !== -1 && pb !== -1) return pa - pb;
    if (pa !== -1) return -1;
    if (pb !== -1) return 1;
    return a.label.localeCompare(b.label, 'en');
  });

  return models;
}

export function buildAgyModelId(
  baseModel: string,
  effort: string,
  availableModels?: AgyModelInfo[],
): string {
  const list = availableModels?.length ? availableModels : DEFAULT_AGY_MODELS_FALLBACK;
  const trimmedBase = (baseModel || '').trim();
  const cleanEff = (effort || '').trim().toLowerCase();

  if (!cleanEff || cleanEff === 'default') {
    if (list.some((m) => m.modelId === trimmedBase)) {
      return trimmedBase;
    }
    return trimmedBase;
  }

  const cleanBase = trimmedBase.replace(/-(low|medium|high|xhigh)$/i, '');
  const candidate = `${cleanBase}-${cleanEff}`;
  if (list.some((m) => m.modelId === candidate)) {
    return candidate;
  }
  if (list.some((m) => m.modelId === trimmedBase)) {
    return trimmedBase;
  }
  return candidate;
}

export function getAntigravityModelCatalog(
  settings: Pick<AiSettings, 'antigravityModelsCache'>,
): ModelOptionItem[] {
  return parseAgyModelsToCatalog(settings.antigravityModelsCache ?? []);
}

function findAgyModelOption(
  models: ModelOptionItem[],
  requestedModel?: string,
): ModelOptionItem {
  const raw = (requestedModel || '').trim();
  if (raw) {
    const exact = models.find((m) => m.id === raw);
    if (exact) return exact;
    const stripped = raw.replace(/-(low|medium|high|xhigh)$/i, '');
    const byBase = models.find((m) => m.id === stripped);
    if (byBase) return byBase;
  }
  return models[0];
}

function findEffortOption(
  efforts: EffortOptionItem[],
  requestedEffort?: string,
): EffortOptionItem {
  const raw = (requestedEffort || '').trim().toLowerCase();
  return (
    (raw ? efforts.find((e) => e.id === raw) : undefined) ??
    efforts.find((e) => e.id === 'high') ??
    efforts.find((e) => e.id === 'default') ??
    efforts[efforts.length - 1] ??
    efforts[0]
  );
}

export function resolveAntigravitySelection(settings: AiSettings): {
  model: string;
  effort: string;
  modelLabel: string;
  effortLabel: string;
  shortEffortLabel: string;
  efforts: EffortOptionItem[];
} {
  const models = getAntigravityModelCatalog(settings);
  const mod = findAgyModelOption(models, settings.antigravityModel || 'gemini-4-hydrogen');
  const eff = findEffortOption(mod.efforts, settings.antigravityEffort || 'high');
  return {
    model: mod.id,
    effort: eff?.id ?? 'high',
    modelLabel: mod.label,
    effortLabel: eff?.label ?? eff?.id ?? 'high',
    shortEffortLabel: eff?.shortLabel ?? eff?.id ?? 'high',
    efforts: mod.efforts,
  };
}

export function getProviderCatalog(
  settings: AiSettings,
  includeClipboard = false,
): ProviderCatalogEntry[] {
  const geminiModels: ModelOptionItem[] = GEMINI_MODELS.map((m) => ({
    id: m.id,
    label: m.label,
    efforts: modelSupportsXHigh(m.id)
      ? [
          { id: 'low', label: 'Low · 快速思考', shortLabel: 'Low' },
          { id: 'medium', label: 'Medium · 均衡思考', shortLabel: 'Medium' },
          { id: 'high', label: 'High · 深度思考', shortLabel: 'High' },
          { id: 'xhigh', label: 'XHigh · 极限深度', shortLabel: 'XHigh' },
        ]
      : [
          { id: 'low', label: 'Low · 快速思考', shortLabel: 'Low' },
          { id: 'medium', label: 'Medium · 均衡思考', shortLabel: 'Medium' },
          { id: 'high', label: 'High · 深度思考', shortLabel: 'High' },
        ],
  }));

  const deepseekModels: ModelOptionItem[] = DEEPSEEK_MODELS.map((m) => ({
    id: m.id,
    label: m.label,
    efforts: DEEPSEEK_EFFORTS,
  }));

  const agyModels = parseAgyModelsToCatalog(settings.antigravityModelsCache ?? []);

  const entries: ProviderCatalogEntry[] = [
    {
      id: 'api',
      label: 'Gemini API',
      subtitle: settings.apiKey?.trim() ? '直连官方模型与深度思考' : '需在设置中填写 API Key',
      configured: Boolean(settings.apiKey?.trim()),
      models: geminiModels,
    },
    {
      id: 'deepseek',
      label: 'DeepSeek API',
      subtitle: hasDeepSeekKey(settings) ? '支持 DeepSeek 语境深度推理' : '需在设置中填写 DeepSeek Key',
      configured: hasDeepSeekKey(settings),
      models: deepseekModels,
    },
    {
      id: 'antigravity',
      label: 'Antigravity 协作服务',
      subtitle: hasAntigravityConfig(settings)
        ? '已配对局域网电脑端共享桥接服务'
        : '需在设置中填写电脑局域网地址与配对密钥',
      configured: hasAntigravityConfig(settings),
      models: agyModels,
    },
  ];

  if (includeClipboard) {
    entries.push({
      id: 'clipboard',
      label: '半自动剪贴板',
      subtitle: '零费用、免密钥，复制提示词交由外部 AI 后回填',
      configured: true,
      models: [
        {
          id: 'clipboard',
          label: '剪贴板人工桥接',
          efforts: [{ id: 'manual', label: '手动复制回填', shortLabel: '手动' }],
        },
      ],
    });
  }

  return entries;
}

export function normalizeSelection(
  sel: Partial<AiModelSelection> | undefined,
  settings: AiSettings,
  includeClipboard = false,
): AiModelSelection {
  const catalog = getProviderCatalog(settings, includeClipboard);
  const prov =
    catalog.find((p) => p.id === sel?.provider) ??
    catalog.find((p) => p.id === settings.mode) ??
    catalog[0];

  const fallbackModel =
    prov.id === 'deepseek'
      ? normalizeDeepSeekModel(settings.deepseekModel)
      : prov.id === 'antigravity'
        ? settings.antigravityModel || 'gemini-4-hydrogen'
        : prov.id === 'clipboard'
          ? 'clipboard'
          : settings.model || 'gemini-4-hydrogen';

  const requestedModel = sel?.model || fallbackModel;
  const mod =
    prov.id === 'antigravity'
      ? findAgyModelOption(prov.models, requestedModel)
      : prov.models.find((m) => m.id === requestedModel) ?? prov.models[0];

  const fallbackEffort =
    prov.id === 'deepseek'
      ? resolveDeepSeekReasoningEffort(settings.deepseekReasoningEffort, settings.deepseekThinking)
      : prov.id === 'antigravity'
        ? settings.antigravityEffort || 'high'
        : prov.id === 'clipboard'
          ? 'manual'
          : settings.geminiThinkingLevel ?? 'high';

  const eff = findEffortOption(mod.efforts, sel?.effort || fallbackEffort);
  return {
    provider: prov.id,
    model: mod.id,
    effort: eff?.id ?? 'high',
  };
}

export function resolveDefaultAiSelection(
  settings: AiSettings,
  includeClipboard = true,
): AiModelSelection {
  return normalizeSelection(undefined, settings, includeClipboard);
}

export function formatSelectionSummary(
  sel: AiModelSelection,
  settings?: Pick<AiSettings, 'antigravityModelsCache'>,
): string {
  if (sel.provider === 'clipboard') return '半自动剪贴板';
  if (sel.provider === 'antigravity') {
    const models = parseAgyModelsToCatalog(settings?.antigravityModelsCache ?? []);
    const mod = findAgyModelOption(models, sel.model);
    const modelLabel =
      mod && (mod.id === sel.model || mod.id === sel.model.replace(/-(low|medium|high|xhigh)$/i, ''))
        ? mod.label
        : sel.model;
    if (sel.effort === 'default') {
      return `共享桥接 · ${modelLabel}`;
    }
    const effMeta = mod?.efforts.find((e) => e.id === sel.effort) ?? EFFORT_LABELS[sel.effort];
    const shortEffort = effMeta?.shortLabel ?? sel.effort;
    return `共享桥接 · ${modelLabel} (${shortEffort})`;
  }
  const pLabel = sel.provider === 'api' ? 'Gemini' : 'DeepSeek';
  return `${pLabel} · ${sel.model} (${sel.effort})`;
}

/**
 * 逐字符状态机修复 AI 返回 JSON 中的裸换行与非法反斜杠转义
 */
export function repairJsonStringEscapes(input: string): string {
  let out = '';
  let inString = false;
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '\n') {
      out += '\\n';
      i += 1;
      continue;
    }
    if (ch === '\r') {
      i += 1;
      continue;
    }
    if (ch === '\t') {
      out += '\\t';
      i += 1;
      continue;
    }

    if (ch === '\\') {
      const next = i + 1 < len ? input[i + 1] : '';
      if ('"\\/bfnrt'.includes(next)) {
        out += ch + next;
        i += 2;
        continue;
      }
      if (next === 'u' && i + 5 < len && /^[0-9a-fA-F]{4}$/.test(input.slice(i + 2, i + 6))) {
        out += input.slice(i, i + 6);
        i += 6;
        continue;
      }
      // 非法单反斜杠自动转义
      out += '\\\\';
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

export function extractAndRepairJson<T = Record<string, unknown>>(
  rawText: string,
  source: 'api' | 'clipboard' = 'api',
): T {
  let text = (rawText || '').trim();
  if (!text) {
    throw new Error(source === 'clipboard' ? '粘贴内容为空，请粘贴完整 JSON 回复。' : '模型返回内容为空，请重试。');
  }

  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    text = fenceMatch[1].trim();
  }

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error(
      source === 'clipboard'
        ? '未在粘贴文本中检测到有效 JSON 对象，请确认复制了完整 AI 回复。'
        : `模型未按 JSON 格式输出（片段：${text.slice(0, 100)}）`,
    );
  }

  const slice = text.slice(start, end + 1);
  try {
    return JSON.parse(slice) as T;
  } catch {
    const repaired = repairJsonStringEscapes(slice).replace(/,(\s*[}\]])/g, '$1');
    try {
      return JSON.parse(repaired) as T;
    } catch (e) {
      throw new Error(
        `解析 JSON 失败 (${formatErrorMessage(e)})。原始片段：${slice.slice(0, 120)}`,
      );
    }
  }
}

export interface UnifiedAiCallOptions {
  settings: AiSettings;
  selection: AiModelSelection;
  promptText: string;
  systemInstruction?: string;
  images?: Array<{ base64: string; mimeType: string }>;
  expectJson?: boolean;
}

export interface UnifiedAiCallResult {
  text: string;
  modelUsed: string;
}

export async function runUnifiedAiTask(opts: UnifiedAiCallOptions): Promise<UnifiedAiCallResult> {
  if (!isTauriRuntime()) {
    throw new Error('当前为浏览器预览环境，请运行原生桌面端或 Android App 调用 AI 接口。');
  }
  const { settings, selection, promptText, systemInstruction, images = [] } = opts;

  if (selection.provider === 'api') {
    if (!settings.apiKey?.trim()) {
      throw new Error('请先在「设置」中填写 Gemini API Key，或切换至其他 AI 通道。');
    }
    const inputBlocks: Array<Record<string, unknown>> = [{ type: 'text', text: promptText }];
    for (const img of images) {
      inputBlocks.push({
        type: 'image',
        data: img.base64,
        mime_type: img.mimeType || 'image/jpeg',
      });
    }
    const resp = await invoke<{ text: string; modelUsed: string }>('call_gemini_interaction', {
      req: {
        apiKey: settings.apiKey.trim(),
        model: selection.model || settings.model || 'gemini-4-hydrogen',
        proxyUrl: settings.proxyUrl?.trim() || null,
        inputBlocks,
        responseSchema: null,
        enableCodeExecution: false,
        systemInstruction: systemInstruction?.trim() || null,
        thinkingLevel: resolveEffectiveThinkingLevel(
          selection.model,
          (selection.effort as GeminiThinkingLevel) || settings.geminiThinkingLevel || 'high',
        ),
      },
    });
    return { text: resp.text, modelUsed: resp.modelUsed };
  }

  if (selection.provider === 'deepseek') {
    if (!settings.deepseekApiKey?.trim()) {
      throw new Error('请先在「设置」中填写 DeepSeek API Key。');
    }
    const model = normalizeDeepSeekModel(selection.model || settings.deepseekModel);
    const effort = resolveDeepSeekReasoningEffort(selection.effort, settings.deepseekThinking);
    const resp = await invoke<{ text: string; modelUsed: string }>('call_deepseek_chat', {
      req: {
        apiKey: settings.deepseekApiKey.trim(),
        model,
        baseUrl: settings.deepseekBaseUrl?.trim() || 'https://api.deepseek.com',
        proxyUrl: settings.proxyUrl?.trim() || null,
        promptText,
        systemInstruction: systemInstruction?.trim() || null,
        enableThinking: effort !== 'none',
        reasoningEffort: effort,
        images: images.map((im) => ({
          data: im.base64,
          mimeType: im.mimeType || 'image/jpeg',
        })),
        pdfBytesBase64: null,
        pdfFilename: null,
      },
    });
    return { text: resp.text, modelUsed: resp.modelUsed };
  }

  if (selection.provider === 'antigravity') {
    const modelId = buildAgyModelId(
      selection.model,
      selection.effort,
      settings.antigravityModelsCache,
    );
    const res = await antigravityBridgeApi.runPrompt(settings, {
      promptText,
      systemInstruction,
      modelId,
      images,
    });
    return { text: res.text, modelUsed: res.modelId || modelId };
  }

  throw new Error('剪贴板模式请通过剪贴板桥接弹窗操作。');
}

export async function testGeminiConnection(settings: AiSettings): Promise<string> {
  return invoke<string>('test_gemini_connection', {
    apiKey: settings.apiKey.trim(),
    model: settings.model || 'gemini-4-hydrogen',
    proxyUrl: settings.proxyUrl?.trim() || null,
  });
}

export async function testDeepSeekConnection(settings: AiSettings): Promise<string> {
  return invoke<string>('test_deepseek_connection', {
    apiKey: (settings.deepseekApiKey ?? '').trim(),
    model: normalizeDeepSeekModel(settings.deepseekModel),
    baseUrl: settings.deepseekBaseUrl?.trim() || 'https://api.deepseek.com',
    proxyUrl: settings.proxyUrl?.trim() || null,
  });
}

function resolveBridgeParams(settings: Pick<AiSettings, 'antigravityHost' | 'antigravityToken'>): {
  baseUrl: string;
  token: string;
} {
  return {
    baseUrl: (settings.antigravityHost ?? '').trim(),
    token: (settings.antigravityToken ?? '').trim(),
  };
}

export const antigravityBridgeApi = {

  async fetchMeta(settings: AiSettings): Promise<{
    ok: boolean;
    availableModels: AgyModelInfo[];
    dbStats?: { mistakes: number; phrases: number; variants: number };
    lanIps?: string[];
  }> {
    const { baseUrl, token } = resolveBridgeParams(settings);
    return invoke('antigravity_bridge_request', {
      req: { baseUrl, token: token || null, method: 'GET', path: '/v1/engstudy/meta', body: null, timeoutSecs: 15 },
    });
  },

  async runPrompt(
    settings: AiSettings,
    body: {
      promptText: string;
      systemInstruction?: string;
      modelId: string;
      images?: Array<{ base64: string; mimeType: string }>;
    },
  ): Promise<{ ok: boolean; text: string; modelId?: string }> {
    const { baseUrl, token } = resolveBridgeParams(settings);
    return invoke('antigravity_bridge_request', {
      req: {
        baseUrl,
        token: token || null,
        method: 'POST',
        path: '/v1/engstudy/prompt',
        body,
        timeoutSecs: 320,
      },
    });
  },

  /**
   * 局域网双向同步：保留空 mistakes/variants/kpStates 字段以 100% 兼容现有 /v1/engstudy/sync 协议
   */
  async syncAll(
    settings: AiSettings,
    body: {
      phrases: unknown[];
      deletedTombstones: Record<string, number>;
      mistakes?: unknown[];
      variants?: unknown[];
      kpStates?: Record<string, unknown>;
    },
  ): Promise<{
    ok: boolean;
    mistakes: unknown[];
    phrases: unknown[];
    variants: unknown[];
    kpStates: Record<string, unknown>;
    deletedTombstones: Record<string, number>;
    stats: {
      totalMistakes: number;
      totalPhrases: number;
      totalVariants: number;
      pushedMistakes: number;
      pushedPhrases: number;
      pushedVariants: number;
    };
  }> {
    const { baseUrl, token } = resolveBridgeParams(settings);
    return invoke('antigravity_bridge_request', {
      req: {
        baseUrl,
        token: token || null,
        method: 'POST',
        path: '/v1/engstudy/sync',
        body: {
          mistakes: body.mistakes ?? [],
          phrases: body.phrases,
          variants: body.variants ?? [],
          kpStates: body.kpStates ?? {},
          deletedTombstones: body.deletedTombstones,
        },
        timeoutSecs: 60,
      },
    });
  },
};

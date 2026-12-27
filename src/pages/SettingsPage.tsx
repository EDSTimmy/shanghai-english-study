import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  GraduationCap,
  Info,
  Loader2,
  Palette,
  RefreshCw,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Wifi,
} from 'lucide-react';
import appIconUrl from '../assets/app-icon.png';
import {
  AppSettingsState,
  AppSnapshot,
  MergeSummary,
  repository,
  ReviewPreference,
} from '../db/repository';
import { ReviewDirectionMode } from '../engine/reviewScheduler';
import {
  AiMode,
  AiSettings,
  antigravityBridgeApi,
  DEEPSEEK_EFFORTS,
  DEEPSEEK_MODELS,
  formatErrorMessage,
  formatSelectionSummary,
  GEMINI_MODELS,
  getAntigravityModelCatalog,
  hasAntigravityConfig,
  hasDeepSeekKey,
  resolveAntigravitySelection,
  resolveDefaultAiSelection,
  testDeepSeekConnection,
  testGeminiConnection,
} from '../services/llmService';
import {
  THEME_SEEDS,
  THEME_STYLE_OPTIONS,
  ThemeMode,
  ThemeStyleVariant,
} from '../theme/materialYou';
import { exportBackupJsonFile } from '../components/BackupExportHelper';
import { FlSelect } from '../components/FlSelect';
import { M3RippleLayer, useM3Ripple } from '../components/M3Ripple';
import {
  ExpressiveScallopBadge,
  M3ConnectedButtonGroup,
  M3ModalBottomSheet,
  M3SegmentedList,
  M3SegmentedListItem,
  PrismCapsuleBar,
} from '../components/PrismUI';
import { countDuePhrases, countUnreviewedPhrases } from '../components/PhraseVisuals';

interface SettingsPageProps {
  settings: AppSettingsState;
  snapshot: AppSnapshot;
  onUpdateSettings: (next: AppSettingsState) => Promise<void>;
  onLanSyncNow: () => Promise<string>;
  onImportSnapshot: (
    incoming: Partial<AppSnapshot>,
    mode: 'merge' | 'replace',
  ) => Promise<MergeSummary>;
  onLoadDemoPhrases: () => Promise<void>;
}

type SettingsSheetId =
  | null
  | 'review'
  | 'appearance'
  | 'aiChannel'
  | 'bridge'
  | 'api'
  | 'backup'
  | 'about';

const SESSION_LIMIT_OPTIONS = [10, 15, 20, 30] as const;
const RETENTION_OPTIONS = [
  { value: '0.85', num: 0.85, label: '85% 轻松' },
  { value: '0.88', num: 0.88, label: '88% 均衡' },
  { value: '0.90', num: 0.9, label: '90% 强化' },
] as const;

const DIRECTION_SHORT_LABELS: Record<ReviewDirectionMode, string> = {
  en_to_zh: '英→中',
  zh_to_en: '中→英',
  mixed: '混合',
};

const THEME_MODE_LABELS: Record<ThemeMode, string> = {
  dark: '深色',
  light: '浅色',
  system: '跟随系统',
};

const AI_CHANNEL_SHORT_LABELS: Record<AiMode, string> = {
  antigravity: '共享桥接',
  api: 'Gemini',
  deepseek: 'DeepSeek',
  clipboard: '剪贴板',
};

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

const SettingsPageInner: React.FC<SettingsPageProps> = ({
  settings,
  snapshot,
  onUpdateSettings,
  onLanSyncNow,
  onImportSnapshot,
  onLoadDemoPhrases,
}) => {
  const [activeSheet, setActiveSheet] = useState<SettingsSheetId>(null);
  const [apiTab, setApiTab] = useState<'gemini' | 'deepseek'>('gemini');
  const [apiTestMsg, setApiTestMsg] = useState('');
  const [apiTesting, setApiTesting] = useState(false);

  const [bridgeTesting, setBridgeTesting] = useState(false);
  const [bridgeMsg, setBridgeMsg] = useState('');

  const [syncBusy, setSyncBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');

  const phraseStats = useMemo(() => {
    const now = Date.now();
    const total = snapshot.phrases.length;
    const unreviewed = countUnreviewedPhrases(snapshot.phrases);
    const due = countDuePhrases(snapshot.phrases, now);
    const mastered = snapshot.phrases.filter((p) => p.mastered).length;
    const learning = Math.max(0, total - mastered - due - unreviewed);
    return { total, unreviewed, due, mastered, learning };
  }, [snapshot.phrases]);

  const patchReview = (patch: Partial<ReviewPreference>) => {
    void onUpdateSettings({
      ...settings,
      review: { ...settings.review, ...patch, defaultsMigratedV2: true },
    });
  };

  const patchTheme = (patch: Partial<AppSettingsState['theme']>) => {
    void onUpdateSettings({
      ...settings,
      theme: { ...settings.theme, ...patch },
    });
  };

  const patchAi = (patch: Partial<AiSettings>) => {
    void onUpdateSettings({
      ...settings,
      ai: { ...settings.ai, ...patch },
    });
  };

  const agyCatalog = useMemo(
    () => getAntigravityModelCatalog(settings.ai),
    [settings.ai],
  );
  const agySelection = useMemo(
    () => resolveAntigravitySelection(settings.ai),
    [settings.ai],
  );
  const agyConfigured = hasAntigravityConfig(settings.ai);

  const activeSelection = useMemo(
    () => resolveDefaultAiSelection(settings.ai, true),
    [settings.ai],
  );
  const activeAiSummary = useMemo(
    () => formatSelectionSummary(activeSelection, settings.ai),
    [activeSelection, settings.ai],
  );

  const activeAiModelLine = useMemo(() => {
    if (activeSelection.provider === 'clipboard') return '复制 Prompt 回填 JSON（零密钥）';
    if (activeSelection.provider === 'antigravity') {
      return agySelection.effort === 'default'
        ? agySelection.modelLabel
        : `${agySelection.modelLabel} (${agySelection.shortEffortLabel || agySelection.effort})`;
    }
    return `${activeSelection.model} (${activeSelection.effort})`;
  }, [activeSelection, agySelection]);

  const currentSeed = useMemo(
    () => THEME_SEEDS.find((s) => s.id === settings.theme.seedId) ?? THEME_SEEDS[0],
    [settings.theme.seedId],
  );
  const currentThemeMode: ThemeMode =
    settings.theme.mode === 'light' || settings.theme.mode === 'system'
      ? settings.theme.mode
      : 'dark';
  const currentThemeStyle: ThemeStyleVariant =
    settings.theme.style === 'expressive' || settings.theme.style === 'vibrant'
      ? settings.theme.style
      : 'tonal_spot';

  const retentionValue =
    RETENTION_OPTIONS.find(
      (r) => Math.abs(r.num - (settings.review.targetRetention || 0.88)) < 0.015,
    )?.value ?? '0.88';

  const handleTestApiConnection = async () => {
    setApiTesting(true);
    setApiTestMsg('');
    try {
      if (apiTab === 'gemini') {
        const res = await testGeminiConnection(settings.ai);
        setApiTestMsg(res);
      } else {
        const res = await testDeepSeekConnection(settings.ai);
        setApiTestMsg(res);
      }
    } catch (e) {
      setApiTestMsg(`测试失败：${formatErrorMessage(e)}`);
    } finally {
      setApiTesting(false);
    }
  };

  const handleRefreshBridgeModels = async () => {
    setBridgeTesting(true);
    setBridgeMsg('');
    try {
      const meta = await antigravityBridgeApi.fetchMeta(settings.ai);
      const nextCache = Array.isArray(meta.availableModels) ? meta.availableModels : [];
      if (nextCache.length > 0) {
        const nextResolved = resolveAntigravitySelection({
          ...settings.ai,
          antigravityModelsCache: nextCache,
        });
        patchAi({
          antigravityModelsCache: nextCache,
          antigravityModel: nextResolved.model,
          antigravityEffort: nextResolved.effort,
        });
      }
      setBridgeMsg(
        `连接成功！可用模型 ${nextCache.length} 个 · 云端词组库 ${meta.dbStats?.phrases ?? 0} 条`,
      );
    } catch (e) {
      setBridgeMsg(`连接失败：${formatErrorMessage(e)}`);
    } finally {
      setBridgeTesting(false);
    }
  };

  const handleLanSync = async () => {
    if (syncBusy) return;
    setSyncBusy(true);
    setSyncMsg('');
    try {
      const msg = await onLanSyncNow();
      setSyncMsg(msg);
    } catch (e) {
      setSyncMsg(`局域网同步失败：${formatErrorMessage(e)}`);
    } finally {
      setSyncBusy(false);
    }
  };

  const handleExportJson = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    setSyncMsg('');
    try {
      const rawSnapshot = await repository.exportRawSnapshot(snapshot);
      const res = await exportBackupJsonFile(rawSnapshot);
      if (res.status === 'cancelled') {
        setSyncMsg('已取消导出');
      } else {
        setSyncMsg(
          `已导出完整数据库备份 JSON（共 ${rawSnapshot.phrases.length} 条词组）→ ${res.displayPath || res.filename}`,
        );
      }
    } catch (e) {
      setSyncMsg(`导出失败：${formatErrorMessage(e)}`);
    } finally {
      setExportBusy(false);
    }
  };

  const handleImportFile = async (file: File, mode: 'merge' | 'replace') => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<AppSnapshot>;
      const sum = await onImportSnapshot(parsed, mode);
      setSyncMsg(
        `${mode === 'merge' ? '兼容合并' : '完全覆盖'}完成：新增 ${sum.addedPhrases}、更新 ${sum.updatedPhrases} 条词组`,
      );
    } catch (e) {
      setSyncMsg(`导入失败：${formatErrorMessage(e)}`);
    }
  };

  const apiConfiguredCount =
    (settings.ai.apiKey?.trim() ? 1 : 0) + (hasDeepSeekKey(settings.ai) ? 1 : 0);

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      {/* 顶部紧凑词库状态卡 */}
      <div className="bg-surfaceContainerLow rounded-[24px] p-4 space-y-4">
        <div className="flex items-center gap-3.5">
          <img
            src={appIconUrl}
            alt="沪英研习"
            className="w-14 h-14 rounded-[18px] shrink-0 object-cover"
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[18px] font-bold tracking-tight text-onSurface">沪英研习</h2>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold fl-badge-sage tabular-nums">
                {phraseStats.total} 条词组
              </span>
            </div>
            <p className="text-[12px] text-onSurfaceVariant truncate">
              上海高考英语词组记忆 · FSRS-4.5
            </p>
          </div>
        </div>

        <PrismCapsuleBar
          segments={[
            {
              id: 'mastered',
              value: phraseStats.mastered,
              colorClass: 'bg-[rgb(var(--sem-sage-fg))]',
              label: '已牢记',
              displayValue: `${phraseStats.mastered} 条`,
            },
            {
              id: 'learning',
              value: phraseStats.learning,
              colorClass: 'bg-primary',
              label: '复习中',
              displayValue: `${phraseStats.learning} 条`,
            },
            {
              id: 'due',
              value: phraseStats.due,
              colorClass: 'bg-[rgb(var(--sem-amber-fg))]',
              label: '今日到期',
              displayValue: `${phraseStats.due} 条`,
            },
            {
              id: 'unreviewed',
              value: phraseStats.unreviewed,
              colorClass: 'bg-[rgb(var(--sem-violet-fg))]',
              label: '还未复习',
              displayValue: `${phraseStats.unreviewed} 条`,
            },
          ]}
        />
      </div>

      {/* 分组 1：科学复习 */}
      <M3SegmentedList title="科学复习">
        <M3SegmentedListItem
          leadingIcon={GraduationCap}
          title="默认方向"
          trailing={<span>{DIRECTION_SHORT_LABELS[settings.review.defaultDirection]}</span>}
          showChevron
          onClick={() => setActiveSheet('review')}
        />
        <M3SegmentedListItem
          leadingIcon={SlidersHorizontal}
          title="题量与保持率"
          trailing={
            <span className="tabular-nums">
              {settings.review.sessionLimit || 20} 题 ·{' '}
              {Math.round((settings.review.targetRetention || 0.88) * 100)}%
            </span>
          }
          showChevron
          onClick={() => setActiveSheet('review')}
        />
      </M3SegmentedList>

      {/* 分组 2：外观与主题 */}
      <M3SegmentedList title="外观与主题">
        <M3SegmentedListItem
          leadingIcon={Palette}
          title="主题与配色"
          trailing={
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: currentSeed.previewHex }}
              />
              <span>
                {currentSeed.name} · {THEME_MODE_LABELS[currentThemeMode]}
              </span>
            </span>
          }
          showChevron
          onClick={() => setActiveSheet('appearance')}
        />
        <M3SegmentedListItem
          leadingIcon={ArrowLeftRight}
          title="切页动效"
          trailing={
            <span>{(settings.theme.tabAnimation ?? 'slide') === 'slide' ? '滑动' : '淡入'}</span>
          }
          onClick={() =>
            patchTheme({
              tabAnimation:
                (settings.theme.tabAnimation ?? 'slide') === 'slide' ? 'fade' : 'slide',
            })
          }
        />
      </M3SegmentedList>

      {/* 分组 3：AI 与共享桥接 */}
      <M3SegmentedList title="AI 与共享桥接">
        <M3SegmentedListItem
          leadingIcon={Cpu}
          title="默认通道"
          subtitle={activeAiModelLine}
          trailing={<span>{AI_CHANNEL_SHORT_LABELS[activeSelection.provider]}</span>}
          showChevron
          onClick={() => setActiveSheet('aiChannel')}
        />
        <M3SegmentedListItem
          leadingIcon={Wifi}
          title="共享桥接"
          subtitle={
            agyConfigured
              ? agySelection.effort === 'default'
                ? agySelection.modelLabel
                : `${agySelection.modelLabel} · ${agySelection.shortEffortLabel || agySelection.effort}`
              : '填写电脑局域网地址与 Token'
          }
          trailing={
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                agyConfigured
                  ? 'fl-badge-sage'
                  : 'bg-surfaceContainerHigh text-onSurfaceVariant'
              }`}
            >
              {agyConfigured ? '已配对' : '未配置'}
            </span>
          }
          showChevron
          onClick={() => setActiveSheet('bridge')}
        />
        <M3SegmentedListItem
          leadingIcon={Server}
          title="直连 API"
          subtitle="Gemini / DeepSeek 密钥与代理"
          trailing={
            <span>{apiConfiguredCount > 0 ? `已配 ${apiConfiguredCount} 项` : '未配置'}</span>
          }
          showChevron
          onClick={() => setActiveSheet('api')}
        />
      </M3SegmentedList>

      {/* 分组 4：数据与同步 */}
      <M3SegmentedList title="数据与同步">
        <M3SegmentedListItem
          leadingIcon={RefreshCw}
          title="局域网同步"
          subtitle={syncMsg || '与电脑端共享桥接双向同步'}
          trailing={
            syncBusy ? <Loader2 className="w-5 h-5 animate-spin text-primary" /> : undefined
          }
          showChevron={!syncBusy}
          disabled={syncBusy}
          onClick={() => void handleLanSync()}
        />
        <M3SegmentedListItem
          leadingIcon={Database}
          title="备份与体验库"
          subtitle="导入导出 JSON 或加载 15 条词组"
          showChevron
          onClick={() => setActiveSheet('backup')}
        />
      </M3SegmentedList>

      {/* 分组 5：其他 */}
      <M3SegmentedList title="其他">
        <M3SegmentedListItem
          leadingIcon={Info}
          title="关于应用"
          trailing={<span>v1.0.4</span>}
          showChevron
          onClick={() => setActiveSheet('about')}
        />
      </M3SegmentedList>

      {/* ==================== 抽屉 1：科学复习偏好 ==================== */}
      <M3ModalBottomSheet
        open={activeSheet === 'review'}
        onClose={() => setActiveSheet(null)}
        title="科学复习偏好"
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-onSurfaceVariant px-1">默认遮挡方向</div>
            <M3ConnectedButtonGroup<ReviewDirectionMode>
              tone="primary"
              value={settings.review.defaultDirection}
              onChange={(dir) => patchReview({ defaultDirection: dir })}
              options={[
                { value: 'en_to_zh', label: '英→中' },
                { value: 'zh_to_en', label: '中→英' },
                { value: 'mixed', label: '混合' },
              ]}
            />
          </div>

          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-onSurfaceVariant px-1">每轮复习题量</div>
            <M3ConnectedButtonGroup<string>
              value={String(settings.review.sessionLimit || 20)}
              onChange={(v) => patchReview({ sessionLimit: Number(v) })}
              options={SESSION_LIMIT_OPTIONS.map((n) => ({
                value: String(n),
                label: `${n} 题`,
              }))}
            />
          </div>

          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-onSurfaceVariant px-1">目标记忆保持率</div>
            <M3ConnectedButtonGroup<string>
              value={retentionValue}
              onChange={(v) => {
                const hit = RETENTION_OPTIONS.find((r) => r.value === v);
                if (hit) patchReview({ targetRetention: hit.num });
              }}
              options={RETENTION_OPTIONS.map((r) => ({
                value: r.value,
                label: r.label,
              }))}
            />
          </div>
        </div>
      </M3ModalBottomSheet>

      {/* ==================== 抽屉 2：主题与配色 ==================== */}
      <M3ModalBottomSheet
        open={activeSheet === 'appearance'}
        onClose={() => setActiveSheet(null)}
        title="主题与配色"
      >
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <span className="text-[13px] font-semibold text-onSurfaceVariant">种子色盘</span>
              <span className="text-[12px] font-medium text-primary">{currentSeed.name}</span>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2 justify-items-center">
              {THEME_SEEDS.map((seed) => {
                const active = settings.theme.seedId === seed.id;
                return (
                  <button
                    key={seed.id}
                    type="button"
                    aria-label={seed.name}
                    aria-pressed={active}
                    onClick={() => patchTheme({ seedId: seed.id })}
                    className="flex flex-col items-center gap-1.5 min-w-[48px] py-1 focus:outline-none"
                  >
                    <span
                      className={`w-11 h-11 rounded-full flex items-center justify-center transition-transform duration-200 ease-m3-spring ${
                        active
                          ? 'ring-2 ring-primary ring-offset-2 ring-offset-surfaceContainerLow scale-105'
                          : ''
                      }`}
                      style={{ backgroundColor: seed.previewHex }}
                    >
                      {active && <Check className="w-5 h-5 text-white stroke-[3]" />}
                    </span>
                    <span className="text-[11px] font-medium text-onSurfaceVariant truncate max-w-[64px]">
                      {seed.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-onSurfaceVariant px-1">色彩风格</div>
            <M3ConnectedButtonGroup<ThemeStyleVariant>
              tone="secondary"
              value={currentThemeStyle}
              onChange={(style) => patchTheme({ style })}
              options={THEME_STYLE_OPTIONS.map((opt) => ({
                value: opt.value,
                label: opt.label,
              }))}
            />
          </div>

          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-onSurfaceVariant px-1">明暗模式</div>
            <M3ConnectedButtonGroup<ThemeMode>
              tone="primary"
              value={currentThemeMode}
              onChange={(mode) => patchTheme({ mode })}
              options={[
                { value: 'dark', label: '深色' },
                { value: 'light', label: '浅色' },
                { value: 'system', label: '跟随系统' },
              ]}
            />
          </div>
        </div>
      </M3ModalBottomSheet>

      {/* ==================== 抽屉 3：默认深解通道 ==================== */}
      <M3ModalBottomSheet
        open={activeSheet === 'aiChannel'}
        onClose={() => setActiveSheet(null)}
        title="默认通道"
      >
        <div className="space-y-3">
          <M3SegmentedList>
            {(
              [
                {
                  id: 'antigravity',
                  title: '共享桥接',
                  subtitle: agyConfigured
                    ? `已配对 · ${agySelection.modelLabel}`
                    : '局域网连接电脑端共享桥接服务',
                },
                {
                  id: 'api',
                  title: 'Gemini API',
                  subtitle: settings.ai.apiKey?.trim()
                    ? `${settings.ai.model || 'gemini-4-hydrogen'} (${settings.ai.geminiThinkingLevel ?? 'high'})`
                    : '需配置 Gemini API Key',
                },
                {
                  id: 'deepseek',
                  title: 'DeepSeek API',
                  subtitle: hasDeepSeekKey(settings.ai)
                    ? `${settings.ai.deepseekModel || 'deepseek-flash'} (${settings.ai.deepseekReasoningEffort ?? 'high'})`
                    : '需配置 DeepSeek API Key',
                },
                {
                  id: 'clipboard',
                  title: '半自动剪贴板',
                  subtitle: '零密钥，复制 Prompt 后一键回填 JSON',
                },
              ] as Array<{ id: AiMode; title: string; subtitle: string }>
            ).map((opt) => {
              const active = settings.ai.mode === opt.id;
              return (
                <M3SegmentedListItem
                  key={opt.id}
                  title={opt.title}
                  subtitle={opt.subtitle}
                  active={active}
                  trailing={
                    active ? <Check className="w-5 h-5 text-onSecondaryContainer shrink-0" /> : null
                  }
                  onClick={() => patchAi({ mode: opt.id })}
                />
              );
            })}
          </M3SegmentedList>
          <p className="text-[12px] text-onSurfaceVariant px-2">当前生效：{activeAiSummary}</p>
        </div>
      </M3ModalBottomSheet>

      {/* ==================== 抽屉 4：共享桥接配置 ==================== */}
      <M3ModalBottomSheet
        open={activeSheet === 'bridge'}
        onClose={() => setActiveSheet(null)}
        title="共享桥接"
        maxWidthClass="sm:max-w-xl"
      >
        <div className="space-y-4 text-xs pb-4">
          <div className="bg-surfaceContainer rounded-[16px] p-3.5 text-[12px] text-onSurfaceVariant leading-relaxed">
            填写电脑端共享桥接局域网地址（例如{' '}
            <code className="text-primary">http://192.168.1.12:18765</code>
            ）与配对 Token，即可双向同步词组库并调用共享 AI 模型。
          </div>

          <label className="block space-y-1.5">
            <span className="text-[12px] text-onSurfaceVariant font-semibold px-1">
              局域网地址
            </span>
            <input
              type="text"
              value={settings.ai.antigravityHost ?? ''}
              onChange={(e) => patchAi({ antigravityHost: e.target.value })}
              placeholder="http://192.168.x.x:18765"
              className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12px] text-onSurfaceVariant font-semibold px-1">
              Bearer Token
            </span>
            <input
              type="password"
              value={settings.ai.antigravityToken ?? ''}
              onChange={(e) => patchAi({ antigravityToken: e.target.value })}
              placeholder="输入配对密钥"
              className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[12px] text-onSurfaceVariant font-semibold">默认模型</span>
              <span className="text-[11px] text-onSurfaceVariant tabular-nums">
                共 {agyCatalog.length} 个模型
              </span>
            </div>
            <FlSelect
              title="选择共享桥接模型"
              value={agySelection.model}
              onChange={(nextModel) => {
                const nextResolved = resolveAntigravitySelection({
                  ...settings.ai,
                  antigravityModel: nextModel,
                });
                patchAi({
                  antigravityModel: nextResolved.model,
                  antigravityEffort: nextResolved.effort,
                });
              }}
              options={agyCatalog.map((m) => ({ value: m.id, label: m.label }))}
            />
          </div>

          <div className="space-y-2">
            <span className="text-[12px] text-onSurfaceVariant font-semibold block px-1">
              思考强度
            </span>
            {agySelection.efforts.length > 1 ? (
              agySelection.efforts.length <= 4 ? (
                <M3ConnectedButtonGroup<string>
                  value={agySelection.effort}
                  onChange={(nextEffort) => patchAi({ antigravityEffort: nextEffort })}
                  options={agySelection.efforts.map((ef) => ({
                    value: ef.id,
                    label: ef.shortLabel || ef.label,
                  }))}
                />
              ) : (
                <FlSelect
                  title="选择思考强度"
                  value={agySelection.effort}
                  onChange={(nextEffort) => patchAi({ antigravityEffort: nextEffort })}
                  options={agySelection.efforts.map((ef) => ({
                    value: ef.id,
                    label: ef.label,
                  }))}
                />
              )
            ) : (
              <div className="bg-surfaceContainer rounded-[16px] px-4 py-3 text-[13px] text-onSurfaceVariant">
                {agySelection.effortLabel || '标准默认（模型内置）'}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap pt-1">
            <RippleButton
              disabled={bridgeTesting}
              onClick={() => void handleRefreshBridgeModels()}
              className="min-h-[48px] px-5 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {bridgeTesting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                刷新模型并测试连通
              </span>
            </RippleButton>
            <RippleButton
              onClick={() => patchAi({ mode: 'antigravity' })}
              className={`min-h-[48px] px-5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 ${
                settings.ai.mode === 'antigravity'
                  ? 'fl-badge-sage'
                  : 'bg-surfaceContainerHigh text-onSurface'
              }`}
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {settings.ai.mode === 'antigravity' ? '已是默认通道' : '设为默认通道'}
              </span>
            </RippleButton>
          </div>

          {bridgeMsg && (
            <div className="rounded-[16px] bg-secondaryContainer text-onSecondaryContainer px-4 py-3 text-[12px] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{bridgeMsg}</span>
            </div>
          )}
        </div>
      </M3ModalBottomSheet>

      {/* ==================== 抽屉 5：直连 API ==================== */}
      <M3ModalBottomSheet
        open={activeSheet === 'api'}
        onClose={() => setActiveSheet(null)}
        title="直连 API"
        maxWidthClass="sm:max-w-xl"
      >
        <div className="space-y-4 text-xs pb-4">
          <M3ConnectedButtonGroup<'gemini' | 'deepseek'>
            value={apiTab}
            onChange={(t) => {
              setApiTab(t);
              setApiTestMsg('');
            }}
            options={[
              { value: 'gemini', label: 'Gemini API' },
              { value: 'deepseek', label: 'DeepSeek API' },
            ]}
          />

          {apiTab === 'gemini' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1.5 sm:col-span-2 block">
                <span className="text-[12px] text-onSurfaceVariant font-semibold px-1">
                  Gemini API Key
                </span>
                <input
                  type="password"
                  value={settings.ai.apiKey}
                  onChange={(e) => patchAi({ apiKey: e.target.value })}
                  placeholder="AIza..."
                  className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </label>
              <div className="space-y-1.5">
                <span className="text-[12px] text-onSurfaceVariant font-semibold block px-1">
                  默认模型
                </span>
                <FlSelect
                  title="选择 Gemini 模型"
                  value={settings.ai.model}
                  onChange={(v) => patchAi({ model: v })}
                  options={GEMINI_MODELS.map((m) => ({ value: m.id, label: m.label }))}
                />
              </div>
              <div className="space-y-1.5">
                <span className="text-[12px] text-onSurfaceVariant font-semibold block px-1">
                  思考深度
                </span>
                <FlSelect
                  title="选择思考深度"
                  value={settings.ai.geminiThinkingLevel ?? 'high'}
                  onChange={(v) => patchAi({ geminiThinkingLevel: v as 'high' | 'xhigh' })}
                  options={[
                    { value: 'high', label: 'High · 深度思考' },
                    { value: 'xhigh', label: 'XHigh · 极限深度' },
                  ]}
                />
              </div>
              <label className="space-y-1.5 sm:col-span-2 block">
                <span className="text-[12px] text-onSurfaceVariant font-semibold px-1">
                  HTTP / SOCKS5 代理（可选）
                </span>
                <input
                  type="text"
                  value={settings.ai.proxyUrl}
                  onChange={(e) => patchAi({ proxyUrl: e.target.value })}
                  placeholder="例如 http://127.0.0.1:7890"
                  className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1.5 sm:col-span-2 block">
                <span className="text-[12px] text-onSurfaceVariant font-semibold px-1">
                  DeepSeek API Key
                </span>
                <input
                  type="password"
                  value={settings.ai.deepseekApiKey ?? ''}
                  onChange={(e) => patchAi({ deepseekApiKey: e.target.value })}
                  placeholder="sk-..."
                  className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </label>
              <div className="space-y-1.5">
                <span className="text-[12px] text-onSurfaceVariant font-semibold block px-1">
                  默认模型
                </span>
                <FlSelect
                  title="选择 DeepSeek 模型"
                  value={settings.ai.deepseekModel ?? 'deepseek-flash'}
                  onChange={(v) => patchAi({ deepseekModel: v })}
                  options={DEEPSEEK_MODELS.map((m) => ({ value: m.id, label: m.label }))}
                />
              </div>
              <div className="space-y-1.5">
                <span className="text-[12px] text-onSurfaceVariant font-semibold block px-1">
                  思考强度
                </span>
                <FlSelect
                  title="选择思考强度"
                  value={settings.ai.deepseekReasoningEffort ?? 'high'}
                  onChange={(v) =>
                    patchAi({
                      deepseekReasoningEffort:
                        v as AppSettingsState['ai']['deepseekReasoningEffort'],
                      deepseekThinking: v !== 'none',
                    })
                  }
                  options={DEEPSEEK_EFFORTS.map((e) => ({ value: e.id, label: e.label }))}
                />
              </div>
              <label className="space-y-1.5 sm:col-span-2 block">
                <span className="text-[12px] text-onSurfaceVariant font-semibold px-1">
                  API Base URL
                </span>
                <input
                  type="text"
                  value={settings.ai.deepseekBaseUrl ?? 'https://api.deepseek.com'}
                  onChange={(e) => patchAi({ deepseekBaseUrl: e.target.value })}
                  className="w-full px-4 py-3 rounded-[16px] bg-surfaceContainerHigh text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </label>
            </div>
          )}

          <div className="flex items-center gap-2.5 flex-wrap pt-1">
            <RippleButton
              disabled={apiTesting}
              onClick={() => void handleTestApiConnection()}
              className="min-h-[48px] px-5 rounded-full bg-primary text-onPrimary text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {apiTesting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                测试连通性
              </span>
            </RippleButton>
            <RippleButton
              onClick={() => patchAi({ mode: apiTab === 'gemini' ? 'api' : 'deepseek' })}
              className={`min-h-[48px] px-5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 ${
                settings.ai.mode === (apiTab === 'gemini' ? 'api' : 'deepseek')
                  ? 'fl-badge-sage'
                  : 'bg-surfaceContainerHigh text-onSurface'
              }`}
            >
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {settings.ai.mode === (apiTab === 'gemini' ? 'api' : 'deepseek')
                  ? '已是默认通道'
                  : '设为默认通道'}
              </span>
            </RippleButton>
          </div>

          {apiTestMsg && (
            <div className="rounded-[16px] bg-secondaryContainer text-onSecondaryContainer px-4 py-3 text-[12px] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{apiTestMsg}</span>
            </div>
          )}
        </div>
      </M3ModalBottomSheet>

      {/* ==================== 抽屉 6：备份与体验库 ==================== */}
      <M3ModalBottomSheet
        open={activeSheet === 'backup'}
        onClose={() => setActiveSheet(null)}
        title="备份与体验库"
      >
        <div className="space-y-4 text-xs">
          <div className="bg-surfaceContainer rounded-[20px] p-4 space-y-2.5">
            <div className="text-[13px] font-semibold text-onSurface">本地词库概览</div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-3 py-1 rounded-full bg-surfaceContainerHigh font-semibold tabular-nums text-onSurface">
                总数 {phraseStats.total}
              </span>
              <span className="px-3 py-1 rounded-full fl-badge-violet font-semibold tabular-nums">
                还未复习 {phraseStats.unreviewed}
              </span>
              <span className="px-3 py-1 rounded-full fl-badge-amber font-semibold tabular-nums">
                今日到期 {phraseStats.due}
              </span>
              <span className="px-3 py-1 rounded-full fl-badge-sage font-semibold tabular-nums">
                已牢记 {phraseStats.mastered}
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            <RippleButton
              disabled={exportBusy}
              onClick={() => void handleExportJson()}
              className="w-full min-h-[48px] px-4 rounded-full bg-surfaceContainerHigh text-onSurface text-[13px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <span className="relative z-10 inline-flex items-center gap-2">
                {exportBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin text-primary" />
                ) : (
                  <Download className="w-4 h-4 text-primary" />
                )}
                {exportBusy ? '正在选择保存位置…' : '导出完整 JSON 备份'}
              </span>
            </RippleButton>
            <p className="text-[11px] text-onSurfaceVariant px-2 leading-relaxed">
              将本地数据库原样完整导出（含全部词组、复习记录、查词缓存与设置，不做脱敏），支持自选保存目录与文件名。
            </p>

            <label className="w-full min-h-[48px] px-4 rounded-full bg-surfaceContainerHigh text-onSurface text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer m3-state">
              <Upload className="w-4 h-4 text-primary" /> 兼容合并导入 JSON
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportFile(f, 'merge');
                  e.target.value = '';
                }}
              />
            </label>

            <RippleButton
              disabled={demoBusy}
              onClick={async () => {
                setDemoBusy(true);
                try {
                  await onLoadDemoPhrases();
                  setSyncMsg('已兼容导入 15 条精选体验词组');
                } finally {
                  setDemoBusy(false);
                }
              }}
              className="w-full min-h-[48px] px-4 rounded-full bg-primaryContainer text-onPrimaryContainer text-[13px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <span className="relative z-10 inline-flex items-center gap-2">
                {demoBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                加载 15 条精选体验词组
              </span>
            </RippleButton>
          </div>

          {syncMsg && (
            <div className="rounded-[16px] bg-secondaryContainer text-onSecondaryContainer px-4 py-3 text-[12px]">
              {syncMsg}
            </div>
          )}
        </div>
      </M3ModalBottomSheet>

      {/* ==================== 抽屉 7：关于应用 ==================== */}
      <M3ModalBottomSheet
        open={activeSheet === 'about'}
        onClose={() => setActiveSheet(null)}
        title="关于应用"
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-col items-center text-center space-y-2.5 py-2">
            <img
              src={appIconUrl}
              alt="沪英研习"
              className="w-16 h-16 rounded-[20px] object-cover"
            />
            <div>
              <div className="text-[18px] font-bold text-onSurface">沪英研习</div>
              <div className="text-[12px] text-onSurfaceVariant mt-0.5">
                v1.0.4 · Android Material 3 Expressive
              </div>
            </div>
            <ExpressiveScallopBadge
              variant="clover4"
              size={40}
              fillClassName="text-primaryContainer"
              iconClassName="text-onPrimaryContainer"
            >
              <GraduationCap className="w-5 h-5" />
            </ExpressiveScallopBadge>
          </div>

          <div className="bg-surfaceContainer rounded-[20px] p-4 space-y-1.5 leading-relaxed">
            <div className="text-[13px] font-semibold text-onSurface">FSRS-4.5 科学抗遗忘调度</div>
            <p className="text-[12px] text-onSurfaceVariant">
              基于自由间隔重复调度算法（FSRS 幂律遗忘模型），依据每条词组的稳定度 S 与记忆难度 D 实时计算保持率 R，结合目标留存率动态规划最佳复现间隔与错词回炉强化。
            </p>
          </div>

          <div className="bg-surfaceContainer rounded-[20px] p-4 space-y-1.5 leading-relaxed">
            <div className="text-[13px] font-semibold text-onSurface">开源与技术致谢</div>
            <p className="text-[12px] text-onSurfaceVariant">
              感谢 Tauri 2、React、Tailwind CSS、Lucide Icons、Material Color Utilities 以及 Free Dictionary API 开源社区。
            </p>
          </div>
        </div>
      </M3ModalBottomSheet>
    </div>
  );
};

export const SettingsPage = React.memo(SettingsPageInner);

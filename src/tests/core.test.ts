// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import {
  buildBackupFilename,
  exportBackupJsonFile,
  formatSavedLocationLabel,
  serializeRawBackupJson,
} from '../components/BackupExportHelper';
import { buildPhraseSheetHtml } from '../components/PrintExportHelper';
import { searchOfflineDictExact, suggestOfflineDict } from '../data/coreOfflineDict';
import { buildEnglishDemoPhrasesSeed } from '../data/demoData';
import {
  AppSnapshot,
  createDefaultReviewStats,
  DEFAULT_APP_SETTINGS,
  mergePhrasesIntoBook,
  mergeSnapshots,
  normalizePhraseKey,
  normalizePhraseRecord,
  parseZhDefinitionsToMeanings,
  PhraseRecord,
  repository,
} from '../db/repository';
import {
  initFsrsCard,
  previewNextIntervalLabel,
  reviewFsrsCard,
} from '../engine/fsrs';
import {
  advanceReviewSession,
  buildPhraseSkeletonHint,
  buildReviewQueue,
  createReviewSession,
} from '../engine/reviewScheduler';
import {
  AiSettings,
  buildAgyModelId,
  DEFAULT_AGY_MODELS_FALLBACK,
  normalizeSelection,
  parseAgyModelsToCatalog,
  resolveAntigravitySelection,
} from '../services/llmService';
import {
  applyMaterialYouTheme,
  generateM3ColorTokens,
  normalizeThemePreference,
  ThemeStyleVariant,
} from '../theme/materialYou';

const DAY_MS = 24 * 60 * 60 * 1000;
const LOCAL_STORAGE_KEY = 'engstudy_snapshot_v1';

describe('沪英研习核心业务与手机端渲染测试套件', () => {
  const originalInnerWidth = window.innerWidth;
  const originalInnerHeight = window.innerHeight;
  const originalMatchMedia = window.matchMedia;
  const originalRaf = window.requestAnimationFrame;
  const originalCancelRaf = window.cancelAnimationFrame;

  let activeRoot: Root | null = null;
  let activeContainer: HTMLDivElement | null = null;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();

    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;

    if (typeof window.requestAnimationFrame !== 'function') {
      window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
        window.setTimeout(() => cb(Date.now()), 0)) as typeof window.requestAnimationFrame;
      window.cancelAnimationFrame = ((id: number) => {
        window.clearTimeout(id);
      }) as typeof window.cancelAnimationFrame;
    }
  });

  afterEach(async () => {
    if (activeRoot) {
      await act(async () => {
        activeRoot?.unmount();
      });
      activeRoot = null;
    }
    if (activeContainer) {
      activeContainer.remove();
      activeContainer = null;
    }
    localStorage.clear();

    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: originalInnerHeight,
    });
    window.matchMedia = originalMatchMedia;
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancelRaf;
  });

  it('1. 手机竖屏 DOM 渲染与视口防塌缩测试 (390x844)', async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 844,
    });

    const now = Date.now();
    const seedPhrases = buildEnglishDemoPhrasesSeed(now);
    const seedSnapshot: AppSnapshot = {
      settings: DEFAULT_APP_SETTINGS,
      phrases: seedPhrases,
      reviewRecords: [],
      dictCache: {},
      deletedTombstones: {},
    };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seedSnapshot));

    activeContainer = document.createElement('div');
    document.body.appendChild(activeContainer);
    activeRoot = createRoot(activeContainer);

    await act(async () => {
      activeRoot!.render(React.createElement(App));
    });

    // 等待异步 repository.loadAll() 与首帧布局同步完成
    for (let i = 0; i < 20; i += 1) {
      if (!activeContainer.textContent?.includes('正在加载「沪英研习」词组库')) break;
      await act(async () => {
        await new Promise((r) => setTimeout(r, 15));
      });
    }

    expect(activeContainer.textContent).not.toContain('正在加载「沪英研习」词组库');

    // 1) 手机竖屏应仅渲染底部导航 dock，不渲染桌面侧边栏，且包含 4 个核心导航项
    expect(activeContainer.querySelector('aside')).toBeNull();
    const navEl = activeContainer.querySelector('nav[aria-label="主导航"]');
    expect(navEl).not.toBeNull();

    const navButtons = Array.from(navEl!.querySelectorAll('button'));
    expect(navButtons.length).toBe(5);
    const navLabels = navButtons.map((btn) => {
      const spans = btn.querySelectorAll(':scope > span');
      return spans[spans.length - 1]?.textContent?.trim() ?? '';
    });
    expect(navLabels).toEqual(['复习', '收藏', '词组', '词典', '设置']);

    // 校验 64x32 (w-16 h-8) 激活指示胶囊
    const activeCapsuleContainer = navButtons[0].querySelector('span.w-16.h-8');
    expect(activeCapsuleContainer).not.toBeNull();
    const activeCapsule = activeCapsuleContainer!.querySelector('span.bg-secondaryContainer');
    expect(activeCapsule).not.toBeNull();
    expect(activeCapsule!.classList.contains('scale-x-100')).toBe(true);
    expect(activeCapsule!.classList.contains('opacity-100')).toBe(true);

    for (const removedLabel of ['概览', '错题', '刷题', '对话']) {
      expect(navEl!.textContent).not.toContain(removedLabel);
      expect(activeContainer.textContent).not.toContain(removedLabel);
    }

    // 2) 断言 PrismTabViewport 容器具备 w-full h-full flex-1 且非隐藏，且父元素具备 flex flex-col
    const headerEl = activeContainer.querySelector('header');
    expect(headerEl).not.toBeNull();
    const viewportEl = headerEl!.nextElementSibling as HTMLElement | null;
    expect(viewportEl).not.toBeNull();

    expect(viewportEl!.classList.contains('w-full')).toBe(true);
    expect(viewportEl!.classList.contains('h-full')).toBe(true);
    expect(viewportEl!.classList.contains('flex-1')).toBe(true);
    expect(viewportEl!.classList.contains('hidden')).toBe(false);
    expect(viewportEl!.getAttribute('aria-hidden')).not.toBe('true');
    expect(viewportEl!.style.display).not.toBe('none');
    expect(viewportEl!.style.visibility).not.toBe('hidden');

    const parentEl = viewportEl!.parentElement;
    expect(parentEl).not.toBeNull();
    expect(parentEl!.classList.contains('flex')).toBe(true);
    expect(parentEl!.classList.contains('flex-col')).toBe(true);

    // 3) 断言当前活跃面板 (review) visibility === 'visible' 且展示真实复习内容而非空白
    expect(DEFAULT_APP_SETTINGS.review.defaultDirection).toBe('mixed');
    const panels = Array.from(viewportEl!.children) as HTMLDivElement[];
    expect(panels.length).toBe(5);
    const reviewPanel = panels[0];
    expect(reviewPanel.getAttribute('aria-hidden')).toBe('false');
    expect(reviewPanel.style.visibility).toBe('visible');

    const reviewButtons = Array.from(reviewPanel.querySelectorAll('button'));
    for (const scopeLabel of ['还未复习', '今日到期', '易错强化', '全部巩固']) {
      expect(reviewButtons.some((b) => b.textContent?.trim() === scopeLabel)).toBe(true);
    }
    const unreviewedScopeBtn = reviewButtons.find((b) => b.textContent?.trim() === '还未复习');
    expect(unreviewedScopeBtn?.getAttribute('aria-pressed')).toBe('true');
    const mixedDirBtn = reviewButtons.find((b) => b.textContent?.trim() === '双向混合');
    expect(mixedDirBtn?.getAttribute('aria-pressed')).toBe('true');

    expect(reviewPanel.textContent).toContain('遮中文');
    expect(reviewPanel.textContent).toContain('没记住');
    expect(reviewPanel.textContent).toContain('记住了');

    for (const hiddenPanel of panels.slice(1)) {
      expect(hiddenPanel.getAttribute('aria-hidden')).toBe('true');
      expect(hiddenPanel.style.visibility).toBe('hidden');
    }

    // 4) 验证点击底部导航切换到「收藏」「词组」「词典」「设置」后对应面板均可正常显隐且内容非空
    await act(async () => {
      navButtons[1].click();
    });
    expect(panels[1].getAttribute('aria-hidden')).toBe('false');
    expect(panels[1].style.visibility).toBe('visible');
    expect(panels[0].style.visibility).toBe('hidden');
    expect(panels[1].textContent?.trim().length).toBeGreaterThan(0);
    expect(panels[1].textContent).toContain('还没有收藏的词组');

    await act(async () => {
      navButtons[2].click();
    });
    expect(panels[2].getAttribute('aria-hidden')).toBe('false');
    expect(panels[2].style.visibility).toBe('visible');
    expect(panels[1].style.visibility).toBe('hidden');
    expect(panels[2].textContent?.trim().length).toBeGreaterThan(0);

    // 切到「词组」页时应渲染「添加词组」M3ExtendedFab
    const addPhraseFab = activeContainer.querySelector<HTMLButtonElement>(
      'button[aria-label="添加词组"]',
    );
    expect(addPhraseFab).not.toBeNull();
    expect(addPhraseFab!.textContent).toContain('添加词组');

    await act(async () => {
      navButtons[3].click();
    });
    expect(panels[3].getAttribute('aria-hidden')).toBe('false');
    expect(panels[3].style.visibility).toBe('visible');
    expect(panels[3].textContent?.trim().length).toBeGreaterThan(0);

    await act(async () => {
      navButtons[4].click();
    });
    expect(panels[4].getAttribute('aria-hidden')).toBe('false');
    expect(panels[4].style.visibility).toBe('visible');
    expect(panels[4].textContent?.trim().length).toBeGreaterThan(0);

    expect(panels[4].querySelectorAll('.m3-seg-list').length).toBeGreaterThanOrEqual(5);
    expect(panels[4].querySelectorAll('.m3-seg-item').length).toBeGreaterThan(0);

    const settingsText = panels[4].textContent ?? '';
    for (const sectionTitle of [
      '科学复习',
      '外观与主题',
      'AI 与共享桥接',
      '数据与同步',
      '其他',
    ]) {
      expect(settingsText).toContain(sectionTitle);
    }
    for (const legacyText of ['本机共享桥接服务', 'systemctl', '停止服务', 'divide-outlineVariant']) {
      expect(settingsText).not.toContain(legacyText);
      expect(activeContainer.textContent).not.toContain(legacyText);
    }
    expect(activeContainer.innerHTML).not.toContain('divide-outlineVariant');
  });

  it('2. parseZhDefinitionsToMeanings 多词性拆分与旧数据无损兼容迁移', () => {
    expect(
      parseZhDefinitionsToMeanings(['v.phr. 解释……的原因；占比例'], 'account for'),
    ).toEqual([{ pos: 'phr.', meaningZh: '解释……的原因；占比例' }]);

    expect(
      parseZhDefinitionsToMeanings(
        ['n. 账户；描述', 'vt. 解决', '[adj.] 有韧性的'],
        'account',
      ),
    ).toEqual([
      { pos: 'n.', meaningZh: '账户；描述' },
      { pos: 'v.', meaningZh: '解决' },
      { pos: 'adj.', meaningZh: '有韧性的' },
    ]);

    // 测试并列词性标记、单行分号分割以及重复义项去重合并
    expect(
      parseZhDefinitionsToMeanings(
        ['v./n. 妥协；让步', 'vt. 妥协；危及'],
        'compromise',
      ),
    ).toEqual([
      { pos: 'v.', meaningZh: '妥协；让步；危及' },
      { pos: 'n.', meaningZh: '妥协；让步' },
    ]);

    // 测试旧版缺 meanings、带 source: 'mistake_analysis' 及遗留字段的无损规范化
    const legacyFsrs = {
      difficulty: 6.4,
      stability: 3.75,
      reps: 4,
      lapses: 1,
      lastReviewAt: 1_700_000_000_000,
      nextReviewAt: 1_700_300_000_000,
    };
    const migrated = normalizePhraseRecord({
      id: 'legacy_ph_1',
      expression: '  Account   For ',
      meaningZh: 'v.phr. 占比例；解释……的原因',
      source: 'mistake_analysis' as unknown as PhraseRecord['source'],
      category: 'phrase',
      mistakeHitCount: 3,
      sourceMistakeIds: ['m1', 'm2'],
      fsrs: legacyFsrs,
      createdAt: 1_699_000_000_000,
      updatedAt: 1_700_000_000_000,
    });

    expect(migrated.id).toBe('legacy_ph_1');
    expect(migrated.expression).toBe('Account   For');
    expect(migrated.normalizedKey).toBe('account for');
    expect(migrated.meanings).toEqual([
      { pos: 'phr.', meaningZh: '占比例；解释……的原因' },
    ]);
    expect(migrated.meaningZh).toBe('phr. 占比例；解释……的原因');
    expect(migrated.source).toBe('manual');
    expect(migrated.fsrs).toEqual(legacyFsrs);

    // 兼容无词性前缀的多词短语回退为 phr.，以及单词带 category: 'pattern' 迁移为 idiom
    const phraseFallbackMigrated = normalizePhraseRecord({
      id: 'legacy_phrase_2',
      expression: 'It occurs to sb. that',
      meaningZh: '某人突然想到……',
      source: 'mistake_analysis' as unknown as PhraseRecord['source'],
      fsrs: legacyFsrs,
    });
    expect(phraseFallbackMigrated.meanings).toEqual([
      { pos: 'phr.', meaningZh: '某人突然想到……' },
    ]);
    expect(phraseFallbackMigrated.source).toBe('manual');
    expect(phraseFallbackMigrated.fsrs).toEqual(legacyFsrs);

    const patternMigrated = normalizePhraseRecord({
      id: 'legacy_pattern_1',
      expression: 'albeit',
      meaningZh: '尽管，虽然（固定书面让步用法）',
      category: 'pattern',
      fsrs: legacyFsrs,
    });
    expect(patternMigrated.meanings).toEqual([
      { pos: 'idiom', meaningZh: '尽管，虽然（固定书面让步用法）' },
    ]);
    expect(patternMigrated.fsrs).toEqual(legacyFsrs);
  });

  it('3. FSRS 目标留存率间隔、reviewScheduler 调度队列与回炉机制', async () => {
    const now = 1_750_000_000_000;
    const baseCard = {
      difficulty: 5,
      stability: 5,
      reps: 3,
      lapses: 0,
      lastReviewAt: now - 4 * DAY_MS,
      nextReviewAt: now - 1000,
    };

    // (a) 验证 targetRetention (0.85 / 0.88 / 0.90) 对复习间隔的影响与预览文案
    const next085 = reviewFsrsCard(baseCard, 3, now, 0.85);
    const next088 = reviewFsrsCard(baseCard, 3, now, 0.88);
    const next090 = reviewFsrsCard(baseCard, 3, now, 0.9);
    expect(next085.stability).toBeGreaterThan(baseCard.stability);
    expect(next085.nextReviewAt).toBeGreaterThan(next088.nextReviewAt);
    expect(next088.nextReviewAt).toBeGreaterThan(next090.nextReviewAt);

    expect(previewNextIntervalLabel(baseCard, 1, 0.88, now)).toBe('稍后回炉');
    const label085 = previewNextIntervalLabel(baseCard, 3, 0.85, now);
    const label088 = previewNextIntervalLabel(baseCard, 3, 0.88, now);
    const label090 = previewNextIntervalLabel(baseCard, 3, 0.9, now);
    expect(label085).toMatch(/\d+\s*(天后|个月后)/);
    expect(label088).toMatch(/\d+\s*天后/);
    expect(label090).toMatch(/\d+\s*天后/);
    expect(label088).not.toBe(label090);

    // (b) 验证 buildPhraseSkeletonHint
    expect(buildPhraseSkeletonHint('account for')).toBe('a______ f__');
    expect(buildPhraseSkeletonHint('be committed to')).toBe('b_ c_______ t_');
    expect(buildPhraseSkeletonHint('a')).toBe('a');

    // (c) 验证 buildReviewQueue 优先调度到期与临界遗忘卡、mixed 方向交替
    const dueCard: PhraseRecord = normalizePhraseRecord({
      id: 'q_due',
      expression: 'account for',
      meanings: [{ pos: 'phr.', meaningZh: '占比例；解释' }],
      fsrs: {
        difficulty: 6,
        stability: 2,
        reps: 2,
        lapses: 1,
        lastReviewAt: now - 3 * DAY_MS,
        nextReviewAt: now - 6 * 3600 * 1000,
      },
      reviewStats: {
        ...createDefaultReviewStats(),
        totalReviews: 2,
        correctCount: 1,
        wrongCount: 2,
        lastDirection: 'en_to_zh',
      },
    });

    // R = (1 + 8 / (9 * 4))^-1 = 36 / 44 ≈ 0.818，处于临界遗忘窗 [0.68, 0.88]
    const criticalCard: PhraseRecord = normalizePhraseRecord({
      id: 'q_critical',
      expression: 'attribute to',
      meanings: [{ pos: 'phr.', meaningZh: '把……归因于' }],
      fsrs: {
        difficulty: 5.5,
        stability: 4,
        reps: 2,
        lapses: 0,
        lastReviewAt: now - 8 * DAY_MS,
        nextReviewAt: now + 2 * DAY_MS,
      },
      reviewStats: {
        ...createDefaultReviewStats(),
        totalReviews: 2,
        correctCount: 2,
        wrongCount: 0,
        lastDirection: 'zh_to_en',
      },
    });

    // 刚复习完、R > 0.99 的非到期非临界卡
    const safeCard: PhraseRecord = normalizePhraseRecord({
      id: 'q_safe',
      expression: 'in terms of',
      meanings: [{ pos: 'phr.', meaningZh: '就……而言' }],
      fsrs: {
        difficulty: 4,
        stability: 20,
        reps: 4,
        lapses: 0,
        lastReviewAt: now - 3600 * 1000,
        nextReviewAt: now + 15 * DAY_MS,
      },
      reviewStats: {
        ...createDefaultReviewStats(),
        totalReviews: 4,
        correctCount: 4,
      },
    });

    const masteredCard: PhraseRecord = normalizePhraseRecord({
      id: 'q_mastered',
      expression: 'turn out',
      meanings: [{ pos: 'phr.', meaningZh: '结果是' }],
      mastered: true,
      fsrs: {
        difficulty: 3,
        stability: 25,
        reps: 5,
        lapses: 0,
        lastReviewAt: now - 10 * DAY_MS,
        nextReviewAt: now - 1000,
      },
      reviewStats: {
        ...createDefaultReviewStats(),
        totalReviews: 5,
        correctCount: 5,
      },
    });

    const newCard1: PhraseRecord = normalizePhraseRecord({
      id: 'q_new1',
      expression: 'stand out',
      meanings: [{ pos: 'phr.', meaningZh: '脱颖而出' }],
      createdAt: now - 2000,
      fsrs: initFsrsCard(5, now),
    });

    const newCard2: PhraseRecord = normalizePhraseRecord({
      id: 'q_new2',
      expression: 'pay off',
      meanings: [{ pos: 'phr.', meaningZh: '取得成功' }],
      createdAt: now - 1000,
      fsrs: initFsrsCard(5, now),
    });

    // (c) 验证 buildReviewQueue：due 仅返回已学过的到期/临界卡，unreviewed 仅返回未学过的新卡
    const allSixCards = [safeCard, masteredCard, criticalCard, dueCard, newCard1, newCard2];
    const dueQueue = buildReviewQueue(allSixCards, {
      scope: 'due',
      direction: 'mixed',
      limit: 10,
      now,
    });
    expect(dueQueue.map((q) => q.phraseId)).toEqual(['q_due', 'q_critical']);
    // mixed 方向：与上次复习方向交替
    expect(dueQueue[0].direction).toBe('zh_to_en');
    expect(dueQueue[1].direction).toBe('en_to_zh');

    const unreviewedQueue = buildReviewQueue(allSixCards, {
      scope: 'unreviewed',
      direction: 'mixed',
      limit: 10,
      now,
    });
    expect(unreviewedQueue.map((q) => q.phraseId)).toEqual(['q_new1', 'q_new2']);
    // 新卡按 createdAt 升序，mixed 方向按奇偶索引交替
    expect(unreviewedQueue[0].direction).toBe('en_to_zh');
    expect(unreviewedQueue[1].direction).toBe('zh_to_en');

    // 验证新词回答一次（know / forget）后 totalReviews >= 1，再次构建 unreviewed 队列时自动移出
    const unreviewedSessionKnow = createReviewSession(allSixCards, {
      scope: 'unreviewed',
      direction: 'mixed',
      limit: 10,
      now,
    });
    const afterKnowNew1 = advanceReviewSession(unreviewedSessionKnow, newCard1, 'know', {
      targetRetention: 0.88,
      now: now + 500,
    });
    expect(afterKnowNew1.updatedPhrase.reviewStats.totalReviews).toBe(1);
    const afterKnowCards = allSixCards.map((c) =>
      c.id === newCard1.id ? afterKnowNew1.updatedPhrase : c,
    );
    expect(
      buildReviewQueue(afterKnowCards, { scope: 'unreviewed', direction: 'mixed', limit: 10, now })
        .map((q) => q.phraseId),
    ).toEqual(['q_new2']);

    const unreviewedSessionForget = createReviewSession(afterKnowCards, {
      scope: 'unreviewed',
      direction: 'mixed',
      limit: 10,
      now,
    });
    const afterForgetNew2 = advanceReviewSession(unreviewedSessionForget, newCard2, 'forget', {
      targetRetention: 0.88,
      now: now + 1000,
    });
    expect(afterForgetNew2.updatedPhrase.reviewStats.totalReviews).toBe(1);
    const afterBothCards = afterKnowCards.map((c) =>
      c.id === newCard2.id ? afterForgetNew2.updatedPhrase : c,
    );
    expect(
      buildReviewQueue(afterBothCards, { scope: 'unreviewed', direction: 'mixed', limit: 10, now }),
    ).toEqual([]);

    // (c2) 验证旧版设置平滑迁移至 mixed + defaultsMigratedV2，且保留已迁移用户的自定义方向
    const legacySnapshotRaw = {
      settings: {
        ...DEFAULT_APP_SETTINGS,
        review: {
          defaultDirection: 'en_to_zh',
          sessionLimit: 20,
          targetRetention: 0.88,
        },
      },
      phrases: [],
      reviewRecords: [],
      dictCache: {},
      deletedTombstones: {},
    };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(legacySnapshotRaw));
    const migratedLoaded = await repository.loadAll();
    expect(migratedLoaded.settings.review.defaultDirection).toBe('mixed');
    expect(migratedLoaded.settings.review.defaultsMigratedV2).toBe(true);

    const migratedViaMerge = mergeSnapshots(
      {
        settings: DEFAULT_APP_SETTINGS,
        phrases: [],
        reviewRecords: [],
        dictCache: {},
        deletedTombstones: {},
      },
      {
        settings: {
          ...DEFAULT_APP_SETTINGS,
          review: {
            defaultDirection: 'en_to_zh',
            sessionLimit: 15,
            targetRetention: 0.9,
          },
        },
      },
      { importSettings: true },
    );
    expect(migratedViaMerge.merged.settings.review.defaultDirection).toBe('mixed');
    expect(migratedViaMerge.merged.settings.review.defaultsMigratedV2).toBe(true);
    expect(migratedViaMerge.merged.settings.review.sessionLimit).toBe(15);

    const userCustomSnapshotRaw = {
      settings: {
        ...DEFAULT_APP_SETTINGS,
        review: {
          defaultDirection: 'zh_to_en',
          sessionLimit: 20,
          targetRetention: 0.88,
          defaultsMigratedV2: true,
        },
      },
      phrases: [],
      reviewRecords: [],
      dictCache: {},
      deletedTombstones: {},
    };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(userCustomSnapshotRaw));
    const preservedLoaded = await repository.loadAll();
    expect(preservedLoaded.settings.review.defaultDirection).toBe('zh_to_en');
    expect(preservedLoaded.settings.review.defaultsMigratedV2).toBe(true);

    // (d) 验证 advanceReviewSession：点 ✕ (forget) 回炉间隔插入与最多 3 次回炉上限，以及点 ✓ (know)
    const cards4 = [dueCard, criticalCard, safeCard, newCard1];
    const cardById = new Map(cards4.map((c) => [c.id, c]));
    let session = createReviewSession(cards4, {
      scope: 'all',
      direction: 'en_to_zh',
      limit: 4,
      now,
    });
    expect(session.queue.length).toBe(4);
    const firstId = session.queue[0].phraseId;
    const secondId = session.queue[1].phraseId;
    const thirdId = session.queue[2].phraseId;
    const fourthId = session.queue[3].phraseId;

    // 首次点 forget：relearnCount=0 -> 1，按 Math.min(rest.length, 2 + 0) = 2 插在 [secondId, thirdId] 之后
    const forgetStep1 = advanceReviewSession(
      session,
      cardById.get(firstId)!,
      'forget',
      { targetRetention: 0.88, now: now + 1000 },
    );
    expect(forgetStep1.finished).toBe(false);
    expect(forgetStep1.updatedPhrase.fsrs.lapses).toBe(
      cardById.get(firstId)!.fsrs.lapses + 1,
    );
    expect(forgetStep1.updatedPhrase.fsrs.stability).toBeLessThan(
      cardById.get(firstId)!.fsrs.stability,
    );
    expect(forgetStep1.updatedPhrase.reviewStats.wrongCount).toBe(
      cardById.get(firstId)!.reviewStats.wrongCount + 1,
    );
    expect(forgetStep1.updatedPhrase.reviewStats.consecutiveCorrect).toBe(0);
    expect(forgetStep1.updatedPhrase.mastered).toBe(false);
    expect(forgetStep1.nextState.queue.map((q) => q.phraseId)).toEqual([
      secondId,
      thirdId,
      firstId,
      fourthId,
    ]);
    expect(forgetStep1.nextState.queue[2].relearnCount).toBe(1);
    expect(forgetStep1.nextState.queue[2].missedInSession).toBe(true);

    cardById.set(firstId, forgetStep1.updatedPhrase);
    session = forgetStep1.nextState;

    // 正常记住 secondId 与 thirdId
    for (const kid of [secondId, thirdId]) {
      const kRes = advanceReviewSession(session, cardById.get(kid)!, 'know', {
        targetRetention: 0.88,
        now: now + 2000,
      });
      expect(kRes.finished).toBe(false);
      expect(kRes.nextState.completed[kRes.nextState.completed.length - 1].finalRating).toBe(3);
      expect(kRes.nextState.completed[kRes.nextState.completed.length - 1].firstTryCorrect).toBe(true);
      cardById.set(kid, kRes.updatedPhrase);
      session = kRes.nextState;
    }

    // 现在轮到回炉第 1 次的 firstId：点 know 应给予保守评分 rating=2 且完成时 firstTryCorrect=false
    const relearnKnow = advanceReviewSession(
      session,
      cardById.get(firstId)!,
      'know',
      { targetRetention: 0.88, now: now + 3000 },
    );
    expect(relearnKnow.finished).toBe(false);
    expect(relearnKnow.updatedPhrase.reviewStats.correctCount).toBe(
      cardById.get(firstId)!.reviewStats.correctCount + 1,
    );
    expect(relearnKnow.updatedPhrase.reviewStats.enToZhCorrect).toBe(
      cardById.get(firstId)!.reviewStats.enToZhCorrect + 1,
    );
    const relearnEntry = relearnKnow.nextState.completed.find((c) => c.phraseId === firstId)!;
    expect(relearnEntry.firstTryCorrect).toBe(false);
    expect(relearnEntry.relearnCount).toBe(1);
    expect(relearnEntry.finalRating).toBe(2);
    session = relearnKnow.nextState;

    // 最后一张 fourthId 点 know，全部通过 finished === true
    const finalKnow = advanceReviewSession(session, cardById.get(fourthId)!, 'know', {
      targetRetention: 0.88,
      now: now + 4000,
    });
    expect(finalKnow.finished).toBe(true);
    expect(finalKnow.nextState.queue.length).toBe(0);
    expect(finalKnow.nextState.completed.length).toBe(4);

    // 验证单卡连续点 forget 最多 3 次回炉上限（第 4 次忘后不再插回，直接结算 finalRating = 1）
    let singleSession = createReviewSession([newCard2], {
      scope: 'custom',
      customIds: [newCard2.id],
      direction: 'zh_to_en',
      limit: 1,
      now,
    });
    let singlePhrase = newCard2;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const r = advanceReviewSession(singleSession, singlePhrase, 'forget', {
        now: now + attempt * 1000,
      });
      expect(r.finished).toBe(false);
      expect(r.nextState.queue.length).toBe(1);
      expect(r.nextState.queue[0].relearnCount).toBe(attempt);
      singlePhrase = r.updatedPhrase;
      singleSession = r.nextState;
    }
    const fourthForget = advanceReviewSession(singleSession, singlePhrase, 'forget', {
      now: now + 4000,
    });
    expect(fourthForget.finished).toBe(true);
    expect(fourthForget.nextState.queue.length).toBe(0);
    expect(fourthForget.nextState.completed[0].finalRating).toBe(1);
    expect(fourthForget.nextState.completed[0].relearnCount).toBe(4);
  });

  it('4. 词典收藏去重合并 (mergePhrasesIntoBook) 与离线词库检索', () => {
    const existingFsrs = {
      difficulty: 4.5,
      stability: 12.4,
      reps: 5,
      lapses: 0,
      lastReviewAt: 1_700_000_000_000,
      nextReviewAt: 1_701_000_000_000,
    };
    const existingStats = {
      totalReviews: 5,
      correctCount: 4,
      wrongCount: 1,
      consecutiveCorrect: 3,
      lastDirection: 'en_to_zh' as const,
      enToZhCorrect: 3,
      zhToEnCorrect: 1,
    };
    const existing = normalizePhraseRecord({
      id: 'ph_account',
      expression: 'account',
      meanings: [{ pos: 'n.', meaningZh: '账户；描述' }],
      fsrs: existingFsrs,
      reviewStats: existingStats,
      createdAt: 1_690_000_000_000,
      updatedAt: 1_700_000_000_000,
    });

    const mergeRes = mergePhrasesIntoBook(
      [existing],
      [
        {
          expression: '  ACCOUNT  ',
          phonetic: '/əˈkaʊnt/',
          meanings: [
            { pos: 'n.', meaningZh: '描述；报道' },
            { pos: 'v.', meaningZh: '认为是；说明（常与 for 连用）' },
          ],
          usagePattern: 'take...into account',
        },
        {
          expression: 'resilient',
          meanings: [{ pos: 'adj.', meaningZh: '有韧性的' }],
          topicTag: '高频词汇',
        },
      ],
      1_750_000_000_000,
    );

    expect(mergeRes.addedCount).toBe(1);
    expect(mergeRes.mergedCount).toBe(1);
    expect(mergeRes.nextPhrases.length).toBe(2);

    const mergedAccount = mergeRes.nextPhrases.find(
      (p) => p.normalizedKey === normalizePhraseKey('account'),
    )!;
    expect(mergedAccount.id).toBe('ph_account');
    expect(mergedAccount.meanings).toEqual([
      { pos: 'n.', meaningZh: '账户；描述；报道' },
      { pos: 'v.', meaningZh: '认为是；说明（常与 for 连用）' },
    ]);
    expect(mergedAccount.fsrs).toEqual(existingFsrs);
    expect(mergedAccount.reviewStats).toEqual(existingStats);
    expect(mergedAccount.phonetic).toBe('/əˈkaʊnt/');

    // 离线词库检索验证
    const hit = searchOfflineDictExact('  Account   For ');
    expect(hit).not.toBeNull();
    expect(hit!.word).toBe('account for');
    expect(hit!.examTags).toContain('上海高考高频');
    expect(searchOfflineDictExact('non_existent_entry_xyz')).toBeNull();

    const enSuggest = suggestOfflineDict('acc');
    expect(enSuggest.some((s) => s.entry === 'account for')).toBe(true);

    const zhSuggest = suggestOfflineDict('归因');
    expect(zhSuggest.some((s) => s.entry === 'attribute to')).toBe(true);
    expect(suggestOfflineDict('   ')).toEqual([]);
  });

  it('5. 跨端快照 LWW 合并、墓碑删除与 A4 导出多词性渲染', () => {
    const p1Old = normalizePhraseRecord({
      id: 'ph_1',
      expression: 'address',
      meanings: [{ pos: 'n.', meaningZh: '地址' }],
      updatedAt: 1000,
      reviewStats: { ...createDefaultReviewStats(), totalReviews: 1 },
    });
    const p1New = normalizePhraseRecord({
      id: 'ph_1',
      expression: 'address',
      meanings: [{ pos: 'v.', meaningZh: '设法解决，处理' }],
      phonetic: '/əˈdres/',
      updatedAt: 3000,
      reviewStats: { ...createDefaultReviewStats(), totalReviews: 4, correctCount: 4 },
    });

    const p2ToDelete = normalizePhraseRecord({
      id: 'ph_2',
      expression: 'on account of',
      meanings: [{ pos: 'phr.', meaningZh: '因为，由于' }],
      updatedAt: 1500,
    });

    const p3Resurrected = normalizePhraseRecord({
      id: 'ph_3',
      expression: 'credit',
      meanings: [
        { pos: 'n.', meaningZh: '赞扬，功劳' },
        { pos: 'v.', meaningZh: '把……归功于' },
      ],
      usagePattern: 'credit A with B',
      examTrap: '熟词僻义常考“功劳、赞誉”',
      exampleEn: 'To his credit, he fixed the bug in no time.',
      exampleZh: '值得赞扬的是，他很快修复了缺陷。',
      updatedAt: 5000,
    });

    const localSnap: AppSnapshot = {
      settings: DEFAULT_APP_SETTINGS,
      phrases: [p1Old, p2ToDelete],
      reviewRecords: [],
      dictCache: {},
      deletedTombstones: {
        'phrase:ph_3': 2000, // 旧墓碑，将被 updatedAt=5000 的 p3 覆盖复活
        'phrase:ph_4': 4000,
      },
    };

    const incomingSnap: Partial<AppSnapshot> = {
      phrases: [p1New, p3Resurrected],
      deletedTombstones: {
        'phrase:ph_2': 2500, // 新于 p2ToDelete.updatedAt(1500)，应删除 ph_2
        'phrase:ph_4': 1000, // 较旧墓碑，保留 local 的 4000
      },
    };

    const { merged, summary } = mergeSnapshots(localSnap, incomingSnap);
    expect(summary.addedPhrases).toBe(1);
    expect(summary.updatedPhrases).toBe(1);
    expect(merged.phrases.some((p) => p.id === 'ph_2')).toBe(false);
    expect(merged.phrases.some((p) => p.id === 'ph_3')).toBe(true);

    const mergedP1 = merged.phrases.find((p) => p.id === 'ph_1')!;
    expect(mergedP1.updatedAt).toBe(3000);
    expect(mergedP1.meanings).toEqual([
      { pos: 'v.', meaningZh: '设法解决，处理' },
      { pos: 'n.', meaningZh: '地址' },
    ]);
    expect(mergedP1.reviewStats.totalReviews).toBe(4);
    expect(merged.deletedTombstones['phrase:ph_2']).toBe(2500);
    expect(merged.deletedTombstones['phrase:ph_4']).toBe(4000);

    // 验证 A4 导出在 study_full 与 dictation_en 模式下多词性标签渲染
    const studyHtml = buildPhraseSheetHtml([p3Resurrected], 'study_full');
    expect(studyHtml).toContain('完整英汉背诵与排雷清单');
    expect(studyHtml).toContain('<span class="pos-badge">n.</span>');
    expect(studyHtml).toContain('<span class="pos-badge">v.</span>');
    expect(studyHtml).toContain('credit');
    expect(studyHtml).toContain('赞扬，功劳');
    expect(studyHtml).toContain('把……归功于');
    expect(studyHtml).toContain('To his credit, he fixed the bug in no time.');

    const dictationHtml = buildPhraseSheetHtml([p3Resurrected], 'dictation_en');
    expect(dictationHtml).toContain('中译英默写检测卷');
    expect(dictationHtml).toContain('<span class="pos-badge">n.</span>');
    expect(dictationHtml).toContain('<span class="pos-badge">v.</span>');
    expect(dictationHtml).toContain('____ A with B');
    expect(dictationHtml).toContain('<span class="blank-line">&nbsp;</span>');
  });

  it('6. 共享桥接模型与思考强度选择、解析与持久化', async () => {
    // 1) 验证 parseAgyModelsToCatalog 正确合并有后缀模型与无后缀模型
    const catalog = parseAgyModelsToCatalog(DEFAULT_AGY_MODELS_FALLBACK);
    expect(catalog.map((m) => m.id)).toEqual([
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-pro-orchestrator-neon',
      'gemini-pro-orchestrator',
      'claude-sonnet-5-5',
      'claude-opus-5-5',
    ]);

    const hydrogenItem = catalog.find((m) => m.id === 'gemini-4-hydrogen')!;
    expect(hydrogenItem.label).toBe('Gemini 4 Hydrogen');
    expect(hydrogenItem.efforts.map((e) => e.id)).toEqual(['low', 'medium', 'high', 'xhigh']);

    const orchestratorNeon = catalog.find((m) => m.id === 'gemini-pro-orchestrator-neon')!;
    expect(orchestratorNeon.label).toBe('Orchestrator (Neon)');
    expect(orchestratorNeon.efforts.map((e) => e.id)).toEqual(['default']);

    const orchestratorCarbon = catalog.find((m) => m.id === 'gemini-pro-orchestrator')!;
    expect(orchestratorCarbon.label).toBe('Orchestrator (Carbon)');
    expect(orchestratorCarbon.efforts.map((e) => e.id)).toEqual(['default']);

    const sonnetItem = catalog.find((m) => m.id === 'claude-sonnet-5-5')!;
    expect(sonnetItem.label).toBe('Claude Sonnet 5.5');
    expect(sonnetItem.efforts.map((e) => e.id)).toEqual(['low', 'medium', 'high']);

    // 2) 验证 buildAgyModelId 对有后缀模型与无后缀模型的精确组装
    expect(buildAgyModelId('gemini-4-neon', 'xhigh')).toBe('gemini-4-neon-xhigh');
    expect(buildAgyModelId('claude-sonnet-5-5', 'medium')).toBe('claude-sonnet-5-5-medium');
    expect(buildAgyModelId('gemini-pro-orchestrator-neon', 'default')).toBe(
      'gemini-pro-orchestrator-neon',
    );
    expect(buildAgyModelId('gemini-pro-orchestrator-neon', 'high')).toBe(
      'gemini-pro-orchestrator-neon',
    );
    expect(buildAgyModelId('gemini-pro-orchestrator', 'default')).toBe(
      'gemini-pro-orchestrator',
    );

    // 3) 验证 normalizeSelection 在 antigravity 模式下不被 Gemini 设置污染，且切模型时自动修正思考强度
    const agySettings: AiSettings = {
      ...DEFAULT_APP_SETTINGS.ai,
      mode: 'antigravity',
      model: 'gemini-3.8-flash',
      geminiThinkingLevel: 'high',
      antigravityHost: 'http://192.168.1.88:18765',
      antigravityToken: 'pair-token-demo',
      antigravityModel: 'gemini-4-neon',
      antigravityEffort: 'xhigh',
    };
    expect(normalizeSelection(undefined, agySettings, true)).toEqual({
      provider: 'antigravity',
      model: 'gemini-4-neon',
      effort: 'xhigh',
    });

    const beforeSwitch = resolveAntigravitySelection({
      ...agySettings,
      antigravityModel: 'gemini-4-hydrogen',
      antigravityEffort: 'xhigh',
    });
    expect(beforeSwitch.model).toBe('gemini-4-hydrogen');
    expect(beforeSwitch.effort).toBe('xhigh');

    const switchedToSonnet = resolveAntigravitySelection({
      ...agySettings,
      antigravityModel: 'claude-sonnet-5-5',
      antigravityEffort: 'xhigh',
    });
    expect(switchedToSonnet.model).toBe('claude-sonnet-5-5');
    expect(switchedToSonnet.effort).toBe('high');
    expect(switchedToSonnet.efforts.some((e) => e.id === switchedToSonnet.effort)).toBe(true);

    const switchedToOrchestrator = resolveAntigravitySelection({
      ...agySettings,
      antigravityModel: 'gemini-pro-orchestrator-neon',
      antigravityEffort: 'xhigh',
    });
    expect(switchedToOrchestrator.model).toBe('gemini-pro-orchestrator-neon');
    expect(switchedToOrchestrator.effort).toBe('default');

    // 4) jsdom 中挂载 <App /> 打开共享桥接配置抽屉，通过 FlSelect 与思考强度控件更改并验证持久化与摘要文案
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 844,
    });

    const seedSnapshot: AppSnapshot = {
      settings: {
        ...DEFAULT_APP_SETTINGS,
        ai: {
          ...DEFAULT_APP_SETTINGS.ai,
          mode: 'antigravity',
          antigravityHost: 'http://192.168.1.88:18765',
          antigravityToken: 'pair-token-demo',
          antigravityModel: 'gemini-4-hydrogen',
          antigravityEffort: 'high',
          antigravityModelsCache: [],
        },
      },
      phrases: buildEnglishDemoPhrasesSeed(Date.now()),
      reviewRecords: [],
      dictCache: {},
      deletedTombstones: {},
    };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seedSnapshot));

    activeContainer = document.createElement('div');
    document.body.appendChild(activeContainer);
    activeRoot = createRoot(activeContainer);

    await act(async () => {
      activeRoot!.render(React.createElement(App));
    });

    for (let i = 0; i < 20; i += 1) {
      if (!activeContainer.textContent?.includes('正在加载「沪英研习」词组库')) break;
      await act(async () => {
        await new Promise((r) => setTimeout(r, 15));
      });
    }

    const navEl = activeContainer.querySelector('nav[aria-label="主导航"]')!;
    const navButtons = Array.from(navEl.querySelectorAll('button'));
    await act(async () => {
      navButtons[4].click();
    });

    const settingsPanel = activeContainer.querySelectorAll<HTMLDivElement>(
      'header + div > div',
    )[4];
    expect(settingsPanel.textContent).toContain('Gemini 4 Hydrogen (High)');
    expect(settingsPanel.textContent).toContain('Gemini 4 Hydrogen · High');
    expect(settingsPanel.textContent).not.toContain('共享桥接 · Gemini 4 Hydrogen');

    const bridgeRowBtn = Array.from(settingsPanel.querySelectorAll('button')).find((b) =>
      b.textContent?.startsWith('共享桥接') && b.textContent?.includes('已配对'),
    );
    expect(bridgeRowBtn).toBeDefined();

    await act(async () => {
      bridgeRowBtn!.click();
    });

    const dialog = document.querySelector('[role="dialog"][aria-label="共享桥接"]');
    expect(dialog).not.toBeNull();

    // 通过 FlSelect 触发器打开第二个 M3ModalBottomSheet 选择 Gemini 4 Neon
    const modelTrigger = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Gemini 4 Hydrogen'),
    );
    expect(modelTrigger).toBeDefined();
    await act(async () => {
      modelTrigger!.click();
    });

    const modelPickerDialog = document.querySelector('[role="dialog"][aria-label="选择共享桥接模型"]');
    expect(modelPickerDialog).not.toBeNull();
    const neonOption = Array.from(modelPickerDialog!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Gemini 4 Neon',
    );
    expect(neonOption).toBeDefined();
    await act(async () => {
      neonOption!.click();
    });

    // 通过 M3ConnectedButtonGroup 选择思考强度 XHigh
    const xhighBtn = Array.from(dialog!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'XHigh',
    );
    expect(xhighBtn).toBeDefined();
    await act(async () => {
      xhighBtn!.click();
    });

    const closeBtn = dialog!.querySelector<HTMLButtonElement>('button[aria-label="关闭弹窗"]');
    expect(closeBtn).not.toBeNull();
    await act(async () => {
      closeBtn!.click();
    });

    const persistedRaw = localStorage.getItem(LOCAL_STORAGE_KEY);
    expect(persistedRaw).not.toBeNull();
    const persisted = JSON.parse(persistedRaw!) as AppSnapshot;
    expect(persisted.settings.ai.mode).toBe('antigravity');
    expect(persisted.settings.ai.antigravityModel).toBe('gemini-4-neon');
    expect(persisted.settings.ai.antigravityEffort).toBe('xhigh');

    expect(settingsPanel.textContent).toContain('Gemini 4 Neon (XHigh)');
    expect(settingsPanel.textContent).toContain('Gemini 4 Neon · XHigh');
    expect(settingsPanel.textContent).not.toContain('共享桥接 · Gemini 4 Neon');

    // 再切到无后缀模型 Orchestrator (Neon)，验证 UI 自动退回标准默认且不保留 xhigh
    await act(async () => {
      bridgeRowBtn!.click();
    });
    const dialog2 = document.querySelector('[role="dialog"][aria-label="共享桥接"]');
    expect(dialog2).not.toBeNull();
    const neonTrigger = Array.from(dialog2!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Gemini 4 Neon'),
    );
    expect(neonTrigger).toBeDefined();
    await act(async () => {
      neonTrigger!.click();
    });
    const modelPickerDialog2 = document.querySelector('[role="dialog"][aria-label="选择共享桥接模型"]');
    expect(modelPickerDialog2).not.toBeNull();
    const orchOption = Array.from(modelPickerDialog2!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Orchestrator (Neon)',
    );
    expect(orchOption).toBeDefined();
    await act(async () => {
      orchOption!.click();
    });
    expect(dialog2!.textContent).toContain('标准默认（模型内置）');
    const closeBtn2 = dialog2!.querySelector<HTMLButtonElement>('button[aria-label="关闭弹窗"]');
    await act(async () => {
      closeBtn2!.click();
    });

    const persistedAfterOrch = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY)!) as AppSnapshot;
    expect(persistedAfterOrch.settings.ai.antigravityModel).toBe('gemini-pro-orchestrator-neon');
    expect(persistedAfterOrch.settings.ai.antigravityEffort).toBe('default');
    expect(settingsPanel.textContent).toContain('Orchestrator (Neon)');
    expect(settingsPanel.textContent).not.toContain('共享桥接 · Orchestrator (Neon)');
  });

  it('7. HCT 动态色彩引擎与深浅三风格令牌', () => {
    expect(DEFAULT_APP_SETTINGS.theme).toEqual({
      seedId: 'cobalt',
      mode: 'dark',
      style: 'tonal_spot',
      tabAnimation: 'slide',
    });

    const luminance = (rgbTriple: string): number => {
      const [r, g, b] = rgbTriple.trim().split(/\s+/).map(Number);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };

    const styles: ThemeStyleVariant[] = ['tonal_spot', 'expressive', 'vibrant'];
    for (const style of styles) {
      for (const isDark of [false, true]) {
        const tokens = generateM3ColorTokens('#3B82F6', isDark, style);
        const tiers = [
          tokens.surfaceContainerLowest,
          tokens.surfaceContainerLow,
          tokens.surfaceContainer,
          tokens.surfaceContainerHigh,
          tokens.surfaceContainerHighest,
        ];
        for (const t of tiers) {
          expect(t).toMatch(/^\d+\s+\d+\s+\d+$/);
        }
        const lums = tiers.map(luminance);
        for (let i = 0; i < lums.length - 1; i += 1) {
          if (isDark) {
            expect(lums[i]).toBeLessThan(lums[i + 1]);
          } else {
            expect(lums[i]).toBeGreaterThan(lums[i + 1]);
          }
        }
        if (isDark) {
          expect(tokens.surface).not.toBe('0 0 0');
        } else {
          expect(tokens.surface).not.toBe('255 255 255');
        }
      }
    }

    const root = document.documentElement;

    applyMaterialYouTheme({ seedId: 'cobalt', mode: 'dark', style: 'tonal_spot' });
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.colorScheme).toBe('dark');
    const darkSurface = root.style.getPropertyValue('--md-surface');
    const darkContainerLow = root.style.getPropertyValue('--md-surface-container-low');
    const darkSageBg = root.style.getPropertyValue('--sem-sage-bg');
    const darkSageFg = root.style.getPropertyValue('--sem-sage-fg');
    expect(darkSurface).toMatch(/^\d+\s+\d+\s+\d+$/);
    expect(darkSurface).not.toBe('0 0 0');
    expect(darkContainerLow).toMatch(/^\d+\s+\d+\s+\d+$/);
    expect(darkSageBg).toMatch(/^\d+\s+\d+\s+\d+$/);
    expect(darkSageFg).toMatch(/^\d+\s+\d+\s+\d+$/);
    expect(luminance(darkSageFg)).toBeGreaterThan(luminance(darkSageBg));

    applyMaterialYouTheme({ seedId: 'cobalt', mode: 'light', style: 'tonal_spot' });
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.colorScheme).toBe('light');
    const lightSurface = root.style.getPropertyValue('--md-surface');
    const lightContainerLow = root.style.getPropertyValue('--md-surface-container-low');
    const lightSageBg = root.style.getPropertyValue('--sem-sage-bg');
    const lightSageFg = root.style.getPropertyValue('--sem-sage-fg');
    expect(lightSurface).toMatch(/^\d+\s+\d+\s+\d+$/);
    expect(lightSurface).not.toBe('255 255 255');
    expect(lightContainerLow).toMatch(/^\d+\s+\d+\s+\d+$/);
    expect(lightSageBg).toMatch(/^\d+\s+\d+\s+\d+$/);
    expect(lightSageFg).toMatch(/^\d+\s+\d+\s+\d+$/);
    expect(luminance(lightSageBg)).toBeGreaterThan(luminance(lightSageFg));
    expect(luminance(lightSurface)).toBeGreaterThan(luminance(darkSurface));

    expect(normalizeThemePreference({ seedId: 'sky', mode: 'amoled' })).toEqual({
      seedId: 'cobalt',
      mode: 'dark',
      style: 'tonal_spot',
      tabAnimation: 'slide',
    });
  });

  it('8. 跨页链接切至词组无叠层动画冲突，且词典高频搜索与最近缓存支持删除并持久化', async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 844,
    });

    const now = Date.now();
    const seedPhrases = buildEnglishDemoPhrasesSeed(now);
    const savedExpr = seedPhrases[0].expression;

    const makeDictEntry = (word: string, lookupCount: number, updatedAt: number) => ({
      word,
      wordKey: word.toLowerCase(),
      ukPhonetic: '',
      usPhonetic: '',
      examTags: ['上海高考高频'],
      zhDefinitions: [`v. ${word} 释义`],
      enDefinitions: [],
      wordForms: [],
      phrases: [],
      sentences: [],
      synonyms: [],
      antonyms: [],
      sources: ['内置上海高考离线核心库'],
      lookupCount,
      updatedAt,
    });

    const seedSnapshot: AppSnapshot = {
      settings: DEFAULT_APP_SETTINGS,
      phrases: seedPhrases,
      reviewRecords: [],
      dictCache: {
        resilient: makeDictEntry('resilient', 4, now - 1000),
        ubiquitous: makeDictEntry('ubiquitous', 3, now - 2000),
        subtle: makeDictEntry('subtle', 1, now - 3000),
        [savedExpr.toLowerCase()]: makeDictEntry(savedExpr, 2, now - 500),
      },
      deletedTombstones: {},
    };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seedSnapshot));

    activeContainer = document.createElement('div');
    document.body.appendChild(activeContainer);
    activeRoot = createRoot(activeContainer);

    await act(async () => {
      activeRoot!.render(React.createElement(App));
    });

    for (let i = 0; i < 20; i += 1) {
      if (!activeContainer.textContent?.includes('正在加载「沪英研习」词组库')) break;
      await act(async () => {
        await new Promise((r) => setTimeout(r, 15));
      });
    }

    const navEl = activeContainer.querySelector('nav[aria-label="主导航"]')!;
    const navButtons = Array.from(navEl.querySelectorAll('button'));

    // 切到词典页
    await act(async () => {
      navButtons[3].click();
    });

    const panels = Array.from(
      activeContainer.querySelectorAll<HTMLDivElement>('header + div > div'),
    );
    const phrasesPanel = panels[2];
    const dictPanel = panels[3];

    // 1) 验证高频搜索（「多次查询待收藏」）渲染删除按钮，点击单项删除仅删该词并持久化
    expect(dictPanel.textContent).toContain('多次查询待收藏');
    expect(dictPanel.textContent).toContain('resilient ×4');
    expect(dictPanel.textContent).toContain('ubiquitous ×3');

    const deleteHotResilientBtn = dictPanel.querySelector<HTMLButtonElement>(
      'button[aria-label="删除高频搜索 resilient"]',
    );
    expect(deleteHotResilientBtn).not.toBeNull();
    await act(async () => {
      deleteHotResilientBtn!.click();
    });

    expect(dictPanel.textContent).not.toContain('resilient ×4');
    expect(dictPanel.textContent).toContain('ubiquitous ×3');
    const persistedAfterSingleDelete = JSON.parse(
      localStorage.getItem(LOCAL_STORAGE_KEY)!,
    ) as AppSnapshot;
    expect(persistedAfterSingleDelete.dictCache.resilient).toBeUndefined();
    expect(persistedAfterSingleDelete.dictCache.ubiquitous).toBeDefined();
    expect(persistedAfterSingleDelete.dictCache.subtle).toBeDefined();

    // 2) 点击「清空高频搜索」仅清空高频未收藏项，保留 lookupCount === 1 的最近查词项
    const clearHotBtn = dictPanel.querySelector<HTMLButtonElement>(
      'button[aria-label="清空高频搜索"]',
    );
    expect(clearHotBtn).not.toBeNull();
    await act(async () => {
      clearHotBtn!.click();
    });

    expect(dictPanel.textContent).not.toContain('多次查询待收藏');
    expect(dictPanel.textContent).toContain('subtle');
    const persistedAfterClearHot = JSON.parse(
      localStorage.getItem(LOCAL_STORAGE_KEY)!,
    ) as AppSnapshot;
    expect(persistedAfterClearHot.dictCache.ubiquitous).toBeUndefined();
    expect(persistedAfterClearHot.dictCache.subtle).toBeDefined();

    // 3) 最近查词缓存也支持单项删除
    const deleteRecentSubtleBtn = dictPanel.querySelector<HTMLButtonElement>(
      'button[aria-label="删除查词历史 subtle"]',
    );
    expect(deleteRecentSubtleBtn).not.toBeNull();
    await act(async () => {
      deleteRecentSubtleBtn!.click();
    });
    const persistedAfterRecentDelete = JSON.parse(
      localStorage.getItem(LOCAL_STORAGE_KEY)!,
    ) as AppSnapshot;
    expect(persistedAfterRecentDelete.dictCache.subtle).toBeUndefined();

    // 4) 从词典详情点击「查看词组」跨页跳转至词组详情：无叠层 anim-subpage-push，同步隐藏底栏
    const savedChipBtn = Array.from(dictPanel.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === savedExpr,
    );
    expect(savedChipBtn).toBeDefined();
    await act(async () => {
      savedChipBtn!.click();
    });

    const viewPhraseBtn = Array.from(dictPanel.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('查看词组'),
    );
    expect(viewPhraseBtn).toBeDefined();
    await act(async () => {
      viewPhraseBtn!.click();
    });

    expect(phrasesPanel.getAttribute('aria-hidden')).toBe('false');
    expect(phrasesPanel.style.visibility).toBe('visible');
    expect(phrasesPanel.textContent).toContain(savedExpr);
    expect(phrasesPanel.textContent).toContain('返回列表');
    expect(phrasesPanel.querySelector('.anim-subpage-push')).toBeNull();
    const navWrapper = navEl.parentElement!;
    expect(navWrapper.getAttribute('aria-hidden')).toBe('true');

    // 点击「返回列表」后恢复列表与底部导航栏
    const backToListBtn = Array.from(phrasesPanel.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('返回列表'),
    );
    expect(backToListBtn).toBeDefined();
    await act(async () => {
      backToListBtn!.click();
    });

    expect(phrasesPanel.textContent).not.toContain('返回列表');
    expect(navWrapper.getAttribute('aria-hidden')).toBe('false');
  });

  it('9. 复习界面五角星收藏、收藏板块展示与收藏专项小测验闭环', async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 844,
    });

    const now = Date.now();
    const seedPhrases = buildEnglishDemoPhrasesSeed(now);
    const seedSnapshot: AppSnapshot = {
      settings: DEFAULT_APP_SETTINGS,
      phrases: seedPhrases,
      reviewRecords: [],
      dictCache: {},
      deletedTombstones: {},
    };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(seedSnapshot));

    activeContainer = document.createElement('div');
    document.body.appendChild(activeContainer);
    activeRoot = createRoot(activeContainer);

    await act(async () => {
      activeRoot!.render(React.createElement(App));
    });

    for (let i = 0; i < 20; i += 1) {
      if (!activeContainer.textContent?.includes('正在加载「沪英研习」词组库')) break;
      await act(async () => {
        await new Promise((r) => setTimeout(r, 15));
      });
    }

    const navEl = activeContainer.querySelector('nav[aria-label="主导航"]')!;
    const navButtons = Array.from(navEl.querySelectorAll('button'));
    const panels = Array.from(
      activeContainer.querySelectorAll<HTMLDivElement>('header + div > div'),
    );
    const reviewPanel = panels[0];
    const favoritesPanel = panels[1];

    // 1) 在复习界面轻触五角星收藏当前词组，并验证持久化与 aria 状态
    const starBtn1 = reviewPanel.querySelector<HTMLButtonElement>('button[aria-label="收藏词组"]');
    expect(starBtn1).not.toBeNull();
    expect(starBtn1!.getAttribute('aria-pressed')).toBe('false');
    await act(async () => {
      starBtn1!.click();
    });

    const unstarBtn1 = reviewPanel.querySelector<HTMLButtonElement>('button[aria-label="取消收藏"]');
    expect(unstarBtn1).not.toBeNull();
    expect(unstarBtn1!.getAttribute('aria-pressed')).toBe('true');

    const persistedAfterStar1 = JSON.parse(
      localStorage.getItem(LOCAL_STORAGE_KEY)!,
    ) as AppSnapshot;
    const firstStarredList = persistedAfterStar1.phrases.filter((p) => p.starred);
    expect(firstStarredList.length).toBe(1);
    expect(firstStarredList[0].starredAt).toBeTypeOf('number');

    // 2) 点击「记住了」切至下一张并再次收藏（共收藏 2 条）
    const knowBtn = Array.from(reviewPanel.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('记住了'),
    );
    expect(knowBtn).toBeDefined();
    await act(async () => {
      knowBtn!.click();
    });

    const starBtn2 = reviewPanel.querySelector<HTMLButtonElement>('button[aria-label="收藏词组"]');
    expect(starBtn2).not.toBeNull();
    await act(async () => {
      starBtn2!.click();
    });

    const persistedAfterStar2 = JSON.parse(
      localStorage.getItem(LOCAL_STORAGE_KEY)!,
    ) as AppSnapshot;
    const starredList = persistedAfterStar2.phrases.filter((p) => p.starred);
    expect(starredList.length).toBe(2);
    const [starredA, starredB] = starredList;

    // 3) 校验 buildReviewQueue(scope: 'favorites') 仅返回收藏词组
    const favQueue = buildReviewQueue(persistedAfterStar2.phrases, {
      scope: 'favorites',
      direction: 'mixed',
      limit: 20,
      now,
    });
    expect(favQueue.map((q) => q.phraseId).sort()).toEqual(
      [starredA.id, starredB.id].sort(),
    );

    // 4) 切换到「收藏」板块，验证 2 条收藏均已展示且计数为 2
    await act(async () => {
      navButtons[1].click();
    });
    expect(favoritesPanel.getAttribute('aria-hidden')).toBe('false');
    expect(favoritesPanel.style.visibility).toBe('visible');
    expect(favoritesPanel.textContent).toContain('已收藏词组');
    expect(favoritesPanel.textContent).toContain(starredA.expression);
    expect(favoritesPanel.textContent).toContain(starredB.expression);
    expect(favoritesPanel.textContent).toContain('发起收藏小测验（2 词）');

    // 5) 发起收藏小测验，验证复用复习卡片控件并走完一次「没记住 -> 记一下，下一张 -> 记住了」闭环
    const startQuizBtn = Array.from(favoritesPanel.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('发起收藏小测验'),
    );
    expect(startQuizBtn).toBeDefined();
    await act(async () => {
      startQuizBtn!.click();
    });

    expect(favoritesPanel.textContent).toContain('收藏小测验 · 共 2 词');
    expect(favoritesPanel.textContent).toContain('遮中文');
    expect(favoritesPanel.textContent).toContain('遮英文');
    expect(favoritesPanel.textContent).toContain('双向混合');
    expect(favoritesPanel.querySelector('button[aria-label="取消收藏"]')).not.toBeNull();

    const quizForgetBtn = Array.from(favoritesPanel.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('没记住'),
    );
    expect(quizForgetBtn).toBeDefined();
    await act(async () => {
      quizForgetBtn!.click();
    });

    const confirmForgotBtn = Array.from(favoritesPanel.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('记一下，下一张'),
    );
    expect(confirmForgotBtn).toBeDefined();
    await act(async () => {
      confirmForgotBtn!.click();
    });

    // 完成剩余队列（含回炉项），直至出现结算报告
    for (let step = 0; step < 6; step += 1) {
      if (favoritesPanel.textContent?.includes('本轮收藏小测验完成')) break;
      const stepKnowBtn = Array.from(favoritesPanel.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('记住了'),
      );
      if (!stepKnowBtn) break;
      await act(async () => {
        stepKnowBtn.click();
      });
    }
    expect(favoritesPanel.textContent).toContain('本轮收藏小测验完成');

    const persistedAfterQuiz = JSON.parse(
      localStorage.getItem(LOCAL_STORAGE_KEY)!,
    ) as AppSnapshot;
    expect(persistedAfterQuiz.reviewRecords.some((r) => r.scope === 'favorites')).toBe(true);

    // 返回收藏列表
    const backToFavListBtn = Array.from(favoritesPanel.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('返回收藏列表'),
    );
    expect(backToFavListBtn).toBeDefined();
    await act(async () => {
      backToFavListBtn!.click();
    });
    expect(favoritesPanel.textContent).toContain('发起收藏小测验（2 词）');

    // 6) 在收藏列表取消收藏一条，验证移出列表且持久化 starred: false
    const unstarListBtn = favoritesPanel.querySelector<HTMLButtonElement>(
      `button[aria-label="取消收藏 ${starredA.expression}"]`,
    );
    expect(unstarListBtn).not.toBeNull();
    await act(async () => {
      unstarListBtn!.click();
    });
    expect(favoritesPanel.textContent).toContain('发起收藏小测验（1 词）');
    expect(favoritesPanel.textContent).toContain(`已移出收藏：${starredA.expression}`);
    const persistedAfterUnstar = JSON.parse(
      localStorage.getItem(LOCAL_STORAGE_KEY)!,
    ) as AppSnapshot;
    const targetAfterUnstar = persistedAfterUnstar.phrases.find((p) => p.id === starredA.id)!;
    expect(targetAfterUnstar.starred).toBe(false);

    // 7) 验证 mergeSnapshots 按 LWW updatedAt 保留收藏状态
    const localRec = normalizePhraseRecord({
      ...starredA,
      starred: false,
      starredAt: undefined,
      updatedAt: 2000,
    });
    const incomingRec = normalizePhraseRecord({
      ...starredA,
      starred: true,
      starredAt: 5000,
      updatedAt: 5000,
    });
    const mergedNewer = mergeSnapshots(
      {
        settings: DEFAULT_APP_SETTINGS,
        phrases: [localRec],
        reviewRecords: [],
        dictCache: {},
        deletedTombstones: {},
      },
      { phrases: [incomingRec] },
    );
    expect(mergedNewer.merged.phrases[0].starred).toBe(true);
    expect(mergedNewer.merged.phrases[0].starredAt).toBe(5000);

    const mergedOlder = mergeSnapshots(
      {
        settings: DEFAULT_APP_SETTINGS,
        phrases: [incomingRec],
        reviewRecords: [],
        dictCache: {},
        deletedTombstones: {},
      },
      { phrases: [localRec] },
    );
    expect(mergedOlder.merged.phrases[0].starred).toBe(true);
    expect(mergedOlder.merged.phrases[0].starredAt).toBe(5000);
  });

  it('10. 完整数据库原样导出（不脱敏）与移动端原生选路径保存逻辑', async () => {
    const samplePhrases = buildEnglishDemoPhrasesSeed().slice(0, 2);
    const fullSnapshot: AppSnapshot = {
      settings: {
        ...DEFAULT_APP_SETTINGS,
        ai: {
          ...DEFAULT_APP_SETTINGS.ai,
          apiKey: 'AIza-secret-gemini-key',
          deepseekApiKey: 'sk-secret-deepseek-key',
          antigravityToken: 'agy-secret-lan-token',
          antigravityHost: 'http://192.168.1.12:18765',
        },
      },
      phrases: samplePhrases,
      reviewRecords: [
        {
          id: 'rev-1',
          scope: 'due',
          directionMode: 'mixed',
          total: 2,
          firstTryCorrectCount: 2,
          accuracy: 100,
          durationMs: 4200,
          createdAt: 1735260000000,
        },
      ],
      dictCache: {
        take: {
          word: 'take',
          wordKey: 'take',
          ukPhonetic: '/teɪk/',
          usPhonetic: '/teɪk/',
          examTags: ['高考高频'],
          zhDefinitions: ['v. 拿；取'],
          enDefinitions: [],
          wordForms: [],
          phrases: [],
          sentences: [],
          synonyms: [],
          antonyms: [],
          sources: ['offline'],
          lookupCount: 3,
          updatedAt: 1735260000000,
        },
      },
      deletedTombstones: { 'phrase:old-id': 1735250000000 },
    };

    // 1) 原样序列化不脱敏：保留所有密钥与数据库表内容
    const rawJson = serializeRawBackupJson(fullSnapshot);
    const reparsed = JSON.parse(rawJson) as AppSnapshot;
    expect(reparsed.settings.ai.apiKey).toBe('AIza-secret-gemini-key');
    expect(reparsed.settings.ai.deepseekApiKey).toBe('sk-secret-deepseek-key');
    expect(reparsed.settings.ai.antigravityToken).toBe('agy-secret-lan-token');
    expect(reparsed.phrases).toHaveLength(2);
    expect(reparsed.reviewRecords).toHaveLength(1);
    expect(reparsed.dictCache.take?.lookupCount).toBe(3);
    expect(reparsed.deletedTombstones['phrase:old-id']).toBe(1735250000000);

    // 2) Android content:// URI 可读展示路径格式化与默认文件名
    const fixedDate = new Date(2026, 11, 27, 10, 30, 0);
    expect(buildBackupFilename(fixedDate)).toBe('engstudy_backup_2026-12-27.json');
    expect(
      formatSavedLocationLabel(
        'content://com.android.externalstorage.documents/document/primary%3ADownload%2Fengstudy_backup_2026-12-27.json',
        'engstudy_backup_2026-12-27.json',
      ),
    ).toBe('Download/engstudy_backup_2026-12-27.json');

    // 3) Tauri Android 场景：唤起系统保存对话框并将完整 UTF-8 JSON 写入选中的 content:// URI
    let pickedOpts: { defaultPath?: string; extensions?: string[] } | null = null;
    let writtenPath = '';
    let writtenText = '';
    const safUri =
      'content://com.android.externalstorage.documents/document/primary%3ADocuments%2Fmy_backup.json';

    const savedRes = await exportBackupJsonFile(fullSnapshot, {
      isTauri: () => true,
      now: fixedDate,
      pickSavePath: async (opts) => {
        pickedOpts = {
          defaultPath: opts.defaultPath,
          extensions: opts.filters?.[0]?.extensions,
        };
        return safUri;
      },
      writeBytes: async (path, bytes) => {
        writtenPath = path;
        writtenText = new TextDecoder().decode(bytes);
      },
    });
    expect(savedRes.status).toBe('saved');
    expect(savedRes.path).toBe(safUri);
    expect(savedRes.displayPath).toBe('Documents/my_backup.json');
    expect(pickedOpts).toEqual({
      defaultPath: 'engstudy_backup_2026-12-27.json',
      extensions: ['json'],
    });
    expect(writtenPath).toBe(safUri);
    expect((JSON.parse(writtenText) as AppSnapshot).settings.ai.apiKey).toBe(
      'AIza-secret-gemini-key',
    );

    // 4) 用户取消保存对话框时不报错且不写文件
    let writeCalledOnCancel = false;
    const cancelRes = await exportBackupJsonFile(fullSnapshot, {
      isTauri: () => true,
      now: fixedDate,
      pickSavePath: async () => null,
      writeBytes: async () => {
        writeCalledOnCancel = true;
      },
    });
    expect(cancelRes.status).toBe('cancelled');
    expect(writeCalledOnCancel).toBe(false);

    // 5) Android content:// URI 若遇到不支持 wt 截断模式的 provider，自动降级到 open(w) 写入
    let fallbackBytesLen = 0;
    const fallbackRes = await exportBackupJsonFile(fullSnapshot, {
      isTauri: () => true,
      now: fixedDate,
      pickSavePath: async () => safUri,
      writeBytes: async () => {
        throw new Error('unsupported mode wt');
      },
      writeBytesFallbackOpen: async (_path, bytes) => {
        fallbackBytesLen = bytes.byteLength;
      },
    });
    expect(fallbackRes.status).toBe('saved');
    expect(fallbackBytesLen).toBeGreaterThan(100);

    // 6) 浏览器环境回退下载同样原样不脱敏
    let browserFilename = '';
    let browserContent = '';
    const webRes = await exportBackupJsonFile(fullSnapshot, {
      isTauri: () => false,
      now: fixedDate,
      browserDownload: (name, content) => {
        browserFilename = name;
        browserContent = content;
      },
    });
    expect(webRes.status).toBe('saved');
    expect(browserFilename).toBe('engstudy_backup_2026-12-27.json');
    expect((JSON.parse(browserContent) as AppSnapshot).settings.ai.deepseekApiKey).toBe(
      'sk-secret-deepseek-key',
    );

    // 7) repository.exportRawSnapshot 在非 Tauri 环境下原样返回传入快照
    const rawExport = await repository.exportRawSnapshot(fullSnapshot);
    expect(rawExport.settings.ai.antigravityToken).toBe('agy-secret-lan-token');
    expect(rawExport.phrases).toHaveLength(2);
  });
});

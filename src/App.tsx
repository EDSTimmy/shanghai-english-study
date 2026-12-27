import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookA,
  BookMarked,
  GraduationCap,
  Plus,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import appIconUrl from './assets/app-icon.png';
import { buildEnglishDemoPhrasesSeed } from './data/demoData';
import {
  AppSettingsState,
  AppSnapshot,
  DEFAULT_APP_SETTINGS,
  mergePhrasesIntoBook,
  mergeSnapshots,
  MergeSummary,
  normalizePhraseKey,
  normalizePhraseRecord,
  PhraseRecord,
  repository,
  ReviewSessionRecord,
} from './db/repository';
import { applyMaterialYouTheme } from './theme/materialYou';
import { M3RippleLayer, useM3Ripple } from './components/M3Ripple';
import {
  M3ExtendedFab,
  M3NavigationBar,
  M3TopAppBar,
  PrismNavItem,
  PrismSidebar,
  PrismTabViewport,
} from './components/PrismUI';
import { countDuePhrases } from './components/PhraseVisuals';
import { ReviewPage, ReviewNavIntent } from './pages/ReviewPage';
import { FavoritesPage } from './pages/FavoritesPage';
import { PhrasesPage, PhraseNavIntent } from './pages/PhrasesPage';
import {
  DictionaryNavIntent,
  DictionaryPage,
  DictionaryPhrasePayload,
} from './pages/DictionaryPage';
import { SettingsPage } from './pages/SettingsPage';
import { UnifiedDictEntry } from './services/dictService';
import {
  AiSettings,
  antigravityBridgeApi,
  hasAntigravityConfig,
  isTauriRuntime,
} from './services/llmService';
import { registerBackHandler } from './utils/backNavigation';

export type TabId = 'review' | 'favorites' | 'phrases' | 'dictionary' | 'settings';

const TAB_TITLES: Record<TabId, string> = {
  review: '复习',
  favorites: '收藏',
  phrases: '词组',
  dictionary: '词典',
  settings: '设置',
};

const TopBarIconButton: React.FC<{
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}> = ({ onClick, title, children }) => {
  const { ripples, onPointerDown } = useM3Ripple();
  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onClick={onClick}
      className="m3-icon-btn text-onSurfaceVariant shrink-0"
      title={title}
      aria-label={title}
    >
      <M3RippleLayer ripples={ripples} />
      <span className="relative z-10 inline-flex items-center justify-center">{children}</span>
    </button>
  );
};

export function App() {
  const [tab, setTab] = useState<TabId>('review');
  const [railExpanded, setRailExpanded] = useState(true);
  const [loading, setLoading] = useState(true);
  const [subpageNavHidden, setSubpageNavHidden] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [fabExtended, setFabExtended] = useState(true);

  const [reviewNavIntent, setReviewNavIntent] = useState<ReviewNavIntent | null>(null);
  const [phraseNavIntent, setPhraseNavIntent] = useState<PhraseNavIntent | null>(null);
  const [dictNavIntent, setDictNavIntent] = useState<DictionaryNavIntent | null>(null);

  const [snapshot, setSnapshot] = useState<AppSnapshot>({
    settings: DEFAULT_APP_SETTINGS,
    phrases: [],
    reviewRecords: [],
    dictCache: {},
    deletedTombstones: {},
  });
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const intentSeqRef = useRef<number>(1);
  const nextNonce = useCallback(() => {
    intentSeqRef.current = (intentSeqRef.current + 1) % 1000;
    return Date.now() * 1000 + intentSeqRef.current;
  }, []);

  const [viewport, setViewport] = useState({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight : 768,
  });

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const isLandscapeOrTablet =
    viewport.width >= 600 || (viewport.width > viewport.height && viewport.width >= 540);
  const isMobilePortrait = !isLandscapeOrTablet;
  const isLandscapeOrTabletRef = useRef(isLandscapeOrTablet);
  isLandscapeOrTabletRef.current = isLandscapeOrTablet;

  const tabRef = useRef<TabId>(tab);
  tabRef.current = tab;

  // 切 Tab 兜底同步顶栏滚动折叠与 FAB 展开状态
  useEffect(() => {
    setHeaderScrolled(false);
    setFabExtended(true);
    if (tab !== 'phrases') {
      setSubpageNavHidden(false);
    }
  }, [tab]);

  const handleSelectTab = useCallback((nextTab: TabId) => {
    setHeaderScrolled(false);
    setFabExtended(true);
    if (nextTab !== 'phrases') {
      setSubpageNavHidden(false);
    }
    setTab(nextTab);
  }, []);

  const handleActiveScroll = useCallback((scrollTop: number, deltaY: number) => {
    setHeaderScrolled(scrollTop > 8);
    if (tabRef.current === 'phrases') {
      if (deltaY > 6 && scrollTop > 40) {
        setFabExtended(false);
      } else if (deltaY < -4 || scrollTop <= 24) {
        setFabExtended(true);
      }
    }
  }, []);

  useEffect(() => {
    return registerBackHandler(20, () => {
      if (tabRef.current !== 'review') {
        setTab('review');
        return true;
      }
      return false;
    });
  }, []);

  // 初始化加载本地 SQLite 数据库
  useEffect(() => {
    (async () => {
      try {
        const loaded = await repository.loadAll();
        setSnapshot(loaded);
        applyMaterialYouTheme(loaded.settings.theme);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    applyMaterialYouTheme(snapshot.settings.theme);
  }, [snapshot.settings.theme]);

  const handleUpdateSettings = useCallback(async (next: AppSettingsState) => {
    setSnapshot((prev) => ({ ...prev, settings: next }));
    await repository.saveSettings(next);
  }, []);

  const handleUpdateAiSettings = useCallback(
    (patch: Partial<AiSettings>) => {
      const cur = snapshotRef.current.settings;
      const next: AppSettingsState = { ...cur, ai: { ...cur.ai, ...patch } };
      void handleUpdateSettings(next);
    },
    [handleUpdateSettings],
  );

  // 仅当已配对局域网共享桥接且模型缓存为空时，启动静默拉取可用模型列表
  useEffect(() => {
    if (!isTauriRuntime() || loading) return;
    const aiCfg = snapshotRef.current.settings.ai;
    if (!hasAntigravityConfig(aiCfg)) return;
    if ((aiCfg.antigravityModelsCache?.length ?? 0) > 0) return;

    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        const meta = await antigravityBridgeApi.fetchMeta(snapshotRef.current.settings.ai);
        if (cancelled) return;
        if (Array.isArray(meta.availableModels) && meta.availableModels.length > 0) {
          handleUpdateAiSettings({ antigravityModelsCache: meta.availableModels });
        }
      } catch {
        // 共享桥接服务暂不可达时静默忽略
      }
    }, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [loading, handleUpdateAiSettings]);

  // ---------------- 核心数据变更回调 ----------------

  const handleSavePhrase = useCallback(async (p: PhraseRecord) => {
    const norm = normalizePhraseRecord(p as PhraseRecord & Record<string, unknown>);
    setSnapshot((prev) => ({
      ...prev,
      phrases: [
        norm,
        ...prev.phrases.filter((x) => x.id !== norm.id && x.normalizedKey !== norm.normalizedKey),
      ].sort((a, b) => b.updatedAt - a.updatedAt),
    }));
    await repository.savePhrase(norm);
  }, []);

  const handleDeletePhrase = useCallback(async (id: string) => {
    const now = Date.now();
    setSnapshot((prev) => ({
      ...prev,
      phrases: prev.phrases.filter((x) => x.id !== id),
      deletedTombstones: { ...prev.deletedTombstones, [`phrase:${id}`]: now },
    }));
    await repository.deletePhrase(id, now);
  }, []);

  const handleToggleStarPhrase = useCallback(async (phraseId: string) => {
    const target = snapshotRef.current.phrases.find((x) => x.id === phraseId);
    if (!target) return;
    const now = Date.now();
    const nextStarred = !target.starred;
    const updated = normalizePhraseRecord({
      ...target,
      starred: nextStarred,
      starredAt: nextStarred ? now : undefined,
      updatedAt: now,
    });
    setSnapshot((prev) => ({
      ...prev,
      phrases: [
        updated,
        ...prev.phrases.filter((x) => x.id !== updated.id),
      ].sort((a, b) => b.updatedAt - a.updatedAt),
    }));
    await repository.savePhrase(updated);
  }, []);

  const handleSaveToPhraseBook = useCallback(async (items: DictionaryPhrasePayload[]) => {
    const res = mergePhrasesIntoBook(snapshotRef.current.phrases, items);
    setSnapshot((prev) => ({ ...prev, phrases: res.nextPhrases }));
    await repository.savePhrasesBatch(
      res.nextPhrases.filter((p) => res.affectedIds.includes(p.id)),
    );
    return { addedCount: res.addedCount, mergedCount: res.mergedCount };
  }, []);

  const handleSaveReviewRecord = useCallback(async (rec: ReviewSessionRecord) => {
    setSnapshot((prev) => ({
      ...prev,
      reviewRecords: [rec, ...prev.reviewRecords.filter((x) => x.id !== rec.id)].slice(0, 80),
    }));
    await repository.saveReviewRecord(rec);
  }, []);

  const handleSaveDictCache = useCallback(async (entry: UnifiedDictEntry) => {
    setSnapshot((prev) => ({
      ...prev,
      dictCache: { ...prev.dictCache, [entry.wordKey]: entry },
    }));
    await repository.saveDictCacheEntry(entry);
  }, []);

  const handleDeleteDictCacheBatch = useCallback(async (wordKeys: string[]) => {
    const unique = Array.from(new Set(wordKeys.filter(Boolean)));
    if (unique.length === 0) return;
    setSnapshot((prev) => {
      let changed = false;
      const nextCache = { ...prev.dictCache };
      for (const k of unique) {
        if (k in nextCache) {
          delete nextCache[k];
          changed = true;
        }
      }
      return changed ? { ...prev, dictCache: nextCache } : prev;
    });
    await repository.deleteDictCacheEntries(unique);
  }, []);

  const handleDeleteDictCache = useCallback(
    async (wordKey: string) => {
      await handleDeleteDictCacheBatch([wordKey]);
    },
    [handleDeleteDictCacheBatch],
  );

  // ---------------- 局域网同步、导入与体验数据 ----------------

  const handleLanSyncNow = useCallback(async (): Promise<string> => {
    const cur = snapshotRef.current;
    const res = await antigravityBridgeApi.syncAll(cur.settings.ai, {
      phrases: cur.phrases,
      deletedTombstones: cur.deletedTombstones,
    });
    const syncedPhrases = Array.isArray(res.phrases)
      ? res.phrases
          .map((raw) => normalizePhraseRecord(raw as PhraseRecord & Record<string, unknown>))
          .sort((a, b) => b.updatedAt - a.updatedAt)
      : cur.phrases;
    const nextSnap: AppSnapshot = {
      ...cur,
      phrases: syncedPhrases,
      deletedTombstones: res.deletedTombstones ?? cur.deletedTombstones,
    };
    setSnapshot(nextSnap);
    await repository.replaceFullData(nextSnap);
    return `同步完成！当前共 ${res.stats?.totalPhrases ?? syncedPhrases.length} 条词组（本次上传 ${res.stats?.pushedPhrases ?? 0} 条）`;
  }, []);

  const handleImportSnapshot = useCallback(
    async (incoming: Partial<AppSnapshot>, mode: 'merge' | 'replace'): Promise<MergeSummary> => {
      if (mode === 'replace') {
        const nextPhrases = (incoming.phrases ?? []).map((raw) =>
          normalizePhraseRecord(raw as PhraseRecord & Record<string, unknown>),
        );
        const next: AppSnapshot = {
          ...snapshotRef.current,
          phrases: nextPhrases,
          reviewRecords: incoming.reviewRecords ?? snapshotRef.current.reviewRecords,
          dictCache: incoming.dictCache ?? snapshotRef.current.dictCache,
          deletedTombstones: incoming.deletedTombstones ?? {},
        };
        setSnapshot(next);
        await repository.replaceFullData(next);
        return {
          addedPhrases: next.phrases.length,
          updatedPhrases: 0,
          mergedDictEntries: Object.keys(next.dictCache).length,
        };
      }
      const { merged, summary } = mergeSnapshots(snapshotRef.current, incoming, {
        importSettings: false,
      });
      setSnapshot(merged);
      await repository.replaceFullData(merged);
      return summary;
    },
    [],
  );

  const handleLoadDemoPhrases = useCallback(async () => {
    const demoPhrases = buildEnglishDemoPhrasesSeed();
    const cur = snapshotRef.current;
    const cleanedTombstones = { ...cur.deletedTombstones };
    for (const dp of demoPhrases) {
      delete cleanedTombstones[`phrase:${dp.id}`];
    }
    const { merged } = mergeSnapshots(
      { ...cur, deletedTombstones: cleanedTombstones },
      { phrases: demoPhrases },
      { importSettings: false },
    );
    setSnapshot(merged);
    await repository.replaceFullData(merged);
  }, []);

  // ---------------- 统一 5 栏导航与跨板块跳转 ----------------

  const duePhraseCount = useMemo(
    () => countDuePhrases(snapshot.phrases),
    [snapshot.phrases],
  );

  const navItems: PrismNavItem<TabId>[] = useMemo(
    () => [
      { id: 'review', label: '复习', icon: GraduationCap, badgeCount: duePhraseCount || undefined },
      { id: 'favorites', label: '收藏', icon: Star },
      { id: 'phrases', label: '词组', icon: BookMarked },
      { id: 'dictionary', label: '词典', icon: BookA },
      { id: 'settings', label: '设置', icon: Settings },
    ],
    [duePhraseCount],
  );

  const handleGoReview = useCallback(() => {
    handleSelectTab('review');
  }, [handleSelectTab]);

  const handleGoDictionary = useCallback(() => {
    handleSelectTab('dictionary');
  }, [handleSelectTab]);

  const handleGoPhrases = useCallback(() => {
    setHeaderScrolled(false);
    setFabExtended(true);
    setSubpageNavHidden(false);
    setPhraseNavIntent({
      nonce: nextNonce(),
      resetToList: true,
      fromCrossTab: tabRef.current !== 'phrases',
    });
    setTab('phrases');
  }, [nextNonce]);

  const handleQuickLookup = useCallback(
    (word: string) => {
      setHeaderScrolled(false);
      setFabExtended(true);
      setSubpageNavHidden(false);
      setDictNavIntent({ nonce: nextNonce(), query: word });
      setTab('dictionary');
    },
    [nextNonce],
  );

  const handleOpenPhraseByKey = useCallback(
    (phraseKey: string) => {
      const targetKey = normalizePhraseKey(phraseKey);
      const hit = snapshotRef.current.phrases.find(
        (p) => normalizePhraseKey(p.normalizedKey || p.expression) === targetKey,
      );
      const openingMobileDetail = !isLandscapeOrTabletRef.current && Boolean(hit);
      setHeaderScrolled(false);
      setFabExtended(true);
      setSubpageNavHidden(openingMobileDetail);
      setPhraseNavIntent({
        nonce: nextNonce(),
        phraseId: hit?.id,
        phraseKey,
        fromCrossTab: tabRef.current !== 'phrases',
      });
      setTab('phrases');
    },
    [nextNonce],
  );

  const handleGoAddPhrase = useCallback(() => {
    setHeaderScrolled(false);
    setFabExtended(true);
    setSubpageNavHidden(false);
    setPhraseNavIntent({
      nonce: nextNonce(),
      openCreate: true,
      fromCrossTab: tabRef.current !== 'phrases',
    });
    setTab('phrases');
  }, [nextNonce]);

  const handleStartReviewPhrases = useCallback(
    (phraseIds: string[]) => {
      if (phraseIds.length === 0) return;
      setHeaderScrolled(false);
      setFabExtended(true);
      setSubpageNavHidden(false);
      setReviewNavIntent({ nonce: nextNonce(), scope: 'custom', customIds: phraseIds });
      setTab('review');
    },
    [nextNonce],
  );

  const viewportItems = useMemo(
    () => [
      {
        id: 'review' as TabId,
        content: (
          <ReviewPage
            phrases={snapshot.phrases}
            reviewPreference={snapshot.settings.review}
            isTabActive={tab === 'review'}
            navIntent={reviewNavIntent}
            onUpdatePhrase={handleSavePhrase}
            onSaveReviewRecord={handleSaveReviewRecord}
            onToggleStarPhrase={handleToggleStarPhrase}
            onGoDictionary={handleGoDictionary}
            onGoAddPhrase={handleGoAddPhrase}
            onGoPhrases={handleGoPhrases}
            onQuickLookup={handleQuickLookup}
            onLoadDemoPhrases={handleLoadDemoPhrases}
          />
        ),
      },
      {
        id: 'favorites' as TabId,
        content: (
          <FavoritesPage
            phrases={snapshot.phrases}
            reviewPreference={snapshot.settings.review}
            isTabActive={tab === 'favorites'}
            onUpdatePhrase={handleSavePhrase}
            onSaveReviewRecord={handleSaveReviewRecord}
            onToggleStarPhrase={handleToggleStarPhrase}
            onQuickLookup={handleQuickLookup}
            onOpenPhraseByKey={handleOpenPhraseByKey}
            onGoReview={handleGoReview}
            onGoPhrases={handleGoPhrases}
          />
        ),
      },
      {
        id: 'phrases' as TabId,
        content: (
          <PhrasesPage
            phrases={snapshot.phrases}
            isSplitLayout={isLandscapeOrTablet}
            isTabActive={tab === 'phrases'}
            navIntent={phraseNavIntent}
            onSubpageModeChange={setSubpageNavHidden}
            onSavePhrase={handleSavePhrase}
            onDeletePhrase={handleDeletePhrase}
            onToggleStarPhrase={handleToggleStarPhrase}
            onStartReviewPhrases={handleStartReviewPhrases}
            onQuickLookup={handleQuickLookup}
          />
        ),
      },
      {
        id: 'dictionary' as TabId,
        content: (
          <DictionaryPage
            aiSettings={snapshot.settings.ai}
            dictCache={snapshot.dictCache}
            phrases={snapshot.phrases}
            navIntent={dictNavIntent}
            onSaveDictCache={handleSaveDictCache}
            onDeleteDictCache={handleDeleteDictCache}
            onDeleteDictCacheBatch={handleDeleteDictCacheBatch}
            onSaveToPhraseBook={handleSaveToPhraseBook}
            onOpenPhraseByKey={handleOpenPhraseByKey}
          />
        ),
      },
      {
        id: 'settings' as TabId,
        content: (
          <SettingsPage
            settings={snapshot.settings}
            snapshot={snapshot}
            onUpdateSettings={handleUpdateSettings}
            onLanSyncNow={handleLanSyncNow}
            onImportSnapshot={handleImportSnapshot}
            onLoadDemoPhrases={handleLoadDemoPhrases}
          />
        ),
      },
    ],
    [
      snapshot,
      tab,
      reviewNavIntent,
      phraseNavIntent,
      dictNavIntent,
      isLandscapeOrTablet,
      handleSavePhrase,
      handleSaveReviewRecord,
      handleToggleStarPhrase,
      handleGoReview,
      handleGoDictionary,
      handleGoAddPhrase,
      handleGoPhrases,
      handleQuickLookup,
      handleLoadDemoPhrases,
      handleDeletePhrase,
      handleStartReviewPhrases,
      handleSaveDictCache,
      handleDeleteDictCache,
      handleDeleteDictCacheBatch,
      handleSaveToPhraseBook,
      handleOpenPhraseByKey,
      handleUpdateSettings,
      handleLanSyncNow,
      handleImportSnapshot,
    ],
  );

  const hideMobileNav = tab === 'phrases' && subpageNavHidden;

  const topBarTrailing = useMemo(() => {
    if (tab === 'review') {
      return (
        <TopBarIconButton
          onClick={() => setReviewNavIntent({ nonce: nextNonce(), openStats: true })}
          title="记忆曲线与词库分布"
        >
          <Activity className="w-[22px] h-[22px]" />
        </TopBarIconButton>
      );
    }
    if (tab === 'phrases') {
      return (
        <TopBarIconButton
          onClick={() => setPhraseNavIntent({ nonce: nextNonce(), openFilter: true })}
          title="筛选词性与话题"
        >
          <SlidersHorizontal className="w-[22px] h-[22px]" />
        </TopBarIconButton>
      );
    }
    if (tab === 'dictionary') {
      return (
        <TopBarIconButton
          onClick={() => setDictNavIntent({ nonce: nextNonce(), query: '', focusSearch: true })}
          title="重置并聚焦词典搜索"
        >
          <RotateCcw className="w-[22px] h-[22px]" />
        </TopBarIconButton>
      );
    }
    return undefined;
  }, [tab, nextNonce]);

  if (loading) {
    return (
      <div className="h-[100dvh] w-full flex flex-col items-center justify-center gap-4 text-onSurfaceVariant text-sm bg-surface">
        <img
          src={appIconUrl}
          alt="沪英研习"
          className="w-16 h-16 rounded-[20px] object-cover"
        />
        <span>正在加载「沪英研习」词组库...</span>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full flex bg-surface text-onSurface overflow-hidden">
      {/* 平板/横屏左侧 Navigation Rail */}
      {isLandscapeOrTablet && (
        <PrismSidebar<TabId>
          items={navItems}
          activeId={tab}
          expanded={railExpanded}
          canToggle={viewport.width >= 960}
          footerLabel="科学词组记忆 · 沪英研习"
          onToggleExpand={() => setRailExpanded((v) => !v)}
          onSelect={handleSelectTab}
        />
      )}

      {/* 右侧主列：<M3TopAppBar /> (<header>) 紧邻 <PrismTabViewport />，严禁插入兄弟节点或额外包装 div */}
      <div className="relative flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <M3TopAppBar
          title={TAB_TITLES[tab]}
          scrolled={headerScrolled}
          trailing={topBarTrailing}
        />

        <PrismTabViewport<TabId>
          tabs={viewportItems}
          activeTab={tab}
          animation={snapshot.settings.theme.tabAnimation ?? 'slide'}
          compactMotion={isLandscapeOrTablet}
          prewarmIds={['favorites', 'phrases', 'dictionary']}
          onActiveScroll={handleActiveScroll}
          scrollPaddingClass={
            isMobilePortrait
              ? hideMobileNav
                ? 'pt-2 pb-6'
                : tab === 'phrases'
                  ? 'pt-2 pb-40'
                  : 'pt-2 pb-28'
              : 'pt-2 pb-6'
          }
        />

        {/* 手机竖屏贴底 M3 Navigation Bar */}
        {isMobilePortrait && (
          <M3NavigationBar<TabId>
            items={navItems}
            activeId={tab}
            hidden={hideMobileNav}
            onSelect={handleSelectTab}
          />
        )}
      </div>

      {/* 手机竖屏词组页 Extended FAB */}
      {isMobilePortrait && tab === 'phrases' && !subpageNavHidden && (
        <M3ExtendedFab
          label="添加词组"
          icon={Plus}
          extended={fabExtended}
          onClick={handleGoAddPhrase}
        />
      )}
    </div>
  );
}

export default App;

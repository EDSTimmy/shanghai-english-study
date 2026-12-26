import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, Menu, Plus, X } from 'lucide-react';
import { TabAnimationMode } from '../theme/materialYou';
import { registerBackHandler } from '../utils/backNavigation';
import { M3RippleLayer, useM3Ripple } from './M3Ripple';
import appIconUrl from '../assets/app-icon.png';

export type M3NavIconComponent = React.ComponentType<{
  className?: string;
  strokeWidth?: string | number;
  fill?: string;
  fillOpacity?: string | number;
}>;

export interface PrismNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: M3NavIconComponent;
  activeIcon?: M3NavIconComponent;
  badgeCount?: number;
}

type PanelStyle = CSSStyleDeclaration & { contentVisibility?: string };

function resetHiddenPanel(el: HTMLDivElement) {
  el.style.visibility = 'hidden';
  (el.style as PanelStyle).contentVisibility = 'hidden';
  el.style.zIndex = '0';
  el.style.opacity = '1';
  el.style.transform = 'translate3d(0, 0, 0)';
  el.style.pointerEvents = 'none';
  el.style.willChange = 'auto';
}

function resetActivePanel(el: HTMLDivElement) {
  (el.style as PanelStyle).contentVisibility = 'visible';
  el.style.visibility = 'visible';
  el.style.zIndex = '2';
  el.style.opacity = '1';
  el.style.transform = 'translate3d(0, 0, 0)';
  el.style.pointerEvents = 'auto';
  el.style.willChange = 'auto';
}

/**
 * PageView 保活与 60fps GPU 切换容器：
 * - 固定 key={item.id}，主板块首次访问后永久保活、不丢滚动状态
 * - 未访问过的面板延迟到首次点击再挂载，非活跃面板使用 contentVisibility: hidden 移出绘制树
 * - onActiveScroll 仅对当前活跃面板回调 (scrollTop, deltaY)，驱动 TopAppBar 折叠与 ExtendedFAB 收缩
 */
export function PrismTabViewport<T extends string>({
  activeTab,
  tabs,
  animation = 'slide',
  compactMotion = false,
  prewarmIds = [],
  scrollPaddingClass = 'pb-6',
  onActiveScroll,
}: {
  activeTab: T;
  tabs: Array<{ id: T; content: React.ReactNode; fullHeight?: boolean }>;
  animation?: TabAnimationMode;
  compactMotion?: boolean;
  prewarmIds?: T[];
  scrollPaddingClass?: string;
  onActiveScroll?: (scrollTop: number, deltaY: number) => void;
}) {
  const panelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lastScrollTopRef = useRef<Record<string, number>>({});
  const animsRef = useRef<Animation[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const mountedRef = useRef(false);
  const prevTabRef = useRef<T>(activeTab);
  const activeTabRef = useRef<T>(activeTab);
  activeTabRef.current = activeTab;
  const onActiveScrollRef = useRef(onActiveScroll);
  onActiveScrollRef.current = onActiveScroll;
  const seqRef = useRef(0);
  const visitedRef = useRef<Set<T>>(new Set([activeTab]));
  const paintedTabsRef = useRef<Set<T>>(new Set());
  visitedRef.current.add(activeTab);
  const [, forcePrewarmTick] = useState(0);

  const tabIdsRef = useRef<T[]>(tabs.map((t) => t.id));
  tabIdsRef.current = tabs.map((t) => t.id);
  const tabIdsKey = tabIdsRef.current.join('|');
  const prewarmIdsRef = useRef<T[]>(prewarmIds);
  prewarmIdsRef.current = prewarmIds;

  const cancelRunning = () => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    for (const anim of animsRef.current) {
      try {
        anim.cancel();
      } catch {
        // ignore
      }
    }
    animsRef.current = [];
  };

  // 空闲时静默预热指定面板，保证首次切换零挂载阻塞、零卡顿
  const prewarmKey = prewarmIds.join('|');
  useEffect(() => {
    if (!prewarmKey) return;
    const targets = prewarmIdsRef.current.filter((id) => !visitedRef.current.has(id));
    if (targets.length === 0) return;

    let cancelled = false;
    const triggerPrewarm = () => {
      if (cancelled) return;
      let added = false;
      for (const id of targets) {
        if (!visitedRef.current.has(id)) {
          visitedRef.current.add(id);
          added = true;
        }
      }
      if (added) {
        forcePrewarmTick((n) => n + 1);
      }
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(triggerPrewarm, { timeout: 350 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(idleId);
      };
    }
    const timer = window.setTimeout(triggerPrewarm, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [prewarmKey]);

  // 窗口尺寸变化或转屏时，确保当前激活面板处于可见且无残留动画偏移状态
  useEffect(() => {
    const syncPanelsOnResize = () => {
      if (animsRef.current.length > 0 || rafIdRef.current !== null) return;
      const curTab = prevTabRef.current;
      for (const id of tabIdsRef.current) {
        const el = panelRefs.current[id];
        if (!el) continue;
        if (id === curTab) {
          resetActivePanel(el);
        } else {
          resetHiddenPanel(el);
        }
      }
    };
    window.addEventListener('resize', syncPanelsOnResize);
    window.addEventListener('orientationchange', syncPanelsOnResize);
    return () => {
      window.removeEventListener('resize', syncPanelsOnResize);
      window.removeEventListener('orientationchange', syncPanelsOnResize);
      cancelRunning();
    };
  }, []);

  useLayoutEffect(() => {
    const ids = tabIdsRef.current;

    if (!mountedRef.current) {
      mountedRef.current = true;
      prevTabRef.current = activeTab;
      paintedTabsRef.current.add(activeTab);
      for (const id of ids) {
        const el = panelRefs.current[id];
        if (!el) continue;
        if (id === activeTab) {
          resetActivePanel(el);
        } else {
          resetHiddenPanel(el);
        }
      }
      return;
    }

    const prevTab = prevTabRef.current;
    if (prevTab === activeTab) {
      if (animsRef.current.length === 0 && rafIdRef.current === null) {
        paintedTabsRef.current.add(activeTab);
        for (const id of ids) {
          const el = panelRefs.current[id];
          if (!el) continue;
          if (id === activeTab) {
            resetActivePanel(el);
          } else {
            resetHiddenPanel(el);
          }
        }
      }
      return;
    }

    cancelRunning();
    const seq = ++seqRef.current;
    prevTabRef.current = activeTab;
    const isFirstPaintForNext = !paintedTabsRef.current.has(activeTab);
    paintedTabsRef.current.add(activeTab);

    for (const id of ids) {
      if (id === prevTab || id === activeTab) continue;
      const el = panelRefs.current[id];
      if (el) resetHiddenPanel(el);
    }

    const prevEl = panelRefs.current[prevTab];
    const nextEl = panelRefs.current[activeTab];
    if (!nextEl) return;

    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!prevEl || reduceMotion || typeof nextEl.animate !== 'function' || typeof prevEl.animate !== 'function') {
      if (prevEl) resetHiddenPanel(prevEl);
      resetActivePanel(nextEl);
      return;
    }

    const prevIdx = ids.indexOf(prevTab);
    const nextIdx = ids.indexOf(activeTab);
    const dir = prevIdx === -1 || nextIdx === -1 || nextIdx >= prevIdx ? 1 : -1;
    const wasHidden =
      (nextEl.style as PanelStyle).contentVisibility === 'hidden' || isFirstPaintForNext;

    (nextEl.style as PanelStyle).contentVisibility = 'visible';
    nextEl.style.visibility = 'visible';
    nextEl.style.zIndex = '2';
    nextEl.style.pointerEvents = 'auto';

    if (compactMotion) {
      const startCompactAnim = () => {
        rafIdRef.current = null;
        if (seqRef.current !== seq) return;
        resetHiddenPanel(prevEl);
        nextEl.style.willChange = 'transform, opacity';
        const nextAnim =
          animation === 'fade'
            ? nextEl.animate(
                [
                  { opacity: 0.01, transform: 'scale(0.994)' },
                  { opacity: 1, transform: 'scale(1)' },
                ],
                { duration: 110, easing: 'cubic-bezier(0.2, 0.0, 0, 1.0)', fill: 'forwards' },
              )
            : nextEl.animate(
                [
                  { opacity: 0.01, transform: `translate3d(${dir * 20}px, 0, 0)` },
                  { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                ],
                { duration: 120, easing: 'cubic-bezier(0.2, 0.0, 0, 1.0)', fill: 'forwards' },
              );

        animsRef.current = [nextAnim];
        nextAnim.onfinish = () => {
          if (seqRef.current !== seq) return;
          cancelRunning();
          resetActivePanel(nextEl);
        };
      };

      if (wasHidden && typeof requestAnimationFrame === 'function') {
        prevEl.style.zIndex = '1';
        prevEl.style.pointerEvents = 'none';
        nextEl.style.willChange = 'transform, opacity';
        nextEl.style.opacity = '0.01';
        nextEl.style.transform =
          animation === 'fade' ? 'scale(0.994)' : `translate3d(${dir * 20}px, 0, 0)`;
        rafIdRef.current = requestAnimationFrame(startCompactAnim);
      } else {
        startCompactAnim();
      }
      return;
    }

    (prevEl.style as PanelStyle).contentVisibility = 'visible';
    prevEl.style.visibility = 'visible';
    prevEl.style.zIndex = '1';
    prevEl.style.pointerEvents = 'none';

    const startAnim = () => {
      rafIdRef.current = null;
      if (seqRef.current !== seq) return;
      let prevAnim: Animation;
      let nextAnim: Animation;

      if (animation === 'fade') {
        prevEl.style.opacity = '1';
        prevEl.style.willChange = 'transform';
        nextEl.style.willChange = 'transform, opacity';

        prevAnim = prevEl.animate(
          [{ transform: 'scale(1)' }, { transform: 'scale(0.985)' }],
          { duration: 220, easing: 'cubic-bezier(0.2, 0.0, 0, 1.0)', fill: 'forwards' },
        );
        nextAnim = nextEl.animate(
          [
            { opacity: 0, transform: 'scale(0.988)' },
            { opacity: 1, transform: 'scale(1)' },
          ],
          { duration: 220, easing: 'cubic-bezier(0.2, 0.0, 0, 1.0)', fill: 'forwards' },
        );
      } else {
        prevEl.style.willChange = 'transform, opacity';
        nextEl.style.opacity = '1';
        nextEl.style.willChange = 'transform';

        prevAnim = prevEl.animate(
          [
            { transform: 'translate3d(0, 0, 0)', opacity: 1 },
            { transform: `translate3d(${-dir * 30}%, 0, 0)`, opacity: 0.72 },
          ],
          { duration: 250, easing: 'cubic-bezier(0.2, 0.0, 0, 1.0)', fill: 'forwards' },
        );
        nextAnim = nextEl.animate(
          [
            { transform: `translate3d(${dir * 100}%, 0, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
          ],
          { duration: 250, easing: 'cubic-bezier(0.2, 0.0, 0, 1.0)', fill: 'forwards' },
        );
      }

      animsRef.current = [prevAnim, nextAnim];

      nextAnim.onfinish = () => {
        if (seqRef.current !== seq) return;
        cancelRunning();
        resetHiddenPanel(prevEl);
        resetActivePanel(nextEl);
      };
    };

    if (wasHidden && typeof requestAnimationFrame === 'function') {
      nextEl.style.willChange = animation === 'fade' ? 'transform, opacity' : 'transform';
      nextEl.style.transform =
        animation === 'fade' ? 'scale(0.988)' : `translate3d(${dir * 100}%, 0, 0)`;
      nextEl.style.opacity = animation === 'fade' ? '0' : '1';
      rafIdRef.current = requestAnimationFrame(startAnim);
    } else {
      startAnim();
    }
  }, [activeTab, animation, compactMotion, tabIdsKey]);

  return (
    <div className="relative flex-1 w-full h-full min-h-0 overflow-hidden bg-surface">
      {tabs.map((item) => {
        const isActive = item.id === activeTab;
        const mounted = visitedRef.current.has(item.id);
        return (
          <div
            key={item.id}
            ref={(el) => {
              panelRefs.current[item.id] = el;
            }}
            aria-hidden={!isActive}
            onScroll={(e) => {
              const scrollTop = e.currentTarget.scrollTop;
              const prevTop = lastScrollTopRef.current[item.id] ?? 0;
              lastScrollTopRef.current[item.id] = scrollTop;
              if (item.id === activeTabRef.current) {
                onActiveScrollRef.current?.(scrollTop, scrollTop - prevTop);
              }
            }}
            className={`absolute inset-0 w-full h-full [contain:layout_style] fl-gpu-scroll bg-surface ${
              item.fullHeight
                ? 'overflow-hidden flex flex-col pt-1'
                : 'overflow-y-auto overscroll-y-contain'
            } px-4 sm:px-6 safe-pr ${scrollPaddingClass}`}
          >
            {mounted ? item.content : null}
          </div>
        );
      })}
    </div>
  );
}

/* ==================== Material 3 Expressive 核心组件体系 ==================== */

/**
 * M3 Flexible Large Top App Bar（渲染为 <header>，随滚动平滑折叠并切换 surfaceContainer 底色）
 */
export const M3TopAppBar: React.FC<{
  title: string;
  subtitle?: string;
  scrolled?: boolean;
  trailing?: React.ReactNode;
  large?: boolean;
}> = ({ title, subtitle, scrolled = false, trailing, large = true }) => {
  const isCompact = scrolled || !large;

  return (
    <header
      className={`no-print shrink-0 safe-pt w-full transition-[background-color,height] duration-250 ease-m3 ${
        scrolled ? 'bg-surfaceContainer' : 'bg-surface'
      }`}
    >
      <div
        className={`flex justify-between gap-2 px-4 sm:px-6 transition-[min-height,padding] duration-250 ease-m3 ${
          isCompact ? 'h-16 min-h-[64px] items-center' : 'min-h-[68px] pt-3 pb-3 items-start'
        }`}
      >
        <div className="min-w-0 flex-1 flex flex-col justify-center">
          <h1
            className={`truncate text-onSurface transition-[font-size,line-height,letter-spacing] duration-250 ease-m3 ${
              isCompact
                ? 'text-[20px] font-semibold leading-7 tracking-tight'
                : 'text-[28px] font-bold leading-tight tracking-tight'
            }`}
          >
            {title}
          </h1>
          {subtitle && (
            <p
              className={`truncate text-[13px] text-onSurfaceVariant transition-[max-height,opacity,margin] duration-200 ease-m3 ${
                isCompact ? 'max-h-0 opacity-0 mt-0 overflow-hidden' : 'max-h-6 opacity-100 mt-0.5'
              }`}
            >
              {subtitle}
            </p>
          )}
        </div>
        {trailing && <div className="shrink-0 flex items-center gap-1">{trailing}</div>}
      </div>
    </header>
  );
};

/**
 * M3 标准贴底主导航栏（80px 高，64×32 secondaryContainer 激活胶囊，无顶边白线与阴影）
 */
export function M3NavigationBar<T extends string>({
  items,
  activeId,
  onSelect,
  hidden = false,
}: {
  items: PrismNavItem<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  hidden?: boolean;
}) {
  return (
    <div
      aria-hidden={hidden}
      className={`no-print absolute inset-x-0 bottom-0 z-20 w-full bg-surfaceContainer safe-pb transition-[transform,opacity] duration-250 ease-m3 will-change-transform ${
        hidden ? 'translate-y-full opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'
      }`}
    >
      <nav
        aria-label="主导航"
        className="grid h-[80px] px-1"
        style={{ gridTemplateColumns: `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))` }}
      >
        {items.map((item) => (
          <M3NavigationBarItem
            key={item.id}
            item={item}
            active={item.id === activeId}
            onClick={() => onSelect(item.id)}
          />
        ))}
      </nav>
    </div>
  );
}

function M3NavigationBarItem<T extends string>({
  item,
  active,
  onClick,
}: {
  item: PrismNavItem<T>;
  active: boolean;
  onClick: () => void;
}) {
  const { ripples, onPointerDown } = useM3Ripple();
  const Icon = active && item.activeIcon ? item.activeIcon : item.icon;

  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className="relative overflow-hidden min-h-[48px] min-w-[48px] flex flex-col items-center justify-center gap-1 py-2 select-none"
    >
      <M3RippleLayer ripples={ripples} />
      <span className="relative w-16 h-8 flex items-center justify-center">
        <span
          aria-hidden="true"
          className={`absolute inset-0 rounded-full bg-secondaryContainer transition-[transform,opacity] duration-250 ease-m3-spring ${
            active ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'
          }`}
        />
        <Icon
          strokeWidth={active ? 2.4 : 1.8}
          fill={active && !item.activeIcon ? 'currentColor' : 'none'}
          fillOpacity={active && !item.activeIcon ? 0.18 : 0}
          className={`relative z-10 w-[22px] h-[22px] transition-colors duration-200 ease-m3 ${
            active ? 'text-onSecondaryContainer' : 'text-onSurfaceVariant'
          }`}
        />
        {Boolean(item.badgeCount && item.badgeCount > 0) && (
          <span className="absolute -top-0.5 right-2 z-20 min-w-[16px] h-4 px-1 rounded-full bg-error text-onError text-[10px] font-bold flex items-center justify-center leading-none tabular-nums">
            {item.badgeCount! > 99 ? '99+' : item.badgeCount}
          </span>
        )}
      </span>
      <span
        className={`relative z-10 text-[12px] leading-4 transition-colors duration-200 ease-m3 ${
          active ? 'font-semibold text-onSurface' : 'font-medium text-onSurfaceVariant'
        }`}
      >
        {item.label}
      </span>
    </button>
  );
}

/**
 * M3 Extended FAB（位于 80px 导航栏上方 16px，随滚动丝滑折叠/展开）
 */
export const M3ExtendedFab: React.FC<{
  label: string;
  extended: boolean;
  onClick: () => void;
  icon?: React.FC<{ className?: string }>;
  ariaLabel?: string;
}> = ({ label, extended, onClick, icon: Icon = Plus, ariaLabel }) => {
  const { ripples, onPointerDown } = useM3Ripple();

  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onClick={onClick}
      aria-label={ariaLabel || label}
      style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 96px)' }}
      className={`fixed right-4 z-30 no-print h-14 min-w-[56px] rounded-[16px] bg-primaryContainer text-onPrimaryContainer shadow-[0_4px_12px_rgba(0,0,0,0.18)] inline-flex items-center justify-center m3-state transition-[padding,gap] duration-280 ease-m3 ${
        extended ? 'pl-4 pr-5 gap-2' : 'px-4 gap-0'
      }`}
    >
      <M3RippleLayer ripples={ripples} />
      <Icon className="relative z-10 w-6 h-6 shrink-0" />
      <span
        className={`relative z-10 text-[14px] font-semibold whitespace-nowrap overflow-hidden transition-[max-width,opacity] duration-250 ease-m3 ${
          extended ? 'max-w-[140px] opacity-100' : 'max-w-0 opacity-0'
        }`}
      >
        {label}
      </span>
    </button>
  );
};

/**
 * M3 Expressive Segmented List（gap 2px，零分割线零白线）
 */
export const M3SegmentedList: React.FC<{
  title?: string;
  trailing?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, trailing, children, className = '' }) => {
  return (
    <section className={className}>
      {(title || trailing) && (
        <div className="flex items-center justify-between gap-2 px-4 pb-2">
          {title ? (
            <h3 className="text-[13px] font-semibold text-primary tracking-wide">{title}</h3>
          ) : (
            <span />
          )}
          {trailing && <div className="shrink-0">{trailing}</div>}
        </div>
      )}
      <div className="m3-seg-list">{children}</div>
    </section>
  );
};

/**
 * M3 Expressive Segmented List 条目（纯净无框线性前置图标 + 零硬边 + 涟漪反馈）
 */
export const M3SegmentedListItem: React.FC<{
  leadingIcon?: React.FC<{ className?: string }>;
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  showChevron?: boolean;
  active?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}> = ({
  leadingIcon: LeadingIcon,
  leading,
  title,
  subtitle,
  trailing,
  showChevron = false,
  active = false,
  disabled = false,
  onClick,
  className = '',
}) => {
  const { ripples, onPointerDown } = useM3Ripple();
  const baseCls = `m3-seg-item min-h-[60px] px-4 py-3 flex items-center gap-4 text-left w-full transition-colors duration-200 ease-m3 ${
    active ? 'bg-secondaryContainer text-onSecondaryContainer' : ''
  } ${onClick ? 'm3-state disabled:opacity-50' : ''} ${className}`;

  const inner = (
    <>
      {onClick && <M3RippleLayer ripples={ripples} />}
      {LeadingIcon ? (
        <LeadingIcon
          className={`relative z-10 w-[22px] h-[22px] shrink-0 ${
            active ? 'text-onSecondaryContainer' : 'text-onSurfaceVariant'
          }`}
        />
      ) : leading ? (
        <div className="relative z-10 shrink-0 flex items-center justify-center">{leading}</div>
      ) : null}
      <div className="relative z-10 min-w-0 flex-1">
        <div
          className={`text-[15px] font-medium leading-snug ${
            active ? 'text-onSecondaryContainer font-semibold' : 'text-onSurface'
          }`}
        >
          {title}
        </div>
        {subtitle && (
          <div
            className={`text-[13px] leading-snug mt-0.5 line-clamp-2 ${
              active ? 'text-onSecondaryContainer/80' : 'text-onSurfaceVariant'
            }`}
          >
            {subtitle}
          </div>
        )}
      </div>
      {trailing && (
        <div
          className={`relative z-10 shrink-0 flex items-center gap-1.5 text-[13px] ${
            active ? 'text-onSecondaryContainer' : 'text-onSurfaceVariant'
          }`}
        >
          {trailing}
        </div>
      )}
      {showChevron && (
        <ChevronRight
          className={`relative z-10 w-5 h-5 shrink-0 ${
            active ? 'text-onSecondaryContainer' : 'text-onSurfaceVariant'
          }`}
        />
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        disabled={disabled}
        onPointerDown={onPointerDown}
        onClick={onClick}
        className={baseCls}
      >
        {inner}
      </button>
    );
  }
  return <div className={baseCls}>{inner}</div>;
};

/**
 * M3 Expressive 连接式形态变形按钮组（选中项自动变为全圆角药丸）
 */
export function M3ConnectedButtonGroup<T extends string>({
  options,
  value,
  onChange,
  tone = 'secondary',
  stackIcon = false,
  className = '',
}: {
  options: Array<{ value: T; label: string; icon?: React.FC<{ className?: string }> }>;
  value: T;
  onChange: (val: T) => void;
  tone?: 'secondary' | 'primary';
  stackIcon?: boolean;
  className?: string;
}) {
  return (
    <div role="group" className={`flex gap-[2px] w-full ${className}`}>
      {options.map((opt, idx) => (
        <M3ConnectedButtonItem
          key={opt.value}
          option={opt}
          active={opt.value === value}
          isFirst={idx === 0}
          isLast={idx === options.length - 1}
          tone={tone}
          stackIcon={stackIcon}
          onClick={() => onChange(opt.value)}
        />
      ))}
    </div>
  );
}

function M3ConnectedButtonItem<T extends string>({
  option,
  active,
  isFirst,
  isLast,
  tone,
  stackIcon,
  onClick,
}: {
  option: { value: T; label: string; icon?: React.FC<{ className?: string }> };
  active: boolean;
  isFirst: boolean;
  isLast: boolean;
  tone: 'secondary' | 'primary';
  stackIcon: boolean;
  onClick: () => void;
}) {
  const { ripples, onPointerDown } = useM3Ripple();
  const Icon = option.icon;

  const shapeCls = active
    ? 'rounded-full'
    : isFirst && isLast
      ? 'rounded-full'
      : isFirst
        ? 'rounded-l-full rounded-r-[8px]'
        : isLast
          ? 'rounded-r-full rounded-l-[8px]'
          : 'rounded-[8px]';

  const colorCls = active
    ? tone === 'primary'
      ? 'bg-primary text-onPrimary font-semibold'
      : 'bg-secondaryContainer text-onSecondaryContainer font-semibold'
    : 'bg-surfaceContainerHigh text-onSurfaceVariant font-medium';

  return (
    <button
      type="button"
      aria-pressed={active}
      onPointerDown={onPointerDown}
      onClick={onClick}
      className={`flex-1 min-w-0 min-h-[48px] px-2.5 py-2 flex items-center justify-center m3-state transition-[border-radius,background-color,color] duration-300 ease-m3-spring ${
        stackIcon ? 'flex-col gap-1' : 'gap-1.5'
      } ${shapeCls} ${colorCls}`}
    >
      <M3RippleLayer ripples={ripples} />
      {Icon && <Icon className="relative z-10 w-[18px] h-[18px] shrink-0" />}
      <span
        className={`relative z-10 leading-tight text-center truncate max-w-full ${
          stackIcon ? 'text-[11px]' : 'text-[13px]'
        }`}
      >
        {option.label}
      </span>
    </button>
  );
}

/**
 * M3 Modal Bottom Sheet（顶部 32×4 拖拽条置于 48px 热区内，支持跟手下拉手势与 Android 边缘滑返关闭）
 */
export const M3ModalBottomSheet: React.FC<{
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  children: React.ReactNode;
  maxWidthClass?: string;
}> = ({
  open,
  onClose,
  title,
  leading,
  trailing,
  children,
  maxWidthClass = 'sm:max-w-lg',
}) => {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeRipple = useM3Ripple();

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startY: number;
    startTime: number;
    lastY: number;
    lastTime: number;
  }>({
    active: false,
    pointerId: -1,
    startY: 0,
    startTime: 0,
    lastY: 0,
    lastTime: 0,
  });

  useEffect(() => {
    if (open) {
      setMounted(true);
      setDragY(0);
      setDragging(false);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setVisible(false);
    setDragging(false);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setDragY(0);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return registerBackHandler(80, () => {
      onCloseRef.current();
      return true;
    });
  }, [open]);

  if (!mounted || typeof document === 'undefined') return null;

  const handleDragPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const now = Date.now();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startTime: now,
      lastY: e.clientY,
      lastTime: now,
    };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    const nextY = Math.max(0, e.clientY - st.startY);
    st.lastY = e.clientY;
    st.lastTime = Date.now();
    setDragY(nextY);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const st = dragRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    st.active = false;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (cancelled) {
      setDragY(0);
      return;
    }
    const delta = Math.max(0, e.clientY - st.startY);
    const elapsedTotal = Math.max(1, Date.now() - st.startTime);
    const recentElapsed = Math.max(1, Date.now() - st.lastTime);
    const recentVelocity = (e.clientY - st.lastY) / recentElapsed;
    const avgVelocity = delta / elapsedTotal;
    const velocity = Math.max(recentVelocity, avgVelocity);

    if (delta > 88 || (delta > 24 && velocity > 0.6)) {
      setDragY(0);
      onCloseRef.current();
    } else {
      setDragY(0);
    }
  };

  const dialogLabel = typeof title === 'string' ? title : '弹出面板';
  const showHeader = title !== undefined || leading !== undefined || trailing !== undefined;
  const resolvedLeading =
    leading !== undefined ? (
      leading
    ) : (
      <button
        type="button"
        onPointerDown={closeRipple.onPointerDown}
        onClick={onClose}
        aria-label="关闭弹窗"
        className="m3-icon-btn text-onSurfaceVariant shrink-0"
      >
        <M3RippleLayer ripples={closeRipple.ripples} />
        <X className="relative z-10 w-5 h-5" />
      </button>
    );

  const sheetTransform = dragging
    ? `translate3d(0, ${dragY}px, 0)`
    : visible
      ? 'translate3d(0, 0, 0)'
      : 'translate3d(0, 100%, 0)';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={dialogLabel}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 transition-colors duration-250 ease-m3 ${
        visible ? 'bg-black/50' : 'bg-black/0 pointer-events-none'
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ transform: sheetTransform }}
        className={`w-full ${maxWidthClass} max-h-[88dvh] flex flex-col rounded-t-[28px] sm:rounded-[28px] bg-surfaceContainerLow text-onSurface safe-pb overflow-hidden will-change-transform ${
          dragging ? 'transition-none' : 'transition-[transform,opacity] duration-300 ease-m3'
        } ${visible ? 'opacity-100' : 'opacity-0'}`}
      >
        {/* 顶部 48px 热区拖拽条（32×4px） */}
        <div
          onPointerDown={handleDragPointerDown}
          onPointerMove={handleDragPointerMove}
          onPointerUp={(e) => finishDrag(e, false)}
          onPointerCancel={(e) => finishDrag(e, true)}
          aria-hidden="true"
          className="h-12 w-full flex items-center justify-center shrink-0 touch-none cursor-grab active:cursor-grabbing"
        >
          <div className="w-8 h-1 rounded-full bg-onSurfaceVariant/40" />
        </div>

        {showHeader && (
          <div className="px-2 sm:px-3 pb-2 flex items-center justify-between gap-2 shrink-0">
            <div className="shrink-0 flex items-center min-w-[48px]">{resolvedLeading}</div>
            {title !== undefined && (
              <h3 className="text-[18px] font-semibold text-onSurface truncate text-center flex-1">
                {title}
              </h3>
            )}
            <div className="shrink-0 flex items-center justify-end min-w-[48px] pr-1">
              {trailing ?? null}
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-5 pt-2 pb-6">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
};

/**
 * M3 原生 Switch（48×48 热区，52×32 轨道，选中内嵌 Check）
 */
export const M3Switch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}> = ({ checked, onChange, disabled = false, ariaLabel }) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className="inline-flex items-center justify-center min-w-[48px] min-h-[48px] shrink-0 rounded-full focus:outline-none disabled:opacity-50"
    >
      <span
        className={`relative block w-[52px] h-[32px] rounded-full border-2 transition-colors duration-200 ease-m3 ${
          checked
            ? 'bg-primary border-primary'
            : 'bg-surfaceContainerHighest border-outline'
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute top-1/2 -translate-y-1/2 rounded-full transition-[left,width,height,background-color] duration-200 ease-m3-spring flex items-center justify-center ${
            checked
              ? 'w-6 h-6 bg-onPrimary left-[22px]'
              : 'w-4 h-4 bg-outline left-[6px]'
          }`}
        >
          {checked && <Check className="w-3.5 h-3.5 text-primary stroke-[3]" />}
        </span>
      </span>
    </button>
  );
};

/* ==================== Expressive 形状、分布条、侧栏与子页转场 ==================== */

function buildScallopPath(
  lobes: number,
  baseR: number,
  amp: number,
  phaseOffset = 0,
  samples = 96,
): string {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < samples; i += 1) {
    const theta = (i / samples) * Math.PI * 2;
    const r = baseR + amp * Math.cos(lobes * (theta + phaseOffset));
    pts.push({
      x: 50 + r * Math.cos(theta),
      y: 50 + r * Math.sin(theta),
    });
  }
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  const firstMid = mid(pts[samples - 1], pts[0]);
  const cmds: string[] = [`M ${firstMid.x.toFixed(2)} ${firstMid.y.toFixed(2)}`];
  for (let i = 0; i < samples; i += 1) {
    const curr = pts[i];
    const next = pts[(i + 1) % samples];
    const m = mid(curr, next);
    cmds.push(`Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${m.x.toFixed(2)} ${m.y.toFixed(2)}`);
  }
  cmds.push('Z');
  return cmds.join(' ');
}

const SCALLOP_PATHS: Record<'scallop12' | 'scallop8' | 'clover4', string> = {
  scallop12: buildScallopPath(12, 45.2, 3.6, 0, 120),
  scallop8: buildScallopPath(8, 44.2, 4.5, 0, 96),
  clover4: buildScallopPath(4, 41.2, 7.6, Math.PI / 4, 80),
};

/**
 * Material 3 Expressive 波浪徽章/四叶草底托（极坐标余弦调制平滑闭环 SVG）
 */
export const ExpressiveScallopBadge: React.FC<{
  variant?: 'scallop12' | 'scallop8' | 'clover4';
  size?: number;
  fillClassName?: string;
  iconClassName?: string;
  className?: string;
  children: React.ReactNode;
}> = ({
  variant = 'scallop12',
  size = 56,
  fillClassName = 'text-primaryContainer',
  iconClassName = 'text-onPrimaryContainer',
  className = '',
  children,
}) => {
  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${fillClassName} ${className}`}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true" className="absolute inset-0 w-full h-full">
        <path d={SCALLOP_PATHS[variant]} fill="currentColor" />
      </svg>
      <span className={`relative z-10 inline-flex items-center justify-center ${iconClassName}`}>
        {children}
      </span>
    </div>
  );
};

export interface PrismCapsuleSegment {
  id: string;
  value: number;
  colorClass: string;
  label: string;
  displayValue: string;
}

/**
 * 多段圆角胶囊分布进度条（无边框纯 Tonal 轨道）
 */
export const PrismCapsuleBar: React.FC<{
  segments: PrismCapsuleSegment[];
  heightClass?: string;
  className?: string;
}> = ({ segments, heightClass = 'h-3', className = '' }) => {
  const total = segments.reduce((acc, s) => acc + Math.max(0, s.value), 0);

  return (
    <div className={`space-y-2.5 ${className}`}>
      <div
        className={`w-full ${heightClass} rounded-full bg-surfaceContainerHighest p-0.5 flex items-center gap-1 overflow-hidden`}
      >
        {total === 0 ? (
          <div className="h-full w-full rounded-full bg-surfaceContainerHigh" />
        ) : (
          segments
            .filter((s) => s.value > 0)
            .map((s) => {
              const pct = (Math.max(0, s.value) / total) * 100;
              return (
                <div
                  key={s.id}
                  title={`${s.label}: ${s.displayValue}`}
                  className={`h-full rounded-full transition-all duration-300 ease-m3 ${s.colorClass}`}
                  style={{ width: `${pct}%`, minWidth: '8px' }}
                />
              );
            })
        )}
      </div>

      <div className="flex items-center flex-wrap gap-x-4 gap-y-1.5">
        {segments.map((s) => (
          <div key={s.id} className="inline-flex items-center gap-1.5 text-[12px]">
            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${s.colorClass}`} />
            <span className="text-onSurfaceVariant">{s.label}</span>
            <span className="font-semibold text-onSurface tabular-nums">{s.displayValue}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

/**
 * 平板/横屏左侧栏（M3 Navigation Rail 风格，纯 Tonal surfaceContainer 无右边框线）
 */
export function PrismSidebar<T extends string>({
  items,
  activeId,
  expanded,
  canToggle,
  footerLabel,
  onToggleExpand,
  onSelect,
}: {
  items: PrismNavItem<T>[];
  activeId: T;
  expanded: boolean;
  canToggle: boolean;
  footerLabel: string;
  onToggleExpand: () => void;
  onSelect: (id: T) => void;
}) {
  return (
    <aside
      className={`no-print shrink-0 h-full bg-surfaceContainer flex flex-col justify-between py-3 px-2.5 safe-pl transition-[width] duration-250 ease-m3 ${
        expanded ? 'w-[220px]' : 'w-[80px]'
      }`}
    >
      <div className="space-y-4">
        <div
          className={`flex items-center gap-3 px-1.5 py-1 ${
            expanded ? 'justify-start' : 'justify-center'
          }`}
        >
          <button
            type="button"
            onClick={() => canToggle && onToggleExpand()}
            className={`w-12 h-12 rounded-[16px] shrink-0 flex items-center justify-center m3-state overflow-hidden ${
              canToggle ? 'bg-surfaceContainerHigh text-onSurface' : ''
            }`}
            title={canToggle ? '折叠/展开导航栏' : '沪英研习'}
            aria-label={canToggle ? '折叠/展开导航栏' : '沪英研习'}
          >
            {canToggle ? (
              <Menu className="w-5 h-5" />
            ) : (
              <img
                src={appIconUrl}
                alt="沪英研习"
                className="w-10 h-10 object-cover rounded-[12px]"
              />
            )}
          </button>
          {expanded && (
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={appIconUrl}
                alt="沪英研习"
                className="w-8 h-8 rounded-[10px] shrink-0 object-cover"
              />
              <div className="min-w-0">
                <div className="text-[14px] font-bold truncate leading-tight text-onSurface">
                  沪英研习
                </div>
                <div className="text-[11px] text-onSurfaceVariant truncate">上海高考英语</div>
              </div>
            </div>
          )}
        </div>

        <nav aria-label="主导航" className="space-y-1.5">
          {items.map((item) => (
            <PrismSidebarItem
              key={item.id}
              item={item}
              active={item.id === activeId}
              expanded={expanded}
              onClick={() => onSelect(item.id)}
            />
          ))}
        </nav>
      </div>

      <div className="px-1 py-1 text-center">
        <span className="inline-block px-3 py-1.5 rounded-full bg-surfaceContainerHigh text-[11px] font-medium text-onSurfaceVariant truncate max-w-full">
          {footerLabel}
        </span>
      </div>
    </aside>
  );
}

function PrismSidebarItem<T extends string>({
  item,
  active,
  expanded,
  onClick,
}: {
  item: PrismNavItem<T>;
  active: boolean;
  expanded: boolean;
  onClick: () => void;
}) {
  const { ripples, onPointerDown } = useM3Ripple();
  const Icon = active && item.activeIcon ? item.activeIcon : item.icon;

  return (
    <button
      type="button"
      onPointerDown={onPointerDown}
      onClick={onClick}
      title={item.label}
      aria-current={active ? 'page' : undefined}
      className={`relative w-full min-h-[48px] rounded-full flex items-center m3-state transition-colors duration-200 ease-m3 ${
        expanded ? 'px-4 gap-3 justify-start' : 'justify-center'
      } ${
        active
          ? 'bg-secondaryContainer text-onSecondaryContainer font-semibold'
          : 'text-onSurfaceVariant hover:text-onSurface'
      }`}
    >
      <M3RippleLayer ripples={ripples} />
      <span className="relative z-10 inline-flex items-center justify-center shrink-0">
        <Icon
          strokeWidth={active ? 2.4 : 1.8}
          fill={active && !item.activeIcon ? 'currentColor' : 'none'}
          fillOpacity={active && !item.activeIcon ? 0.18 : 0}
          className="w-5 h-5"
        />
        {!expanded && Boolean(item.badgeCount && item.badgeCount > 0) && (
          <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-error text-onError text-[10px] font-bold flex items-center justify-center leading-none tabular-nums">
            {item.badgeCount! > 99 ? '99+' : item.badgeCount}
          </span>
        )}
      </span>
      {expanded && (
        <span className="relative z-10 text-[14px] truncate flex-1 text-left">
          {item.label}
        </span>
      )}
      {expanded && Boolean(item.badgeCount && item.badgeCount > 0) && (
        <span className="relative z-10 min-w-[20px] h-5 px-1.5 rounded-full bg-error text-onError text-[11px] font-bold inline-flex items-center justify-center tabular-nums">
          {item.badgeCount! > 99 ? '99+' : item.badgeCount}
        </span>
      )}
    </button>
  );
}

/**
 * 二级/三级页面钻取动画容器
 */
export const PrismSubpageView: React.FC<{
  viewKey: string;
  direction?: 'push' | 'pop' | 'none';
  children: React.ReactNode;
  className?: string;
}> = ({ viewKey, direction = 'push', children, className = '' }) => {
  const animCls =
    direction === 'none'
      ? ''
      : direction === 'push'
        ? 'anim-subpage-push'
        : 'anim-subpage-pop';
  return (
    <div key={viewKey} className={`${animCls} ${className}`.trim()}>
      {children}
    </div>
  );
};

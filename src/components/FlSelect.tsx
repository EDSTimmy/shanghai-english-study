import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { M3RippleLayer, useM3Ripple } from './M3Ripple';
import { M3ModalBottomSheet, M3SegmentedList, M3SegmentedListItem } from './PrismUI';

export interface FlSelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface FlSelectProps {
  value: string;
  options: FlSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  title?: string;
  leadingIcon?: React.ReactNode;
  searchable?: boolean;
  className?: string;
}

/**
 * Material 3 Expressive 选择器：触发器打开原生手感 M3ModalBottomSheet + Segmented List
 */
export const FlSelect: React.FC<FlSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = '请选择',
  title,
  leadingIcon,
  searchable = false,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const triggerRipple = useM3Ripple();

  const selected = useMemo(
    () => options.find((o) => o.value === value),
    [options, value],
  );

  const filtered = useMemo(() => {
    if (!searchable || !query.trim()) return options;
    const kw = query.trim().toLowerCase();
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(kw) ||
        o.value.toLowerCase().includes(kw) ||
        (o.hint?.toLowerCase().includes(kw) ?? false),
    );
  }, [options, searchable, query]);

  const handleClose = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <div className={className}>
      <button
        type="button"
        onPointerDown={triggerRipple.onPointerDown}
        onClick={() => setOpen(true)}
        className="w-full min-h-[48px] rounded-[16px] bg-surfaceContainerHigh text-onSurface px-4 py-2.5 text-sm flex items-center justify-between gap-2 text-left m3-state"
      >
        <M3RippleLayer ripples={triggerRipple.ripples} />
        <span className="relative z-10 flex items-center gap-2.5 min-w-0 flex-1">
          {leadingIcon && <span className="shrink-0 text-onSurfaceVariant">{leadingIcon}</span>}
          <span className={`truncate ${selected ? 'text-onSurface font-medium' : 'text-onSurfaceVariant'}`}>
            {selected?.label ?? placeholder}
          </span>
        </span>
        <ChevronDown className="relative z-10 w-5 h-5 text-onSurfaceVariant shrink-0" />
      </button>

      <M3ModalBottomSheet
        open={open}
        onClose={handleClose}
        title={title || placeholder || '请选择'}
      >
        <div className="space-y-3">
          {searchable && (
            <div className="h-12 rounded-full bg-surfaceContainerHigh px-4 flex items-center gap-3">
              <Search className="w-5 h-5 text-onSurfaceVariant shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入关键字搜索..."
                className="w-full bg-transparent text-sm text-onSurface placeholder:text-onSurfaceVariant focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className="w-8 h-8 rounded-full inline-flex items-center justify-center text-onSurfaceVariant m3-state"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {filtered.length === 0 ? (
            <div className="rounded-[24px] bg-surfaceContainer py-8 px-4 text-center text-[13px] text-onSurfaceVariant">
              无匹配项
            </div>
          ) : (
            <M3SegmentedList>
              {filtered.map((opt) => {
                const active = opt.value === value;
                return (
                  <M3SegmentedListItem
                    key={opt.value}
                    active={active}
                    title={opt.label}
                    subtitle={opt.hint}
                    trailing={
                      active ? (
                        <Check className="w-5 h-5 text-onSecondaryContainer shrink-0" />
                      ) : null
                    }
                    onClick={() => {
                      onChange(opt.value);
                      handleClose();
                    }}
                  />
                );
              })}
            </M3SegmentedList>
          )}
        </div>
      </M3ModalBottomSheet>
    </div>
  );
};

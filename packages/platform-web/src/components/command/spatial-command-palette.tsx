// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useMemo, useRef, useState } from 'react';
import { RovingTabindexEngine } from '@lexsank/core-a11y';
import type { FocusableItemDescriptor } from '@lexsank/core-a11y';
import { FocusTrapPortal } from '../../primitives/focus-trap-portal.js';
import { SpatialSurface } from '../../primitives/spatial-surface.js';
import { cn } from '../../utils/cn.js';

export interface CommandItem {
  readonly id: string;
  readonly label: string;
  readonly shortcut?: string;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}

export interface SpatialCommandPaletteProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly items: ReadonlyArray<CommandItem>;
  readonly placeholder?: string;
}

export function SpatialCommandPalette({
  open,
  onOpenChange,
  items,
  placeholder = 'Buscar comando...',
}: SpatialCommandPaletteProps): React.ReactElement | null {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const isComposingRef = useRef(false);
  const [query, setQuery] = useState('');
  const [focusedId, setFocusedId] = useState<string | null>(items[0]?.id ?? null);

  const roving = useMemo(
    () =>
      new RovingTabindexEngine({
        orientation: 'vertical',
        activationMode: 'manual',
        loop: true,
        enableTypeahead: false,
      }),
    []
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.label.toLowerCase().includes(q));
  }, [items, query]);

  const descriptors: ReadonlyArray<FocusableItemDescriptor> = useMemo(
    () =>
      filtered.map((item) => ({
        id: item.id,
        disabled: Boolean(item.disabled),
        textValue: item.label,
      })),
    [filtered]
  );

  if (!open) return null;

  const activeId =
    focusedId && filtered.some((i) => i.id === focusedId && !i.disabled)
      ? focusedId
      : (filtered.find((i) => !i.disabled)?.id ?? null);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    // Pause keyboard activation while IME character composition is active
    if (isComposingRef.current || e.nativeEvent.isComposing) return;
    const res = roving.handleKeyDown(e.key, descriptors, activeId);
    if (!res.handled || !res.nextFocusedId) return;
    e.preventDefault();
    setFocusedId(res.nextFocusedId);
    if (res.shouldActivate) {
      const target = filtered.find((i) => i.id === res.nextFocusedId);
      if (target && !target.disabled) {
        target.onSelect();
        onOpenChange(false);
      }
    }
  };

  return (
    <FocusTrapPortal
      trapId="spatial-command-palette"
      active={open}
      containerRef={surfaceRef}
      onEscapeKeyDown={() => onOpenChange(false)}
    >
      <div className="fixed inset-0 z-50 flex justify-center pt-[18vh] px-4">
        <div
          onClick={() => onOpenChange(false)}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm"
        />
        <SpatialSurface
          ref={surfaceRef}
          elevation="top"
          interactiveLight
          role="dialog"
          aria-modal="true"
          aria-label="Paleta de comandos"
          onKeyDown={handleKeyDown}
          className="z-10 h-fit w-full max-w-[580px] p-2"
        >
          <input
            type="text"
            aria-label="Filtrar comandos"
            value={query}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              setQuery(e.currentTarget.value);
            }}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            className="w-full rounded-lg bg-transparent px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 outline-none border-b border-white/[0.08]"
          />
          <ul role="listbox" className="mt-1.5 flex max-h-72 flex-col gap-0.5 overflow-y-auto">
            {filtered.map((item) => {
              const isActive = item.id === activeId;
              return (
                <li
                  key={item.id}
                  role="option"
                  aria-selected={isActive}
                  aria-disabled={item.disabled || undefined}
                  onClick={() => {
                    if (item.disabled) return;
                    item.onSelect();
                    onOpenChange(false);
                  }}
                  className={cn(
                    'relative flex cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-sm text-zinc-200 transition-colors',
                    isActive && 'bg-white/[0.08] text-white before:absolute before:left-0 before:inset-y-1 before:w-[3px] before:rounded-full before:bg-[var(--color-accent-primary-focus-ring)]',
                    item.disabled && 'opacity-45 cursor-not-allowed'
                  )}
                >
                  <span>{item.label}</span>
                  {item.shortcut && (
                    <kbd className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] text-zinc-400">
                      {item.shortcut}
                    </kbd>
                  )}
                </li>
              );
            })}
          </ul>
        </SpatialSurface>
      </div>
    </FocusTrapPortal>
  );
}

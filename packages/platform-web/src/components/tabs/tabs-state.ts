// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { createContext, useContext } from 'react';
import type { MutableRefObject } from 'react';
import type { DomainEvent, ReactiveBus } from '@lexsank/core-bus';
import type { RovingTabindexEngine, FocusableItemDescriptor } from '@lexsank/core-a11y';

export interface TabsState {
  readonly selectedId: string;
  readonly focusedId: string;
  readonly items: ReadonlyArray<FocusableItemDescriptor>;
}

export type TabsEvent =
  | DomainEvent<'REGISTER_TAB', FocusableItemDescriptor>
  | DomainEvent<'UNREGISTER_TAB', { readonly id: string }>
  | DomainEvent<'SELECT_TAB', { readonly id: string }>
  | DomainEvent<'FOCUS_TAB', { readonly id: string }>;

export function tabsReducer(state: Readonly<TabsState>, event: TabsEvent): TabsState {
  switch (event.type) {
    case 'REGISTER_TAB': {
      if (state.items.some((i) => i.id === event.payload.id)) return state;
      return { ...state, items: [...state.items, event.payload] };
    }
    case 'UNREGISTER_TAB': {
      return { ...state, items: state.items.filter((i) => i.id !== event.payload.id) };
    }
    case 'SELECT_TAB': {
      if (state.selectedId === event.payload.id && state.focusedId === event.payload.id) return state;
      return { ...state, selectedId: event.payload.id, focusedId: event.payload.id };
    }
    case 'FOCUS_TAB': {
      if (state.focusedId === event.payload.id) return state;
      return { ...state, focusedId: event.payload.id };
    }
  }
}

export interface TabsContextValue {
  readonly bus: ReactiveBus<TabsState, TabsEvent>;
  readonly rovingEngine: RovingTabindexEngine;
  readonly triggerRefs: MutableRefObject<Map<string, HTMLButtonElement>>;
}

export const TabsContext = createContext<TabsContextValue | null>(null);

export function useTabsContext(): TabsContextValue {
  const ctx = useContext(TabsContext);
  if (!ctx) {
    throw new Error('SpatialTabs subcomponents must be rendered inside <SpatialTabs>');
  }
  return ctx;
}

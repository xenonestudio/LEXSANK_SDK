// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useEffect, useMemo, useRef } from 'react';
import { ReactiveBus } from '@lexsank/core-bus';
import { RovingTabindexEngine } from '@lexsank/core-a11y';
import { cn } from '../../utils/cn.js';
import { TabsContext, tabsReducer } from './tabs-state.js';
import type { TabsEvent, TabsState } from './tabs-state.js';

export { SpatialTabsList } from './tabs-list.js';
export { SpatialTabsTrigger, SpatialTabsPanel } from './tabs-trigger.js';

export interface SpatialTabsProps {
  readonly defaultValue: string;
  readonly activationMode?: 'automatic' | 'manual';
  readonly orientation?: 'horizontal' | 'vertical';
  readonly children: React.ReactNode;
  readonly className?: string;
}

export function SpatialTabs({
  defaultValue,
  activationMode = 'automatic',
  orientation = 'horizontal',
  children,
  className,
}: SpatialTabsProps): React.ReactElement {
  const triggerRefs = useRef(new Map<string, HTMLButtonElement>());

  const bus = useMemo(
    () =>
      new ReactiveBus<TabsState, TabsEvent>({
        name: 'SpatialTabs',
        initialState: { selectedId: defaultValue, focusedId: defaultValue, items: [] },
        reducer: tabsReducer,
      }),
    [defaultValue]
  );

  const rovingEngine = useMemo(
    () =>
      new RovingTabindexEngine({
        orientation,
        activationMode,
        loop: true,
        enableTypeahead: false,
      }),
    [orientation, activationMode]
  );

  useEffect(() => () => bus.dispose(), [bus]);

  const ctx = useMemo(() => ({ bus, rovingEngine, triggerRefs }), [bus, rovingEngine]);

  return (
    <TabsContext.Provider value={ctx}>
      <div className={cn('flex flex-col gap-3', className)}>{children}</div>
    </TabsContext.Provider>
  );
}

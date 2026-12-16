// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { useCallback, useSyncExternalStore } from 'react';
import type { AnyDomainEvent, EqualityFn, ReactiveBus, Selector } from '@lexsank/core-bus';

export function useBusSelector<TState extends object, TEvent extends AnyDomainEvent, TSlice>(
  bus: ReactiveBus<TState, TEvent>,
  selector: Selector<TState, TSlice>,
  equalityFn: EqualityFn<TSlice> = Object.is
): TSlice {
  const subscribe = useCallback(
    (onStoreChange: () => void) => bus.select(selector, () => onStoreChange(), equalityFn),
    [bus, selector, equalityFn]
  );

  const getSnapshot = useCallback(() => selector(bus.getSnapshot()), [bus, selector]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

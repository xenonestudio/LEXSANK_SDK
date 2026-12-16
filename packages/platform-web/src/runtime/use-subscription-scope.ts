// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { useEffect, useRef } from 'react';
import { SubscriptionScope } from '@lexsank/core-bus';

export function useSubscriptionScope(): SubscriptionScope {
  const scopeRef = useRef<SubscriptionScope | null>(null);
  if (scopeRef.current === null || scopeRef.current.disposed) {
    scopeRef.current = new SubscriptionScope();
  }

  useEffect(() => {
    const scope = scopeRef.current;
    return () => {
      scope?.dispose();
    };
  }, []);

  return scopeRef.current;
}

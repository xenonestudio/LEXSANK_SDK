// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import { useCallback, useRef, useState } from 'react';

export interface UseControllableStateOptions<T> {
  readonly value?: T;
  readonly defaultValue: T;
  readonly onChange?: (next: T) => void;
}

/**
 * Unified Controlled / Uncontrolled state hook preventing infinite sync loops.
 */
export function useControllableState<T>(
  options: UseControllableStateOptions<T>
): readonly [T, (next: T) => void] {
  const { value, defaultValue, onChange } = options;
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<T>(defaultValue);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const current = isControlled ? value : internalValue;

  const setValue = useCallback(
    (next: T) => {
      if (!isControlled) {
        setInternalValue(next);
      }
      onChangeRef.current?.(next);
    },
    [isControlled]
  );

  return [current, setValue] as const;
}

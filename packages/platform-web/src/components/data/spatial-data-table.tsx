// LexSank - lexsank@lexsank.xyz - http://lexsank.xyz
// Creado: 2026-12-15 | Editado: 2026-12-15

import React, { useMemo, useState } from 'react';
import { SpatialCheckbox } from '../checkbox/spatial-checkbox.js';
import { cn } from '../../utils/cn.js';

export interface DataTableColumn<T> {
  readonly key: string;
  readonly header: string;
  readonly numeric?: boolean;
  readonly sortable?: boolean;
  readonly render: (row: T) => React.ReactNode;
  readonly sortValue?: (row: T) => string | number;
}

export interface SpatialDataTableProps<T> {
  readonly rows: ReadonlyArray<T>;
  readonly getRowId: (row: T) => string;
  readonly columns: ReadonlyArray<DataTableColumn<T>>;
  readonly selectable?: boolean;
  readonly bulkActions?: (selectedIds: ReadonlyArray<string>) => React.ReactNode;
  readonly className?: string;
}

export function SpatialDataTable<T>({
  rows,
  getRowId,
  columns,
  selectable = false,
  bulkActions,
  className,
}: SpatialDataTableProps<T>): React.ReactElement {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const getter = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rows, columns, sortKey, sortDir]);

  const toggleSort = (key: string): void => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const toggleRow = (id: string, checked: boolean): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const allSelected = rows.length > 0 && selectedIds.size === rows.length;
  const someSelected = selectedIds.size > 0 && selectedIds.size < rows.length;

  return (
    <div className={cn('relative overflow-hidden rounded-2xl sdk-surface-raised', className)}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 sdk-surface-floating">
            <tr className="border-b border-white/[0.05]">
              {selectable && (
                <th className="w-10 px-3 py-2.5">
                  <SpatialCheckbox
                    aria-label="Seleccionar todas las filas"
                    checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                    onCheckedChange={(checked) => {
                      setSelectedIds(checked ? new Set(rows.map(getRowId)) : new Set());
                    }}
                  />
                </th>
              )}
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    aria-sort={isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className={cn(
                      'px-4 py-2.5 sdk-type-overline text-zinc-400',
                      col.numeric && 'text-right'
                    )}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className="inline-flex items-center gap-1 hover:text-white sdk-focus-ring rounded"
                      >
                        <span>{col.header}</span>
                        {isSorted && <span aria-hidden="true">{sortDir === 'asc' ? '↑' : '↓'}</span>}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => {
              const id = getRowId(row);
              const isSelected = selectedIds.has(id);
              return (
                <tr
                  key={id}
                  data-selected={isSelected ? 'true' : undefined}
                  className="border-b border-white/[0.05] last:border-b-0 transition-colors hover:bg-white/[0.03]"
                >
                  {selectable && (
                    <td className="px-3 py-2.5">
                      <SpatialCheckbox
                        aria-label={`Seleccionar fila ${id}`}
                        checked={isSelected}
                        onCheckedChange={(checked) => toggleRow(id, checked)}
                      />
                    </td>
                  )}
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        'px-4 py-2.5 sdk-type-body text-zinc-200',
                        col.numeric && 'text-right font-mono [font-variant-numeric:tabular-nums]'
                      )}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {selectable && selectedIds.size > 0 && (
        <div
          role="region"
          aria-label="Acciones masivas"
          className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full px-4 py-2 sdk-surface-top sdk-material-grain"
        >
          <span className="font-mono text-xs text-white [font-variant-numeric:tabular-nums]">
            {selectedIds.size} seleccionados
          </span>
          {bulkActions?.(Array.from(selectedIds))}
        </div>
      )}
    </div>
  );
}

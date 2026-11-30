'use client';

import { Pagination } from '@heroui/react';
import { SelectField } from './index';

export const PAGE_SIZES = [10, 20, 30, 40, 50] as const;

export type PageItem = number | 'gap';

/** Page numbers to show: always first and last, the current page and its neighbours, gaps between. */
export function pageList(current: number, totalPages: number): PageItem[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const keep = new Set([1, totalPages, current - 1, current, current + 1].filter((p) => p >= 1 && p <= totalPages));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: PageItem[] = [];
  for (const p of sorted) {
    const prev = out.at(-1);
    if (typeof prev === 'number' && p - prev > 1) out.push('gap');
    out.push(p);
  }
  return out;
}

export function Pager({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  /** When given, a "Rows per page" dropdown offers PAGE_SIZES. */
  onPageSizeChange?: (size: number) => void;
}) {
  // Nothing to page or resize when everything fits in the smallest page.
  if (total <= PAGE_SIZES[0]) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <Pagination className="mt-4 flex-wrap justify-between gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <Pagination.Summary>{`Showing ${first}–${last} of ${total}`}</Pagination.Summary>
        {onPageSizeChange && (
          <div className="flex items-center gap-2 text-sm text-muted">
            <span aria-hidden>Rows per page</span>
            <SelectField
              hideLabel
              label="Rows per page"
              value={String(pageSize)}
              onChange={(v) => onPageSizeChange(Number(v))}
              options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))}
              className="w-20"
            />
          </div>
        )}
      </div>
      {totalPages > 1 && (
        <Pagination.Content>
          <Pagination.Item>
            <Pagination.Previous isDisabled={page <= 1} onPress={() => onPageChange(page - 1)}>
              <Pagination.PreviousIcon />
              <span>Previous</span>
            </Pagination.Previous>
          </Pagination.Item>
          {pageList(page, totalPages).map((p, i) =>
            p === 'gap' ? (
              <Pagination.Item key={`gap-${i}`}>
                <Pagination.Ellipsis />
              </Pagination.Item>
            ) : (
              <Pagination.Item key={p}>
                <Pagination.Link isActive={p === page} onPress={() => onPageChange(p)} aria-label={String(p)}>
                  {p}
                </Pagination.Link>
              </Pagination.Item>
            ),
          )}
          <Pagination.Item>
            <Pagination.Next isDisabled={page >= totalPages} onPress={() => onPageChange(page + 1)}>
              <span>Next</span>
              <Pagination.NextIcon />
            </Pagination.Next>
          </Pagination.Item>
        </Pagination.Content>
      )}
    </Pagination>
  );
}

export interface SubcategoryLine {
  categoryId: string | null;
  group: string;
  name: string;
  kind: string;
  netCents: string;
}

export interface Summary {
  month: string;
  incomeCents: string;
  spendingCents: string;
  netCents: string;
  bySubcategory: SubcategoryLine[];
}

/** Plotting-only conversion: never display the result. */
export function plotValue(cents: string): number {
  return Number(cents) / 100;
}

export const SERIES_COLORS = [1, 2, 3, 4, 5, 6].map((n) => `var(--chart-${n})`);

/** Recharts tooltip styling that follows the light/dark theme variables in app/globals.css. */
export const TOOLTIP_PROPS = {
  contentStyle: {
    background: 'var(--chart-tooltip-bg)',
    border: '1px solid var(--chart-grid)',
    borderRadius: 8,
    color: 'var(--chart-text)',
  },
  itemStyle: { color: 'var(--chart-text)' },
  labelStyle: { color: 'var(--chart-text)' },
  cursor: { fill: 'var(--chart-grid)', fillOpacity: 0.3 },
} as const;

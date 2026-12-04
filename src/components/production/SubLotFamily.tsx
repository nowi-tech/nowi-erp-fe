import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import type { BatchStatus, FamilyLot, ProductionBatch } from '@/api/production';
import { statusLabel } from '@/lib/production';

const isDone = (s: BatchStatus) => s === 'completed' || s === 'dispatched';

/** "4 sub-lots · 2 done" — the root is not a sub-lot, so it is left out of both counts. */
export function familySummary(
  t: ReturnType<typeof useTranslation>['t'],
  lot: Pick<ProductionBatch, 'family'>,
): string | null {
  const subLots = (lot.family ?? []).slice(1);
  if (subLots.length === 0) return null;
  const done = subLots.filter((l) => isDone(l.status)).length;
  return subLots.length === 1
    ? t('admin.production.family.summaryOne', { defaultValue: '1 sub-lot · {{done}} done', done })
    : t('admin.production.family.summary', {
        defaultValue: '{{n}} sub-lots · {{done}} done',
        n: subLots.length,
        done,
      });
}

/** The rest of a lot's split family, nested under its board row. */
export default function SubLotFamily({
  lot,
  onOpen,
}: {
  lot: ProductionBatch;
  onOpen: (id: number) => void;
}) {
  const { t } = useTranslation();
  const rootId = lot.family[0]?.id;
  // Running lots first; the sort is stable, so each group keeps split order.
  const others = lot.family
    .filter((l) => l.id !== lot.id)
    .sort((a, b) => Number(isDone(a.status)) - Number(isDone(b.status)));
  const grid = 'grid grid-cols-[180px_180px_160px_80px] items-center gap-4 px-4';

  const row = (l: FamilyLot) => (
    <button
      key={l.id}
      type="button"
      onClick={() => onOpen(l.id)}
      className={`${grid} w-full border-t border-[var(--color-border)] py-2.5 text-left text-[13px] hover:bg-[var(--color-muted)]`}
    >
      <span className="min-w-0">
        <span className="block truncate font-mono text-[12px]">{l.batchNo}</span>
        {l.id === rootId && (
          <span className="text-[11px] text-[var(--color-muted-foreground)]">
            {t('admin.production.family.root', { defaultValue: 'Original lot' })}
          </span>
        )}
      </span>
      <span className="truncate text-[var(--color-muted-foreground)]">{l.tailorName ?? '—'}</span>
      <span>
        <Badge variant={l.status === 'on_hold' ? 'rework' : isDone(l.status) ? 'success' : 'outline'}>
          {statusLabel(t, l.status)}
        </Badge>
      </span>
      <span className="text-right font-semibold">{l.pieces.toLocaleString()}</span>
    </button>
  );

  return (
    // Indented card with an accent bar, so it reads as belonging to the row above.
    <div className="my-2 ml-12 mr-4 overflow-hidden rounded-[var(--radius-md)] border border-l-4 border-[var(--color-border)] border-l-[var(--color-primary)] bg-[var(--color-surface-2)]">
      <div
        className={`${grid} py-2 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--color-muted-foreground)]`}
      >
        <span>{t('admin.production.lot', { defaultValue: 'Lot' })}</span>
        <span>{t('admin.production.family.tailor', { defaultValue: 'Tailor' })}</span>
        <span>{t('admin.production.family.status', { defaultValue: 'Status' })}</span>
        <span className="text-right">{t('admin.production.family.pieces', { defaultValue: 'Pieces' })}</span>
      </div>
      {others.map(row)}
    </div>
  );
}

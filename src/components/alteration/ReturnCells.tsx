import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { TruncText } from '@/components/ui/trunc-text';
import { compactAge } from '@/components/styles/StyleQueueTable';
import { dayLabel, localISO } from '@/lib/date';
import { useAlterationLabels } from '@/lib/alteration';
import type { AlterationEntry, AlterationStatus } from '@/api/alteration';

/** A step this old and not finished turns amber. */
export const STALE_DAYS = 7;

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Brand · colour · name, minus a name that only repeats the style #. */
export function returnSubtitle(e: AlterationEntry): string {
  const ref = e.styleRef ?? e.entryNo;
  const name = e.name && !key(e.name).startsWith(key(ref)) && !key(ref).startsWith(key(e.name)) ? e.name : null;
  return [e.brandName, e.colourName, name].filter(Boolean).join(' · ');
}

/** Style # on top, {@link returnSubtitle} below. */
export function ReturnStyleCell({ e, onOpen }: { e: AlterationEntry; onOpen: () => void }) {
  const ref = e.styleRef ?? e.entryNo;
  return (
    <div className="min-w-0">
      <button
        type="button"
        title={ref}
        onClick={(ev) => {
          ev.stopPropagation();
          onOpen();
        }}
        className="block max-w-full truncate text-left font-mono text-[13px] text-[var(--color-primary)] hover:underline"
      >
        {ref}
      </button>
      <TruncText text={returnSubtitle(e)} className="text-[11px] text-[var(--color-muted-foreground)]" />
    </div>
  );
}

/** "L × 4  XL × 2" chips with the total in bold. `qty` picks which number each size shows. */
export function SizeChips({
  sizes,
  qty = (s) => s.qtyIn,
}: {
  sizes: AlterationEntry['sizes'];
  qty?: (s: AlterationEntry['sizes'][number]) => number;
}) {
  const { t } = useTranslation();
  const shown = sizes.filter((s) => qty(s) > 0);
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-[13px] font-semibold tabular-nums">
        {t('admin.alteration.pcs', { defaultValue: '{{n}} pcs', n: shown.reduce((a, s) => a + qty(s), 0) })}
      </span>
      {shown.map((s) => (
        <span
          key={s.sku}
          className="rounded-md border border-[var(--color-border)] px-1.5 py-px text-[11px] tabular-nums"
        >
          {s.size} <span className="text-[var(--color-muted-foreground)]">×</span> {qty(s)}
        </span>
      ))}
    </div>
  );
}

/** "Myntra · Customer return" on one line, the reference underneath when there is one. */
export function SourceCell({ e }: { e: AlterationEntry }) {
  const { sourceLabel, channelLabel } = useAlterationLabels();
  return (
    <div className="min-w-0">
      <TruncText
        text={[e.channel ? channelLabel(e.channel) : null, sourceLabel(e.source)].filter(Boolean).join(' · ')}
        className="text-[13px]"
      />
      {e.sourceRef && <TruncText text={e.sourceRef} className="font-mono text-[11px] text-[var(--color-muted-foreground)]" />}
    </div>
  );
}

/** "28 Nov · 5d"; amber once an unfinished step is {@link STALE_DAYS} old. */
export function AgeCell({ iso, open }: { iso: string | null; open: boolean }) {
  if (!iso) return <span className="text-[var(--color-muted-foreground)]">—</span>;
  const stale = open && Date.now() - new Date(iso).getTime() >= STALE_DAYS * 86_400_000;
  return (
    <span className={`whitespace-nowrap text-[13px] tabular-nums ${stale ? 'font-semibold text-amber-700' : ''}`}>
      {dayLabel(localISO(new Date(iso)))}
      <span className={stale ? '' : 'text-[var(--color-muted-foreground)]'}> · {compactAge(iso)}</span>
    </span>
  );
}

const VARIANT: Record<AlterationStatus, 'outline' | 'transit' | 'stitch' | 'ready' | 'rework' | 'warning' | 'success' | 'secondary'> = {
  received: 'outline',
  sent: 'transit',
  awaiting_qc: 'stitch',
  split: 'ready',
  in_alteration: 'rework',
  on_hold: 'warning',
  completed: 'success',
  cancelled: 'secondary',
};

export function ReturnStatusBadge({ status }: { status: AlterationStatus }) {
  const { statusLabel } = useAlterationLabels();
  return <Badge variant={VARIANT[status]}>{statusLabel(status)}</Badge>;
}

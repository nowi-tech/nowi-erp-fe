import type { useTranslation } from 'react-i18next';
import type { InventoryStyle } from '@/api/inventoryHealth';
import type { BatchSizeLine, BatchStatus, ProductionType } from '@/api/production';

type T = ReturnType<typeof useTranslation>['t'];

/** The three floor stages read as a state the lot is IN; the off-floor statuses
 *  (planning / completed / dispatched / cancelled) keep their plain name. */
/**
 * Pieces currently out for alteration on one size.
 *
 * `qtyAltered` is a RECORDED BALANCE, not a cumulative count: the server writes
 * `+n` when pieces are sent back and `-n` when they return or are scrapped, so
 * the stage total already IS what is still out.
 *
 * It deliberately does not derive this from the other totals. Two lots reading
 * 100 stitched / 60 finished can mean "40 still at the tailor" or "all 40 came
 * back and 40 others are on the machine" — same numbers, opposite answers — so
 * any formula over them is wrong for one of the two.
 */
export function outstandingAlterationFor(s: { qtyAltered: number }): number {
  return Math.max(0, s.qtyAltered);
}

/** Whole-lot total of {@link outstandingAlterationFor}. */
export function outstandingAlteration(b: { sizes: { qtyAltered: number }[] }): number {
  return b.sizes.reduce((n, s) => n + outstandingAlterationFor(s), 0);
}

/** The floor stages a lot is worked in. */
export const FLOOR_STAGES = ['cutting', 'stitching', 'finishing', 'alteration'] as const;
export type FloorStage = (typeof FLOOR_STAGES)[number];

/** Closed for work: nothing is owed at a stage any more, whatever the figures read. */
export function hasLeftFloor(status: BatchStatus): boolean {
  return status === 'completed' || status === 'dispatched' || status === 'cancelled';
}

/** What the Production tab lists and the Update dialog accepts — mirrors BE `IN_PRODUCTION_STATUSES`. */
export const IN_PRODUCTION_STATUSES: readonly BatchStatus[] = [...FLOOR_STAGES, 'on_hold'];

function isFloorStage(s: BatchStatus): s is FloorStage {
  return (FLOOR_STAGES as readonly string[]).includes(s);
}

/**
 * Work OWED at a stage on one size — pieces that have ARRIVED there and not been
 * done yet.
 *
 * It belongs to the stage that owes the work, not the one the piece last left: a
 * stitched piece has arrived at finishing, so it is pending THERE.
 *
 * Pieces out for alteration COUNT as pending: they are coming back and will still
 * need finishing, so the lot is not done until they land. Only `qtyScrapped` is
 * removed — written-off pieces never return, and leaving them in would hold a lot
 * above zero forever.
 *
 * Clamped at zero: `qtyFinished` is cumulative and counts a piece twice if it
 * goes round again, so the subtraction can go negative after a rework cycle.
 */
export const pendingAt: Record<FloorStage, (s: BatchSizeLine) => number> = {
  cutting: (s) => Math.max(0, s.qtyPlanned - s.qtyCut),
  stitching: (s) => Math.max(0, s.qtyCut - s.qtyStitched),
  finishing: (s) => Math.max(0, s.qtyStitched - s.qtyScrapped - s.qtyFinished),
  alteration: (s) => outstandingAlterationFor(s),
};

/** Work owed at a stage for this lot: a relabel lot owes finishing against the plan, since nothing was cut or stitched. */
export function owedAt(b: { isRelabel?: boolean }, stage: FloorStage): (s: BatchSizeLine) => number {
  return b.isRelabel && stage === 'finishing'
    ? (s) => Math.max(0, s.qtyPlanned - s.qtyFinished)
    : pendingAt[stage];
}

/** Whole-lot work owed at the lot's stage (a held lot: the stage it was held from); null off the floor. */
export function pendingAtCurrentStage(b: {
  status: BatchStatus;
  heldFromStatus?: BatchStatus | null;
  isRelabel?: boolean;
  sizes: BatchSizeLine[];
}): number | null {
  const at = b.status === 'on_hold' ? b.heldFromStatus : b.status;
  if (!at || !isFloorStage(at)) return null;
  const owed = owedAt(b, at);
  return b.sizes.reduce((n, s) => n + owed(s), 0);
}

const FLOOR_STAGE_LABEL: Partial<Record<BatchStatus, string>> = {
  cutting: 'In cutting',
  stitching: 'In stitching',
  finishing: 'In finishing',
  alteration: 'In alteration',
  on_hold: 'On hold',
};

export function productionTypeLabel(t: T, type: ProductionType): string {
  return type === 'low_moq'
    ? t('admin.production.type.lowMoq', { defaultValue: 'Low MOQ' })
    : t('admin.production.type.bulk', { defaultValue: 'Bulk' });
}

/** Status label, shared so the board and the lot page can't word it differently. */
export function statusLabel(t: T, status: BatchStatus): string {
  return t(`admin.production.status.${status}`, {
    defaultValue:
      FLOOR_STAGE_LABEL[status] ?? status.charAt(0).toUpperCase() + status.slice(1),
  });
}

/**
 * Show a style's SKU-derived name only when it adds information — not when it is
 * just the styleKey with a size suffix (e.g. "NOWIMPA1082 30", which normalises
 * to the NOWIMPA1082_30 SKU code). Shared by the Production board and Inventory
 * Health so the "is this name meaningful?" rule never drifts between them.
 */
export function cleanName(
  name: string | null,
  styleKey: string | null,
  skus: string[],
): string | null {
  const norm = (x: string) => x.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const n = norm(name ?? '');
  if (!n) return null;
  if (styleKey && n === norm(styleKey)) return null;
  if (skus.some((sku) => norm(sku) === n)) return null;
  return name;
}

export function meaningfulName(style: InventoryStyle): string | null {
  // The base code, alone or with a size, is no name either; the card shows the newest version's.
  return cleanName(
    style.name,
    style.displayKey,
    [style.styleKey, ...style.sizes.flatMap((z) => [z.sku, `${style.styleKey}_${z.size}`])],
  );
}

/** Cover-day colour: red = reorder now, amber = soon, muted otherwise. */
export function coverTone(days: number | null | undefined): string {
  if (days == null) return 'text-[var(--color-muted-foreground)]';
  if (days < 7) return 'text-[var(--color-destructive)]';
  if (days <= 15) return 'text-amber-600';
  return 'text-[var(--color-muted-foreground)]';
}

/** Latest stage with pieces recorded, or the next once it has nothing left — mirrors BE `stageFor`. */
export function suggestedStage(sizes: BatchSizeLine[]): FloorStage {
  const sum = (pick: (s: BatchSizeLine) => number) => sizes.reduce((n, s) => n + pick(s), 0);
  const altered = sum(outstandingAlterationFor);
  const owedFinishing = sum((s) =>
    Math.max(0, s.qtyStitched - s.qtyScrapped - outstandingAlterationFor(s) - s.qtyFinished),
  );
  if (sum((s) => s.qtyFinished) > 0 || altered > 0) {
    return owedFinishing === 0 && altered > 0 ? 'alteration' : 'finishing';
  }
  if (sum((s) => s.qtyStitched) > 0) {
    return sum(pendingAt.stitching) === 0 ? 'finishing' : 'stitching';
  }
  if (sum((s) => s.qtyCut) > 0) {
    return sum(pendingAt.cutting) === 0 ? 'stitching' : 'cutting';
  }
  return 'cutting';
}

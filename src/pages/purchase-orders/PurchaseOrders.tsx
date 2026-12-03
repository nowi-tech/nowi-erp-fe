import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollLoader } from '@/components/ui/scroll-loader';
import { useAuth } from '@/context/auth';
import { useDebounced } from '@/lib/useDebounced';
import { hasAnyRole, PO_WRITE_ROLES } from '@/lib/userRoles';
import { fullDayLabel } from '@/lib/date';
import { listPurchaseOrders, type PurchaseOrder } from '@/api/purchaseOrders';

const PAGE = 50;
const STATUS_VARIANT = { open: 'transit', closed: 'ready', cancelled: 'secondary' } as const;

/** Every PO from a brand: what was ordered and how much has gone out. */
export default function PurchaseOrders() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canEdit = hasAnyRole(user, PO_WRITE_ROLES);
  const [rows, setRows] = useState<PurchaseOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const query = useDebounced(search, 300);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // Rows the server has sent: the next batch starts here, duplicates or not.
  const [offset, setOffset] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  // Only the latest fresh load may update the list; an older search answering late is dropped.
  const latest = useRef(0);

  const load = useCallback(() => {
    const req = ++latest.current;
    setLoading(true);
    setFailed(false);
    setRows([]);
    listPurchaseOrders({ search: query || undefined, skip: 0, take: PAGE })
      .then((r) => {
        if (req !== latest.current) return;
        setRows(r.rows);
        setTotal(r.total);
        setOffset(r.rows.length);
        setReachedEnd(r.rows.length < PAGE);
      })
      .catch(() => req === latest.current && setFailed(true))
      .finally(() => req === latest.current && setLoading(false));
  }, [query]);

  useEffect(load, [load]);

  const loadMore = () => {
    const req = latest.current;
    setLoading(true);
    setFailed(false);
    listPurchaseOrders({ search: query || undefined, skip: offset, take: PAGE })
      .then((r) => {
        if (req !== latest.current) return;
        // A PO created meanwhile shifts the offset; skip ones already shown.
        const seen = new Set(rows.map((p) => p.id));
        const fresh = r.rows.filter((p) => !seen.has(p.id));
        setRows((prev) => [...prev, ...fresh]);
        setTotal(r.total);
        setOffset((n) => n + r.rows.length);
        setReachedEnd(r.rows.length < PAGE);
      })
      .catch(() => req === latest.current && setFailed(true))
      .finally(() => req === latest.current && setLoading(false));
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-3xl font-semibold tracking-tight">
          {t('po.title', { defaultValue: 'Purchase orders' })}
        </h1>
        {canEdit && (
          <Button size="sm" onClick={() => navigate('/purchase-orders/new')}>
            <Plus size={15} />
            {t('po.new', { defaultValue: 'New PO' })}
          </Button>
        )}
      </header>
      <SearchInput
        className="w-full max-w-sm"
        value={search}
        onChange={setSearch}
        placeholder={t('po.search', { defaultValue: 'PO no. or brand' })}
      />

      <section className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full text-[13px]">
          <thead className="bg-[var(--color-surface-2)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">
            <tr>
              <th className="whitespace-nowrap px-3 py-2">{t('po.poNo', { defaultValue: 'PO no.' })}</th>
              <th className="whitespace-nowrap px-3 py-2">{t('po.brand', { defaultValue: 'Brand' })}</th>
              <th className="whitespace-nowrap px-3 py-2">{t('po.delivery', { defaultValue: 'Delivery' })}</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">{t('po.pieces', { defaultValue: 'Pieces' })}</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">{t('po.dispatched', { defaultValue: 'Dispatched' })}</th>
              <th className="whitespace-nowrap px-3 py-2">{t('po.status', { defaultValue: 'Status' })}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((po) => (
              <tr key={po.id} className="border-t border-[var(--color-border)] transition-colors hover:bg-[var(--color-surface-2)]">
                <td className="whitespace-nowrap px-3 py-2.5 font-semibold">
                  <Link to={`/purchase-orders/${po.id}`} className="text-[var(--color-primary)] hover:underline">
                    {po.poNumber}
                  </Link>
                </td>
                <td className="px-3 py-2.5">{po.brand.name}</td>
                <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                  {po.deliveryDate ? fullDayLabel(po.deliveryDate) : '—'}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{po.totals.pieces}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-[var(--color-muted-foreground)]">
                  {po.totals.dispatched}
                </td>
                <td className="px-3 py-2.5">
                  <Badge variant={STATUS_VARIANT[po.status]} className="capitalize">
                    {po.status}
                  </Badge>
                </td>
              </tr>
            ))}
            {loading &&
              rows.length === 0 &&
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={`sk${i}`} className="border-t border-[var(--color-border)]">
                  <td colSpan={6} className="px-3 py-3">
                    <Skeleton className="h-4 w-full" />
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {!loading && failed && rows.length === 0 && (
          <div className="flex items-center gap-3 px-4 py-3 text-[13px] text-[var(--color-destructive)]">
            {t('po.loadFailed', { defaultValue: "Couldn't load purchase orders." })}
            <Button size="xs" variant="outline" onClick={load}>
              {t('common.retry', { defaultValue: 'Retry' })}
            </Button>
          </div>
        )}
        {!loading && !failed && rows.length === 0 && (
          <div className="px-4 py-8 text-center text-[13px] text-[var(--color-muted-foreground)]">
            {t('po.empty', { defaultValue: 'No purchase orders yet.' })}
          </div>
        )}
        <ScrollLoader
          hasMore={rows.length > 0 && !reachedEnd && offset < total}
          loading={loading}
          failed={failed}
          onLoad={loadMore}
        />
      </section>
    </div>
  );
}

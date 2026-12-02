import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/search-input';
import { useAuth } from '@/context/auth';
import { hasAnyRole, PRODUCTION_WRITE_ROLES } from '@/lib/userRoles';
import { fullDayLabel } from '@/lib/date';
import { inr, listPurchaseOrders, type PurchaseOrder } from '@/api/purchaseOrders';

const PAGE = 50;

/** Every PO from a brand: what was ordered and how much has gone out. */
export default function PurchaseOrders() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canEdit = hasAnyRole(user, PRODUCTION_WRITE_ROLES);
  const [rows, setRows] = useState<PurchaseOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(
    (skip: number) => {
      setLoading(true);
      setFailed(false);
      listPurchaseOrders({ search: search || undefined, skip, take: PAGE })
        .then((r) => {
          setRows((prev) => (skip === 0 ? r.rows : [...prev, ...r.rows]));
          setTotal(r.total);
        })
        .catch(() => setFailed(true))
        .finally(() => setLoading(false));
    },
    [search],
  );

  useEffect(() => {
    const id = setTimeout(() => load(0), 300);
    return () => clearTimeout(id);
  }, [load]);

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{t('po.title', { defaultValue: 'Purchase orders' })}</h1>
        {canEdit && (
          <Button size="sm" onClick={() => navigate('/purchase-orders/new')}>
            <Plus size={16} />
            {t('po.new', { defaultValue: 'New PO' })}
          </Button>
        )}
      </div>
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder={t('po.search', { defaultValue: 'PO no. or brand' })}
      />

      <div className="overflow-x-auto rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-[var(--color-muted-foreground)]">
            <tr>
              <th className="px-3 py-2">{t('po.poNo', { defaultValue: 'PO no.' })}</th>
              <th className="px-3 py-2">{t('po.brand', { defaultValue: 'Brand' })}</th>
              <th className="px-3 py-2">{t('po.delivery', { defaultValue: 'Delivery' })}</th>
              <th className="px-3 py-2 text-right">{t('po.pieces', { defaultValue: 'Pieces' })}</th>
              <th className="px-3 py-2 text-right">{t('po.dispatched', { defaultValue: 'Dispatched' })}</th>
              <th className="px-3 py-2 text-right">{t('po.total', { defaultValue: 'Total' })}</th>
              <th className="px-3 py-2">{t('po.status', { defaultValue: 'Status' })}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((po) => (
              <tr key={po.id} className="border-t border-[var(--color-border)] hover:bg-[var(--color-muted)]">
                <td className="px-3 py-2 font-medium">
                  <Link to={`/purchase-orders/${po.id}`} className="text-[var(--color-primary)] hover:underline">
                    {po.poNumber}
                  </Link>
                </td>
                <td className="px-3 py-2">{po.brand.name}</td>
                <td className="px-3 py-2">{po.deliveryDate ? fullDayLabel(po.deliveryDate) : '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{po.totals.pieces}</td>
                <td className="px-3 py-2 text-right tabular-nums">{po.totals.dispatched}</td>
                <td className="px-3 py-2 text-right tabular-nums">{inr(po.totals.total)}</td>
                <td className="px-3 py-2 capitalize">{po.status}</td>
              </tr>
            ))}
            {loading &&
              Array.from({ length: rows.length ? 1 : 4 }).map((_, i) => (
                <tr key={`sk${i}`} className="border-t border-[var(--color-border)]">
                  <td colSpan={7} className="px-3 py-3">
                    <div className="h-4 animate-pulse rounded bg-[var(--color-muted)]" />
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {!loading && failed && (
          <div className="flex items-center gap-3 px-3 py-4 text-sm text-[var(--color-destructive)]">
            {t('po.loadFailed', { defaultValue: "Couldn't load purchase orders." })}
            <Button size="xs" variant="outline" onClick={() => load(0)}>
              {t('common.retry', { defaultValue: 'Retry' })}
            </Button>
          </div>
        )}
        {!loading && !failed && rows.length === 0 && (
          <div className="px-3 py-6 text-sm text-[var(--color-muted-foreground)]">
            {t('po.empty', { defaultValue: 'No purchase orders yet.' })}
          </div>
        )}
      </div>
      {!loading && rows.length < total && (
        <Button size="sm" variant="outline" onClick={() => load(rows.length)}>
          {t('common.loadMore', { defaultValue: 'Load more' })}
        </Button>
      )}
    </div>
  );
}

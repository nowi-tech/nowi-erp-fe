import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollLoader } from '@/components/ui/scroll-loader';
import CollapsibleFilters from '@/components/CollapsibleFilters';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/toast';
import { listDispatches } from '@/api/dispatches';
import { listWarehouses } from '@/api/filters';
import { FeatureUnavailableError } from '@/api/_errors';
import { dispatchStatusVariant } from '@/lib/statusBadge';
import { QueueTabs } from '@/components/styles/StyleQueueTable';
import DispatchTab from '@/components/production/DispatchTab';
import { useAuth } from '@/context/auth';
import {
  hasAnyRole,
  DISPATCH_ACCEPT_ROLES,
  DISPATCH_VIEW_ROLES,
  CHALLAN_CANCEL_ROLES,
} from '@/lib/userRoles';
import type { UserRole } from '@/api/types';
import type {
  Dispatch,
  DispatchStatus,
  FilterOption,
  ListDispatchesParams,
  ListDispatchesResponse,
} from '@/api/types';
import { FACTORY_MODE } from '@/lib/instance';

const PAGE_SIZE = 25;

const STATUS_VALUES: DispatchStatus[] = [
  'draft',
  'awaiting_confirmation',
  'synced',
  'manual_pdf',
  'awaiting_grn',
  'grn_received',
  'grn_mismatch',
  'sync_failed',
  'closed',
  'closed_with_adjustment',
];

// Status-variant mapping now lives in `@/lib/statusBadge` so every
// dispatch / locator / dashboard surface stays in sync.

function paramsFromUrl(sp: URLSearchParams): ListDispatchesParams {
  const get = (k: string) => sp.get(k) ?? undefined;
  return {
    status: get('status'),
    destWarehouseId: get('destWarehouseId'),
    from: get('from'),
    to: get('to'),
    take: PAGE_SIZE,
  };
}

// Floor (EasyEcom) dispatches — the legacy ledger, kept reachable for super_admin only.
const FLOOR_ROLES: UserRole[] = ['super_admin'];

export default function Dispatches() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  // A factory deployment has no warehouse-dispatch desk.
  const canViewFloor = !FACTORY_MODE && hasAnyRole(user, FLOOR_ROLES);
  const canViewChallans = hasAnyRole(user, DISPATCH_VIEW_ROLES);
  const canAcceptChallans = hasAnyRole(user, DISPATCH_ACCEPT_ROLES);
  const canCancelChallans = hasAnyRole(user, CHALLAN_CANCEL_ROLES);

  // Production challans lead — they're the primary surface here now.
  const subtabs = useMemo(
    () =>
      [
        canViewChallans && {
          key: 'challans' as const,
          label: t('admin.dispatches.tabs.challans', { defaultValue: 'Production challans' }),
        },
        canViewFloor && {
          key: 'floor' as const,
          label: t('admin.dispatches.tabs.floor', { defaultValue: 'Warehouse dispatches' }),
        },
      ].filter(Boolean) as { key: 'floor' | 'challans'; label: string }[],
    [t, canViewFloor, canViewChallans],
  );
  const requestedTab = searchParams.get('tab');
  const subtab: 'floor' | 'challans' =
    requestedTab === 'floor' && canViewFloor
      ? 'floor'
      : requestedTab === 'challans' && canViewChallans
        ? 'challans'
        : canViewChallans
          ? 'challans'
          : 'floor';

  const [warehouses, setWarehouses] = useState<FilterOption[]>([]);
  const [data, setData] = useState<ListDispatchesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  // Rows the server has sent: the next batch starts here, duplicates or not.
  const [offset, setOffset] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  // Bumped by each fresh load; a scroll load answering after it is dropped.
  const reqRef = useRef(0);

  const current = useMemo(() => paramsFromUrl(searchParams), [searchParams]);

  useEffect(() => {
    if (subtab !== 'floor') return;
    listWarehouses().then(setWarehouses).catch(() => undefined);
  }, [subtab]);

  useEffect(() => {
    if (subtab !== 'floor') return;
    let cancelled = false;
    ++reqRef.current;
    setLoading(true);
    setMoreFailed(false);
    listDispatches(current)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setOffset(res.rows.length);
        setReachedEnd(res.rows.length < PAGE_SIZE);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof FeatureUnavailableError) {
          toast.show(t('common.featureUnavailable'), 'info');
        } else {
          toast.show(t('common.error'), 'error');
        }
        setData({ rows: [], page: { skip: 0, take: PAGE_SIZE, total: 0 } });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const updateParam = useCallback(
    (key: string, value: string | undefined) => {
      const next = new URLSearchParams(searchParams);
      if (value && value.length > 0) next.set(key, value);
      else next.delete(key);
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams],
  );


  const loadMore = () => {
    if (!data) return;
    const my = reqRef.current;
    setLoadingMore(true);
    setMoreFailed(false);
    listDispatches({ ...current, skip: offset })
      .then((res) => {
        if (reqRef.current !== my) return;
        const seen = new Set(data.rows.map((r) => r.id));
        const fresh = res.rows.filter((r) => !seen.has(r.id));
        setData((prev) => prev && { rows: [...prev.rows, ...fresh], page: res.page });
        setOffset((n) => n + res.rows.length);
        setReachedEnd(res.rows.length < PAGE_SIZE);
      })
      .catch(() => {
        if (reqRef.current === my) setMoreFailed(true);
      })
      .finally(() => setLoadingMore(false));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">{t('admin.dispatches.title')}</h1>
      </div>

      {subtabs.length > 1 && (
        <QueueTabs
          tabs={subtabs}
          active={subtab}
          onSelect={(k) => {
            const next = new URLSearchParams(searchParams);
            next.set('tab', k);
            setSearchParams(next, { replace: false });
          }}
        />
      )}

      {subtab === 'challans' ? (
        <DispatchTab canAccept={canAcceptChallans} canCancel={canCancelChallans} />
      ) : (
      <>
      <CollapsibleFilters
        activeCount={
          (current.status ? 1 : 0) +
          (current.destWarehouseId ? 1 : 0) +
          (current.from ? 1 : 0) +
          (current.to ? 1 : 0)
        }
        onClear={() => setSearchParams(new URLSearchParams())}
      >
          <div>
            <Label>{t('admin.dispatches.filters.status')}</Label>
            <Select
              value={(current.status as string | undefined) ?? ''}
              onChange={(e) => updateParam('status', e.target.value || undefined)}
            >
              <option value="">{t('admin.dispatches.filters.all')}</option>
              {STATUS_VALUES.map((s) => (
                <option key={s} value={s}>
                  {t(`admin.dispatches.status.${s}`)}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>{t('admin.dispatches.filters.warehouse')}</Label>
            <Select
              value={current.destWarehouseId ?? ''}
              onChange={(e) =>
                updateParam('destWarehouseId', e.target.value || undefined)
              }
            >
              <option value="">{t('admin.dispatches.filters.all')}</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>{t('admin.dispatches.filters.dateFrom')}</Label>
            <Input
              type="date"
              value={current.from ?? ''}
              onChange={(e) => updateParam('from', e.target.value || undefined)}
            />
          </div>
          <div>
            <Label>{t('admin.dispatches.filters.dateTo')}</Label>
            <Input
              type="date"
              value={current.to ?? ''}
              onChange={(e) => updateParam('to', e.target.value || undefined)}
            />
          </div>
      </CollapsibleFilters>

      <Card>
        <CardContent className="pt-4">
          <div className="overflow-auto max-h-[60vh] border border-[var(--color-border)] rounded-[var(--radius-md)]">
            <table className="w-full text-sm border-collapse">
              <thead className="sticky top-0 bg-[var(--color-muted)] text-[var(--color-muted-foreground)]">
                <tr>
                  <th className="text-left px-3 py-2">
                    {t('admin.dispatches.columns.dispatchNo')}
                  </th>
                  <th className="text-left px-3 py-2">
                    {t('admin.dispatches.columns.dispatchedAt')}
                  </th>
                  <th className="text-left px-3 py-2">
                    {t('admin.dispatches.columns.warehouse')}
                  </th>
                  <th className="text-left px-3 py-2">
                    {t('admin.dispatches.columns.syncMode')}
                  </th>
                  <th className="text-left px-3 py-2">
                    {t('admin.dispatches.columns.status')}
                  </th>
                  <th className="text-right px-3 py-2">
                    {t('admin.dispatches.columns.items')}
                  </th>
                  <th className="text-right px-3 py-2">
                    {t('admin.dispatches.columns.totalQty')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading &&
                  Array.from({ length: 6 }).map((_, i) => (
                    <tr key={`s${i}`} className="border-t border-[var(--color-border)]">
                      <td colSpan={7} className="px-3 py-2">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    </tr>
                  ))}
                {!loading && data && data.rows.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-6 text-center text-[var(--color-muted-foreground)]"
                    >
                      {t('admin.dispatches.empty')}
                    </td>
                  </tr>
                )}
                {!loading &&
                  data?.rows.map((r: Dispatch) => (
                    <tr
                      key={r.id}
                      className="border-t border-[var(--color-border)] hover:bg-[var(--color-muted)] cursor-pointer transition-colors"
                      onClick={() => navigate(`/admin/dispatches/${r.id}`)}
                    >
                      <td className="px-3 py-2 font-mono text-xs">
                        {r.dispatchNo}
                      </td>
                      <td className="px-3 py-2">
                        {r.dispatchedAt
                          ? new Date(r.dispatchedAt).toLocaleString()
                          : '—'}
                      </td>
                      <td className="px-3 py-2">{r.destWarehouse?.name ?? '—'}</td>
                      <td className="px-3 py-2">
                        {t(`admin.dispatches.syncMode.${r.syncMode}`)}
                      </td>
                      <td className="px-3 py-2">
                        {(() => {
                          const v = dispatchStatusVariant(r.status);
                          // Show a dot only when the variant is an anomaly
                          // (the helper now returns 'stuck' for mismatch/failed
                          // and 'outline' for everything else).
                          const showDot = v !== 'outline';
                          return (
                            <Badge variant={v} dot={showDot}>
                              {t(`admin.dispatches.status.${r.status}`)}
                            </Badge>
                          );
                        })()}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {r.itemsCount ?? '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {r.totalQtySent ?? '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <ScrollLoader
              inBox
              hasMore={!loading && !!data && !reachedEnd && offset < data.page.total}
              loading={loadingMore}
              failed={moreFailed}
              onLoad={loadMore}
            />
          </div>
        </CardContent>
      </Card>
      </>
      )}
    </div>
  );
}

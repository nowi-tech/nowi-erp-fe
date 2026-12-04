import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AlterationChannel,
  AlterationEntry,
  AlterationSource,
  AlterationStatus,
  ListAlterationResponse,
} from '@/api/alteration';

/** Status / source / channel labels shared by the Alteration list and detail pages. */
export function useAlterationLabels() {
  const { t } = useTranslation();
  const statusLabel = (s: AlterationStatus) =>
    ({
      received: t('admin.alteration.status.received', { defaultValue: 'Received' }),
      sent: t('admin.alteration.status.sent', { defaultValue: 'Sent to production' }),
      awaiting_qc: t('admin.alteration.status.awaitingQc', { defaultValue: 'Awaiting QC' }),
      split: t('admin.alteration.status.split', { defaultValue: 'QC done' }),
      in_alteration: t('admin.alteration.status.inAlteration', { defaultValue: 'In alteration' }),
      on_hold: t('admin.alteration.status.onHold', { defaultValue: 'On hold' }),
      completed: t('admin.alteration.status.completed', { defaultValue: 'Completed' }),
      cancelled: t('admin.alteration.status.cancelled', { defaultValue: 'Cancelled' }),
    })[s];
  const sourceLabel = (s: AlterationSource) =>
    ({
      customer_return: t('admin.alteration.source.customerReturn', { defaultValue: 'Customer return' }),
      rto: t('admin.alteration.source.rto', { defaultValue: 'RTO' }),
      warehouse: t('admin.alteration.source.warehouse', { defaultValue: 'Warehouse' }),
      production: t('admin.alteration.source.production', { defaultValue: 'Production' }),
      other: t('admin.alteration.source.other', { defaultValue: 'Other' }),
    })[s];
  const channelLabel = (c: AlterationChannel) =>
    ({ myntra: 'Myntra', flipkart: 'Flipkart', shopify: 'Shopify', wishlink: 'Wishlink' })[c];
  return { statusLabel, sourceLabel, channelLabel };
}

/** A scroll-loaded list of returns, reloaded whenever `fetchPage` changes. */
export function useReturnList(fetchPage: (skip: number) => Promise<ListAlterationResponse>, pageSize: number) {
  const [rows, setRows] = useState<AlterationEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Partial<Record<AlterationStatus, number>>>({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [offset, setOffset] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const reqRef = useRef(0);
  // The query the rows on screen came from: a failed reload of the same one keeps them.
  const shownFor = useRef<typeof fetchPage | null>(null);

  const load = useCallback(() => {
    const my = ++reqRef.current;
    setLoading(true);
    if (shownFor.current !== fetchPage) setRows([]);
    setFailed(false);
    setMoreFailed(false);
    setLoadingMore(false);
    setRefreshFailed(false);
    fetchPage(0)
      .then((r) => {
        if (reqRef.current !== my) return;
        shownFor.current = fetchPage;
        setRows(r.rows);
        setOffset(r.rows.length);
        setReachedEnd(r.rows.length < pageSize);
        setTotal(r.total);
        setCounts(r.counts);
      })
      .catch(() => {
        if (reqRef.current !== my) return;
        if (shownFor.current === fetchPage) {
          setRefreshFailed(true);
          return;
        }
        // Old rows would make the next scroll fetch the new query at the old offset.
        setRows([]);
        setTotal(0);
        setFailed(true);
      })
      .finally(() => {
        if (reqRef.current === my) setLoading(false);
      });
  }, [fetchPage, pageSize]);

  useEffect(load, [load]);

  const loadMore = () => {
    const my = reqRef.current;
    setLoadingMore(true);
    setMoreFailed(false);
    fetchPage(offset)
      .then((r) => {
        if (reqRef.current !== my) return;
        // An entry added meanwhile shifts the offset by one; skip what is already shown.
        const seen = new Set(rows.map((x) => x.id));
        setRows((prev) => [...prev, ...r.rows.filter((x) => !seen.has(x.id))]);
        setOffset((n) => n + r.rows.length);
        setReachedEnd(r.rows.length < pageSize);
        setTotal(r.total);
        setCounts(r.counts);
      })
      .catch(() => {
        if (reqRef.current === my) setMoreFailed(true);
      })
      .finally(() => {
        if (reqRef.current === my) setLoadingMore(false);
      });
  };

  /** Swap one row for its fresh copy, or drop it once it no longer fits the tab, so a scrolled list keeps its place. */
  const update = useCallback((entry: AlterationEntry, fits: boolean) => {
    setRows((prev) => (fits ? prev.map((r) => (r.id === entry.id ? entry : r)) : prev.filter((r) => r.id !== entry.id)));
    if (!fits) {
      setOffset((n) => Math.max(0, n - 1));
      setTotal((n) => Math.max(0, n - 1));
    }
  }, []);

  /** Tab counts after a change, without touching the rows. */
  const refreshCounts = useCallback(() => {
    const my = reqRef.current;
    fetchPage(0)
      .then((r) => {
        if (reqRef.current === my) setCounts(r.counts);
      })
      .catch(() => undefined); // ponytail: stale counts until the next load; the rows are already right
  }, [fetchPage]);

  return {
    rows,
    counts,
    update,
    refreshCounts,
    /** A reload failed; the last rows stay on screen. */
    refreshFailed,
    loading,
    failed,
    load,
    loadMore,
    loadingMore,
    moreFailed,
    /** Off mid-reload: the old offset would be wrong for the new query. */
    hasMore: !loading && !reachedEnd && offset < total,
  };
}

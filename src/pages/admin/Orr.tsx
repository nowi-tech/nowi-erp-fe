import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { apiErrorMessage } from '@/api/apiClient';
import { getOrr, type OrrCounts, type OrrRow, type OrrSummary } from '@/api/salesKpis';
import { dayTimeLabel, todayISO } from '@/lib/date';
import { setPickedRange, usePickedRange } from '@/lib/salesRange';
import { DateRangePicker } from '@/components/ui/DateRangePicker';
import { CARD_SHELL, DISPLAY, SANS, Sparkline, fmt } from '@/components/admin/kpiPrimitives';

const pct = (part: number, c: OrrCounts) => (c.units ? (part / c.units) * 100 : 0);
const pctText = (part: number, c: OrrCounts) => `${fmt(pct(part, c))}%`;
const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export default function Orr(): ReactNode {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState<OrrSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // Shared with Sales KPIs and Fulfilment; empty until picked = the last day with orders.
  const shared = usePickedRange();
  const [from, setFrom] = useState(shared.from);
  const [to, setTo] = useState(shared.to);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    getOrr(from || undefined, to || undefined)
      .then((d) => {
        if (cancelled) return;
        setLoaded(d);
        if ((!from || !to) && d.from && d.to) {
          setFrom(d.from);
          setTo(d.to);
        }
      })
      .catch(
        (e) =>
          !cancelled &&
          setError(apiErrorMessage(e) ?? t('admin.orr.loadFailed', { defaultValue: "Couldn't reach the server." })),
      );
    return () => {
      cancelled = true;
    };
    // from/to adopting the server's default re-runs this once; the answer is the same day.
  }, [from, to, tick, t]);

  // Figures for other dates are never shown under these: a new range waits on its own answer.
  const data = loaded && (!from || (loaded.from === from && loaded.to === to)) ? loaded : null;
  const dates = data?.daily.map((d) => d.date) ?? [];

  return (
    <div style={{ minHeight: '100%', background: '#f6f7f9', fontFamily: SANS }} className="p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 style={{ fontFamily: DISPLAY }} className="text-2xl font-semibold text-neutral-900">
              {t('admin.nav.orr', { defaultValue: 'ORR' })}
            </h1>
            <p className="mt-0.5 text-sm text-neutral-500">
              {t('admin.orr.subtitle', { defaultValue: 'Zilo units delivered, returned and RTO.' })}
              {loaded?.syncedAt &&
                ` · ${t('admin.orr.copied', { defaultValue: 'copied {{when}}', when: dayTimeLabel(loaded.syncedAt) })}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {from && to && (
            <DateRangePicker
              from={from}
              to={to}
              maxDate={todayISO()}
              label={t('dashboard.dateFilter.label', { defaultValue: 'Showing' })}
              onApply={(f, t2) => {
                setFrom(f);
                setTo(t2);
                setPickedRange(f, t2);
              }}
            />
          )}
          {loaded?.sheetUrl && (
            <a
              href={loaded.sheetUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50 sm:self-auto"
            >
              <ExternalLink size={14} />
              {t('admin.orr.viewSheet', { defaultValue: 'View sheet' })}
            </a>
          )}
          </div>
        </div>

        {error && !data ? (
          <div style={CARD_SHELL} className="text-sm text-neutral-600">
            {error}{' '}
            <button className="font-medium underline" onClick={() => setTick((x) => x + 1)}>
              {t('admin.salesKpis.retry', { defaultValue: 'Retry' })}
            </button>
          </div>
        ) : !data ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-28 w-full rounded-2xl" />
            ))}
          </div>
        ) : data.units === 0 ? (
          <div style={CARD_SHELL} className="text-sm text-neutral-600">
            {data.copyError ??
              (data.syncedAt
                ? t('admin.orr.noneInRange', { defaultValue: 'No Zilo orders in these dates.' })
                : data.configured
                  ? t('admin.orr.empty', { defaultValue: 'No Zilo orders copied yet.' })
                  : t('admin.orr.notConnected', { defaultValue: 'The Zilo sheet is not connected yet.' }))}
          </div>
        ) : (
          <>
            {data.copyError && (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {t('admin.orr.staleCopy', { defaultValue: '{{why}} Showing the last copy.', why: data.copyError })}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card label={t('admin.orr.orders', { defaultValue: 'Orders' })} value={fmt(data.orders)} accent="#64748b" />
              <Card label={t('admin.orr.units', { defaultValue: 'Units' })} value={fmt(data.units)} accent="#64748b" />
              <Card
                label={t('admin.orr.delivered', { defaultValue: 'Delivered' })}
                value={pctText(data.delivered, data)}
                note={`${fmt(data.delivered)} ${t('admin.orr.unitsWord', { defaultValue: 'units' })}`}
                accent="#16a34a"
                spark={data.daily.map((d) => pct(d.delivered, d))}
                dates={dates}
              />
              <Card
                label={t('admin.orr.returned', { defaultValue: 'Returned' })}
                value={pctText(data.returned, data)}
                note={`${fmt(data.returned)} ${t('admin.orr.unitsWord', { defaultValue: 'units' })}`}
                accent="#ea580c"
                spark={data.daily.map((d) => pct(d.returned, d))}
                dates={dates}
              />
              <Card
                label={t('admin.orr.rto', { defaultValue: 'RTO' })}
                value={pctText(data.rto, data)}
                note={`${fmt(data.rto)} ${t('admin.orr.unitsWord', { defaultValue: 'units' })}`}
                accent="#dc2626"
                spark={data.daily.map((d) => pct(d.rto, d))}
                dates={dates}
              />
              <Card label={t('admin.orr.gross', { defaultValue: 'Sales value' })} value={rupees(data.grossValue)} accent="#2563eb" />
              <Card label={t('admin.orr.deliveredValue', { defaultValue: 'Delivered value' })} value={rupees(data.deliveredValue)} accent="#16a34a" />
              <Card label={t('admin.orr.lostValue', { defaultValue: 'Lost to returns & RTO' })} value={rupees(data.lostValue)} accent="#dc2626" />
            </div>

            {data.noStatus > 0 && (
              <p className="mt-2 text-xs text-neutral-500">
                {t('admin.orr.noStatus', { defaultValue: 'Units with no status yet: {{n}} (not in the rates).', n: fmt(data.noStatus) })}
              </p>
            )}
            <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-2">
              <RateTable title={t('admin.orr.byArticleType', { defaultValue: 'By article type' })} rows={data.byArticleType} />
              <RateTable title={t('admin.orr.byDarkstore', { defaultValue: 'By darkstore' })} rows={data.byDarkstore} />
            </div>

            {data.topReturned.length > 0 && (
              <div style={CARD_SHELL} className="mt-3">
                <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-neutral-500">
                  {t('admin.orr.topReturned', { defaultValue: 'Most returned products' })}
                </h2>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-neutral-400">
                    <tr>
                      <th className="pb-2 font-semibold">{t('admin.orr.product', { defaultValue: 'Product' })}</th>
                      <th className="pb-2 text-right font-semibold">{t('admin.orr.units', { defaultValue: 'Units' })}</th>
                      <th className="pb-2 text-right font-semibold">{t('admin.orr.returned', { defaultValue: 'Returned' })}</th>
                      <th className="pb-2 text-right font-semibold">{t('admin.orr.rto', { defaultValue: 'RTO' })}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topReturned.map((p) => (
                      <tr key={p.name} className="border-t border-neutral-100">
                        <td className="py-1.5 pr-3 text-neutral-800">{p.name}</td>
                        <td className="py-1.5 text-right tabular-nums">{fmt(p.units)}</td>
                        <td className="py-1.5 text-right tabular-nums">{fmt(p.returned)}</td>
                        <td className="py-1.5 text-right tabular-nums">{fmt(p.rto)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Card({
  label,
  value,
  note,
  accent,
  spark,
  dates,
}: {
  label: string;
  value: string;
  note?: string;
  accent: string;
  spark?: number[];
  dates?: string[];
}): ReactNode {
  return (
    <div style={{ ...CARD_SHELL, display: 'flex', flexDirection: 'column' }}>
      <div className="mb-3 flex items-center gap-2.5">
        <span style={{ width: 7, height: 7, borderRadius: 2, background: accent }} />
        <span className="truncate text-xs font-bold uppercase tracking-wider text-neutral-500">{label}</span>
      </div>
      <div style={{ fontFamily: DISPLAY, fontSize: 30, lineHeight: 1, fontWeight: 600, color: '#11151f' }} className="tabular-nums">
        {value}
      </div>
      {note && <div className="mt-1.5 text-xs font-semibold text-neutral-400">{note}</div>}
      {spark && dates && (
        <div className="mt-3">
          <Sparkline data={spark} dates={dates} accent={accent} unit="%" />
        </div>
      )}
    </div>
  );
}

function RateTable({ title, rows }: { title: string; rows: OrrRow[] }): ReactNode {
  const { t } = useTranslation();
  return (
    <div style={CARD_SHELL}>
      <h2 className="mb-3 text-xs font-bold uppercase tracking-wider text-neutral-500">{title}</h2>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-neutral-400">
          <tr>
            <th className="pb-2 font-semibold" />
            <th className="pb-2 text-right font-semibold">{t('admin.orr.units', { defaultValue: 'Units' })}</th>
            <th className="pb-2 text-right font-semibold">{t('admin.orr.delivered', { defaultValue: 'Delivered' })}</th>
            <th className="pb-2 text-right font-semibold">{t('admin.orr.returned', { defaultValue: 'Returned' })}</th>
            <th className="pb-2 text-right font-semibold">{t('admin.orr.rto', { defaultValue: 'RTO' })}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-t border-neutral-100">
              <td className="py-1.5 pr-3 text-neutral-800">{r.name}</td>
              <td className="py-1.5 text-right tabular-nums">{fmt(r.units)}</td>
              <td className="py-1.5 text-right tabular-nums">{pctText(r.delivered, r)}</td>
              <td className="py-1.5 text-right tabular-nums">{pctText(r.returned, r)}</td>
              <td className="py-1.5 text-right tabular-nums">{pctText(r.rto, r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

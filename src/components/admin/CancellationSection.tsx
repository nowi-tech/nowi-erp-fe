import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CARD_SHELL, DISPLAY } from '@/components/admin/kpiPrimitives';
import type { CancellationFault, CancellationSection as Section } from '@/api/salesKpis';

/** One colour per party to blame, shared by the fault bar and every reason row. */
const FAULT_COLOUR: Record<CancellationFault, string> = {
  ours: '#e8590c',
  customer: '#4c6ef5',
  platform: '#7950f2',
  unknown: '#ced4da',
};

/** The fault bar splits our fault in two, so its slices need their own shades. */
const SLICE_COLOUR: Record<string, string> = { failedHandover: '#c4322a', oursOther: FAULT_COLOUR.ours };
const sliceColour = (s: { key: string; fault: CancellationFault }): string => SLICE_COLOUR[s.key] ?? FAULT_COLOUR[s.fault];

const fmt = (n: number): string => n.toLocaleString('en-IN');
const pct = (n: number, of: number): string => (of ? `${Math.round((n / of) * 100)}%` : '0%');

/** Cancellations before dispatch: totals, then whose fault, then every reason — one card, read top to bottom. */
export default function CancellationSection({ data, range }: { data: Section; range: string }): ReactNode {
  const { t } = useTranslation();
  const faultName: Record<CancellationFault, string> = {
    ours: t('admin.salesKpis.cancel.fault.ours', { defaultValue: 'Our fault' }),
    customer: t('admin.salesKpis.cancel.fault.customer', { defaultValue: 'Customer' }),
    platform: t('admin.salesKpis.cancel.fault.platform', { defaultValue: 'Platform' }),
    unknown: t('admin.salesKpis.cancel.fault.unknown', { defaultValue: 'Reason not in yet' }),
  };
  const sliceOrders = (key: string): number => data.slices.find((s) => s.key === key)?.orders ?? 0;
  const handover = data.failedHandover;
  const segments = data.slices
    .filter((s) => s.orders > 0)
    .map((s) => ({
      ...s,
      tip:
        s.key === 'failedHandover' && handover
          ? t('admin.salesKpis.cancel.handoverTip', {
              defaultValue: '{{label}}: {{n}} · {{pct}} — Not packed {{notPacked}} · Packed {{packed}}',
              label: s.label,
              n: fmt(s.orders),
              pct: pct(s.orders, data.cancelled),
              notPacked: fmt(handover.notPacked),
              packed: fmt(handover.packed),
            })
          : `${s.label}: ${fmt(s.orders)} · ${pct(s.orders, data.cancelled)}`,
    }));
  const segTotal = segments.reduce((n, s) => n + s.orders, 0);
  const maxReason = Math.max(1, ...data.reasons.map((r) => r.orders));

  return (
    <section className="mt-7">
      <h2 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-neutral-400">
        {t('admin.salesKpis.cancel.title', { defaultValue: 'Cancellations before dispatch' })}
      </h2>

      <div style={CARD_SHELL} className="flex flex-col gap-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Total label={t('admin.salesKpis.cancel.total', { defaultValue: 'Cancelled before dispatch' })} value={data.cancelled} sub={range} />
          <Total
            label={t('admin.salesKpis.cancel.ours', { defaultValue: 'Our fault' })}
            value={data.ours}
            tone="#c4322a"
            sub={t('admin.salesKpis.cancel.oursSplit', {
              defaultValue: 'Failed to handover {{handover}} · Other {{other}}',
              handover: fmt(sliceOrders('failedHandover')),
              other: fmt(sliceOrders('oursOther')),
            })}
          />
          <Total label={t('admin.salesKpis.cancel.notOurs', { defaultValue: 'Not our fault' })} value={data.notOurs} />
        </div>

        {segTotal > 0 && (
          <div>
            <Heading>{t('admin.salesKpis.cancel.whose', { defaultValue: 'Whose fault' })}</Heading>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-neutral-100">
              {segments.map((s) => (
                <div
                  key={s.key}
                  title={s.tip}
                  className="h-full border-r border-white last:border-r-0"
                  style={{ width: `${(s.orders / segTotal) * 100}%`, background: sliceColour(s) }}
                />
              ))}
            </div>
            <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {segments.map((s) => (
                <li key={s.key} title={s.tip} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: sliceColour(s) }} />
                  <span className="text-neutral-700">{s.label}</span>
                  <span className="tabular-nums text-neutral-900">{fmt(s.orders)}</span>
                  <span className="tabular-nums text-neutral-400">{pct(s.orders, data.cancelled)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {data.reasons.length > 0 && (
          <div>
            <Heading>{t('admin.salesKpis.cancel.why', { defaultValue: 'Why' })}</Heading>
            <ul className="flex flex-col">
              {data.reasons.map((r) => (
                <li
                  key={r.reason}
                  title={`${r.reason}: ${fmt(r.orders)} · ${pct(r.orders, data.cancelled)} — ${faultName[r.fault]}`}
                  className="grid grid-cols-[minmax(0,14rem)_1fr_2.5rem_2.5rem] items-center gap-3 rounded-md px-1 py-1.5 text-sm hover:bg-neutral-50 sm:grid-cols-[minmax(0,18rem)_1fr_3rem_3rem]"
                >
                  <span className="truncate text-neutral-700">{r.reason}</span>
                  <span className="h-2 rounded-full bg-neutral-100">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${(r.orders / maxReason) * 100}%`, background: FAULT_COLOUR[r.fault] }}
                    />
                  </span>
                  <span className="text-right tabular-nums text-neutral-900">{fmt(r.orders)}</span>
                  <span className="text-right tabular-nums text-neutral-400">{pct(r.orders, data.cancelled)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

function Heading({ children }: { children: ReactNode }): ReactNode {
  return <div className="mb-2.5 text-xs font-bold uppercase tracking-wider text-neutral-500">{children}</div>;
}

function Total({ label, value, tone, sub }: { label: string; value: number; tone?: string; sub?: string }): ReactNode {
  return (
    <div>
      <div className="mb-2 text-xs font-bold uppercase tracking-wider text-neutral-500">{label}</div>
      <div style={{ fontFamily: DISPLAY, fontSize: 30, lineHeight: 1, fontWeight: 600, color: tone ?? '#11151f', fontFeatureSettings: "'tnum' 1" }}>
        {fmt(value)}
      </div>
      {sub && <div className="mt-1.5 text-xs font-semibold text-neutral-400">{sub}</div>}
    </div>
  );
}

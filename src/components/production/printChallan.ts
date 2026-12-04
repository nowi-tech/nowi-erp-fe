import type { ProductionDispatch } from '@/api/productionDispatch';
import type { ReturnHandover } from '@/api/alteration';
import { APP_NAME } from '@/lib/instance';

const esc = (s: string | number | null | undefined): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const fmt = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

const CHALLAN_CSS = `
      * { box-sizing: border-box; }
      body { font-family: system-ui, -apple-system, Arial, sans-serif; color: #111; margin: 32px; }
      h1 { font-size: 18px; letter-spacing: 2px; margin: 0 0 2px; }
      .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 12px; }
      .meta { text-align: right; font-size: 12px; line-height: 1.5; }
      .parties { display: flex; gap: 40px; margin: 18px 0; font-size: 12px; }
      .parties .lbl { text-transform: uppercase; letter-spacing: 1px; color: #666; font-size: 10px; margin-bottom: 2px; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
      th { text-align: left; border-bottom: 1px solid #111; padding: 6px 8px; text-transform: uppercase; font-size: 10px; letter-spacing: 1px; }
      td { padding: 6px 8px; border-bottom: 1px solid #ddd; vertical-align: top; }
      td.c, th.c { text-align: center; }
      td.r, th.r { text-align: right; }
      .mono { font-family: ui-monospace, Menlo, monospace; font-size: 11px; }
      .dim { color: #888; font-size: 10px; }
      tfoot td { border-top: 2px solid #111; border-bottom: none; font-weight: 700; }
      .notes { margin-top: 16px; font-size: 11px; color: #444; }
      .sign { display: flex; justify-content: space-between; margin-top: 56px; font-size: 11px; }
      .sign div { border-top: 1px solid #111; padding-top: 4px; width: 200px; text-align: center; color: #666; }
`;

/**
 * Prints a challan in an isolated popup window — no global print CSS and no PDF
 * dependency, so it can't leak styles into the app or fail to load a library.
 * The window closes itself after the print dialog is dismissed.
 */
export function printChallan(d: ProductionDispatch): void {
  const rows = d.items
    .map(
      (it, i) => `
      <tr>
        <td class="c">${i + 1}</td>
        <td>${esc(it.name)}${it.batchNo ? ` <span class="dim">${esc(it.batchNo)}</span>` : ''}${
          it.returnEntryNo ? ` <span class="dim">Return · ${esc(it.returnEntryNo)}</span>` : ''
        }${
          it.brandName ? `<br/><span class="dim">${esc(it.brandName)}</span>` : ''
        }</td>
        <td class="mono">${esc(it.sku)}</td>
        <td class="c">${esc(it.sizeLabel)}</td>
        <td class="r">${esc(it.qtySent)}</td>
      </tr>`,
    )
    .join('');

  const html = `<!doctype html><html><head><meta charset="utf-8"/>
    <title>${esc(d.challanNo)}</title>
    <style>${CHALLAN_CSS}</style></head><body>
    <div class="head">
      <div><h1>DELIVERY CHALLAN</h1><div class="dim">${esc(APP_NAME)}</div></div>
      <div class="meta">
        <div><strong>${esc(d.challanNo)}</strong></div>
        <div>${fmt(d.dispatchedAt)}</div>
        <div>${esc(d.status.toUpperCase())}</div>
      </div>
    </div>
    <div class="parties">
      <div><div class="lbl">From</div>${esc(APP_NAME)} production floor</div>
      <div><div class="lbl">To</div>${esc(d.destWarehouseName)}${
        d.destWarehouseAddress ? `<br/><span class="dim">${esc(d.destWarehouseAddress)}</span>` : ''
      }${
        d.destWarehouseSpocName || d.destWarehouseSpocPhone
          ? `<br/><span class="dim">SPOC: ${esc(
              [d.destWarehouseSpocName, d.destWarehouseSpocPhone].filter(Boolean).join(' · '),
            )}</span>`
          : ''
      }</div>
      <div><div class="lbl">Dispatched by</div>${esc(d.dispatchedBy?.name ?? '—')}</div>
    </div>
    <table>
      <thead><tr><th class="c">#</th><th>Item</th><th>SKU</th><th class="c">Size</th><th class="r">Qty</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td colspan="4" class="r">Total</td><td class="r">${esc(d.qtySent)}</td></tr></tfoot>
    </table>
    ${d.notes ? `<div class="notes">Notes: ${esc(d.notes)}</div>` : ''}
    <div class="sign"><div>Dispatched by</div><div>Received by</div></div>
  </body></html>`;

  openPrint(html);
}

/** A blank print popup. Open it in the click itself: browsers block one opened after an await. */
export function openPrintWindow(): Window | null {
  return window.open('', '_blank', 'width=800,height=900');
}

/** Writes `html` into the popup, prints it, and closes the popup after the dialog. */
function openPrint(html: string, w: Window | null = openPrintWindow()): void {
  if (!w) return; // popup blocked — nothing to do
  w.document.write(html);
  w.document.close();
  w.focus();

  // The load event on a document.write()-n page is unreliable across browsers,
  // so fire whichever of {onload, timeout} lands first and guard against the
  // other running on an already-closed window.
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    try {
      w.print();
      w.close();
    } catch {
      /* window already gone */
    }
  };
  w.onload = run;
  setTimeout(run, 400);
}

/** The warehouse → production handover challan (RH-…), one line per size of each return. */
export function printReturnHandover(h: ReturnHandover, w?: Window | null): void {
  let n = 0;
  const rows = h.entries
    .flatMap((e) =>
      e.sizes.map(
        (s) => `
      <tr>
        <td class="c">${++n}</td>
        <td class="mono">${esc(e.entryNo)}</td>
        <td>${esc(e.styleRef ?? '—')}${e.brandName ? `<br/><span class="dim">${esc(e.brandName)}</span>` : ''}</td>
        <td class="mono">${esc(s.sku)}</td>
        <td class="c">${esc(s.size)}</td>
        <td class="r">${esc(s.qty)}</td>
      </tr>`,
      ),
    )
    .join('');

  openPrint(`<!doctype html><html><head><meta charset="utf-8"/>
    <title>${esc(h.handoverNo)}</title>
    <style>${CHALLAN_CSS}</style></head><body>
    <div class="head">
      <div><h1>RETURNS CHALLAN</h1><div class="dim">${esc(APP_NAME)}</div></div>
      <div class="meta">
        <div><strong>${esc(h.handoverNo)}</strong></div>
        <div>${fmt(h.createdAt)}</div>
        <div>${esc(h.entries.length)} returns · ${esc(h.qty)} pcs</div>
      </div>
    </div>
    <div class="parties">
      <div><div class="lbl">From</div>Warehouse</div>
      <div><div class="lbl">To</div>Production (QC)</div>
      <div><div class="lbl">Sent by</div>${esc(h.createdBy.name)}</div>
    </div>
    <table>
      <thead><tr><th class="c">#</th><th>Return</th><th>Style</th><th>SKU</th><th class="c">Size</th><th class="r">Qty</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td colspan="5" class="r">Total</td><td class="r">${esc(h.qty)}</td></tr></tfoot>
    </table>
    ${h.notes ? `<div class="notes">Notes: ${esc(h.notes)}</div>` : ''}
    <div class="sign"><div>Sent by</div><div>Received by</div></div>
  </body></html>`,
    w ?? openPrintWindow(),
  );
}

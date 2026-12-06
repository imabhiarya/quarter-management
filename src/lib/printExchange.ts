import { api, type Row } from './api';
import { esc, printHtml } from './exporters';
import { fmtDate } from './format';

type Cfg = { organisation?: string; office?: string; address?: string; ordersSignatory?: string };

/**
 * Prints one exchange order per person for an approved mutual exchange: the first applicant gets the order
 * for moving to the second quarter, and the second applicant gets the order for moving to the first.
 */
export async function printExchangeOrder(app: Row) {
  const x = app.exchangeApproval as
    | { noteSheetRef?: string; approvedOn?: string; fromQuarter: string; toQuarter: string; orderFirst: string; orderSecond: string }
    | undefined;
  if (!x) throw new Error('This mutual exchange is not approved yet.');
  const cfg = await api<Cfg>('/config').catch((): Cfg => ({}));
  const noteRef = x.noteSheetRef ? esc(x.noteSheetRef) : '—';
  const approved = fmtDate(x.approvedOn);

  const order = (who: { name: string; serviceNo: string; rank: string }, from: string, to: string, orderNo: string, other: { name: string; serviceNo: string }) => `
    <section>
      <header>
        <div>
          <h1>${esc(cfg.organisation ?? '')}</h1>
          <h2>${esc(cfg.office ?? '')}</h2>
        </div>
        <div class="meta">${esc(cfg.address ?? '')}</div>
      </header>
      <h2 style="text-align:center;margin:18px 0 4px">ORDER OF MUTUAL EXCHANGE OF ACCOMMODATION</h2>
      <p style="text-align:center;margin:0 0 18px">Order No. <b>${esc(orderNo)}</b> &nbsp;·&nbsp; Dated ${esc(approved || '—')}</p>
      <p style="line-height:1.7">
        Consequent upon approval of the mutual exchange vide Noting Sheet No. <b>${noteRef}</b> dated ${esc(approved || '—')},
        (Service No. <b>${esc(who.serviceNo || '—')}</b>) <b>${esc(who.rank ? `${who.rank} ` : '')}${esc(who.name)}</b>
        is allotted Quarter No. <b>${esc(to)}</b> in exchange for Quarter No. <b>${esc(from)}</b>, which is vacated by ${esc(who.name)}
        and allotted to (Service No. <b>${esc(other.serviceNo || '—')}</b>) <b>${esc(other.name)}</b>.
      </p>
      <p style="line-height:1.7">
        The accommodation shall be taken over and occupied within the period prescribed under SRO 308. The exchange is subject to the
        same terms and conditions as the original allotment, including licence fee and recoverable charges as per Govt rules.
      </p>
      <div style="display:flex;justify-content:flex-end;margin-top:64px;font-size:12px">
        <div style="border-top:1px solid #333;padding-top:2px;min-width:200px;text-align:center">${esc(cfg.ordersSignatory ?? 'Signing Authority')}</div>
      </div>
    </section>`;

  const first = { name: String(app.name ?? ''), serviceNo: String(app.serviceNo ?? ''), rank: String(app.rank ?? '') };
  const second = { name: String(app.exchangeSecondName ?? ''), serviceNo: String(app.exchangeSecondServiceNo ?? ''), rank: '' };
  const body = [
    order(first, x.fromQuarter, x.toQuarter, x.orderFirst, second),
    order(second, x.toQuarter, x.fromQuarter, x.orderSecond, first),
  ].join('<div style="page-break-after:always"></div>');
  printHtml(`Mutual Exchange Orders – ${app.applicationNo}`, `<style>@page{size:A4 portrait}</style>${body}`);
}

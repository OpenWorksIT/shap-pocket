/**
 * SARS's statements of account, as Shap has them in the code Pocket shares: typed in from eFiling,
 * checked, and set beside what the books show for the same day and periods. (Shap's cash-flow
 * forecast also takes what's owed from them; Pocket has no forecast.) Made-up business, people and
 * figures; dates from today.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, addMonths, financialYear, monthEnd, vatPeriod } from '@shap/shared';
import { today } from '../src/lib/books.js';
import { expectCleanAudit, login, ref, setup, type TestEnv } from './helpers.js';

const now = today();

describe('a VAT statement', () => {
  let env: TestEnv;
  let owner: Awaited<ReturnType<typeof login>>;
  let last: { start: string; end: string };
  let before: { start: string; end: string };
  beforeAll(async () => {
    env = await setup();
    owner = await login(env.app);
    const { settings } = await owner.get('/api/reference');
    await owner.post('/api/settings', { ...settings, vatRegistered: true, vatNumber: '4000000002', vatCategory: 'C' }, 'PUT');
    const current = vatPeriod(now, 'C', settings.fyEndMonth);
    last = vatPeriod(addMonths(current.start, -1), 'C', settings.fyEndMonth);
    before = vatPeriod(addMonths(last.start, -1), 'C', settings.fyEndMonth);
    const client = await owner.post('/api/clients', { name: 'Made-up Client', address: '1 Made-up Street, Fictional Town' });
    for (const [date, cents] of [[before.start, 1_000_000], [last.start, 1_500_000]] as const) {
      const inv = await owner.post('/api/documents', { kind: 'invoice', clientId: client.id, issueDate: date, dueDate: addDays(now, 200), lines: [{ category: 'labour', description: 'Made-up work', qty: 1, unitPriceCents: cents }] });
      await owner.post(`/api/documents/${inv.id}/issue`);
    }
  });
  afterAll(async () => {
    await expectCleanAudit(env.sql);
    await env.close();
  });

  it('is checked: the date, and the last period (a VAT period’s last day)', async () => {
    const bad = (body: object) => owner.call({ method: 'POST', url: '/api/sars-statements', payload: { kind: 'vat', statementDate: last.start, balanceCents: 180_000, lastPeriod: before.end, ...body } });
    expect((await bad({ statementDate: addDays(now, 1) })).json().error).toMatch(/after today/);
    expect((await bad({ lastPeriod: last.end, statementDate: last.start })).json().error).toMatch(/by the statement’s date/);
    expect((await bad({ lastPeriod: addDays(before.end, -1) })).json().error).toMatch(/last day of a VAT period/);
  });

  it('is set beside the books: what they show owed on its day for the periods on it', async () => {
    await owner.post('/api/sars-statements', { kind: 'vat', statementDate: last.start, balanceCents: 180_000, lastPeriod: before.end, note: 'Made-up' });
    const { statements } = await owner.get('/api/sars-statements');
    expect(statements).toHaveLength(1);
    // The books on that day: R3 750 on the VAT account, less the R2 250 invoiced after its last period.
    expect(statements[0]).toMatchObject({ kind: 'vat', balanceCents: 180_000, check: { booksCents: 150_000, differenceCents: 30_000 } });
    expect(statements[0].forecast).toBeUndefined();
  });

  it('typed again for the same day replaces it, and goes when deleted', async () => {
    await owner.post('/api/sars-statements', { kind: 'vat', statementDate: last.start, balanceCents: 150_000, lastPeriod: before.end });
    const { statements } = await owner.get('/api/sars-statements');
    expect(statements).toHaveLength(1);
    expect(statements[0].check.differenceCents).toBe(0);
    await owner.post(`/api/sars-statements/${statements[0].id}`, {}, 'DELETE');
    expect((await owner.get('/api/sars-statements')).statements).toEqual([]);
    const log = await env.sql<{ action: string }[]>`select action from audit_log where entity = 'sars_statement' order by id`;
    expect(log.map((l) => l.action)).toEqual(['create', 'create', 'delete']);
  });

  it('shows the newest 60, each checked against the books, and counts the older ones kept', async () => {
    // From Shap 1.34's security review: years of statements were each checked on every look.
    const days = Array.from({ length: 64 }, (_, k) => addMonths(now, -(k + 1)));
    for (const d of days) await env.sql`insert into sars_statements (kind, statement_date, balance_cents, last_period, note) values ('paye', ${d}, 1000, ${monthEnd(addMonths(d, -1))}, '')`;
    const r = await owner.get('/api/sars-statements');
    expect(r.statements).toHaveLength(60);
    expect(r.statements[0].statementDate).toBe(days[0]);
    expect(r.older).toBe(4);
    await env.sql`delete from sars_statements`;
  });
});

describe('a PAYE statement (EMPSA) and an income tax one', () => {
  let env: TestEnv;
  let owner: Awaited<ReturnType<typeof login>>;
  const m1 = addMonths(`${now.slice(0, 8)}01`, -2).slice(0, 7);
  const m2 = addMonths(`${now.slice(0, 8)}01`, -1).slice(0, 7);
  let m1Total = 0;
  let fyEndMonth = 2;
  let bank = '';
  beforeAll(async () => {
    env = await setup();
    owner = await login(env.app);
    bank = await (await ref(env.sql)).src('Business bank');
    const { settings } = await owner.get('/api/reference');
    fyEndMonth = settings.fyEndMonth;
    await owner.post('/api/settings', { ...settings, payeRegistered: true, payeRef: '7230767891', features: { ...settings.features, payroll: true } }, 'PUT');
    await owner.post('/api/employees', { name: 'Made-up Employee', salaryCents: 3_000_000, startDate: `${m1}-01`, idNumber: '8001015009087', taxNumber: '0001339050' });
    for (const m of [m1, m2]) {
      const run = await owner.post('/api/pay-runs', { period: m, payDate: `${m}-25`, sourceId: bank });
      await owner.post(`/api/pay-runs/${run.id}/finalise`);
    }
    m1Total = (await owner.get('/api/payroll/sars')).emp201.find((x: { period: string }) => x.period === m1).totalCents;
  });
  afterAll(async () => {
    await expectCleanAudit(env.sql);
    await env.close();
  });

  it('checks PAYE for the months on it: what the pay runs left owing, not the months after', async () => {
    const S = `${m2}-10`;
    expect((await owner.call({ method: 'POST', url: '/api/sars-statements', payload: { kind: 'paye', statementDate: S, balanceCents: m1Total + 10_000, lastPeriod: `${m2}-01` } })).json().error).toMatch(/last month/);
    await owner.post('/api/sars-statements', { kind: 'paye', statementDate: S, balanceCents: m1Total + 10_000, lastPeriod: monthEnd(`${m1}-01`) });
    const { statements } = await owner.get('/api/sars-statements');
    expect(statements[0]).toMatchObject({ kind: 'paye', check: { booksCents: m1Total, differenceCents: 10_000 } });
  });

  it('checks income tax against the books’ income tax account', async () => {
    const S = addDays(now, -10);
    const year = financialYear(addMonths(S, -12), fyEndMonth).end;
    expect((await owner.call({ method: 'POST', url: '/api/sars-statements', payload: { kind: 'income_tax', statementDate: S, balanceCents: 500_000, lastPeriod: addDays(year, -1) } })).json().error).toMatch(/year of assessment/);
    await owner.post('/api/sars-statements', { kind: 'income_tax', statementDate: S, balanceCents: 500_000, lastPeriod: year });
    const it = (await owner.get('/api/sars-statements')).statements.find((s: { kind: string }) => s.kind === 'income_tax');
    expect(it.check).toMatchObject({ booksCents: 0, differenceCents: 500_000 });
    // Provisional tax paid before the statement for a later year (Shap 1.34's SARS review): on
    // SARS's provisional tax statement until that year is assessed, so not in the books' figure.
    const later = addMonths(`${year.slice(0, 7)}-01`, 12).slice(0, 7);
    await owner.post('/api/sars-payments', { kind: 'irp6', period: later, date: addDays(S, -3), amountCents: 70_000, sourceId: bank });
    const again = (await owner.get('/api/sars-statements')).statements.find((s: { kind: string }) => s.kind === 'income_tax');
    expect(again.check).toMatchObject({ booksCents: 0, differenceCents: 500_000 });
    // Tax journalled after the last year, on a day that isn't a year end: an assessed year's
    // under-provision, booked when it's known (Shap 1.34's third review). It's on SARS's statement,
    // so it stays in the books' figure. (A later year's own charge, dated on its year end, is taken
    // off: review-shap-1.34-round3.test.ts.)
    const r = await ref(env.sql);
    const [j] = await env.sql<{ id: string }[]>`insert into journals (date, description, kind) values (${addDays(S, -1)}, 'Made-up income tax under-provided', 'manual') returning id`;
    await env.sql`insert into journal_lines (journal_id, account_id, debit_cents, credit_cents) values (${j!.id}, ${await r.acc('income_tax')}, 200_000, 0), (${j!.id}, ${await r.acc('income_tax_payable')}, 0, 200_000)`;
    const third = (await owner.get('/api/sars-statements')).statements.find((s: { kind: string }) => s.kind === 'income_tax');
    expect(third.check).toMatchObject({ booksCents: 200_000, differenceCents: 300_000 });
  });
});

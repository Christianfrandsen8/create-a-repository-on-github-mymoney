import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewTasks, tasksCard } from '../src/sharedCostsView.js';
import { loanBook } from '../src/loanBook.js';

test('Opgaver: Demant to approve and loan payments to register, hidden when nothing', () => {
  assert.equal(tasksCard({}), '');
  loanBook.unmatched = [{ laan_id: 'L1' }];
  const tasks = overviewTasks({ employeePlan: { pending: [{}, {}] } });
  assert.deepEqual(tasks.map((t) => t.id), ['demant', 'loan']);
  assert.match(tasks[0].label, /2 Demant/);
  assert.equal(tasks[1].goto, 'loanUnregistered');
  assert.match(tasksCard({ employeePlan: { pending: [{}] } }), /data-goto="espPending"/);
  loanBook.unmatched = [];
});

test('Opgaver: grouped as Investeringer, Uploads, Budgetkorrektioner, Forslag', async () => {
  const { suggestionBook } = await import('../src/suggestions.js');
  loanBook.unmatched = [{ laan_id: 'L1' }];
  suggestionBook.rows = [{ id: 'f1', titel: 'Opsig Podimo', detalje: '≈ 99 kr/md', side: 'spending:private', status: 'aaben' }];
  const tasks = overviewTasks({ employeePlan: { pending: [{}] } });
  assert.deepEqual(tasks.map((t) => [t.id, t.group]), [['demant', 'invest'], ['loan', 'upload'], ['forslag-f1', 'forslag']]);
  assert.equal(tasks[2].where, '≈ 99 kr/md · Household spending › Privatudgifter');
  const html = tasksCard({ employeePlan: { pending: [{}] } });
  assert.match(html, /Investeringer[\s\S]*Uploads[\s\S]*Forslag/);
  assert.doesNotMatch(html, /Budgetkorrektioner/);
  assert.match(html, /data-forslag-status="udfoert" data-forslag-id="f1"/);
  assert.match(html, /data-spending-view="private"/);
  loanBook.unmatched = [];
  suggestionBook.rows = [];
});

test('budgetRowId: one id per Ret budget line', async () => {
  const { budgetRowId } = await import('../src/sharedCostsView.js');
  assert.equal(budgetRowId('private', 'Transport', 'Diesel'), 'budget-private-transport-diesel');
  assert.equal(budgetRowId('shared', 'Boligudgifter', 'Ejerforeningsbidrag'), 'budget-shared-boligudgifter-ejerforeningsbidrag');
  assert.equal(budgetRowId('private', 'Telefon'), 'budget-private-telefon');
  assert.equal(budgetRowId('shared', 'Ældre ting', 'Øl & vand'), 'budget-shared-aeldre-ting-oel-vand');
});

test('Weekly and monthly operations: review on Sunday, Demant on the 8th', async () => {
  const { operationsRows, operationsCard } = await import('../src/sharedCostsView.js');
  const { suggestionBook } = await import('../src/suggestions.js');
  suggestionBook.rows = [{ id: 'f1' }];
  const rows = operationsRows({ employeePlan: { pending: [] } }, '2026-12-11');
  const review = rows.find((r) => r.id === 'review');
  assert.equal(review.next, '2026-12-13');
  assert.equal(review.status, '1 åbne');
  assert.equal(operationsRows({}, '2026-12-13').find((r) => r.id === 'review').next, '2026-12-13');
  assert.equal(rows.find((r) => r.id === 'demant').next, '2027-01-08');
  const html = operationsCard({ employeePlan: { pending: [{}] } });
  assert.match(html, /Weekly and monthly operations/);
  assert.match(html, /Ugentligt[\s\S]*Månedligt/);
  assert.match(html, /godkend 1/);
  suggestionBook.rows = [];
});

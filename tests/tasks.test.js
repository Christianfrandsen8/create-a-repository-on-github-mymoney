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

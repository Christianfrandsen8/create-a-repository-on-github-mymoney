import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticate, createAccount, hashPassword, loadAccounts } from '../src/auth.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    dump: () => [...data.values()].join(''),
  };
}

test('hashPassword is deterministic for a given salt and differs across salts', async () => {
  const a = await hashPassword('secret123');
  const b = await hashPassword('secret123', a.salt, a.iterations);
  const c = await hashPassword('secret123');
  assert.equal(a.hash, b.hash);
  assert.notEqual(a.hash, c.hash);
});

test('accounts are stored hashed and authenticate case-insensitively by name', async () => {
  const storage = memoryStorage();
  await createAccount('Christian', 'hunter22', storage);
  await createAccount('Partner', 'another1', storage);
  assert.equal(loadAccounts(storage).length, 2);
  assert.ok(!storage.dump().includes('hunter22'), 'plain password must not be stored');

  assert.equal((await authenticate(' christian ', 'hunter22', storage)).displayName, 'Christian');
  assert.equal(await authenticate('Christian', 'wrong-pass', storage), null);
  assert.equal(await authenticate('nobody', 'hunter22', storage), null);
});

test('createAccount rejects duplicates and short passwords', async () => {
  const storage = memoryStorage();
  await createAccount('Emma', 'longenough', storage);
  await assert.rejects(createAccount('emma', 'otherpass', storage), /already has a login/);
  await assert.rejects(createAccount('Liam', '123', storage), /at least/);
});

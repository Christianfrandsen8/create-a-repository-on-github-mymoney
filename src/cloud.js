// Supabase connection: sign-in, syncing the app state, and CSV imports.

import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config.js';
import {
  decodeCsvBytes,
  headerSignature,
  isMeaningfulTransaction,
  mapHoldingRow,
  mapTransactionRow,
  readCsv,
  withRowHashes,
} from './csvImport.js';
import { cachingFetch, clearQueryCache } from './queryCache.js';

export { hasCachedLoad, markCachedLoad, setCacheMode } from './queryCache.js';

const BUCKET = 'csv-imports';
const SYNC_META_KEY = 'mymoney_cloud_sync_v1';
const UI_ONLY_KEYS = ['activeTab', 'filters', 'timeframe', 'investmentsView', 'propertyView', 'spendingMonth', 'spendingMode', 'airbnbYear', 'sharedPeriod', 'privatePeriod', 'leftPeriod', 'sharedView', 'privateView', 'privatePerson', 'housingView', 'postingsPeriod', 'formueView', 'loanView'];
const SAVE_DEBOUNCE_MS = 1200;

let client = null;

export async function getClient() {
  if (!client) {
    const { createClient } = await import('../lib/supabase-js.mjs');
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'mymoney_supabase_auth' },
      global: { fetch: cachingFetch() },
    });
  }
  return client;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export async function getSessionUser() {
  const sb = await getClient();
  const { data } = await sb.auth.getSession();
  return data.session ? data.session.user : null;
}

export async function signIn(email, password) {
  const sb = await getClient();
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message);
  return data.user;
}

export async function signOut() {
  forgetMember();
  await clearQueryCache();
  const sb = await getClient();
  await sb.auth.signOut();
}

// The household check is remembered per email, so a known member's app opens without waiting
// for it (requireCloudLogin checks again in the background; RLS guards the data either way).
const MEMBER_KEY = 'mymoney_household_member';

export function isKnownMember(user) {
  try {
    return Boolean(user?.email) && localStorage.getItem(MEMBER_KEY) === user.email.toLowerCase();
  } catch {
    return false;
  }
}

function rememberMember(user) {
  try {
    localStorage.setItem(MEMBER_KEY, user.email.toLowerCase());
  } catch {
    /* ignore */
  }
}

function forgetMember() {
  try {
    localStorage.removeItem(MEMBER_KEY);
  } catch {
    /* ignore */
  }
}

/** True if the signed-in user is on the household list (RLS hides everything otherwise). */
export async function isHouseholdMember(user) {
  const sb = await getClient();
  const { data, error } = await sb.from('household_members').select('email').eq('email', user.email.toLowerCase());
  if (error) throw new Error(`Could not reach the database: ${error.message}`);
  if (data.length > 0) rememberMember(user);
  else forgetMember();
  return data.length > 0;
}

// ---------------------------------------------------------------------------
// App state sync (holdings, schedules, settings stored as one JSON document)
// ---------------------------------------------------------------------------

function readMeta() {
  try {
    return JSON.parse(localStorage.getItem(SYNC_META_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeMeta(meta) {
  localStorage.setItem(SYNC_META_KEY, JSON.stringify({ ...readMeta(), ...meta }));
}

// Postgres returns "+00:00" where JavaScript writes "Z", so compare times as numbers.
function sameTime(a, b) {
  return Boolean(a && b) && Date.parse(a) === Date.parse(b);
}

function stripUiState(state) {
  const copy = { ...state };
  for (const key of UI_ONLY_KEYS) delete copy[key];
  // Demant purchases and sales are stored in the demant_transactions table instead.
  if (copy.employeePlan) copy.employeePlan = { ...copy.employeePlan, purchases: [], sales: [], pending: [] };
  return copy;
}

/**
 * Connects the store to the database:
 * - on start, takes the database copy (or uploads this device's data if the database is empty,
 *   or if this device has offline changes that were never uploaded),
 * - after each change, saves to the database (debounced),
 * - when the app comes back into view, pulls changes made on the other person's device.
 */
export async function startStateSync(store, { onStatus = () => {} } = {}) {
  const sb = await getClient();
  let saveTimer = null;
  let saving = false;
  let applyingRemote = false;
  let lastRemoteUpdatedAt = readMeta().remoteUpdatedAt || null;
  let lastSyncedJson = null;
  const syncedJson = () => JSON.stringify(stripUiState(store.getState()));

  async function fetchRemote() {
    const { data, error } = await sb.from('app_state').select('state, updated_at').eq('id', 1).maybeSingle();
    if (error) throw error;
    return data;
  }

  async function pushNow() {
    saveTimer = null;
    saving = true;
    onStatus('saving');
    const updatedAt = new Date().toISOString();
    const json = syncedJson();
    let error = null;
    try {
      ({ error } = await sb.from('app_state').upsert({ id: 1, state: JSON.parse(json), updated_at: updatedAt }));
    } catch (err) {
      error = err;
    }
    saving = false;
    if (error) {
      writeMeta({ pending: true });
      onStatus(navigator.onLine === false ? 'offline' : 'error', error.message);
      return;
    }
    lastRemoteUpdatedAt = updatedAt;
    lastSyncedJson = json;
    writeMeta({ pending: false, remoteUpdatedAt: updatedAt });
    onStatus('saved');
  }

  function scheduleSave() {
    if (applyingRemote || syncedJson() === lastSyncedJson) return; // e.g. only the tab changed
    writeMeta({ pending: true });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(pushNow, SAVE_DEBOUNCE_MS);
  }

  function applyRemote(remote) {
    applyingRemote = true;
    const local = store.getState();
    const ui = Object.fromEntries(UI_ONLY_KEYS.map((k) => [k, local[k]]));
    const next = { ...remote.state, ...ui };
    const localPlan = local.employeePlan;
    const remotePlan = remote.state.employeePlan;
    // Older saves still carry purchases/sales in the JSON; keep them so they can be moved
    // into the table once. Otherwise keep this device's copy (loaded from the table).
    const remoteHasTrades = remotePlan && ((remotePlan.purchases || []).length || (remotePlan.sales || []).length);
    if (remotePlan && localPlan && !remoteHasTrades) {
      next.employeePlan = {
        ...remotePlan,
        purchases: localPlan.purchases || [],
        sales: localPlan.sales || [],
        pending: localPlan.pending || [],
      };
    }
    store.replaceState(next);
    applyingRemote = false;
    lastSyncedJson = syncedJson();
    lastRemoteUpdatedAt = remote.updated_at;
    writeMeta({ pending: false, remoteUpdatedAt: remote.updated_at });
  }

  async function pullIfNewer() {
    if (saving || saveTimer || readMeta().pending) return;
    try {
      const remote = await fetchRemote();
      if (remote && !sameTime(remote.updated_at, lastRemoteUpdatedAt)) {
        applyRemote(remote);
        onStatus('updated');
      }
    } catch {
      // offline: keep working locally
    }
  }

  // Initial load
  try {
    const remote = await fetchRemote();
    const meta = readMeta();
    if (!remote || (meta.pending && sameTime(meta.remoteUpdatedAt, remote.updated_at))) {
      // Empty database, or offline edits made on top of the latest database copy: upload this device's data.
      await pushNow();
    } else {
      // The database copy wins (if both of you edited offline, the last upload is kept).
      applyRemote(remote);
    }
  } catch {
    onStatus('offline');
  }

  store.subscribe(scheduleSave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pullIfNewer();
    else if (saveTimer) {
      clearTimeout(saveTimer);
      pushNow();
    }
  });
  window.addEventListener('online', () => {
    if (readMeta().pending) pushNow();
    else pullIfNewer();
  });
}

// ---------------------------------------------------------------------------
// CSV imports
// ---------------------------------------------------------------------------

/** Reads a File into { text, headers, rows } without touching the database. */
export async function readCsvFile(file) {
  const text = decodeCsvBytes(await file.arrayBuffer());
  return { text, ...readCsv(text) };
}

export async function loadProfiles() {
  const sb = await getClient();
  const { data, error } = await sb.from('csv_profiles').select('*');
  if (error) throw error;
  return data;
}

export function findProfile(profiles, headers) {
  const sig = headerSignature(headers);
  return profiles.find((p) => p.header_signature === sig) || null;
}

function safeFileName(name) {
  return name.normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80) || 'file.csv';
}

/**
 * Stores the original file, records the import, and saves its rows.
 * For 'transactions' rows go into the transactions table; for 'holdings'
 * the mapped holdings are returned so the caller can add them to the app.
 */
export async function importCsv({ file, parsed, kind, platform, owner, mapping, profileName }) {
  const sb = await getClient();
  const { data: userData } = await sb.auth.getUser();
  const importId = crypto.randomUUID();
  const storagePath = `${new Date().toISOString().slice(0, 7)}/${importId}-${safeFileName(file.name)}`;

  const upload = await sb.storage.from(BUCKET).upload(storagePath, file, {
    contentType: file.type || 'text/csv',
    upsert: false,
  });
  if (upload.error) throw new Error(`Could not store the file: ${upload.error.message}`);

  const { error: importError } = await sb.from('csv_imports').insert({
    id: importId,
    file_name: file.name,
    storage_path: storagePath,
    file_size: file.size,
    platform,
    owner: owner || null,
    kind,
    profile_name: profileName || null,
    row_count: parsed.rows.length,
    uploaded_by: userData.user ? userData.user.id : null,
  });
  if (importError) {
    await sb.storage.from(BUCKET).remove([storagePath]);
    throw new Error(`Could not record the import: ${importError.message}`);
  }

  if (profileName) {
    await sb.from('csv_profiles').upsert({
      name: profileName,
      platform,
      kind,
      header_signature: headerSignature(parsed.headers),
      mapping,
      updated_at: new Date().toISOString(),
    });
  }

  if (kind === 'holdings') {
    const holdings = parsed.rows.map((row) => mapHoldingRow(row, mapping, { platform, owner })).filter((h) => h.name);
    await sb.from('csv_imports').update({ inserted_count: holdings.length }).eq('id', importId);
    return { importId, inserted: holdings.length, skipped: parsed.rows.length - holdings.length, holdings };
  }

  const txs = await withRowHashes(
    parsed.rows
      .map((row) => mapTransactionRow(row, mapping, { platform, owner }))
      .filter(isMeaningfulTransaction)
  );
  let inserted = 0;
  for (let i = 0; i < txs.length; i += 500) {
    const chunk = txs.slice(i, i + 500).map((tx) => ({ ...tx, import_id: importId }));
    const { data, error } = await sb
      .from('transactions')
      .upsert(chunk, { onConflict: 'row_hash', ignoreDuplicates: true })
      .select('id');
    if (error) throw new Error(`Saved the file, but could not save its rows: ${error.message}`);
    inserted += data.length;
  }
  await sb.from('csv_imports').update({ inserted_count: inserted }).eq('id', importId);
  return { importId, inserted, skipped: parsed.rows.length - inserted };
}

export async function listImports() {
  const sb = await getClient();
  const { data, error } = await sb.from('csv_imports').select('*').order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  return data;
}

export async function deleteImport(imp) {
  const sb = await getClient();
  const { error } = await sb.from('csv_imports').delete().eq('id', imp.id); // rows cascade
  if (error) throw error;
  if (imp.storage_path) await sb.storage.from(BUCKET).remove([imp.storage_path]);
}

export async function downloadImportUrl(imp) {
  const sb = await getClient();
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(imp.storage_path, 60, { download: imp.file_name });
  if (error) throw error;
  return data.signedUrl;
}

export async function countTransactions() {
  const sb = await getClient();
  const { count, error } = await sb.from('transactions').select('id', { count: 'exact', head: true });
  if (error) throw error;
  return count;
}

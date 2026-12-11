// Database reads kept on the device, so the app opens with the last figures at once.
//
// The Supabase client gets `cachingFetch` as its fetch. Every read (GET under /rest/v1/) that
// succeeds is stored in IndexedDB, keyed by its URL and the headers that shape the answer (Range,
// Prefer, Accept), not the login token. In mode 'cache' (the first pass at start-up) reads are
// answered from that store and only go to the network when a read has never been stored; in mode
// 'network' (everything else) reads go to the network and fall back to the stored answer when
// the network fails (offline). Writes, auth, storage calls and app_state (synced by cloud.js)
// are passed straight through.

const DB_NAME = 'mymoney-query-cache';
const STORE = 'responses';
const READY_KEY = 'mymoney_query_cache_ready'; // set once a whole start-up load has been stored

let mode = 'network';
let dbPromise = null;

export function setCacheMode(next) {
  mode = next;
}

/** True when an earlier start-up stored every read, so a cache pass can draw the whole app. */
export function hasCachedLoad() {
  try {
    return localStorage.getItem(READY_KEY) === '1';
  } catch {
    return false;
  }
}

export function markCachedLoad() {
  try {
    localStorage.setItem(READY_KEY, '1');
  } catch {
    /* storage blocked: no cache pass next time */
  }
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return dbPromise;
}

async function idb(method, ...args) {
  const db = await openDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, method === 'get' ? 'readonly' : 'readwrite');
      const req = tx.objectStore(STORE)[method](...args);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

/** Forgets every stored read (on sign-out). */
export async function clearQueryCache() {
  try {
    localStorage.removeItem(READY_KEY);
  } catch {
    /* ignore */
  }
  await idb('clear');
}

function headerOf(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') return headers.get(name) || '';
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return key ? String(headers[key]) : '';
}

/** The cache key of a read, or null when the call is not a cacheable read. */
export function cacheKey(input, init = {}) {
  const url = typeof input === 'string' ? input : input?.url || String(input);
  const method = (init.method || input?.method || 'GET').toUpperCase();
  if (method !== 'GET' || !/\/rest\/v1\//.test(url)) return null;
  // The app state has its own sync (localStorage plus updated_at); an old copy must never win.
  if (/\/rest\/v1\/app_state\b/.test(url)) return null;
  const headers = init.headers || input?.headers;
  return [url, headerOf(headers, 'range'), headerOf(headers, 'prefer'), headerOf(headers, 'accept')].join('\n');
}

function toResponse(entry) {
  return new Response(entry.body, { status: entry.status, headers: entry.headers });
}

async function store(key, response) {
  try {
    const body = await response.clone().text();
    const headers = {};
    for (const name of ['content-type', 'content-range']) {
      const v = response.headers.get(name);
      if (v) headers[name] = v;
    }
    await idb('put', { status: response.status, headers, body, at: Date.now() }, key);
  } catch {
    /* a read that cannot be stored is simply not cached */
  }
}

export function cachingFetch(fetchImpl = (...a) => fetch(...a)) {
  return async (input, init) => {
    const key = cacheKey(input, init);
    if (!key) return fetchImpl(input, init);
    if (mode === 'cache') {
      const hit = await idb('get', key);
      if (hit) return toResponse(hit);
    }
    let response;
    try {
      response = await fetchImpl(input, init);
    } catch (err) {
      const hit = await idb('get', key);
      if (hit) return toResponse(hit);
      throw err;
    }
    if (response.ok) store(key, response);
    return response;
  };
}

// Simple on-device login for MyMoney.
//
// Accounts live in this browser only (localStorage). Passwords are never stored:
// only a salted PBKDF2-SHA256 hash. The app's data is also local to this browser,
// so this login keeps other people who use the same device out of the app.

const AUTH_KEY = 'mymoney_auth_v1';
const SESSION_KEY = 'mymoney_session_v1';
const PBKDF2_ITERATIONS = 310000;
const REMEMBER_DAYS = 30;
const MIN_PASSWORD_LENGTH = 6;

const encoder = new TextEncoder();

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function normalizeUsername(name) {
  return String(name || '').trim().toLowerCase();
}

export async function hashPassword(password, saltHex = null, iterations = PBKDF2_ITERATIONS) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return { salt: toHex(salt), hash: toHex(bits), iterations };
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyPassword(user, password) {
  if (!user) return false;
  const { hash } = await hashPassword(password, user.salt, user.iterations);
  return timingSafeEqual(hash, user.hash);
}

// ---- Storage helpers (storage injectable for tests) ----

export function loadAccounts(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage.getItem(AUTH_KEY) || 'null');
    return parsed && Array.isArray(parsed.users) ? parsed.users : [];
  } catch {
    return [];
  }
}

function saveAccounts(users, storage = globalThis.localStorage) {
  storage.setItem(AUTH_KEY, JSON.stringify({ users }));
}

export async function createAccount(displayName, password, storage = globalThis.localStorage) {
  const username = normalizeUsername(displayName);
  if (!username) throw new Error('Please enter a name.');
  if (String(password).length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const users = loadAccounts(storage);
  if (users.some((u) => u.username === username)) throw new Error(`"${displayName.trim()}" already has a login.`);
  const hashed = await hashPassword(password);
  users.push({ username, displayName: displayName.trim(), ...hashed });
  saveAccounts(users, storage);
  return username;
}

export async function authenticate(displayName, password, storage = globalThis.localStorage) {
  const username = normalizeUsername(displayName);
  const user = loadAccounts(storage).find((u) => u.username === username);
  // Hash even for unknown users so both cases take similar time.
  const ok = user ? await verifyPassword(user, password) : (await hashPassword(password), false);
  return ok ? user : null;
}

// ---- Session ----

function readSession() {
  for (const store of [globalThis.sessionStorage, globalThis.localStorage]) {
    try {
      const s = JSON.parse(store.getItem(SESSION_KEY) || 'null');
      if (s && s.expires > Date.now() && loadAccounts().some((u) => u.username === s.username)) return s;
      if (s) store.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  }
  return null;
}

function startSession(user, remember) {
  const days = remember ? REMEMBER_DAYS : 1;
  const session = { username: user.username, displayName: user.displayName, expires: Date.now() + days * 864e5 };
  (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(session));
  return session;
}

export function logout() {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
  window.location.reload();
}

export function showGateError(message) {
  const el = document.querySelector('#authGate .auth-error');
  if (el) el.textContent = message;
}

// ---- UI ----

function renderGate(mode) {
  const setup = mode === 'setup';
  const cloud = mode === 'cloud';
  const gate = document.createElement('div');
  gate.id = 'authGate';
  gate.className = 'auth-gate';
  gate.innerHTML = `
    <form class="auth-card" novalidate>
      <div class="auth-brand">
        <svg viewBox="0 0 28 28" width="40" height="40" aria-hidden="true">
          <rect width="28" height="28" rx="14" fill="#EBDDC9" />
          <path d="M7 19V9l5 6 5-6v10" fill="none" stroke="#3B2F29" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
          <circle cx="21" cy="10" r="2" fill="#B8875C" />
        </svg>
        <h1>MyMoney</h1>
        <p>${setup ? 'Create the logins for this device.' : 'Sign in to continue.'}</p>
      </div>

      <label class="auth-field">${cloud ? 'Email' : 'Name'}
        <input name="name" ${cloud ? 'type="email"' : ''} autocomplete="username" required autocapitalize="none" />
      </label>
      <label class="auth-field">Password
        <input name="password" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required />
      </label>
      ${setup ? `
      <label class="auth-field">Confirm password
        <input name="confirm" type="password" autocomplete="new-password" required />
      </label>
      <label class="auth-check"><input type="checkbox" name="addSecond" /> Also add a login for someone else</label>
      <div class="auth-second hidden">
        <label class="auth-field">Their name
          <input name="name2" autocapitalize="none" />
        </label>
        <label class="auth-field">Their password
          <input name="password2" type="password" autocomplete="new-password" />
        </label>
      </div>` : ''}
      ${cloud ? '' : `<label class="auth-check"><input type="checkbox" name="remember" checked /> Keep me signed in on this device for ${REMEMBER_DAYS} days</label>`}

      <p class="auth-error" role="alert" aria-live="polite"></p>
      <button type="submit" class="btn btn-primary auth-submit">${setup ? 'Create login' : 'Sign in'}</button>
      ${setup || cloud ? '' : '<button type="button" class="auth-reset">Forgot password? Reset this device</button>'}
    </form>`;
  document.body.appendChild(gate);
  return gate;
}

/**
 * Shows the login (or first-time setup) screen until a user is signed in.
 * Resolves with the active session.
 */
export function requireLogin() {
  const existing = readSession();
  if (existing) {
    document.body.classList.remove('locked');
    return Promise.resolve(existing);
  }

  const setup = loadAccounts().length === 0;
  const gate = renderGate(setup ? 'setup' : 'login');
  if (!globalThis.crypto || !crypto.subtle) {
    gate.querySelector('.auth-error').textContent =
      'Login needs a secure connection: open the app over https:// (or on localhost).';
    gate.querySelector('.auth-submit').disabled = true;
    return new Promise(() => {});
  }
  const form = gate.querySelector('form');
  const errorEl = gate.querySelector('.auth-error');
  const submit = gate.querySelector('.auth-submit');
  form.elements.name.focus();

  if (setup) {
    form.elements.addSecond.addEventListener('change', (e) => {
      gate.querySelector('.auth-second').classList.toggle('hidden', !e.target.checked);
    });
  } else {
    gate.querySelector('.auth-reset').addEventListener('click', () => {
      const ok = window.confirm(
        'This deletes all logins AND all MyMoney data on this device (export a backup first if you can). Continue?'
      );
      if (!ok) return;
      Object.keys(localStorage)
        .filter((k) => k.startsWith('mymoney_'))
        .forEach((k) => localStorage.removeItem(k));
      sessionStorage.removeItem(SESSION_KEY);
      window.location.reload();
    });
  }

  return new Promise((resolve) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorEl.textContent = '';
      submit.disabled = true;
      const f = form.elements;
      try {
        let user;
        if (setup) {
          if (f.password.value !== f.confirm.value) throw new Error('Passwords do not match.');
          if (f.addSecond.checked && normalizeUsername(f.name2.value) === normalizeUsername(f.name.value)) {
            throw new Error('The two logins need different names.');
          }
          if (f.addSecond.checked && String(f.password2.value).length < MIN_PASSWORD_LENGTH) {
            throw new Error(`Their password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
          }
          await createAccount(f.name.value, f.password.value);
          if (f.addSecond.checked) await createAccount(f.name2.value, f.password2.value);
          user = await authenticate(f.name.value, f.password.value);
        } else {
          user = await authenticate(f.name.value, f.password.value);
          if (!user) throw new Error('Wrong name or password.');
        }
        const session = startSession(user, f.remember.checked);
        gate.remove();
        document.body.classList.remove('locked');
        resolve(session);
      } catch (err) {
        errorEl.textContent = err.message || 'Something went wrong.';
        submit.disabled = false;
        if (!setup) f.password.select();
      }
    });
  });
}

/**
 * Database mode: sign in with the email + password of a Supabase account.
 * `cloud` is the module from cloud.js. Resolves with the signed-in user.
 */
export async function requireCloudLogin(cloud) {
  const tryUser = async (user) => {
    if (!user) return null;
    if (await cloud.isHouseholdMember(user)) return user;
    await cloud.signOut();
    throw new Error(`${user.email} is signed in, but is not on the household list in the database.`);
  };

  let startupError = '';
  let sessionUser = null;
  try {
    sessionUser = await cloud.getSessionUser();
    if (cloud.isKnownMember(sessionUser)) {
      // Checked on an earlier start: open now, check again without waiting.
      tryUser(sessionUser).catch(() => {
        if (!cloud.isKnownMember(sessionUser)) window.location.reload();
      });
      document.body.classList.remove('locked');
      return sessionUser;
    }
    const user = await tryUser(sessionUser);
    if (user) {
      document.body.classList.remove('locked');
      return user;
    }
  } catch (err) {
    // Already signed in on this device but the database can't be reached (offline):
    // open with this device's copy; changes upload when the connection is back.
    if (sessionUser && !/household list/.test(err.message || '')) {
      document.body.classList.remove('locked');
      return { ...sessionUser, offline: true };
    }
    startupError = err.message || String(err);
  }

  const gate = renderGate('cloud');
  const form = gate.querySelector('form');
  const errorEl = gate.querySelector('.auth-error');
  const submit = gate.querySelector('.auth-submit');
  errorEl.textContent = startupError;
  form.elements.name.focus();

  return new Promise((resolve) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorEl.textContent = '';
      submit.disabled = true;
      try {
        const user = await tryUser(await cloud.signIn(form.elements.name.value, form.elements.password.value));
        gate.remove();
        document.body.classList.remove('locked');
        resolve(user);
      } catch (err) {
        errorEl.textContent = navigator.onLine === false
          ? 'You are offline. Connect to the internet to sign in.'
          : err.message || 'Could not sign in.';
        submit.disabled = false;
        form.elements.password.select();
      }
    });
  });
}

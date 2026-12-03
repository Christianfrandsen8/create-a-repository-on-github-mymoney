// CSV parsing and column mapping for broker/bank exports.
// Pure functions only (no DOM, no network) so they can be unit tested in Node.

// ---------------------------------------------------------------------------
// Decoding & parsing
// ---------------------------------------------------------------------------

/** Decodes file bytes, handling the UTF-16 files Nordnet exports and old Windows encodings. */
export function decodeCsvBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  // UTF-16 without BOM: every other byte is zero in mostly-ASCII text.
  if (bytes.length > 3 && bytes[1] === 0 && bytes[3] === 0) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Picks the delimiter that splits the first lines most consistently. */
export function detectDelimiter(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 10);
  let best = ',';
  let bestScore = -1;
  for (const d of ['\t', ';', ',', '|']) {
    const counts = lines.map((l) => splitLine(l, d).length);
    if (!counts.length || counts[0] < 2) continue;
    const consistent = counts.filter((c) => c === counts[0]).length;
    const score = consistent * 100 + counts[0];
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function splitLine(line, delimiter) {
  return parseCsv(line, delimiter)[0] || [];
}

/** RFC 4180 style parser: quoted fields, escaped quotes, newlines inside quotes. */
export function parseCsv(text, delimiter = ',') {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Text -> { headers, rows: [{header: value}], records: string[][], delimiter } */
export function readCsv(text) {
  const clean = text.replace(/^﻿/, '');
  const delimiter = detectDelimiter(clean);
  const [headerRow = [], ...records] = parseCsv(clean, delimiter);
  const headers = makeUniqueHeaders(headerRow.map((h) => h.trim()));
  const rows = records.map((rec) => Object.fromEntries(headers.map((h, i) => [h, (rec[i] ?? '').trim()])));
  return { headers, rows, records, delimiter };
}

// Nordnet repeats "Valuta"/"Currency" several times; make each header unique.
function makeUniqueHeaders(headers) {
  const seen = new Map();
  return headers.map((h, i) => {
    const base = h || `Column ${i + 1}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base} (${n})`;
  });
}

// ---------------------------------------------------------------------------
// Value parsing
// ---------------------------------------------------------------------------

/** "1 234,56", "1.234,56", "1,234.56", "-12,5", "(3.50)", "12 %" -> number | null */
export function parseNumber(value) {
  if (value === null || value === undefined) return null;
  let s = String(value).trim();
  if (!s || s === '-' || s === '—') return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[\s  '%]/g, '').replace(/[^\d.,\-+eE]/g, '');
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // Whichever separator comes last is the decimal separator.
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = (s.match(/,/g) || []).length > 1 ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if ((s.match(/\./g) || []).length > 1) {
    s = s.replace(/\./g, '');
  }
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

/** Accepts ISO, dd-mm-yyyy, dd.mm.yyyy, dd/mm/yyyy (European order) and yyyy/mm/dd. */
export function parseDate(value) {
  const s = String(value || '').trim();
  if (!s) return null;
  let y;
  let m;
  let d;
  let match = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) {
    [, y, m, d] = match;
  } else {
    match = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (!match) return null;
    [, d, m, y] = match;
    if (Number(m) > 12 && Number(d) <= 12) [d, m] = [m, d];
    if (y.length === 2) y = `20${y}`;
  }
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso ? null : iso;
}

// ---------------------------------------------------------------------------
// Field definitions and header detection
// ---------------------------------------------------------------------------

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/\s*\(\d+\)$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// Header names seen in Nordnet (DK/SE/NO/FI/EN), other brokers, and MyMoney's own export.
export const TRANSACTION_FIELDS = [
  { key: 'trade_date', label: 'Trade date', aliases: ['handelsdag', 'affarsdag', 'trade date', 'transaction date', 'date', 'dato', 'datum', 'kauppapaiva', 'bogforingsdag', 'bokforingsdag', 'booking day', 'booking date'] },
  { key: 'settle_date', label: 'Settlement date', aliases: ['valordag', 'likviddag', 'oppgjorsdag', 'settlement date', 'value date', 'maksupaiva'] },
  { key: 'account', label: 'Account', aliases: ['depot', 'depa', 'portefolje', 'portfolio', 'account', 'konto', 'arvo osuustili'] },
  { key: 'raw_type', label: 'Transaction type', aliases: ['transaktionstype', 'transaktionstyp', 'transaksjonstype', 'transaction type', 'type', 'tapahtumatyyppi', 'action'] },
  { key: 'security_name', label: 'Security name', aliases: ['vaerdipapirer', 'vaerdipapir', 'vardepapper', 'verdipapir', 'security', 'instrument', 'name', 'navn', 'namn', 'arvopaperi', 'description'] },
  { key: 'symbol', label: 'Ticker / symbol', aliases: ['ticker', 'symbol', 'kortnavn', 'kortnamn'] },
  { key: 'isin', label: 'ISIN', aliases: ['isin'] },
  { key: 'quantity', label: 'Quantity', aliases: ['antal', 'antall', 'quantity', 'shares', 'units', 'maara', 'qty'] },
  { key: 'price', label: 'Price', aliases: ['kurs', 'price', 'pris', 'hinta', 'kurssi'] },
  { key: 'fees', label: 'Fees', aliases: ['samlede afgifter', 'total avgift', 'totale avgifter', 'total fees', 'fees', 'fee', 'kurtage', 'kurtasje', 'courtage', 'commission', 'kokonaiskulut'] },
  { key: 'amount', label: 'Amount', aliases: ['belob', 'belopp', 'amount', 'total', 'summa', 'net amount'] },
  { key: 'currency', label: 'Currency', aliases: ['valuta', 'currency', 'ccy', 'valuutta'] },
  { key: 'fx_rate', label: 'Exchange rate', aliases: ['vekslingskurs', 'vaxlingskurs', 'exchange rate', 'fx rate', 'valuuttakurssi'] },
  { key: 'external_id', label: 'Transaction ID', aliases: ['id', 'transaction id', 'notanummer', 'verifikationsnummer', 'sluttseddelnummer', 'reference'] },
  { key: 'description', label: 'Text / note', aliases: ['transaktionstekst', 'transaktionstext', 'transaksjonstekst', 'transaction text', 'text', 'tekst', 'note', 'notes', 'memo'] },
];

export const HOLDING_FIELDS = [
  { key: 'name', label: 'Name', aliases: ['name', 'navn', 'namn', 'vaerdipapir', 'vardepapper', 'verdipapir', 'security', 'instrument'] },
  { key: 'ticker', label: 'Ticker', aliases: ['ticker', 'symbol', 'kortnavn', 'kortnamn'] },
  { key: 'isin', label: 'ISIN', aliases: ['isin'] },
  { key: 'platform', label: 'Platform', aliases: ['platform', 'broker', 'bank'] },
  { key: 'accountType', label: 'Account type', aliases: ['accounttype', 'account type', 'kontotype', 'depot', 'portfolio'] },
  { key: 'assetType', label: 'Asset class', aliases: ['assettype', 'asset type', 'asset class', 'type'] },
  { key: 'owner', label: 'Owner', aliases: ['owner', 'ejer', 'agare', 'eier'] },
  { key: 'quantity', label: 'Quantity', aliases: ['quantity', 'antal', 'antall', 'shares', 'units'] },
  { key: 'avgCost', label: 'Average cost', aliases: ['avgcost', 'avg cost', 'average cost', 'gak', 'gav', 'kostkurs', 'anskaffelseskurs', 'gns kurs', 'snitkurs'] },
  { key: 'currentPrice', label: 'Current price', aliases: ['currentprice', 'current price', 'senest', 'senaste', 'siste', 'last', 'price', 'kurs'] },
  { key: 'currency', label: 'Currency', aliases: ['currency', 'valuta'] },
  { key: 'dailyChangePct', label: 'Daily change %', aliases: ['dailychangepct', 'daily change', 'i dag', 'idag', 'i dag %', 'change'] },
  { key: 'notes', label: 'Notes', aliases: ['notes', 'note', 'noter'] },
];

export function fieldsFor(kind) {
  return kind === 'holdings' ? HOLDING_FIELDS : TRANSACTION_FIELDS;
}

/** Guesses a mapping { fieldKey: headerName } from the headers. */
export function guessMapping(headers, kind) {
  const fields = fieldsFor(kind);
  const mapping = {};
  const used = new Set();
  const normed = headers.map(norm);

  for (const field of fields) {
    for (const alias of field.aliases) {
      const idx = normed.findIndex((h, i) => h === alias && !used.has(i));
      if (idx > -1) {
        mapping[field.key] = headers[idx];
        used.add(idx);
        break;
      }
    }
  }

  // Nordnet lists several "Valuta" columns; the one right after the amount is the amount's currency.
  if (kind !== 'holdings' && mapping.amount) {
    const amountIdx = headers.indexOf(mapping.amount);
    const next = headers[amountIdx + 1];
    if (next && norm(next) === norm(mapping.currency || 'valuta')) mapping.currency = next;
  }
  return mapping;
}

/** Decides whether a file looks like transactions or a holdings list. */
export function guessKind(headers) {
  const t = guessMapping(headers, 'transactions');
  const h = guessMapping(headers, 'holdings');
  const tScore = ['raw_type', 'amount', 'trade_date', 'settle_date'].filter((k) => t[k]).length;
  const hScore = ['avgCost', 'currentPrice', 'assetType', 'owner'].filter((k) => h[k]).length;
  return hScore > tScore ? 'holdings' : 'transactions';
}

export function headerSignature(headers) {
  return headers.map(norm).join('|');
}

/** Recognises well-known exports so the platform field can be prefilled. */
export function detectSource(headers) {
  const n = headers.map(norm);
  const has = (...names) => names.every((x) => n.includes(x));
  if (has('name', 'ticker', 'platform', 'accounttype', 'avgcost')) return { platform: null, kind: 'holdings', label: 'MyMoney holdings export' };
  if ((n.includes('isin') && (n.includes('transaktionstype') || n.includes('transaktionstyp') || n.includes('transaksjonstype'))) ||
      (n.includes('isin') && n.includes('transaction type') && n.includes('portfolio'))) {
    return { platform: 'Nordnet', kind: 'transactions', label: 'Nordnet transactions export' };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Row mapping
// ---------------------------------------------------------------------------

const TYPE_RULES = [
  ['buy', /\b(kob|kobt|kop|kopt|kjop|kjopt|buy|bought|osto|purchase)\b/],
  ['sell', /\b(salg|solgt|salj|salt|sold|sell|myynti)\b/],
  ['tax', /(skat|skatt|tax|vero)/],
  ['dividend', /(udbytte|utdelning|utbytte|dividend|osinko)/],
  ['deposit', /(indbetaling|insattning|innskudd|deposit|talletus|indsat)/],
  ['withdrawal', /(udbetaling|haevning|uttag|uttak|withdraw|nosto)/],
  ['interest', /(rente|ranta|interest|korko)/],
  ['fee', /(gebyr|avgift|afgift|fee|kurtage|kurtasje|courtage|palkkio)/],
  ['transfer', /(overforsel|overforing|overfoering|flytt|transfer|siirto|indlaeg|indlaegning|udtag|depot ind|depot ud)/],
];

export function normalizeType(rawType, quantity = null) {
  const s = norm(rawType);
  for (const [type, re] of TYPE_RULES) if (re.test(s)) return type;
  if (!s && quantity) return quantity > 0 ? 'buy' : 'sell';
  return 'other';
}

/** One CSV row -> transaction row (without import_id / row_hash). */
export function mapTransactionRow(row, mapping, { platform, owner = null } = {}) {
  const get = (key) => (mapping[key] ? row[mapping[key]] ?? '' : '');
  const quantity = parseNumber(get('quantity'));
  const rawType = get('raw_type') || null;
  const tradeDate = parseDate(get('trade_date')) || parseDate(get('settle_date'));
  return {
    platform,
    owner,
    account: get('account') || null,
    trade_date: tradeDate,
    settle_date: parseDate(get('settle_date')),
    type: normalizeType(rawType, quantity),
    raw_type: rawType,
    security_name: get('security_name') || null,
    symbol: get('symbol') || null,
    isin: get('isin') ? get('isin').toUpperCase() : null,
    quantity,
    price: parseNumber(get('price')),
    amount: parseNumber(get('amount')),
    currency: get('currency') ? get('currency').toUpperCase() : null,
    fees: parseNumber(get('fees')),
    fx_rate: parseNumber(get('fx_rate')),
    external_id: get('external_id') || null,
    description: get('description') || null,
    raw: row,
  };
}

/** One CSV row -> MyMoney holding (fields used by PortfolioStore.upsertHolding). */
export function mapHoldingRow(row, mapping, { platform, owner = null } = {}) {
  const get = (key) => (mapping[key] ? row[mapping[key]] ?? '' : '');
  const quantity = parseNumber(get('quantity')) ?? 0;
  const avgCost = parseNumber(get('avgCost'));
  const currentPrice = parseNumber(get('currentPrice'));
  return {
    name: get('name') || get('ticker') || get('isin'),
    ticker: get('ticker') || '',
    platform: get('platform') || platform,
    accountType: get('accountType') || '',
    assetType: get('assetType') || '',
    owner: get('owner') || owner || 'Joint',
    quantity,
    avgCost: avgCost ?? currentPrice ?? 0,
    currentPrice: currentPrice ?? avgCost ?? 0,
    currency: (get('currency') || 'NOK').toUpperCase(),
    dailyChangePct: parseNumber(get('dailyChangePct')) ?? 0,
    notes: [get('notes'), get('isin') ? `ISIN ${get('isin')}` : ''].filter(Boolean).join(' · '),
  };
}

/** A transaction row is worth keeping if it has a date or an amount or a quantity. */
export function isMeaningfulTransaction(tx) {
  return Boolean(tx.trade_date || tx.amount !== null || tx.quantity !== null);
}

/** Stable hash so re-importing the same file (or an overlapping export) adds no duplicates. */
export async function rowHash(platform, row, occurrence = 0) {
  const text = `${platform}\u0000${JSON.stringify(Object.values(row))}\u0000${occurrence}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Adds row_hash to each transaction; identical rows inside one file get distinct hashes. */
export async function withRowHashes(transactions) {
  const seen = new Map();
  const out = [];
  for (const tx of transactions) {
    const key = `${tx.platform}\u0000${JSON.stringify(Object.values(tx.raw))}`;
    const n = seen.get(key) || 0;
    seen.set(key, n + 1);
    out.push({ ...tx, row_hash: await rowHash(tx.platform, tx.raw, n) });
  }
  return out;
}

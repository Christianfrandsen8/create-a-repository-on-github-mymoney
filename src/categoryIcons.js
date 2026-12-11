// Category icons, in the style of a bank app's spending list: a simple line icon in a round light-grey
// circle to the left of the category's name. Own SVGs (24×24, stroke only, currentColor), no assets
// from any bank. Every built-in category and every Forbrug group has a default; any category can get
// another one on the Privatudgifter page (Kategorier), saved in household.categoryIcons = { id: icon }.
// An own category without a saved icon gets one from its name (`guessIcon`), else the tag.

const ICONS = {
  piggy: '<path d="M5 11.5C5 8.5 8 6.5 12 6.5s7 2 7 5c0 1.6-.8 2.9-2 3.8V19h-3v-2h-4v2H7v-3.7c-1.2-.9-2-2.2-2-3.8z"/><path d="M19 10.5h2"/><path d="M10 6.7V5h3"/><circle cx="15" cy="10" r=".5"/>',
  kite: '<path d="M14 3l6 6-8 6-4-4z"/><path d="M8 11l6 0M12 15l2-12"/><path d="M8 11c-2 2-2 4-4 5s-1 3 1 2"/>',
  home: '<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9v12h5v-6h4v6h5V9"/>',
  mirror: '<circle cx="12" cy="9" r="6"/><path d="M12 15v6M9 21h6"/><path d="M10 9.5l3-3M11 11.5l3-3"/>',
  car: '<path d="M4 16v-3.5L6.2 8h11.6l2.2 4.5V16z"/><path d="M4 12.5h16"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.5h12.2L22 7H6"/>',
  play: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9v6l5-3z"/>',
  umbrella: '<path d="M3 12a9 9 0 0 1 18 0z"/><path d="M12 12v6.5a2 2 0 0 1-4 0"/><path d="M12 3V2"/>',
  bank: '<path d="M3 9.5L12 4l9 5.5"/><path d="M5 10v8M9.7 10v8M14.3 10v8M19 10v8M3 21h18"/>',
  train: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 10.5h14"/><circle cx="9" cy="14" r=".6"/><circle cx="15" cy="14" r=".6"/><path d="M8.5 21l2-4M15.5 21l-2-4"/>',
  dumbbell: '<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>',
  shirt: '<path d="M8 3L3 6l2 4 3-1v12h8V9l3 1 2-4-5-3c-1 1.5-2.4 2.2-4 2.2S9 4.5 8 3z"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13"/><path d="M12 8C10.5 4 6.5 4 6.5 6.3S10 8 12 8zM12 8c1.5-4 5.5-4 5.5-1.7S14 8 12 8z"/>',
  heart: '<path d="M12 20s-8-4.8-8-10.5A4 4 0 0 1 12 8a4 4 0 0 1 8 1.5C20 15.2 12 20 12 20z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  plane: '<path d="M10.5 13.5L3 11l1.5-1.5 8 .5 4.5-5a2 2 0 0 1 3 3l-5 4.5.5 8L14 22l-2.5-7.5L8 18v3l-1.5 1-1-4-4-1 1-1.5h3z"/>',
  dots: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  receipt: '<path d="M6 2.5h12v19l-3-2-3 2-3-2-3 2z"/><path d="M9 7.5h6M9 11h6M9 14.5h4"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 13h18"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 2.7-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.2"/><path d="M16.5 15c2.5 0 4.5 1.7 4.5 4"/>',
  coffee: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  book: '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>',
  paw: '<circle cx="6.5" cy="10" r="1.6"/><circle cx="17.5" cy="10" r="1.6"/><circle cx="9.8" cy="5.8" r="1.6"/><circle cx="14.2" cy="5.8" r="1.6"/><path d="M12 12c-3 0-5.5 4-5.5 6s2.5 2.2 5.5 1 5.5 1 5.5-1-2.5-6-5.5-6z"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  tools: '<path d="M14.5 5.5a4 4 0 0 0 5 5L12 18a2.1 2.1 0 0 1-3-3z"/><path d="M14.5 5.5L17 3l4 4-2.5 2.5"/><path d="M5 21l4-4"/>',
};

/** The icons to pick from, with a Danish name for the picker. */
export const ICON_CHOICES = [
  ['tag', 'Mærke'],
  ['kite', 'Fritid'],
  ['home', 'Bolig'],
  ['cart', 'Indkøb'],
  ['coffee', 'Café'],
  ['car', 'Bil'],
  ['train', 'Transport'],
  ['plane', 'Fly'],
  ['sun', 'Ferie'],
  ['play', 'Medier'],
  ['music', 'Musik'],
  ['phone', 'Telefon'],
  ['umbrella', 'Forsikring'],
  ['heart', 'Sundhed'],
  ['dumbbell', 'Sport'],
  ['mirror', 'Personlig pleje'],
  ['shirt', 'Tøj'],
  ['gift', 'Gave'],
  ['briefcase', 'Arbejde'],
  ['people', 'Familie'],
  ['paw', 'Dyr'],
  ['book', 'Bøger'],
  ['tools', 'Værktøj'],
  ['piggy', 'Opsparing'],
  ['bank', 'Lån'],
  ['receipt', 'Regninger'],
  ['wallet', 'Pung'],
  ['dots', 'Andet'],
];

/** Defaults for the built-in categories (spending.js ids) and the Forbrug groups (spendSummary.js ids). */
export const DEFAULT_ICONS = {
  loan: 'bank',
  housing: 'home',
  insurance: 'umbrella',
  subscriptions: 'play',
  food: 'cart',
  transport: 'train',
  car: 'car',
  sports: 'dumbbell',
  beauty: 'mirror',
  clothes: 'shirt',
  gifts: 'gift',
  health: 'heart',
  private: 'kite',
  holiday: 'sun',
  other: 'dots',
  invest: 'piggy',
  income: 'wallet',
  transfer: 'dots',
  // Forbrug groups
  fixed: 'receipt',
  privBudget: 'wallet',
  privOther: 'kite',
  oneOff: 'tag',
};

// An own category's icon from its name, before one is picked.
const BY_NAME = [
  [/arbejd|job/, 'briefcase'],
  [/børn|boern|barn|familie|baby/, 'people'],
  [/kaffe|café|cafe|restaurant|takeaway/, 'coffee'],
  [/hund|kat\b|dyr|kæledyr/, 'paw'],
  [/bog|bøger|boeger|skole|uddannelse|kursus/, 'book'],
  [/telefon|mobil/, 'phone'],
  [/musik|koncert/, 'music'],
  [/have|værktøj|haandværk|håndværk|reparation/, 'tools'],
  [/fly|rejse/, 'plane'],
  [/gave/, 'gift'],
  [/opspar|invest/, 'piggy'],
];
export function guessIcon(label) {
  const t = String(label || '').toLowerCase();
  const hit = BY_NAME.find(([re]) => re.test(t));
  return hit ? hit[1] : 'tag';
}

/** The icon name for a category or group id: the one picked (household.categoryIcons), the default, or a guess from the name. */
export function iconFor(h = {}, id, label = '') {
  const picked = h && h.categoryIcons && h.categoryIcons[id];
  if (picked && ICONS[picked]) return picked;
  return DEFAULT_ICONS[id] || guessIcon(label);
}

/** The round icon (decorative: the name stands beside it). */
export function iconHtml(name) {
  const body = ICONS[name] || ICONS.tag;
  return `<span class="cat-ico" aria-hidden="true"><svg viewBox="0 0 24 24">${body}</svg></span>`;
}

/** A category's name with its icon in front. `labelHtml` is already escaped. */
export function withIcon(h, id, labelHtml, plainLabel = '') {
  return `<span class="cat-name">${iconHtml(iconFor(h, id, plainLabel))}<span>${labelHtml}</span></span>`;
}

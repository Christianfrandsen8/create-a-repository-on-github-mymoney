/**
 * Keep what the person is typing when the page is drawn again.
 *
 * The app redraws a whole tab on every state change (cloud sync, coming back to the app, trades
 * loaded, a save). That closed open <details> and dropped half-typed figures. Before a redraw,
 * `snapshotForms` notes which <details id> are open, the figures typed into forms marked
 * `data-keep-input` (only those that differ from what the page drew) and which field had focus;
 * `restoreForms` puts them back on the new page.
 */

const formKey = (form) => form.getAttribute('data-keep-input') || '';

export function snapshotForms(root) {
  if (!root) return null;
  const open = [...root.querySelectorAll('details[id]')].filter((d) => d.open).map((d) => d.id);
  const values = [];
  for (const form of root.querySelectorAll('form[data-keep-input]')) {
    for (const el of form.elements) {
      if (!el.name || el.type === 'submit' || el.type === 'button') continue;
      const drawn = el.tagName === 'SELECT' ? [...el.options].find((o) => o.defaultSelected)?.value ?? el.options[0]?.value : el.defaultValue;
      if (el.value !== drawn) values.push([formKey(form), el.name, el.value]);
    }
  }
  const active = root.ownerDocument && root.ownerDocument.activeElement;
  const activeForm = active && active.form && active.form.hasAttribute && active.form.hasAttribute('data-keep-input') ? active.form : null;
  let focus = null;
  if (activeForm && root.contains(active) && active.name) {
    let start = null;
    let end = null;
    try {
      start = active.selectionStart;
      end = active.selectionEnd;
    } catch {
      // number inputs have no selection
    }
    focus = { form: formKey(activeForm), name: active.name, start, end };
  }
  return { open, values, focus };
}

const field = (root, form, name) => {
  const f = root.querySelector(`form[data-keep-input="${CSS.escape(form)}"]`);
  return f ? [...f.elements].find((el) => el.name === name) : null;
};

export function restoreForms(root, snap) {
  if (!root || !snap) return;
  for (const id of snap.open) {
    const d = root.querySelector(`details#${CSS.escape(id)}`);
    if (d) d.open = true;
  }
  for (const [form, name, value] of snap.values) {
    const el = field(root, form, name);
    if (!el || el.value === value) continue;
    el.value = value;
    // A figure typed over the actual one is no longer the suggestion.
    el.classList.remove('sc-suggest');
  }
  if (snap.focus) {
    const el = field(root, snap.focus.form, snap.focus.name);
    if (el) {
      el.focus({ preventScroll: true });
      try {
        if (snap.focus.start !== null) el.setSelectionRange(snap.focus.start, snap.focus.end);
      } catch {
        // number inputs have no selection
      }
    }
  }
}

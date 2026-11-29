'use strict';
const KEY = 'duit.v1';
const OUT = ['Food', 'Transport', 'Bills', 'Shopping', 'Health', 'Family', 'Fun', 'Savings', 'Other'];
const IN = ['Salary', 'Business', 'Gift', 'Other'];
const CURRENCIES = ['BND', 'MYR', 'SGD', 'IDR', 'USD', 'GBP', 'EUR', 'AUD'];
const MAX = 1e11; // cents
const $ = id => document.getElementById(id);
const fresh = () => ({ currency: 'BND', budget: 0, entries: [], seen: [], backup: '', hide: false });

const pad = n => String(n).padStart(2, '0');
const iso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const validDate = s => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return y >= 1970 && iso(new Date(y, m - 1, d)) === s;
};
// "1,234.50" or "12,50" -> cents, or null
function cents(text) {
  let s = String(text).trim().replace(/\s/g, '');
  if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return c > 0 && c <= MAX ? c : null;
}
// Accept only well-formed data (used for storage and restored backups)
function clean(raw) {
  if (!raw || !Array.isArray(raw.entries)) throw new Error('not duit data');
  const s = fresh();
  if (CURRENCIES.includes(raw.currency)) s.currency = raw.currency;
  if (Number.isInteger(raw.budget) && raw.budget > 0 && raw.budget <= MAX) s.budget = raw.budget;
  s.entries = raw.entries.map(e => {
    if (!e || typeof e.id !== 'string' || !['in', 'out'].includes(e.type) || !Number.isInteger(e.amount) ||
        e.amount <= 0 || e.amount > MAX || !validDate(e.date)) throw new Error('bad entry');
    return { id: e.id, type: e.type, amount: e.amount, date: e.date,
      category: String(e.category || 'Other').slice(0, 30), note: String(e.note || '').slice(0, 100) };
  });
  if (Array.isArray(raw.seen)) s.seen = raw.seen.filter(x => typeof x === 'string');
  if (validDate(raw.backup)) s.backup = raw.backup;
  s.hide = raw.hide === true;
  return s;
}

let state = fresh(), locked = false, editing = null;
let view = new Date(); view.setDate(1);

function warn(msg) { $('warn').textContent = msg; $('warn').hidden = false; }
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    state = raw ? clean(JSON.parse(raw)) : fresh();
    locked = false;
  } catch (e) {
    // Never overwrite data we cannot read
    locked = true;
    warn('duit could not read your saved data, so saving is paused to protect it. Close and reopen the app. If this stays, restore a backup in Settings. (Private Browsing can also cause this.)');
  }
}
// Apply a change and save it; roll back if saving fails
function commit(change) {
  if (locked) { alert('Saving is paused. Nothing was changed.'); return false; }
  const before = JSON.stringify(state);
  change(state);
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { state = JSON.parse(before); alert('Could not save. Your iPhone storage may be full, or this is a private tab.'); render(); return false; }
  render(); return true;
}

const fmt = c => new Intl.NumberFormat('en-GB', { style: 'currency', currency: state.currency, currencyDisplay: 'narrowSymbol' }).format(c / 100);
const sum = (list, type) => list.reduce((t, e) => t + (e.type === type ? e.amount : 0), 0);
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }

function render() {
  const month = iso(view).slice(0, 7);
  const items = state.entries.filter(e => e.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date));
  const inc = sum(items, 'in'), exp = sum(items, 'out');
  $('monthName').textContent = view.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  $('net').textContent = fmt(inc - exp);
  $('net').classList.toggle('neg', inc < exp);
  $('inc').textContent = fmt(inc);
  $('exp').textContent = fmt(exp);
  $('total').textContent = fmt(sum(state.entries, 'in') - sum(state.entries, 'out'));
  $('budgetBox').hidden = !state.budget;
  if (state.budget) {
    const left = state.budget - exp;
    $('bar').value = Math.min(100, exp / state.budget * 100);
    $('bar').classList.toggle('over', left < 0);
    $('budgetText').textContent = left < 0 ? `${fmt(-left)} over your ${fmt(state.budget)} budget` : `${fmt(left)} left of ${fmt(state.budget)} budget`;
  }
  const totals = new Map();
  items.filter(e => e.type === 'out').forEach(e => totals.set(e.category, (totals.get(e.category) || 0) + e.amount));
  $('catsBox').hidden = !totals.size;
  $('cats').replaceChildren(...[...totals].sort((a, b) => b[1] - a[1]).map(([name, v]) => {
    const row = el('div', 'cat'), top = el('div'), p = el('progress');
    top.append(el('span', '', name), el('span', 'money', fmt(v)));
    p.max = exp; p.value = v; row.append(top, p); return row;
  }));
  const nodes = []; let day = '';
  for (const e of items) {
    if (e.date !== day) {
      day = e.date;
      nodes.push(el('div', 'day', new Date(day + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })));
    }
    const b = el('button', 'row'), left = el('span', '', e.category);
    b.type = 'button';
    if (e.note) left.append(el('small', '', e.note));
    b.append(left, el('span', e.type === 'in' ? 'money in' : 'money', (e.type === 'in' ? '+' : '−') + fmt(e.amount)));
    b.onclick = () => openEntry(e);
    nodes.push(b);
  }
  $('list').replaceChildren(...(nodes.length ? nodes : [el('p', 'empty', 'Nothing yet. Tap + Add to record your first one.')]));
  document.body.classList.toggle('private', state.hide);
  $('hide').textContent = state.hide ? 'Show' : 'Hide';
}

const type = () => $('entryForm').elements.type.value;
function fillCategories(selected) {
  const list = [...(type() === 'in' ? IN : OUT)];
  if (selected && !list.includes(selected)) list.push(selected);
  $('category').replaceChildren(...list.map(c => new Option(c, c)));
  if (selected) $('category').value = selected;
}
function openEntry(e) {
  editing = e ? e.id : null;
  $('entryForm').reset();
  $('entryForm').elements.type.value = e ? e.type : 'out';
  fillCategories(e && e.category);
  $('amount').value = e ? (e.amount / 100).toFixed(2) : '';
  $('note').value = e ? e.note : '';
  const today = iso();
  $('date').value = e ? e.date : (today.startsWith(iso(view).slice(0, 7)) ? today : iso(view));
  $('entryTitle').textContent = e ? 'Edit entry' : 'New entry';
  $('del').hidden = !e;
  $('entryError').textContent = '';
  $('entry').showModal();
  if (!e) $('amount').focus();
}
$('entryForm').addEventListener('change', ev => { if (ev.target.name === 'type') fillCategories(); });
$('entryForm').onsubmit = ev => {
  ev.preventDefault();
  const amount = cents($('amount').value), date = $('date').value;
  if (!amount) return void ($('entryError').textContent = 'Enter an amount above 0, with up to 2 decimals.');
  if (!validDate(date)) return void ($('entryError').textContent = 'Choose a date.');
  const item = { id: editing || uid(), type: type(), amount, date, category: $('category').value, note: $('note').value.trim() };
  const ok = commit(s => { const i = s.entries.findIndex(x => x.id === item.id); if (i < 0) s.entries.push(item); else s.entries[i] = item; });
  if (ok) { view = new Date(date + 'T00:00'); view.setDate(1); render(); $('entry').close(); }
};
$('del').onclick = () => {
  if (confirm('Delete this entry?') && commit(s => { s.entries = s.entries.filter(x => x.id !== editing); })) $('entry').close();
};
$('add').onclick = () => openEntry();
$('prev').onclick = () => { view.setMonth(view.getMonth() - 1); render(); };
$('next').onclick = () => { view.setMonth(view.getMonth() + 1); render(); };
$('hide').onclick = () => commit(s => { s.hide = !s.hide; });
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

function showSettings() {
  $('currency').value = state.currency;
  $('budget').value = state.budget ? (state.budget / 100).toFixed(2) : '';
  $('lastBackup').textContent = state.backup ? `Last backup started ${state.backup}.` : 'No backup yet. Deleting the app or clearing website data can erase your entries.';
}
$('currency').replaceChildren(...CURRENCIES.map(c => new Option(c, c)));
$('openSettings').onclick = () => { showSettings(); $('settings').showModal(); };
$('currency').onchange = () => commit(s => { s.currency = $('currency').value; });
$('budget').onchange = () => {
  const text = $('budget').value.trim(), v = cents(text);
  if (text && !v && Number(text) !== 0) { alert('Enter a number, for example 800.'); return showSettings(); }
  commit(s => { s.budget = v || 0; }); showSettings();
};

async function saveFile(name, text, mime) {
  const file = new File([text], name, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = el('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return true;
}
$('backup').onclick = async () => {
  if (await saveFile(`duit-backup-${iso()}.json`, JSON.stringify(state), 'application/json')) { commit(s => { s.backup = iso(); }); showSettings(); }
};
$('csv').onclick = () => {
  // Leading apostrophe stops spreadsheets running text as a formula
  const q = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const rows = [...state.entries].sort((a, b) => a.date.localeCompare(b.date))
    .map(e => [q(e.date), q(e.type), (e.amount / 100).toFixed(2), q(state.currency), q(e.category), q(e.note)].join(','));
  saveFile(`duit-${iso()}.csv`, ['date,type,amount,currency,category,note', ...rows].join('\r\n'), 'text/csv');
};
function pick(input, handler) {
  $(input).onchange = async () => {
    const f = $(input).files[0]; $(input).value = '';
    if (!f) return;
    if (f.size > 5e6) return alert('That file is too large.');
    handler(await f.text());
  };
}
$('restoreBtn').onclick = () => $('restoreFile').click();
pick('restoreFile', text => {
  let data;
  try { data = clean(JSON.parse(text)); } catch (e) { return alert('That is not a valid duit backup. Nothing was changed.'); }
  if (!confirm(`Replace everything on this phone with this backup (${data.entries.length} entries)?`)) return;
  const was = locked; locked = false;
  if (commit(() => { state = data; })) { $('warn').hidden = true; showSettings(); alert('Backup restored.'); } else locked = was;
});
$('quickBtn').onclick = () => $('quickFile').click();
// Lines written by the Shortcut: yyyy-MM-dd HH:mm:ss|amount|category|note
pick('quickFile', text => {
  const seen = new Set(state.seen), found = []; let skipped = 0;
  for (const line of text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
    const [when = '', amt = '', cat = '', ...rest] = line.split('|');
    const date = when.slice(0, 10), amount = cents(amt);
    if (!validDate(date) || !amount) { skipped++; continue; }
    if (seen.has(line)) continue;
    seen.add(line);
    found.push({ line, entry: { id: uid(), type: 'out', amount, date, category: OUT.includes(cat.trim()) ? cat.trim() : 'Other', note: rest.join('|').trim().slice(0, 100) } });
  }
  if (found.length && !commit(s => { found.forEach(f => { s.entries.push(f.entry); s.seen.push(f.line); }); })) return;
  alert(`Added ${found.length} new ${found.length === 1 ? 'entry' : 'entries'}.` + (skipped ? ` ${skipped} line(s) could not be read.` : ''));
});
$('wipe').onclick = () => {
  if (!confirm('Erase ALL duit data on this phone?') || !confirm('This cannot be undone. Erase now?')) return;
  try { localStorage.removeItem(KEY); } catch (e) { return alert('Could not erase.'); }
  state = fresh(); locked = false; $('warn').hidden = true; render(); $('settings').close();
};

window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) { load(); render(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
$('install').hidden = standalone;
load(); render();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

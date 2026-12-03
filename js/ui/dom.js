import { esc } from '../util.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Échap ferme la modale du dessus même si le focus est retombé sur <body> après un re-rendu.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.isComposing) return;
  const top = $$('dialog[open]').pop();
  if (!top) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  top.close();
}, true);

export function toast(message, { action, onAction, kind = 'info', timeout = 4500 } = {}) {
  const host = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button" class="btn btn-ghost btn-sm">${esc(action)}</button>` : ''}<button type="button" class="icon-btn btn-sm" aria-label="Fermer">✕</button>`;
  const close = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 180); };
  if (action) el.querySelector('.btn').addEventListener('click', () => { onAction?.(); close(); });
  el.querySelector('.icon-btn').addEventListener('click', close);
  host.append(el);
  if (timeout) setTimeout(close, kind === 'error' ? timeout * 2 : timeout);
}

/**
 * Generic modal form. Resolves with { action, form } or null when closed (Échap / Annuler).
 * Entrée validates (except in textareas), Échap closes.
 */
export function formDialog({ title, body, actions = [{ label: 'OK', value: 'ok', primary: true }], wide = false, className = '', onMount, onSubmit }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = `dialog ${wide ? 'dialog-wide' : ''} ${className}`;
    dlg.innerHTML = `<form method="dialog" novalidate>
      <header class="dialog-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Fermer (Échap)">✕</button></header>
      <div class="dialog-body">${body}</div>
      <p class="form-error" role="alert" hidden></p>
      <footer class="dialog-foot">
        ${actions.map((a) => `<button type="${a.primary ? 'submit' : 'button'}" value="${esc(a.value)}" class="btn ${a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : 'btn-ghost'} ${a.left ? 'push-left' : ''}" data-action="${esc(a.value)}">${esc(a.label)}</button>`).join('')}
      </footer></form>`;
    document.body.append(dlg);
    const form = dlg.querySelector('form');
    const errorEl = dlg.querySelector('.form-error');
    let result = null;
    const showError = (msg) => { errorEl.textContent = msg || ''; errorEl.hidden = !msg; };
    const finish = async (action) => {
      if (onSubmit) {
        const r = await onSubmit(action, form, dlg);
        if (r === false) return;
        if (typeof r === 'string') { showError(r); return; }
      }
      result = { action, form };
      dlg.close();
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      finish(e.submitter?.value || actions.find((a) => a.primary)?.value || 'ok');
    });
    dlg.querySelectorAll('button[data-action]:not([type=submit])').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.action === 'cancel') dlg.close();
      else finish(b.dataset.action);
    }));
    dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      const t = e.target;
      if (t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.closest('[data-no-enter]')) return;
      if (t.tagName === 'INPUT' && ['checkbox', 'radio'].includes(t.type)) { e.preventDefault(); t.click(); return; }
      e.preventDefault();
      form.requestSubmit();
    });
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(result);
    });
    onMount?.(form, dlg, showError);
    dlg.showModal();
    const first = dlg.querySelector('[autofocus]') || dlg.querySelector('.dialog-body input:not([type=hidden]), .dialog-body select, .dialog-body textarea') || dlg.querySelector('.dialog-foot button[type=submit]');
    first?.focus();
  });
}

export async function confirmDialog(message, { title = 'Confirmer', ok = 'Confirmer', danger = false, details = '' } = {}) {
  const r = await formDialog({
    title,
    body: `<p>${esc(message)}</p>${details}`,
    actions: [{ label: 'Annuler', value: 'cancel' }, { label: ok, value: 'ok', primary: true, danger }],
  });
  return r?.action === 'ok';
}

let openMenuEl = null;
export function closeMenu() {
  openMenuEl?.remove();
  openMenuEl = null;
}
/** Small action menu anchored to an element (keyboard and touch friendly). */
export function openMenu(anchor, items) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = items
    .filter(Boolean)
    .map((it, i) => (it === '-' ? '<hr>' : `<button type="button" role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}" ${it.disabled ? 'disabled' : ''}>${it.icon ? `<span aria-hidden="true">${it.icon}</span>` : ''}${esc(it.label)}</button>`))
    .join('');
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  menu.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left))}px`;
  menu.style.top = `${r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
  const list = items.filter(Boolean);
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    const it = list[Number(b.dataset.i)];
    closeMenu();
    it.run?.();
  });
  menu.addEventListener('keydown', (e) => {
    const buttons = [...menu.querySelectorAll('button:not([disabled])')];
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(i + 1) % buttons.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length]?.focus(); }
    if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); anchor.focus(); }
  });
  openMenuEl = menu;
  menu.querySelector('button:not([disabled])')?.focus();
  setTimeout(() => {
    const off = (e) => {
      if (!menu.contains(e.target)) { closeMenu(); document.removeEventListener('pointerdown', off, true); }
    };
    document.addEventListener('pointerdown', off, true);
  });
}

export function download(filename, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

export function pickFile(accept = '.json,application/json') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files[0] || null));
    input.click();
  });
}

import { esc, uid } from '../util.js';
import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let openMenuEl = null;
let openMenuAnchor = null;
let menuAbort = null;

export function isMenuOpen() {
  return Boolean(openMenuEl && openMenuEl.isConnected);
}

// Progressive Escape:
// 1. If a floating menu is open, let the menu's Escape handler close it.
// 2. If focus is inside a non-empty search input inside a dialog (e.g. PDA filter), clear the search first.
// 3. Otherwise request-close the topmost open dialog (respecting any isDirty guard).
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.isComposing) return;
  if (isMenuOpen()) return;
  const top = $$('dialog[open]').pop();
  if (!top) return;
  const active = document.activeElement;
  if (active && top.contains(active) && active.matches?.('input[type="search"]') && active.value) {
    e.preventDefault();
    e.stopImmediatePropagation();
    active.value = '';
    active.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  if (typeof top._requestClose === 'function') top._requestClose();
  else top.close();
}, true);

function mountToastHost() {
  const host = document.getElementById('toasts');
  if (!host) return null;
  if (typeof host.showPopover === 'function') {
    try {
      if (host.matches(':popover-open')) host.hidePopover();
      host.showPopover();
      return host;
    } catch { /* fallback below */ }
  }
  const activeDlg = $$('dialog[open]').pop();
  if (activeDlg) {
    let local = activeDlg.querySelector('.dlg-toasts');
    if (!local) {
      local = document.createElement('div');
      local.className = 'toasts dlg-toasts no-print';
      activeDlg.append(local);
    }
    return local;
  }
  return host;
}

export function toast(message, { action, onAction, kind = 'info', timeout = 4500 } = {}) {
  const host = mountToastHost();
  if (!host) return;
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button" class="btn btn-ghost btn-sm">${esc(action)}</button>` : ''}<button type="button" class="icon-btn btn-sm" aria-label="Fermer">${icon('close', 'ico ico-sm')}</button>`;
  const close = () => {
    el.classList.add('leaving');
    setTimeout(() => {
      el.remove();
      if (host.id === 'toasts' && !host.children.length && typeof host.hidePopover === 'function') {
        try { if (host.matches(':popover-open')) host.hidePopover(); } catch { /* ignore */ }
      }
    }, 180);
  };
  if (action) el.querySelector('.btn').addEventListener('click', () => { onAction?.(); close(); });
  el.querySelector('.icon-btn').addEventListener('click', close);
  host.append(el);
  if (timeout) setTimeout(close, kind === 'error' ? timeout * 2 : timeout);
}

/**
 * Generic modal form. Resolves with { action, form } or null when closed (Échap / Annuler).
 * Supports optional `isDirty(form)` guard and `skipAutoFocus` (e.g. mobile consultation).
 */
export function formDialog({
  title, headerHtml = '', footHint = '', body,
  actions = [{ label: 'OK', value: 'ok', primary: true }],
  wide = false, className = '', isDirty = null, skipAutoFocus = false,
  onMount, onSubmit,
}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    const titleId = uid('dlg_t');
    dlg.className = `dialog ${wide ? 'dialog-wide' : ''} ${className}`.trim();
    dlg.setAttribute('aria-labelledby', titleId);
    const renderedHeader = headerHtml
      ? headerHtml.replace(/<h2(\b[^>]*)>/i, `<h2 id="${titleId}"$1>`)
      : `<h2 id="${titleId}">${esc(title)}</h2>`;
    dlg.innerHTML = `<form method="dialog" novalidate>
      <header class="dialog-head">
        <div class="dialog-head-copy">${renderedHeader}</div>
        <button type="button" class="icon-btn btn-sm" data-close aria-label="Fermer (Échap)">${icon('close', 'ico')}</button>
      </header>
      <div class="dialog-body">${body}</div>
      <p class="form-error" role="alert" hidden></p>
      <footer class="dialog-foot">
        ${(() => {
          const left = actions.filter((a) => a.left);
          return left.map((a, idx) => `<button type="button" value="${esc(a.value)}" class="btn ${a.danger ? (a.ghost ? 'btn-danger-ghost' : 'btn-danger') : 'btn-ghost'}${idx === left.length - 1 ? ' push-left' : ''}" data-action="${esc(a.value)}">${a.icon || ''}${esc(a.label)}</button>`).join('');
        })()}
        ${footHint ? `<span class="foot-hint">${esc(footHint)}</span>` : ''}
        ${actions.filter((a) => !a.left).map((a) => `<button type="${a.primary ? 'submit' : 'button'}" value="${esc(a.value)}" class="btn ${a.primary ? 'btn-primary' : a.danger ? (a.ghost ? 'btn-danger-ghost' : 'btn-danger') : 'btn-ghost'}" data-action="${esc(a.value)}">${a.icon || ''}${esc(a.label)}</button>`).join('')}
      </footer></form>`;
    document.body.append(dlg);
    const form = dlg.querySelector('form');
    const errorEl = dlg.querySelector('.form-error');
    let result = null;
    let confirmingClose = false;

    const showError = (msg) => { errorEl.textContent = msg || ''; errorEl.hidden = !msg; };
    const requestClose = async () => {
      if (confirmingClose) return;
      if (typeof isDirty === 'function' && isDirty(form)) {
        confirmingClose = true;
        const ok = await confirmDialog('Quitter sans enregistrer ? Vos modifications seront perdues.', {
          title: 'Modifications non enregistrées',
          ok: 'Ignorer les modifications',
          cancelLabel: 'Continuer l’édition',
          danger: true,
        });
        confirmingClose = false;
        if (!ok) return;
      }
      dlg.close();
    };
    dlg._requestClose = requestClose;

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
      if (b.dataset.action === 'cancel') requestClose();
      else finish(b.dataset.action);
    }));
    dlg.querySelector('[data-close]').addEventListener('click', () => requestClose());
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      if (e.altKey && actions.some((a) => a.value === 'save_next')) {
        e.preventDefault();
        finish('save_next');
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        form.requestSubmit();
        return;
      }
      if (e.shiftKey) return;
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
    if (!skipAutoFocus) {
      const first = dlg.querySelector('[autofocus]') || dlg.querySelector('.dialog-body input:not([type=hidden]), .dialog-body select, .dialog-body textarea') || dlg.querySelector('.dialog-foot button[type=submit]');
      first?.focus();
    } else {
      dlg.querySelector('[data-close]')?.focus({ preventScroll: true });
    }
  });
}

export async function confirmDialog(message, { title = 'Confirmer', ok = 'Confirmer', cancelLabel = 'Annuler', danger = false, details = '' } = {}) {
  const r = await formDialog({
    title,
    body: `<p>${esc(message)}</p>${details}`,
    actions: [{ label: cancelLabel, value: 'cancel' }, { label: ok, value: 'ok', primary: true, danger }],
  });
  return r?.action === 'ok';
}

export function closeMenu() {
  menuAbort?.abort();
  menuAbort = null;
  openMenuEl?.remove();
  openMenuEl = null;
  if (openMenuAnchor) {
    openMenuAnchor.setAttribute('aria-expanded', 'false');
    openMenuAnchor = null;
  }
}

/** Small action menu anchored to an element (leak-free AbortController, scroll-safe, keyboard/touch friendly). */
export function openMenu(anchor, items) {
  const sameAnchor = isMenuOpen() && openMenuAnchor === anchor;
  closeMenu();
  if (sameAnchor) return;

  const list = items.filter(Boolean);
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = list
    .map((it, i) => {
      if (it === '-') return '<hr>';
      if (it.section) return `<div class="menu-section" role="presentation">${esc(it.section)}</div>`;
      if (it.meta) return `<div class="menu-meta" role="presentation">${esc(it.meta)}</div>`;
      return `<button type="button" role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}" ${it.disabled ? 'disabled' : ''}>${it.icon ? `<span class="menu-ico" aria-hidden="true">${it.icon}</span>` : ''}${esc(it.label)}</button>`;
    })
    .join('');

  const host = $$('dialog[open]').pop() || document.body;
  host.append(menu);
  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth;
  const h = Math.min(menu.offsetHeight, window.innerHeight - 16);
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
  const below = r.bottom + h + 8 <= window.innerHeight;
  const top = below ? r.bottom + 4 : Math.max(8, r.top - h - 4);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  anchor.setAttribute('aria-expanded', 'true');
  openMenuEl = menu;
  openMenuAnchor = anchor;
  menuAbort = new AbortController();
  const { signal } = menuAbort;

  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    const it = list[Number(b.dataset.i)];
    closeMenu();
    it.run?.();
  }, { signal });

  menu.addEventListener('keydown', (e) => {
    const buttons = [...menu.querySelectorAll('button:not([disabled])')];
    const i = buttons.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(i + 1) % buttons.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); buttons[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); buttons.at(-1)?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const a = openMenuAnchor; closeMenu(); a?.focus(); }
  }, { signal });

  document.addEventListener('pointerdown', (e) => {
    if (!menu.contains(e.target) && !anchor.contains(e.target)) closeMenu();
  }, { capture: true, signal });
  window.addEventListener('resize', closeMenu, { signal });
  window.addEventListener('scroll', (e) => {
    if (e.target && menu.contains(e.target)) return;
    closeMenu();
  }, { capture: true, signal });

  menu.querySelector('button:not([disabled])')?.focus();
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
    let settled = false;
    const done = (f) => { if (!settled) { settled = true; resolve(f); } };
    input.addEventListener('change', () => done(input.files[0] || null), { once: true });
    input.addEventListener('cancel', () => done(null), { once: true });
    input.click();
  });
}

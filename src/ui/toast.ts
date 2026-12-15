import { AlertTriangle, CheckCircle2, X, XCircle } from 'lucide';
import { t } from '../i18n/index.ts';
import { createLucideIcon } from './icons.ts';

export type ToastKind = 'ok' | 'warn' | 'err';

export interface ToastOptions {
  /** 自動消滅までのミリ秒（0以下で手動クローズまで維持） */
  durationMs?: number;
}

interface ActiveToast {
  id: number;
  kind: ToastKind;
  text: string;
  el: HTMLElement;
  durationMs: number;
  timerId: ReturnType<typeof setTimeout> | null;
}

const DEFAULT_DURATION_MS: Record<ToastKind, number> = {
  ok: 3200,
  warn: 4500,
  err: 5500,
};

const MAX_TOASTS = 4;

let stackEl: HTMLElement | null = null;
let nextToastId = 1;
const activeToasts: ActiveToast[] = [];

function ensureStack(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) {
    return null;
  }
  if (stackEl && stackEl.isConnected && stackEl.parentElement === document.body) {
    return stackEl;
  }
  stackEl = document.createElement('div');
  stackEl.className = 'toast-stack';
  stackEl.setAttribute('aria-live', 'polite');
  stackEl.setAttribute('aria-atomic', 'false');
  document.body.appendChild(stackEl);
  return stackEl;
}

function removeToast(id: number): void {
  const idx = activeToasts.findIndex((item) => item.id === id);
  if (idx === -1) return;
  const [entry] = activeToasts.splice(idx, 1);
  if (entry.timerId !== null) {
    clearTimeout(entry.timerId);
    entry.timerId = null;
  }
  entry.el.remove();
}

function scheduleAutoDismiss(entry: ActiveToast): void {
  if (entry.timerId !== null) {
    clearTimeout(entry.timerId);
    entry.timerId = null;
  }
  if (entry.durationMs <= 0) return;
  entry.timerId = setTimeout(() => {
    removeToast(entry.id);
  }, entry.durationMs);
}

function pauseAutoDismiss(entry: ActiveToast): void {
  if (entry.timerId !== null) {
    clearTimeout(entry.timerId);
    entry.timerId = null;
  }
}

/**
 * 画面右上にCADスタイルのトースト通知を表示する。
 */
export function showToast(kind: ToastKind, text: string, options: ToastOptions = {}): void {
  const stack = ensureStack();
  if (!stack) return;

  // 同一内容のトーストがあれば置き換えてタイマーをリセットする
  for (let i = activeToasts.length - 1; i >= 0; i -= 1) {
    if (activeToasts[i].kind === kind && activeToasts[i].text === text) {
      removeToast(activeToasts[i].id);
    }
  }

  while (activeToasts.length >= MAX_TOASTS) {
    const oldest = activeToasts[0];
    if (oldest) {
      removeToast(oldest.id);
    }
  }

  const id = nextToastId++;
  const durationMs = options.durationMs ?? DEFAULT_DURATION_MS[kind];

  const toastEl = document.createElement('div');
  toastEl.className = `toast-item ${kind}`;
  toastEl.setAttribute('role', kind === 'err' ? 'alert' : 'status');

  const iconNode = kind === 'ok' ? CheckCircle2 : kind === 'warn' ? AlertTriangle : XCircle;
  const iconEl = createLucideIcon(iconNode, {
    size: 15,
    strokeWidth: 2,
    className: 'toast-icon',
  });

  const textEl = document.createElement('span');
  textEl.className = 'toast-text mono';
  textEl.textContent = text;

  const closeLabel = t('share.closeBtn');
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close-btn';
  closeBtn.title = closeLabel;
  closeBtn.setAttribute('aria-label', closeLabel);
  closeBtn.appendChild(createLucideIcon(X, { size: 13 }));
  closeBtn.addEventListener('click', () => removeToast(id));

  toastEl.append(iconEl, textEl, closeBtn);

  const entry: ActiveToast = {
    id,
    kind,
    text,
    el: toastEl,
    durationMs,
    timerId: null,
  };

  toastEl.addEventListener('mouseenter', () => pauseAutoDismiss(entry));
  toastEl.addEventListener('mouseleave', () => scheduleAutoDismiss(entry));
  toastEl.addEventListener('focusin', () => pauseAutoDismiss(entry));
  toastEl.addEventListener('focusout', () => scheduleAutoDismiss(entry));

  activeToasts.push(entry);
  stack.appendChild(toastEl);
  scheduleAutoDismiss(entry);
}

/**
 * 表示中のトースト通知をすべて消去する（テストおよびクリーンアップ用）。
 */
export function clearAllToasts(): void {
  while (activeToasts.length > 0) {
    const item = activeToasts[0];
    if (item) {
      removeToast(item.id);
    }
  }
  if (stackEl) {
    stackEl.remove();
    stackEl = null;
  }
}

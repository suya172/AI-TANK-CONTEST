import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLocale, t } from '../src/i18n/index.ts';
import { clearAllToasts, showToast } from '../src/ui/toast.ts';

interface FakeNode {
  tagName: string;
  className: string;
  id: string;
  textContent: string;
  title: string;
  type: string;
  attrs: Map<string, string>;
  listeners: Map<string, Array<(e?: unknown) => void>>;
  children: FakeNode[];
  parent: FakeNode | null;
  readonly parentElement: FakeNode | null;
  style: Record<string, string>;
  value?: string;
  readonly isConnected: boolean;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  appendChild(child: FakeNode): FakeNode;
  append(...nodes: FakeNode[]): void;
  replaceChildren(...nodes: FakeNode[]): void;
  addEventListener(type: string, cb: (e?: unknown) => void): void;
  dispatchEvent(type: string): void;
  click(): void;
  remove(): void;
  select(): void;
}

function createFakeDom(): { document: Document; body: FakeNode } {
  const makeNode = (tag: string): FakeNode => {
    const node: FakeNode = {
      tagName: tag.toUpperCase(),
      className: '',
      id: '',
      textContent: '',
      title: '',
      type: '',
      attrs: new Map(),
      listeners: new Map(),
      children: [],
      parent: null,
      get parentElement(): FakeNode | null {
        return this.parent;
      },
      style: {},
      get isConnected(): boolean {
        if (this.tagName === 'BODY') return true;
        return this.parent ? this.parent.isConnected : false;
      },
      setAttribute(name: string, value: string) {
        this.attrs.set(name, value);
      },
      getAttribute(name: string) {
        return this.attrs.get(name) ?? null;
      },
      appendChild(child: FakeNode) {
        child.parent = this;
        this.children.push(child);
        return child;
      },
      append(...nodes: FakeNode[]) {
        for (const n of nodes) this.appendChild(n);
      },
      replaceChildren(...nodes: FakeNode[]) {
        for (const c of this.children) c.parent = null;
        this.children = [];
        this.append(...nodes);
      },
      addEventListener(type: string, cb: (e?: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(cb);
        this.listeners.set(type, list);
      },
      dispatchEvent(type: string) {
        for (const cb of this.listeners.get(type) ?? []) {
          cb();
        }
      },
      click() {
        this.dispatchEvent('click');
      },
      remove() {
        if (!this.parent) return;
        this.parent.children = this.parent.children.filter((c) => c !== this);
        this.parent = null;
      },
      select() {},
    };
    return node;
  };

  const body = makeNode('body');
  const fakeDoc = {
    body,
    documentElement: makeNode('html'),
    createElement: (tag: string) => makeNode(tag),
    createElementNS: (_ns: string, tag: string) => makeNode(tag),
  } as unknown as Document;

  return { document: fakeDoc, body };
}

describe('トースト通知システム (toast.ts)', () => {
  const origDocument = globalThis.document;

  afterEach(() => {
    clearAllToasts();
    vi.useRealTimers();
    if (origDocument === undefined) {
      // @ts-expect-error Node環境復元
      delete globalThis.document;
    } else {
      globalThis.document = origDocument;
    }
  });

  it('showToast は種類に応じたロール・クラス・メッセージ・閉じるボタンを右上スタックへ追加し、自動消滅する', () => {
    vi.useFakeTimers();
    const { document, body } = createFakeDom();
    globalThis.document = document;
    setLocale('ja');

    showToast('ok', t('promptManager.copyOk', { chars: '1,234' }));

    expect(body.children).toHaveLength(1);
    const stack = body.children[0];
    expect(stack.className).toBe('toast-stack');
    expect(stack.children).toHaveLength(1);

    const toast = stack.children[0];
    expect(toast.className).toBe('toast-item ok');
    expect(toast.getAttribute('role')).toBe('status');
    const textEl = toast.children[1];
    expect(textEl.textContent).toBe('コピーしました（1,234文字）');

    // ホバー中は消えず、ホバー解除後に自動消滅する
    vi.advanceTimersByTime(2500);
    expect(stack.children).toHaveLength(1);
    toast.dispatchEvent('mouseenter');
    vi.advanceTimersByTime(5000);
    expect(stack.children).toHaveLength(1);

    toast.dispatchEvent('mouseleave');
    vi.advanceTimersByTime(3200);
    expect(stack.children).toHaveLength(0);
  });

  it('エラー種別・重複抑制・最大表示件数4件・閉じるボタンによる即時削除が機能する', () => {
    vi.useFakeTimers();
    const { document, body } = createFakeDom();
    globalThis.document = document;

    showToast('err', 'コピー失敗');
    showToast('err', 'コピー失敗'); // 同一文言は重複しない
    const stack = body.children[0];
    expect(stack.children).toHaveLength(1);
    expect(stack.children[0].getAttribute('role')).toBe('alert');
    expect(stack.children[0].className).toBe('toast-item err');

    showToast('ok', 'msg-2');
    showToast('warn', 'msg-3');
    showToast('ok', 'msg-4');
    showToast('ok', 'msg-5'); // 最大4件なので最古が押し出される
    expect(stack.children).toHaveLength(4);
    expect(stack.children.map((c) => c.children[1].textContent)).toEqual([
      'msg-2',
      'msg-3',
      'msg-4',
      'msg-5',
    ]);

    // 先頭トーストの閉じるボタンをクリックして削除
    const closeBtn = stack.children[0].children[2];
    closeBtn.click();
    expect(stack.children).toHaveLength(3);
  });
});

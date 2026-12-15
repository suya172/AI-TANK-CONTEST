import { createElement, type IconNode } from 'lucide';

export interface IconOptions {
  size?: number;
  strokeWidth?: number;
  className?: string;
  ariaLabel?: string;
}

/**
 * Lucide アイコンの SVG 要素を生成する。
 * ラベル付きボタンや見出し内の装飾アイコンは aria-hidden="true" とし、
 * アイコン単独の場合のみ ariaLabel を設定してアクセシビリティを確保する。
 */
export function createLucideIcon(iconNode: IconNode, options: IconOptions = {}): SVGElement {
  const size = options.size ?? 15;
  const strokeWidth = options.strokeWidth ?? 1.5;
  const cls = options.className ? `lucide-icon ${options.className}` : 'lucide-icon';

  const attrs: Record<string, string | number> = {
    width: size,
    height: size,
    'stroke-width': strokeWidth,
    'stroke-linecap': 'square',
    'stroke-linejoin': 'miter',
    class: cls,
  };

  if (options.ariaLabel) {
    attrs.role = 'img';
    attrs['aria-label'] = options.ariaLabel;
  } else {
    attrs['aria-hidden'] = 'true';
  }

  return createElement(iconNode, attrs);
}

/**
 * ボタン・タブ・見出し・バッジ等の要素内容を [Lucideアイコン + テキスト] 構成で安全に更新する。
 * textContent の直接代入によるアイコン消失を防ぎ、i18n 切替や状態変化時にもレイアウトを維持する。
 */
export function setElementWithIcon(
  el: HTMLElement,
  iconNode: IconNode,
  text: string,
  options: IconOptions = {},
): void {
  const icon = createLucideIcon(iconNode, options);
  const label = document.createElement('span');
  label.className = 'ui-label';
  label.textContent = text;
  el.replaceChildren(icon, label);
}

/**
 * ステータスバナー / 通知ボックスを [状態アイコン + テキスト] で更新する。
 */
export function setStatusWithIcon(
  el: HTMLElement,
  iconNode: IconNode,
  text: string,
  iconClass?: string,
): void {
  const icon = createLucideIcon(iconNode, {
    size: 15,
    strokeWidth: 2,
    className: iconClass,
  });
  const msg = document.createElement('span');
  msg.className = 'status-text';
  msg.textContent = text;
  el.replaceChildren(icon, msg);
}

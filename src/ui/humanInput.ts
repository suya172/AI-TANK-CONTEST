import type { TickControls } from '../core/types.ts';

/**
 * 人間テストプレイ時のキーボード入力管理。
 * W/S (移動)、A/D (車体旋回)、←/→ (砲塔旋回)、Space (射撃) を受付、
 * アクティブ中は矢印キー・Space によるブラウザスクロールを抑止する。
 */
export class HumanInputController {
  private readonly pressed = new Set<string>();
  private active = false;
  private shootQueued = false;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.active) return;

    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')
    ) {
      return;
    }

    if (
      e.code === 'Space' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown'
    ) {
      e.preventDefault();
    }

    this.pressed.add(e.code);
    if (e.code === 'Space') {
      this.shootQueued = true;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.pressed.delete(e.code);
  };

  private readonly onBlur = (): void => {
    this.pressed.clear();
  };

  constructor() {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.pressed.clear();
      this.shootQueued = false;
    }
  }

  consumeTickControls(): TickControls {
    let move = 0;
    if (this.pressed.has('KeyW')) move += 1;
    if (this.pressed.has('KeyS')) move -= 1;

    let bodyTurn = 0;
    if (this.pressed.has('KeyA')) bodyTurn += 1;
    if (this.pressed.has('KeyD')) bodyTurn -= 1;

    let turretTurn = 0;
    if (this.pressed.has('ArrowLeft')) turretTurn += 1;
    if (this.pressed.has('ArrowRight')) turretTurn -= 1;

    const shoot = this.shootQueued || this.pressed.has('Space');
    this.shootQueued = false;

    return { move, bodyTurn, turretTurn, shoot };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}

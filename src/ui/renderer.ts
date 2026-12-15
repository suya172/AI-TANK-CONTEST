import type { WallSegment } from '../../tank-api.d.ts';
import {
  ARENA_HALF_HEIGHT,
  ARENA_HALF_WIDTH,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  BULLET_RADIUS,
  BULLET_SPAWN_DISTANCE,
  SHOOT_COOLDOWN_DURATION,
  TANK_MAX_HP,
  TANK_RADIUS,
  WALL_THICKNESS,
} from '../core/constants.ts';
import type { MatchRecord, ReplayFrame } from '../core/types.ts';

/**
 * 試合記録から勝者の機体ID（slotIndex + 1）を返す。引き分け・中断時は null。
 */
export function getWinnerTankId(record: MatchRecord | null | undefined): number | null {
  if (!record || record.aborted || record.isDraw) return null;
  const top = record.standings[0];
  return top ? top.slotIndex + 1 : null;
}

/**
 * 勝者表示用の機体名を返す。同名機体が複数参加している場合は "#スロット番号 機体名" 形式で識別可能にする。
 */
export function formatWinnerName(record: MatchRecord, fallback: string): string {
  const top = record.standings[0];
  if (!top) return fallback;
  const sameNameCount = record.config.participants.filter((p) => p.name === top.name).length;
  return sameNameCount > 1 ? `#${top.slotIndex + 1} ${top.name}` : top.name;
}

export interface ArenaDrawOptions {
  /** 勝者ハイライトを表示する機体ID（指定時は該当機体に勝者枠・WINタグを描画） */
  readonly winnerTankId?: number | null;
}

/** スロット別（機体ID 1〜4）CAD図面用高コントラスト機体識別色 */
export const TANK_COLORS = ['#15803D', '#DC2626', '#0284C7', '#7C3AED'] as const;

export function getTankColor(tankId: number): string {
  return TANK_COLORS[(tankId - 1) % TANK_COLORS.length];
}

export interface ArenaRenderRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 指定矩形領域へ数学座標系（[-80,80]×[-45,45], +y上向き）のCAD図面風アリーナ盤面を描画する。
 * ライブ観戦Canvasとオフスクリーン動画出力Canvasの両方で共通利用する。
 */
export function drawArenaScene(
  ctx: CanvasRenderingContext2D,
  region: ArenaRenderRegion,
  dpr: number,
  frame: ReplayFrame | null,
  walls: readonly WallSegment[],
  options: ArenaDrawOptions = {},
): void {
  ctx.save();

  // 外周ルーラー帯背景
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(region.x, region.y, region.width, region.height);

  // ルーラー数値用の余白を確保（X軸: 上辺、Y軸: 左辺）
  const padTop = 22 * dpr;
  const padBottom = 14 * dpr;
  const padLeft = 30 * dpr;
  const padRight = 16 * dpr;
  const availW = Math.max(100, region.width - padLeft - padRight);
  const availH = Math.max(60, region.height - padTop - padBottom);
  const scale = Math.min(availW / ARENA_WIDTH, availH / ARENA_HEIGHT);

  const offsetX = region.x + padLeft + availW / 2;
  const offsetY = region.y + padTop + availH / 2;

  const toCx = (x: number) => offsetX + x * scale;
  const toCy = (y: number) => offsetY - y * scale;

  // アリーナ内フィールド（#FFFFFF）
  const fieldLeft = toCx(-ARENA_HALF_WIDTH);
  const fieldTop = toCy(ARENA_HALF_HEIGHT);
  const fieldRight = toCx(ARENA_HALF_WIDTH);
  const fieldBottom = toCy(-ARENA_HALF_HEIGHT);
  const fieldW = ARENA_WIDTH * scale;
  const fieldH = ARENA_HEIGHT * scale;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(fieldLeft, fieldTop, fieldW, fieldH);

  // 補助グリッド（10単位間隔: #F1F5F9）
  ctx.lineWidth = Math.max(1, dpr * 0.85);
  ctx.strokeStyle = '#F1F5F9';
  for (let x = -70; x <= 70; x += 10) {
    if (x % 20 === 0) continue;
    const cx = toCx(x);
    ctx.beginPath();
    ctx.moveTo(cx, fieldTop);
    ctx.lineTo(cx, fieldBottom);
    ctx.stroke();
  }
  for (let y = -40; y <= 40; y += 10) {
    if (y % 20 === 0) continue;
    const cy = toCy(y);
    ctx.beginPath();
    ctx.moveTo(fieldLeft, cy);
    ctx.lineTo(fieldRight, cy);
    ctx.stroke();
  }

  // 主グリッド（20単位間隔: #E2E8F0、原点軸は #CBD5E1）
  ctx.lineWidth = Math.max(1, dpr);
  for (let x = -60; x <= 60; x += 20) {
    ctx.strokeStyle = x === 0 ? '#CBD5E1' : '#E2E8F0';
    const cx = toCx(x);
    ctx.beginPath();
    ctx.moveTo(cx, fieldTop);
    ctx.lineTo(cx, fieldBottom);
    ctx.stroke();
  }
  for (let y = -40; y <= 40; y += 20) {
    ctx.strokeStyle = y === 0 ? '#CBD5E1' : '#E2E8F0';
    const cy = toCy(y);
    ctx.beginPath();
    ctx.moveTo(fieldLeft, cy);
    ctx.lineTo(fieldRight, cy);
    ctx.stroke();
  }

  // 原点 (0, 0) クロスヘア
  const originX = toCx(0);
  const originY = toCy(0);
  const crossArm = Math.max(6 * dpr, 3.5 * scale);
  ctx.save();
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.lineWidth = Math.max(1, 1.1 * dpr);
  ctx.beginPath();
  ctx.moveTo(originX - crossArm, originY);
  ctx.lineTo(originX + crossArm, originY);
  ctx.moveTo(originX, originY - crossArm);
  ctx.lineTo(originX, originY + crossArm);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(originX, originY, Math.max(2 * dpr, 0.45 * scale), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 外周ルーラー目盛りと座標数値（X軸: 20単位刻み / Y軸: 15単位刻み）
  const rulerFontSize = Math.max(9, Math.round(9.5 * dpr));
  ctx.font = `600 ${rulerFontSize}px 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace`;
  ctx.fillStyle = '#475569';
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = Math.max(1, dpr);

  // X軸目盛り（10単位補助刻み・20単位主刻み＋数値）
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (let x = -ARENA_HALF_WIDTH; x <= ARENA_HALF_WIDTH; x += 10) {
    const cx = toCx(x);
    const isMajor = x % 20 === 0;
    const tickLen = (isMajor ? 5 : 3) * dpr;
    ctx.beginPath();
    ctx.moveTo(cx, fieldTop);
    ctx.lineTo(cx, fieldTop - tickLen);
    ctx.moveTo(cx, fieldBottom);
    ctx.lineTo(cx, fieldBottom + tickLen);
    ctx.stroke();
    if (isMajor) {
      ctx.fillText(String(x), cx, fieldTop - tickLen - 2 * dpr);
    }
  }

  // Y軸目盛り（5単位補助刻み・15単位主刻み＋数値）
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let y = -ARENA_HALF_HEIGHT; y <= ARENA_HALF_HEIGHT; y += 5) {
    const cy = toCy(y);
    const isMajor = y % 15 === 0;
    const tickLen = (isMajor ? 5 : 2.5) * dpr;
    ctx.beginPath();
    ctx.moveTo(fieldLeft, cy);
    ctx.lineTo(fieldLeft - tickLen, cy);
    ctx.moveTo(fieldRight, cy);
    ctx.lineTo(fieldRight + tickLen, cy);
    ctx.stroke();
    if (isMajor) {
      ctx.fillText(String(y), fieldLeft - tickLen - 3 * dpr, cy);
    }
  }

  // 外周境界枠（#0F172A）
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = Math.max(1.5, 0.24 * scale);
  ctx.strokeRect(fieldLeft, fieldTop, fieldW, fieldH);

  // 内部壁（物理仕様どおり厚さ2のカプセル形状を lineCap='round' で正確に描画）
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = WALL_THICKNESS * scale;
  for (const w of walls) {
    ctx.beginPath();
    ctx.moveTo(toCx(w.x1), toCy(w.y1));
    ctx.lineTo(toCx(w.x2), toCy(w.y2));
    ctx.stroke();
  }
  // CAD中心芯線
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = Math.max(1, 0.24 * scale);
  for (const w of walls) {
    ctx.beginPath();
    ctx.moveTo(toCx(w.x1), toCy(w.y1));
    ctx.lineTo(toCx(w.x2), toCy(w.y2));
    ctx.stroke();
  }
  ctx.restore();

  if (!frame) {
    ctx.restore();
    return;
  }

  // 弾の描画
  for (const b of frame.bullets) {
    const cx = toCx(b.x);
    const cy = toCy(b.y);
    const color = getTankColor(b.ownerId);

    // 進行方向テール（シャープ端）
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, BULLET_RADIUS * 1.35 * scale);
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(
      toCx(b.x - Math.cos(b.angle) * 1.6),
      toCy(b.y - Math.sin(b.angle) * 1.6),
    );
    ctx.stroke();
    ctx.restore();

    const bRad = Math.max(2.5, BULLET_RADIUS * scale);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, bRad, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(1, 0.14 * scale);
    ctx.stroke();
  }

  const winnerTankId = options.winnerTankId ?? null;

  // 機体の描画（脱落機体を先に、生存機体を後に描画）
  const orderedTanks = [...frame.tanks].sort((a, b) => Number(a.alive) - Number(b.alive));
  for (const t of orderedTanks) {
    const cx = toCx(t.x);
    const cy = toCy(t.y);
    const rPx = TANK_RADIUS * scale;
    const color = getTankColor(t.id);
    const isWinner = winnerTankId !== null && t.id === winnerTankId;

    ctx.save();
    if (!t.alive) {
      ctx.globalAlpha = 0.3;
    }

    // 0. 勝者ハイライト（CADゴールドフレーム＋コーナーブラケット）
    if (isWinner) {
      const winR = 4.35 * scale;
      ctx.save();
      ctx.fillStyle = 'rgba(217, 119, 6, 0.14)';
      ctx.beginPath();
      ctx.arc(cx, cy, winR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = Math.max(1.8, 1.8 * dpr);
      ctx.beginPath();
      ctx.arc(cx, cy, winR, 0, Math.PI * 2);
      ctx.stroke();

      // 外側コーナーブラケット（正方形照準フレーム）
      const boxR = winR + 3.5 * dpr;
      const arm = Math.max(5 * dpr, boxR * 0.34);
      ctx.strokeStyle = '#B45309';
      ctx.lineWidth = Math.max(1.6, 1.5 * dpr);
      ctx.beginPath();
      // 左上
      ctx.moveTo(cx - boxR, cy - boxR + arm);
      ctx.lineTo(cx - boxR, cy - boxR);
      ctx.lineTo(cx - boxR + arm, cy - boxR);
      // 右上
      ctx.moveTo(cx + boxR - arm, cy - boxR);
      ctx.lineTo(cx + boxR, cy - boxR);
      ctx.lineTo(cx + boxR, cy - boxR + arm);
      // 右下
      ctx.moveTo(cx + boxR, cy + boxR - arm);
      ctx.lineTo(cx + boxR, cy + boxR);
      ctx.lineTo(cx + boxR - arm, cy + boxR);
      // 左下
      ctx.moveTo(cx - boxR + arm, cy + boxR);
      ctx.lineTo(cx - boxR, cy + boxR);
      ctx.lineTo(cx - boxR, cy + boxR - arm);
      ctx.stroke();
      ctx.restore();
    }

    // 1. クールタイム極細円弧（半径 3.1 付近、1px ストローク）
    if (t.alive && typeof t.cooldown === 'number' && Number.isFinite(t.cooldown)) {
      const ctR = 3.1 * scale;
      const thinWidth = Math.max(1, dpr);
      const fillRatio = Math.max(0, Math.min(1, 1 - t.cooldown / SHOOT_COOLDOWN_DURATION));

      ctx.save();
      if (t.cooldown > 0) {
        // 薄い軌道トラック
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = thinWidth;
        ctx.beginPath();
        ctx.arc(cx, cy, ctR, 0, Math.PI * 2);
        ctx.stroke();

        // 充填進捗弧（12時方向から時計回り）
        if (fillRatio > 0) {
          ctx.strokeStyle = '#0284C7';
          ctx.lineWidth = Math.max(1.2, 1.25 * dpr);
          ctx.beginPath();
          ctx.arc(cx, cy, ctR, -Math.PI / 2, -Math.PI / 2 + fillRatio * Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // 射撃可能状態（控えめな全周計器リング）
        ctx.strokeStyle = 'rgba(21, 128, 61, 0.35)';
        ctx.lineWidth = thinWidth;
        ctx.beginPath();
        ctx.arc(cx, cy, ctR, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. 無敵シールドリング（半径 3.55、破線形状で明示）
    if (t.alive && t.invincibleTime > 0) {
      ctx.save();
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = Math.max(1.5, 0.25 * scale);
      ctx.setLineDash([4 * dpr, 3 * dpr]);
      ctx.beginPath();
      ctx.arc(cx, cy, 3.55 * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. 車体円（半径 2.5）＋ 外枠（#0F172A）
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(1.2, 0.16 * scale);
    ctx.stroke();

    // 4. 車体進行方向を示す細い三角形マーカー（機体円内側）
    const fwdCos = Math.cos(t.bodyAngle);
    const fwdSin = Math.sin(t.bodyAngle);
    const perpCos = -fwdSin;
    const perpSin = fwdCos;

    const tipX = toCx(t.x + fwdCos * (TANK_RADIUS * 0.9));
    const tipY = toCy(t.y + fwdSin * (TANK_RADIUS * 0.9));
    const baseFwd = TANK_RADIUS * 0.44;
    const baseHalfW = TANK_RADIUS * 0.22;
    const leftX = toCx(t.x + fwdCos * baseFwd + perpCos * baseHalfW);
    const leftY = toCy(t.y + fwdSin * baseFwd + perpSin * baseHalfW);
    const rightX = toCx(t.x + fwdCos * baseFwd - perpCos * baseHalfW);
    const rightY = toCy(t.y + fwdSin * baseFwd - perpSin * baseHalfW);

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(1, 0.1 * scale);
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(leftX, leftY);
    ctx.lineTo(rightX, rightY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 5. 砲身線（長さ = 公式定数 BULLET_SPAWN_DISTANCE = 3.0 と厳密一致）
    const muzzleX = t.x + Math.cos(t.turretAngle) * BULLET_SPAWN_DISTANCE;
    const muzzleY = t.y + Math.sin(t.turretAngle) * BULLET_SPAWN_DISTANCE;
    const mCx = toCx(muzzleX);
    const mCy = toCy(muzzleY);

    ctx.save();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(2, 0.48 * scale);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(mCx, mCy);
    ctx.stroke();

    // 弾発生点（距離 3.0）を示す極細クロス端線
    const tPerpX = -Math.sin(t.turretAngle) * 0.28;
    const tPerpY = Math.cos(t.turretAngle) * 0.28;
    ctx.lineWidth = Math.max(1.2, 0.16 * scale);
    ctx.beginPath();
    ctx.moveTo(toCx(muzzleX + tPerpX), toCy(muzzleY + tPerpY));
    ctx.lineTo(toCx(muzzleX - tPerpX), toCy(muzzleY - tPerpY));
    ctx.stroke();
    ctx.restore();

    // 6. 砲塔基部円（#FFFFFF塗り + #0F172A枠）＋スロット番号
    const hubR = rPx * 0.42;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(1.2, 0.16 * scale);
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.font = `700 ${Math.max(9, Math.round(hubR * 1.35))}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(t.id), cx, cy + 0.5 * dpr);

    // 7. 機体上部HPバー（角丸ゼロ）と機体名
    const barW = Math.max(30, rPx * 2.3);
    const barH = Math.max(4, 0.55 * scale);
    const barX = cx - barW / 2;
    const barY = cy - rPx - barH - 6 * dpr;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(barX, barY, barW, barH);
    const hpRatio = Math.max(0, Math.min(1, t.hp / TANK_MAX_HP));
    ctx.fillStyle = hpRatio > 0.4 ? color : '#DC2626';
    ctx.fillRect(barX, barY, barW * hpRatio, barH);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = Math.max(1, dpr * 0.85);
    ctx.strokeRect(barX, barY, barW, barH);

    // 機体名（白ハロー付きで壁重なり時も可読性確保）
    ctx.font = `600 ${Math.max(10.5, Math.round(11 * dpr))}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'miter';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = Math.max(3, 3 * dpr);
    ctx.strokeText(t.name, cx, barY - 3 * dpr);
    ctx.fillStyle = '#0F172A';
    ctx.fillText(t.name, cx, barY - 3 * dpr);

    // 勝者WINタグ（名前の上部、盤面上端に近い場合は機体下側へ配置）
    if (isWinner) {
      const tagW = Math.max(30, 32 * dpr);
      const tagH = Math.max(13, 14 * dpr);
      const tagX = cx - tagW / 2;
      const preferredTop = barY - 16 * dpr - tagH;
      const tagY = preferredTop >= fieldTop + 2 * dpr ? preferredTop : cy + rPx + 8 * dpr;

      ctx.fillStyle = '#D97706';
      ctx.fillRect(tagX, tagY, tagW, tagH);
      ctx.strokeStyle = '#92400E';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.strokeRect(tagX, tagY, tagW, tagH);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${Math.max(9, Math.round(9.5 * dpr))}px 'JetBrains Mono', ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('WIN', cx, tagY + tagH / 2 + 0.5 * dpr);
    }

    ctx.restore();
  }

  ctx.restore();
}

/**
 * 数学座標系（[-80,80]×[-45,45], +y上向き）を HTML5 Canvas 2D へ正確に描画するレンダラ。
 */
export class ArenaRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D コンテキストを取得できませんでした');
    }
    this.ctx = ctx;
  }

  render(frame: ReplayFrame | null, walls: readonly WallSegment[], options: ArenaDrawOptions = {}): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const widthPx = Math.max(320, Math.round(rect.width * dpr));
    const heightPx = Math.max(180, Math.round(rect.height * dpr));

    if (this.canvas.width !== widthPx || this.canvas.height !== heightPx) {
      this.canvas.width = widthPx;
      this.canvas.height = heightPx;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawArenaScene(ctx, { x: 0, y: 0, width: widthPx, height: heightPx }, dpr, frame, walls, options);
    ctx.restore();
  }
}

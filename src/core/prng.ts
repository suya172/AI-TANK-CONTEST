/**
 * SplitMix32 による 32bit シード展開
 */
function splitMix32Next(state: { value: number }): number {
  state.value = (state.value + 0x9e3779b9) | 0;
  let z = state.value;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
}

function rotl32(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/**
 * 決定論的PRNG（SplitMix32初期化 + xoshiro128**）
 * 32bit整数演算のみを用い、全JSエンジン間で同一シードから完全同一の数列を生成する。
 */
export class SeededPRNG {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  constructor(seed: number) {
    const sm = { value: seed | 0 };
    this.s0 = splitMix32Next(sm);
    this.s1 = splitMix32Next(sm);
    this.s2 = splitMix32Next(sm);
    this.s3 = splitMix32Next(sm);
    // 全ゼロ状態を回避
    if ((this.s0 | this.s1 | this.s2 | this.s3) === 0) {
      this.s0 = 0x9e3779b9;
      this.s1 = 0x243f6a88;
      this.s2 = 0xb7e15162;
      this.s3 = 0x85ebca6b;
    }
  }

  /** [0, 2^32 - 1] の符号なし32bit整数を返す */
  nextUint32(): number {
    const result = Math.imul(rotl32(Math.imul(this.s1, 5), 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;

    this.s2 ^= this.s0;
    this.s3 ^= this.s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;

    this.s2 ^= t;
    this.s3 = rotl32(this.s3, 11);

    return result;
  }

  /** [0, 1) の一様乱数を返す */
  next(): number {
    return this.nextUint32() / 4294967296;
  }
}

/**
 * 試合シードとスロット番号（0始まり）から機体別の独立した32bitシードを派生する。
 */
export function deriveSlotSeed(matchSeed: number, slotIndex: number): number {
  const sm = { value: ((matchSeed | 0) ^ Math.imul((slotIndex + 1) | 0, 0x9e3779b9)) | 0 };
  return splitMix32Next(sm);
}

/**
 * 総当たり戦の基準シードと試合インデックス情報から各試合の一意シードを派生する。
 */
export function deriveTournamentMatchSeed(
  baseSeed: number,
  pairIndex: number,
  presetId: number,
  swapIndex: number,
): number {
  const mixed =
    (baseSeed | 0) ^
    Math.imul(pairIndex + 1, 0x85ebca6b) ^
    Math.imul(presetId, 0xc2b2ae35) ^
    Math.imul(swapIndex + 1, 0x27d4eb2f);
  const sm = { value: mixed | 0 };
  return splitMix32Next(sm);
}

/**
 * 2DタンクバトルAI対戦プラットフォーム（v1）公式AI API型定義
 *
 * 座標系: 数学座標系（+x 右向き、+y 上向き、原点中心 [-80, 80] × [-45, 45]）
 * 角度系: ラジアン（0 が +x 方向、反時計回りが正、区間 (-π, π] に正規化）
 */

/** 2D座標またはベクトル */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** アリーナ内の内部壁（始点・終点の線分から距離 radius 以内のカプセル形状） */
export interface WallSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  /** 壁の半径（厚さ2の半分 = 1.0） */
  readonly radius: number;
}

/**
 * 全機体共通の開示情報
 * 非開示情報（他機のクールタイム・無敵残り時間）は含まれない。
 */
export interface TankInfo {
  /** 試合中不変の固定ID（1〜4） */
  readonly id: number;
  /** AI名または人間プレイヤー名 */
  readonly name: string;
  /** 中心座標 X（脱落時は脱落時点の最終座標で固定） */
  readonly x: number;
  /** 中心座標 Y（脱落時は脱落時点の最終座標で固定） */
  readonly y: number;
  /** 現在HP（0〜100） */
  readonly hp: number;
  /** 車体のワールド絶対角度（ラジアン、(-π, π]） */
  readonly bodyAngle: number;
  /** 砲塔のワールド絶対角度（ラジアン、(-π, π]） */
  readonly turretAngle: number;
  /** 生存フラグ（脱落機体は false） */
  readonly alive: boolean;
}

/** 自機専用の開示情報 */
export interface SelfTankInfo extends TankInfo {
  /** 次回射撃までの残りクールタイム（秒。0 で射撃可能） */
  readonly cooldown: number;
  /** 残り無敵時間（秒。0 より大きい間は被弾ダメージ 0） */
  readonly invincibleTime: number;
  /** 当たり判定半径（2.5） */
  readonly radius: number;
}

/**
 * 現存弾の開示情報
 * 非開示情報（反射済みフラグ・反射回数）は含まれない。
 */
export interface BulletInfo {
  /** 試合中一意の弾ID（生成順の単調増加整数） */
  readonly id: number;
  /** 発射機体の固定ID */
  readonly ownerId: number;
  /** 中心座標 X */
  readonly x: number;
  /** 中心座標 Y */
  readonly y: number;
  /** 進行方向のワールド絶対角度（ラジアン、(-π, π]） */
  readonly angle: number;
  /** 残り寿命（秒） */
  readonly remainingLife: number;
}

/** ゲーム物理・アリーナ定数 */
export interface GameConstants {
  readonly tickRate: 60;
  readonly maxTicks: 7200;
  readonly matchDuration: 120;
  readonly arenaWidth: 160;
  readonly arenaHeight: 90;
  readonly arenaHalfWidth: 80;
  readonly arenaHalfHeight: 45;
  readonly wallThickness: 2;
  readonly wallRadius: 1.0;
  readonly tankRadius: 2.5;
  readonly tankMinDistance: 5.0;
  readonly tankMaxHp: 100;
  readonly bulletDamage: 20;
  readonly invincibleDuration: 0.5;
  readonly maxForwardSpeed: 20;
  readonly maxBackwardSpeed: 10;
  readonly maxBodyTurnRate: number;
  readonly maxTurretTurnRate: number;
  readonly shootCooldown: 1.0;
  readonly bulletSpeed: 60;
  readonly bulletRadius: 0.5;
  readonly bulletSpawnDistance: 3.0;
  readonly bulletLifetime: 10;
}

/**
 * AIへ開示される tick 開始時点の読み取り専用スナップショット（開示情報15項目を網羅）
 * 壁プリセットID等の対戦条件識別情報は含まれない。
 */
export interface GameState {
  /** 現在の更新周期番号（最初の周期は 0） */
  readonly tick: number;
  /** 経過時間（秒 = tick / 60） */
  readonly elapsedTime: number;
  /** 残り時間（秒 = (7200 - tick) / 60） */
  readonly remainingTime: number;
  /** 自機情報 */
  readonly me: SelfTankInfo;
  /** 全機体情報（自機・他機・脱落機体を含む。ID昇順） */
  readonly tanks: readonly TankInfo[];
  /** 全現存弾情報（生成順＝弾ID昇順） */
  readonly bullets: readonly BulletInfo[];
  /** アリーナ内の内部壁配列 */
  readonly walls: readonly WallSegment[];
  /** ゲーム定数 */
  readonly constants: GameConstants;
}

/** レイキャストによる壁・外周との交差結果 */
export interface WallRaycastHit {
  /** 交点（または境界接触点）の X 座標 */
  readonly x: number;
  /** 交点（または境界接触点）の Y 座標 */
  readonly y: number;
  /** 始点からの距離 */
  readonly distance: number;
  /** 接触面法線ベクトル X（自由空間側を向く単位ベクトル） */
  readonly normalX: number;
  /** 接触面法線ベクトル Y（自由空間側を向く単位ベクトル） */
  readonly normalY: number;
  /** 入射角と接触面法線から求めた反射後の絶対角度（ラジアン、(-π, π]） */
  readonly reflectedAngle: number;
  /** 外周壁との交差なら true、内部壁なら false */
  readonly isBoundary: boolean;
}

/** 純粋数学・幾何の計算補助関数群 */
export interface TankMathHelpers {
  /** 角度を (-π, π] に正規化する */
  normalizeAngle(rad: number): number;
  /** from から to への最短有向角度差を (-π, π] で返す */
  angleDiff(from: number, to: number): number;
  /** 2点 (x1, y1) と (x2, y2) のユークリッド距離を返す */
  distance(x1: number, y1: number, x2: number, y2: number): number;
  /** 点 (x1, y1) から点 (x2, y2) への絶対角度を (-π, π] で返す */
  angleTo(x1: number, y1: number, x2: number, y2: number): number;
  /** 値 value を [min, max] へクランプする */
  clamp(value: number, min: number, max: number): number;
  /** 点 (px, py) と線分 (x1, y1)-(x2, y2) の最短距離を返す */
  pointToSegmentDistance(
    px: number,
    py: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ): number;
  /** 線分 (x1, y1)-(x2, y2) と中心 (cx, cy)・半径 radius の円が交差するか判定する */
  segmentIntersectsCircle(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    cx: number,
    cy: number,
    radius: number,
  ): boolean;
  /** 入射角と法線ベクトル (normalX, normalY) から反射角を (-π, π] で返す */
  reflectAngle(incidentAngle: number, normalX: number, normalY: number): number;
  /**
   * 始点 (x, y) から角度 angle 方向へレイを飛ばし、最初の内部壁・外周壁との交点を返す。
   *
   * 境界条件: 始点 (x, y) がすでに内部壁（線分から距離 wallRadius + radius 以内）
   * または外周壁（境界から距離 radius 以内）の内側にある場合は、
   * distance = 0、現在座標 (x, y)、壁・外周から自由空間側へ向かう単位法線 (normalX, normalY)、
   * およびその法線に対する reflectedAngle を即座に返す。
   *
   * @param maxDistance 探索最大距離（省略時は無制限）
   * @param radius 衝突体の半径オフセット（省略時は 0。弾軌道なら 0.5、機体なら 2.5）
   */
  raycastWalls(
    x: number,
    y: number,
    angle: number,
    maxDistance?: number,
    radius?: number,
  ): WallRaycastHit | null;
}

/** setup() および update() に渡される操作・情報取得API */
export interface TankAPI {
  /** tick 開始時点の読み取り専用ゲーム状態 */
  readonly state: GameState;
  /** 幾何・角度の計算補助関数群 */
  readonly math: TankMathHelpers;
  /** 試合シードに基づく決定論的擬似乱数 [0, 1) */
  random(): number;

  /**
   * 車体の前進/後退操作量を設定する（[-1, 1] へクランプ。NaN/±Infinity/非数値は例外）。
   * 未呼び出し時は前回値を維持。setup() 内の呼び出しは無効（no-op）。
   */
  setMove(value: number): void;
  /**
   * 車体の旋回操作量を設定する（[-1, 1]、正=反時計回り、負=時計回り。NaN/±Infinity/非数値は例外）。
   * 未呼び出し時は前回値を維持。setup() 内の呼び出しは無効（no-op）。
   */
  setBodyTurn(value: number): void;
  /**
   * 砲塔の旋回操作量を設定する（[-1, 1]、正=反時計回り、負=時計回り。NaN/±Infinity/非数値は例外）。
   * 未呼び出し時は前回値を維持。setup() 内の呼び出しは無効（no-op）。
   */
  setTurretTurn(value: number): void;
  /**
   * 当該 tick での射撃を指示する（tick 開始時クールタイムが 0 の場合のみ有効、次 tick へ維持しない）。
   * setup() 内の呼び出しは無効（no-op）。
   */
  shoot(): void;
}

/** AIインスタンスが実装するインターフェース */
export interface TankAI {
  /** 対戦開始時に1回呼ばれる初期化関数（任意）。ここでの操作メソッド呼び出しは無効。 */
  setup?(api: TankAPI): void;
  /** 毎 tick 呼ばれる更新関数。 */
  update(api: TankAPI): void;
}

/** AIモジュール登録メタデータ */
export interface AIMetadata {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly description?: string;
}

/** 各AIファイルがエクスポートする定義 */
export interface AIModuleDefinition {
  readonly meta: AIMetadata;
  createAI(): TankAI;
}

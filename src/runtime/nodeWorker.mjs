import { parentPort } from 'node:worker_threads';

const EPS_DISC = 1e-12;
const EPS_DIST = 1e-9;
const EPS_ZERO = 1e-12;

function splitMix32Next(state) {
  state.value = (state.value + 0x9e3779b9) | 0;
  let z = state.value;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
  return (z ^ (z >>> 16)) >>> 0;
}

function rotl32(x, k) {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

class SeededPRNG {
  constructor(seed) {
    const sm = { value: seed | 0 };
    this.s0 = splitMix32Next(sm);
    this.s1 = splitMix32Next(sm);
    this.s2 = splitMix32Next(sm);
    this.s3 = splitMix32Next(sm);
    if ((this.s0 | this.s1 | this.s2 | this.s3) === 0) {
      this.s0 = 0x9e3779b9;
      this.s1 = 0x243f6a88;
      this.s2 = 0xb7e15162;
      this.s3 = 0x85ebca6b;
    }
  }
  nextUint32() {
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
  next() {
    return this.nextUint32() / 4294967296;
  }
}

function deriveSlotSeed(matchSeed, slotIndex) {
  const sm = { value: ((matchSeed | 0) ^ Math.imul((slotIndex + 1) | 0, 0x9e3779b9)) | 0 };
  return splitMix32Next(sm);
}

function deepFreeze(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (!Object.isFrozen(obj)) Object.freeze(obj);
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) deepFreeze(obj[i]);
  } else {
    for (const key of Object.keys(obj)) {
      const value = obj[key];
      if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
        deepFreeze(value);
      }
    }
  }
  return obj;
}

function normalizeAngle(rad) {
  let a = rad % (2 * Math.PI);
  if (a <= -Math.PI) a += 2 * Math.PI;
  else if (a > Math.PI) a -= 2 * Math.PI;
  if (a <= -Math.PI + 1e-15) a = Math.PI;
  return a === 0 ? 0 : a;
}

function clamp(v, min, max) {
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

function closestPointOnSegment(px, py, x1, y1, x2, y2) {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const lenSq = sx * sx + sy * sy;
  if (lenSq <= EPS_ZERO) return { x: x1, y: y1 };
  const t = clamp(((px - x1) * sx + (py - y1) * sy) / lenSq, 0, 1);
  return { x: x1 + t * sx, y: y1 + t * sy };
}

function reflectAngle(incidentAngle, nx, ny) {
  const vx = Math.cos(incidentAngle);
  const vy = Math.sin(incidentAngle);
  const dot = vx * nx + vy * ny;
  return normalizeAngle(Math.atan2(vy - 2 * dot * ny, vx - 2 * dot * nx));
}

function sweepPointToCircle(px, py, dx, dy, cx, cy, radius, maxT) {
  const ox = px - cx;
  const oy = py - cy;
  const a = dx * dx + dy * dy;
  if (a <= EPS_ZERO) return null;
  const b = ox * dx + oy * dy;
  const c = ox * ox + oy * oy - radius * radius;
  if (c <= EPS_DIST) {
    if (b >= -EPS_ZERO) return null;
    const len = Math.hypot(ox, oy);
    return {
      t: 0,
      nx: len > EPS_ZERO ? ox / len : -dx / Math.sqrt(a),
      ny: len > EPS_ZERO ? oy / len : -dy / Math.sqrt(a),
    };
  }
  if (b >= 0) return null;
  const disc = b * b - a * c;
  if (disc <= EPS_DISC * a) return null;
  const t = (-b - Math.sqrt(disc)) / a;
  if (t < -EPS_DIST || t > maxT + EPS_DIST) return null;
  const ct = clamp(t, 0, maxT);
  const rx = px + ct * dx - cx;
  const ry = py + ct * dy - cy;
  const rLen = Math.hypot(rx, ry);
  if (rLen <= EPS_ZERO) return null;
  const nx = rx / rLen;
  const ny = ry / rLen;
  if (dx * nx + dy * ny >= -EPS_ZERO) return null;
  return { t: ct, nx, ny };
}

function sweepPointToCapsule(px, py, dx, dy, x1, y1, x2, y2, radius, maxT) {
  const cp0 = closestPointOnSegment(px, py, x1, y1, x2, y2);
  const ox0 = px - cp0.x;
  const oy0 = py - cp0.y;
  const dist0Sq = ox0 * ox0 + oy0 * oy0;
  if (dist0Sq <= (radius + EPS_DIST) * (radius + EPS_DIST)) {
    const dist0 = Math.sqrt(dist0Sq);
    if (dist0 > EPS_ZERO) {
      const nx = ox0 / dist0;
      const ny = oy0 / dist0;
      if (dx * nx + dy * ny < -EPS_ZERO) {
        return { t: 0, nx, ny };
      }
    }
    return null;
  }

  const sx = x2 - x1;
  const sy = y2 - y1;
  const segLen = Math.hypot(sx, sy);
  let best = null;
  const update = (cand) => {
    if (cand && (!best || cand.t < best.t)) best = cand;
  };
  if (segLen > EPS_ZERO) {
    const ux = sx / segLen;
    const uy = sy / segLen;
    for (const side of [{ nx: -uy, ny: ux }, { nx: uy, ny: -ux }]) {
      const vn = dx * side.nx + dy * side.ny;
      if (vn >= -EPS_ZERO) continue;
      const ox = px - x1;
      const oy = py - y1;
      const dist0 = ox * side.nx + oy * side.ny;
      if (dist0 <= radius - EPS_DIST) continue;
      const tHit = (radius - dist0) / vn;
      if (tHit < -EPS_DIST || tHit > maxT + EPS_DIST) continue;
      const ct = clamp(tHit, 0, maxT);
      const proj = (px + ct * dx - x1) * ux + (py + ct * dy - y1) * uy;
      if (proj >= -EPS_DIST && proj <= segLen + EPS_DIST) {
        update({ t: ct, nx: side.nx, ny: side.ny });
      }
    }
    const c1 = sweepPointToCircle(px, py, dx, dy, x1, y1, radius, maxT);
    if (c1 && (px + c1.t * dx - x1) * ux + (py + c1.t * dy - y1) * uy <= EPS_DIST) {
      update(c1);
    }
    const c2 = sweepPointToCircle(px, py, dx, dy, x2, y2, radius, maxT);
    if (c2 && (px + c2.t * dx - x2) * ux + (py + c2.t * dy - y2) * uy >= -EPS_DIST) {
      update(c2);
    }
  } else {
    update(sweepPointToCircle(px, py, dx, dy, x1, y1, radius, maxT));
  }
  return best;
}

function createMathHelpers(walls, constants) {
  const halfW = constants.arenaHalfWidth;
  const halfH = constants.arenaHalfHeight;
  return Object.freeze({
    normalizeAngle,
    angleDiff: (from, to) => normalizeAngle(to - from),
    distance: (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1),
    angleTo: (x1, y1, x2, y2) => normalizeAngle(Math.atan2(y2 - y1, x2 - x1)),
    clamp,
    pointToSegmentDistance: (px, py, x1, y1, x2, y2) => {
      const c = closestPointOnSegment(px, py, x1, y1, x2, y2);
      return Math.hypot(px - c.x, py - c.y);
    },
    segmentIntersectsCircle: (x1, y1, x2, y2, cx, cy, r) => {
      const c = closestPointOnSegment(cx, cy, x1, y1, x2, y2);
      return Math.hypot(cx - c.x, cy - c.y) <= r + EPS_DIST;
    },
    reflectAngle,
    raycastWalls: (x, y, angle, maxDistance = Infinity, radius = 0) => {
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(angle) ||
        !Number.isFinite(radius) ||
        radius < 0
      ) {
        return null;
      }
      if (Number.isNaN(maxDistance) || maxDistance <= 0) return null;
      const minX = -halfW + radius;
      const maxX = halfW - radius;
      const minY = -halfH + radius;
      const maxY = halfH - radius;
      if (x <= minX + EPS_DIST) return { x, y, distance: 0, normalX: 1, normalY: 0, reflectedAngle: reflectAngle(angle, 1, 0), isBoundary: true };
      if (x >= maxX - EPS_DIST) return { x, y, distance: 0, normalX: -1, normalY: 0, reflectedAngle: reflectAngle(angle, -1, 0), isBoundary: true };
      if (y <= minY + EPS_DIST) return { x, y, distance: 0, normalX: 0, normalY: 1, reflectedAngle: reflectAngle(angle, 0, 1), isBoundary: true };
      if (y >= maxY - EPS_DIST) return { x, y, distance: 0, normalX: 0, normalY: -1, reflectedAngle: reflectAngle(angle, 0, -1), isBoundary: true };
      for (const w of walls) {
        const r = w.radius + radius;
        const cp = closestPointOnSegment(x, y, w.x1, w.y1, w.x2, w.y2);
        const ox = x - cp.x;
        const oy = y - cp.y;
        const d = Math.hypot(ox, oy);
        if (d <= r + EPS_DIST) {
          let nx = 1;
          let ny = 0;
          if (d > EPS_ZERO) {
            nx = ox / d;
            ny = oy / d;
          } else {
            const sx = w.x2 - w.x1;
            const sy = w.y2 - w.y1;
            const sLen = Math.hypot(sx, sy);
            if (sLen > EPS_ZERO) {
              nx = -sy / sLen;
              ny = sx / sLen;
            }
          }
          return { x, y, distance: 0, normalX: nx, normalY: ny, reflectedAngle: reflectAngle(angle, nx, ny), isBoundary: false };
        }
      }
      const limit = Number.isFinite(maxDistance) ? maxDistance : 1000;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      let best = null;
      const candidates = [
        dx < -EPS_ZERO ? { t: x <= minX ? 0 : (minX - x) / dx, nx: 1, ny: 0 } : null,
        dx > EPS_ZERO ? { t: x >= maxX ? 0 : (maxX - x) / dx, nx: -1, ny: 0 } : null,
        dy < -EPS_ZERO ? { t: y <= minY ? 0 : (minY - y) / dy, nx: 0, ny: 1 } : null,
        dy > EPS_ZERO ? { t: y >= maxY ? 0 : (maxY - y) / dy, nx: 0, ny: -1 } : null,
      ];
      for (const c of candidates) {
        if (c && c.t >= -EPS_DIST && c.t <= limit + EPS_DIST) {
          const ct = clamp(c.t, 0, limit);
          if (!best || ct < best.distance) {
            best = { x: x + ct * dx, y: y + ct * dy, distance: ct, normalX: c.nx, normalY: c.ny, reflectedAngle: reflectAngle(angle, c.nx, c.ny), isBoundary: true };
          }
        }
      }
      for (const w of walls) {
        const hit = sweepPointToCapsule(x, y, dx, dy, w.x1, w.y1, w.x2, w.y2, w.radius + radius, limit);
        if (hit && (!best || hit.t < best.distance)) {
          best = { x: x + hit.t * dx, y: y + hit.t * dy, distance: hit.t, normalX: hit.nx, normalY: hit.ny, reflectedAngle: reflectAngle(angle, hit.nx, hit.ny), isBoundary: false };
        }
      }
      return best;
    },
  });
}

function validateAndClamp(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${name} に不正な数値が渡されました: ${String(value)}`);
  }
  return clamp(value, -1, 1);
}

let aiInstance = null;
let currentAiId = null;
let tankId = 1;
let walls = [];
let constants = null;
let tankNameMap = new Map();
let mathHelpers = null;
let prng = new SeededPRNG(1);

function reconstructState(payload) {
  const tanks = [];
  let me = null;
  for (const t of payload.tanks) {
    const info = {
      id: t.id,
      name: tankNameMap.get(t.id) ?? `Tank-${t.id}`,
      x: t.x,
      y: t.y,
      hp: t.hp,
      bodyAngle: t.bodyAngle,
      turretAngle: t.turretAngle,
      alive: t.alive,
    };
    tanks.push(info);
    if (t.id === tankId) {
      me = {
        ...info,
        cooldown: payload.selfCooldown,
        invincibleTime: payload.selfInvincibleTime,
        radius: constants.tankRadius,
      };
    }
  }
  if (!me) {
    throw new Error(`自機ID ${tankId} の再構築に失敗しました`);
  }
  return deepFreeze({
    tick: payload.tick,
    elapsedTime: payload.elapsedTime,
    remainingTime: payload.remainingTime,
    me,
    tanks,
    bullets: payload.bullets.map((b) => ({ ...b })),
    walls,
    constants,
  });
}

parentPort.on('message', (req) => {
  if (req.type === 'probe') {
    try {
      const probe = new Function(`return (${req.probeSource});`)();
      const { meta, instance } = probe();
      const hasUpdate = Boolean(instance && typeof instance.update === 'function');
      const safeMeta = meta
        ? {
            id: typeof meta.id === 'string' ? meta.id : undefined,
            name: typeof meta.name === 'string' ? meta.name : undefined,
            version: typeof meta.version === 'string' ? meta.version : undefined,
            description: typeof meta.description === 'string' ? meta.description : undefined,
          }
        : undefined;
      parentPort.postMessage({
        reqId: req.reqId,
        type: 'probe_result',
        ok: true,
        hasUpdate,
        meta: safeMeta,
      });
    } catch (err) {
      parentPort.postMessage({
        reqId: req.reqId,
        type: 'probe_result',
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  if (req.type === 'setup') {
    try {
      tankId = req.tankId;
      walls = deepFreeze(req.walls.map((w) => ({ ...w })));
      constants = deepFreeze({ ...req.constants });
      tankNameMap = new Map(req.tankMetas.map((m) => [m.id, m.name]));
      mathHelpers = createMathHelpers(walls, constants);
      prng = new SeededPRNG(deriveSlotSeed(req.matchSeed, req.slotIndex));
      Math.random = () => prng.next();

      if (!req.persistStateAcrossMatches || aiInstance === null || currentAiId !== req.aiId) {
        if (!req.aiFactorySource) {
          aiInstance = null;
          currentAiId = null;
          parentPort.postMessage({
            reqId: req.reqId,
            type: 'setup_result',
            fatal: true,
            error: { type: 'setup_error', message: `AIファクトリが未指定です: ${req.aiId}` },
          });
          return;
        }
        const factory = new Function(`return (${req.aiFactorySource});`)();
        aiInstance = factory();
        currentAiId = req.aiId;
      }

      if (typeof aiInstance.setup !== 'function') {
        parentPort.postMessage({ reqId: req.reqId, type: 'setup_result' });
        return;
      }

      const setupApi = {
        state: reconstructState(req.initialTick),
        math: mathHelpers,
        random: () => prng.next(),
        setMove: () => {},
        setBodyTurn: () => {},
        setTurretTurn: () => {},
        shoot: () => {},
      };

      aiInstance.setup(setupApi);
      parentPort.postMessage({ reqId: req.reqId, type: 'setup_result' });
    } catch (err) {
      parentPort.postMessage({
        reqId: req.reqId,
        type: 'setup_result',
        fatal: aiInstance === null,
        error: { type: 'setup_error', message: err instanceof Error ? err.message : String(err) },
      });
    }
    return;
  }

  if (req.type === 'update') {
    if (!aiInstance) {
      parentPort.postMessage({
        reqId: req.reqId,
        type: 'update_result',
        controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        resetHeldControls: true,
        error: { type: 'runtime_error', message: 'AIインスタンスが初期化されていません' },
      });
      return;
    }

    const controls = { shoot: false };
    const api = {
      state: reconstructState(req.tickData),
      math: mathHelpers,
      random: () => prng.next(),
      setMove: (v) => { controls.move = validateAndClamp(v, 'setMove'); },
      setBodyTurn: (v) => { controls.bodyTurn = validateAndClamp(v, 'setBodyTurn'); },
      setTurretTurn: (v) => { controls.turretTurn = validateAndClamp(v, 'setTurretTurn'); },
      shoot: () => { controls.shoot = true; },
    };
    try {
      aiInstance.update(api);
      parentPort.postMessage({
        reqId: req.reqId,
        type: 'update_result',
        controls,
        resetHeldControls: false,
      });
    } catch (err) {
      parentPort.postMessage({
        reqId: req.reqId,
        type: 'update_result',
        controls: { move: 0, bodyTurn: 0, turretTurn: 0, shoot: false },
        resetHeldControls: true,
        error: { type: 'runtime_error', message: err instanceof Error ? err.message : String(err) },
      });
    }
  }
});

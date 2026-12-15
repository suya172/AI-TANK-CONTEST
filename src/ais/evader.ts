import type { AIModuleDefinition, TankAPI, TankInfo } from '../../tank-api.d.ts';

/**
 * 回避・距離管理型サンプルAI:
 * 飛来する危険弾を予測して垂直方向へ回避し、安全時は適度な距離を保ちながら射撃する。
 */
export const evaderAI: AIModuleDefinition = {
  meta: {
    id: 'evader',
    name: 'Evader (回避・距離管理)',
    version: '1.0.0',
    description: '飛来弾の軌道を予測して回避しつつ、中〜遠距離を維持して攻撃する生存重視AI',
  },
  createAI() {
    let orbitDir = 1;

    return {
      setup(api: TankAPI) {
        orbitDir = api.random() < 0.5 ? 1 : -1;
      },
      update(api: TankAPI) {
        const { me, tanks, bullets, constants } = api.state;
        const m = api.math;

        let target: TankInfo | null = null;
        let minDist = Infinity;
        for (const t of tanks) {
          if (!t.alive || t.id === me.id) continue;
          const d = m.distance(me.x, me.y, t.x, t.y);
          if (d < minDist) {
            minDist = d;
            target = t;
          }
        }
        if (!target) {
          api.setMove(0);
          api.setBodyTurn(0);
          api.setTurretTurn(0);
          return;
        }

        // 1. 最も危険な飛来弾の検出
        let dangerAngle: number | null = null;
        let earliestThreat = Infinity;

        for (const b of bullets) {
          const bx = Math.cos(b.angle);
          const by = Math.sin(b.angle);
          const rx = me.x - b.x;
          const ry = me.y - b.y;
          const proj = rx * bx + ry * by;
          if (proj < -1 || proj > 45) continue;

          // 線分上の最接近距離
          const closestX = b.x + Math.max(0, proj) * bx;
          const closestY = b.y + Math.max(0, proj) * by;
          const perpDist = m.distance(me.x, me.y, closestX, closestY);
          const dangerRadius = constants.tankRadius + constants.bulletRadius + 2.5;
          if (perpDist < dangerRadius && proj < earliestThreat) {
            earliestThreat = proj;
            // 弾の進行方向に対して垂直な2方向のうち、壁から遠い方へ回避
            const candA = m.normalizeAngle(b.angle + Math.PI / 2);
            const candB = m.normalizeAngle(b.angle - Math.PI / 2);
            const hitA = m.raycastWalls(me.x, me.y, candA, 18, constants.tankRadius);
            const hitB = m.raycastWalls(me.x, me.y, candB, 18, constants.tankRadius);
            const spaceA = hitA ? hitA.distance : 18;
            const spaceB = hitB ? hitB.distance : 18;
            dangerAngle = spaceA >= spaceB ? candA : candB;
          }
        }

        // 2. 車体移動決定（危険弾優先、それ以外は理想距離 48 を維持）
        let desiredBodyAngle: number;
        let moveCmd = 1.0;

        if (dangerAngle !== null) {
          desiredBodyAngle = dangerAngle;
          const backDiff = Math.abs(m.angleDiff(me.bodyAngle, m.normalizeAngle(dangerAngle + Math.PI)));
          const frontDiff = Math.abs(m.angleDiff(me.bodyAngle, dangerAngle));
          if (backDiff < frontDiff && backDiff < 0.7) {
            // 後ろ向きの方がすぐ動けるなら後退回避
            desiredBodyAngle = m.normalizeAngle(dangerAngle + Math.PI);
            moveCmd = -1.0;
          }
        } else {
          if (api.state.tick % 120 === 0) {
            orbitDir = -orbitDir;
          }
          const toEnemy = m.angleTo(me.x, me.y, target.x, target.y);
          if (minDist < 36) {
            // 近すぎる場合は離脱
            desiredBodyAngle = m.normalizeAngle(toEnemy + Math.PI + orbitDir * 0.45);
          } else if (minDist > 60) {
            // 遠すぎる場合は斜め接近
            desiredBodyAngle = m.normalizeAngle(toEnemy + orbitDir * 0.55);
          } else {
            // 理想距離では周回
            desiredBodyAngle = m.normalizeAngle(toEnemy + orbitDir * (Math.PI / 2));
          }

          const wallAhead = m.raycastWalls(me.x, me.y, desiredBodyAngle, 12, constants.tankRadius);
          if (wallAhead && wallAhead.distance < 8) {
            desiredBodyAngle = m.normalizeAngle(desiredBodyAngle + orbitDir * 1.1);
          }
        }

        const bodyDiff = m.angleDiff(me.bodyAngle, desiredBodyAngle);
        api.setBodyTurn(m.clamp(bodyDiff * 3.5, -1, 1));
        api.setMove(moveCmd * (Math.abs(bodyDiff) > 1.3 ? 0.4 : 1.0));

        // 3. 砲塔照準と射撃
        const toEnemy = m.angleTo(me.x, me.y, target.x, target.y);
        const turretDiff = m.angleDiff(me.turretAngle, toEnemy);
        api.setTurretTurn(m.clamp(turretDiff * 8.0, -1, 1));

        const wallLos = m.raycastWalls(me.x, me.y, toEnemy, minDist, constants.bulletRadius);
        const clear = !wallLos || wallLos.distance >= minDist - constants.tankRadius;
        if (clear && Math.abs(turretDiff) < 0.09 && me.cooldown === 0) {
          api.shoot();
        }
      },
    };
  },
};

import type { AIModuleDefinition, TankAPI, TankInfo } from '../../tank-api.d.ts';

/**
 * 追跡照準型サンプルAI:
 * 最近接の生存敵機を追跡し、前方障害物を raycastWalls で回避しながら直接照準で射撃する。
 */
export const chaserAI: AIModuleDefinition = {
  meta: {
    id: 'chaser',
    name: 'Chaser (追跡照準)',
    version: '1.0.0',
    description: '最近接の敵を追跡し、障害物を回避しつつ直接照準で射撃する基本型AI',
  },
  createAI() {
    let stuckCounter = 0;
    let prevX = 0;
    let prevY = 0;

    return {
      setup(api: TankAPI) {
        prevX = api.state.me.x;
        prevY = api.state.me.y;
        stuckCounter = 0;
      },
      update(api: TankAPI) {
        const { me, tanks, constants } = api.state;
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

        // スタック検知
        if (api.state.tick > 0 && m.distance(me.x, me.y, prevX, prevY) < 0.03) {
          stuckCounter = Math.min(stuckCounter + 1, 30);
        } else {
          stuckCounter = Math.max(stuckCounter - 1, 0);
        }
        prevX = me.x;
        prevY = me.y;

        // 車体移動：敵方向をベースに前方・左右の壁回避を加味
        const toTarget = m.angleTo(me.x, me.y, target.x, target.y);
        const frontHit = m.raycastWalls(me.x, me.y, me.bodyAngle, 16, constants.tankRadius);
        const leftHit = m.raycastWalls(me.x, me.y, m.normalizeAngle(me.bodyAngle + 0.6), 14, constants.tankRadius);
        const rightHit = m.raycastWalls(me.x, me.y, m.normalizeAngle(me.bodyAngle - 0.6), 14, constants.tankRadius);

        let desiredBodyAngle = toTarget;
        if (frontHit && frontHit.distance < 10) {
          const leftSpace = leftHit ? leftHit.distance : 14;
          const rightSpace = rightHit ? rightHit.distance : 14;
          desiredBodyAngle = m.normalizeAngle(me.bodyAngle + (leftSpace >= rightSpace ? 1.1 : -1.1));
        }

        const bodyDiff = m.angleDiff(me.bodyAngle, desiredBodyAngle);
        api.setBodyTurn(m.clamp(bodyDiff * 3.0, -1, 1));

        if (stuckCounter > 12 && frontHit && frontHit.distance < 6) {
          api.setMove(-0.8);
        } else if (minDist < 12) {
          api.setMove(0.2);
        } else {
          api.setMove(Math.abs(bodyDiff) > Math.PI * 0.6 ? 0.35 : 1.0);
        }

        // 砲塔照準と射撃判定（直接射線に壁がないか確認）
        const turretDiff = m.angleDiff(me.turretAngle, toTarget);
        api.setTurretTurn(m.clamp(turretDiff * 8.0, -1, 1));

        const losHit = m.raycastWalls(me.x, me.y, toTarget, minDist, constants.bulletRadius);
        const hasLineOfSight = !losHit || losHit.distance >= minDist - constants.tankRadius;
        if (hasLineOfSight && Math.abs(turretDiff) < 0.08 && me.cooldown === 0) {
          api.shoot();
        }
      },
    };
  },
};

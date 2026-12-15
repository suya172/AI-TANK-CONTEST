import type { AIModuleDefinition, TankAPI, TankInfo } from '../../tank-api.d.ts';

interface TrackedPos {
  x: number;
  y: number;
}

/**
 * 壁反射・偏差射撃型サンプルAI:
 * 敵の移動速度を推定して1次偏差射撃を行い、遮蔽時は raycastWalls による1回反射ショットを狙う。
 */
export const ricochetAI: AIModuleDefinition = {
  meta: {
    id: 'ricochet',
    name: 'Ricochet (壁反射・偏差)',
    version: '1.0.0',
    description: '敵速度を推定した偏差射撃と、遮蔽時の1回壁反射ショットを併用する戦術型AI',
  },
  createAI() {
    const prevTargets = new Map<number, TrackedPos>();
    let strafeSign = 1;

    return {
      setup(api: TankAPI) {
        prevTargets.clear();
        for (const t of api.state.tanks) {
          prevTargets.set(t.id, { x: t.x, y: t.y });
        }
        strafeSign = api.random() < 0.5 ? 1 : -1;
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

        // 敵速度推定（単位/秒）
        const prev = prevTargets.get(target.id);
        const vx = prev ? (target.x - prev.x) * constants.tickRate : 0;
        const vy = prev ? (target.y - prev.y) * constants.tickRate : 0;
        for (const t of tanks) {
          if (t.alive) prevTargets.set(t.id, { x: t.x, y: t.y });
        }

        // 1次偏差射撃ターゲット座標
        const travelTime = Math.max(0, (minDist - constants.bulletSpawnDistance) / constants.bulletSpeed);
        const leadX = m.clamp(target.x + vx * travelTime * 0.85, -constants.arenaHalfWidth + 3, constants.arenaHalfWidth - 3);
        const leadY = m.clamp(target.y + vy * travelTime * 0.85, -constants.arenaHalfHeight + 3, constants.arenaHalfHeight - 3);
        const leadDist = m.distance(me.x, me.y, leadX, leadY);
        const leadAngle = m.angleTo(me.x, me.y, leadX, leadY);

        // 直接射線確認
        const directWall = m.raycastWalls(me.x, me.y, leadAngle, leadDist, constants.bulletRadius);
        const directClear = !directWall || directWall.distance >= leadDist - constants.tankRadius;

        let aimAngle = leadAngle;
        let canShoot = directClear;

        // 遮蔽されている場合は1回壁反射で敵へ届く角度を探索
        if (!directClear) {
          let bestScore = Infinity;
          let bestBounceAngle: number | null = null;
          const candidates = 24;
          for (let i = 0; i < candidates; i++) {
            const testAngle = m.normalizeAngle(-Math.PI + ((2 * Math.PI) * i) / candidates);
            const firstHit = m.raycastWalls(me.x, me.y, testAngle, 140, constants.bulletRadius);
            if (!firstHit || firstHit.distance <= constants.bulletSpawnDistance + 1.5) continue;

            const seg2EndX = firstHit.x + Math.cos(firstHit.reflectedAngle) * 100;
            const seg2EndY = firstHit.y + Math.sin(firstHit.reflectedAngle) * 100;
            // 反射後に自機へ戻る自傷軌道は除外
            if (m.segmentIntersectsCircle(firstHit.x, firstHit.y, seg2EndX, seg2EndY, me.x, me.y, constants.tankRadius + 1.5)) {
              continue;
            }

            const secondWall = m.raycastWalls(firstHit.x, firstHit.y, firstHit.reflectedAngle, 100, constants.bulletRadius);
            const maxSeg2 = secondWall ? secondWall.distance : 100;
            const end2X = firstHit.x + Math.cos(firstHit.reflectedAngle) * maxSeg2;
            const end2Y = firstHit.y + Math.sin(firstHit.reflectedAngle) * maxSeg2;
            const dToEnemy = m.pointToSegmentDistance(target.x, target.y, firstHit.x, firstHit.y, end2X, end2Y);
            if (dToEnemy <= constants.tankRadius + 0.5 && dToEnemy < bestScore) {
              bestScore = dToEnemy;
              bestBounceAngle = testAngle;
            }
          }
          if (bestBounceAngle !== null) {
            aimAngle = bestBounceAngle;
            canShoot = true;
          }
        }

        const turretDiff = m.angleDiff(me.turretAngle, aimAngle);
        api.setTurretTurn(m.clamp(turretDiff * 8.0, -1, 1));
        if (canShoot && Math.abs(turretDiff) < 0.08 && me.cooldown === 0) {
          api.shoot();
        }

        // 中距離維持＋周期的な横移動
        if (api.state.tick % 90 === 0 && api.random() < 0.4) {
          strafeSign = -strafeSign;
        }
        const desiredDist = 42;
        const radialAdjust = m.clamp((minDist - desiredDist) / 25, -0.5, 0.5);
        const moveAngle = m.normalizeAngle(leadAngle + strafeSign * (Math.PI / 2) - radialAdjust * strafeSign);
        const frontWall = m.raycastWalls(me.x, me.y, me.bodyAngle, 10, constants.tankRadius);
        const desiredBody = frontWall && frontWall.distance < 7
          ? m.normalizeAngle(me.bodyAngle + strafeSign * 1.2)
          : moveAngle;

        const bodyDiff = m.angleDiff(me.bodyAngle, desiredBody);
        api.setBodyTurn(m.clamp(bodyDiff * 3.0, -1, 1));
        api.setMove(Math.abs(bodyDiff) > 1.2 ? 0.3 : 0.9);
      },
    };
  },
};

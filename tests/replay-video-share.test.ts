import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { describe, expect, it } from 'vitest';
import type { AIModuleDefinition } from '../tank-api.d.ts';
import { SimulationEngine } from '../src/core/engine.ts';
import { expandReplayFrames } from '../src/core/replay.ts';
import { InProcessAIRunner } from '../src/core/runner.ts';
import type { MatchConfig, MatchRecord } from '../src/core/types.ts';
import { formatWinnerName, getWinnerTankId } from '../src/ui/renderer.ts';
import { buildReplayShareText, buildXShareUrl } from '../src/ui/replayShare.ts';
import {
  buildOutcomeBannerText,
  formatVideoFileSize,
  selectSupportedMediaRecorderMime,
} from '../src/ui/replayVideo.ts';

function makeDummyRecord(overrides: Partial<MatchRecord> = {}): MatchRecord {
  const config: MatchConfig = {
    mode: '1v1',
    wallPresetId: 1,
    seed: 42,
    persistStateAcrossMatches: false,
    participants: [
      { slotIndex: 0, aiId: 'chaser', aiVersion: '1.0.0', name: 'Chaser', isHuman: false },
      { slotIndex: 1, aiId: 'ricochet', aiVersion: '1.0.0', name: 'Ricochet', isHuman: false },
    ],
  };
  return {
    matchId: 'match-test-1',
    config,
    ticksElapsed: 180,
    durationSeconds: 3.0,
    winnerTankId: 1,
    isDraw: false,
    aborted: false,
    standings: [
      {
        rank: 1,
        tankId: 1,
        slotIndex: 0,
        aiId: 'chaser',
        aiVersion: '1.0.0',
        name: 'Chaser',
        finalHp: 80,
        alive: true,
        eliminatedTick: null,
      },
      {
        rank: 2,
        tankId: 2,
        slotIndex: 1,
        aiId: 'ricochet',
        aiVersion: '1.0.0',
        name: 'Ricochet',
        finalHp: 0,
        alive: false,
        eliminatedTick: 180,
      },
    ],
    errors: [],
    inputLog: {
      config,
      ticks: [],
    },
    ...overrides,
  };
}

describe('リプレイ動画出力 & SNS共有ユーティリティ', () => {
  it('selectSupportedMediaRecorderMime は MP4 → VP9 → VP8 → WebM の優先順で選択する', () => {
    expect(selectSupportedMediaRecorderMime((m) => m === 'video/webm;codecs=vp9')).toEqual({
      mimeType: 'video/webm;codecs=vp9',
      ext: 'webm',
    });
    expect(
      selectSupportedMediaRecorderMime((m) => m.startsWith('video/mp4') || m.startsWith('video/webm')),
    ).toEqual({
      mimeType: 'video/mp4;codecs=avc1',
      ext: 'mp4',
    });
    expect(selectSupportedMediaRecorderMime(() => false)).toBeNull();
  });

  it('formatVideoFileSize と buildOutcomeBannerText が勝敗・言語に応じて正しく整形される', () => {
    expect(formatVideoFileSize(512)).toBe('512 B');
    expect(formatVideoFileSize(256 * 1024)).toBe('256 KB');
    expect(formatVideoFileSize(2.5 * 1024 * 1024)).toBe('2.5 MB');

    const winRec = makeDummyRecord();
    expect(buildOutcomeBannerText(winRec, 'ja')).toEqual({
      title: 'WINNER: Chaser',
      subtitle: '180 tick (3.0s) · 平原',
      isWarn: false,
    });
    expect(buildOutcomeBannerText(winRec, 'en')).toEqual({
      title: 'WINNER: Chaser',
      subtitle: '180 ticks (3.0s) · Open Field',
      isWarn: false,
    });

    const drawRec = makeDummyRecord({ isDraw: true, winnerTankId: null });
    expect(buildOutcomeBannerText(drawRec, 'ja').title).toBe('DRAW');

    const abortedRec = makeDummyRecord({ aborted: true, winnerTankId: null });
    expect(buildOutcomeBannerText(abortedRec, 'en')).toMatchObject({
      title: 'ABORTED',
      isWarn: true,
    });
  });

  it('buildReplayShareText と buildXShareUrl が localhost を除外し公開URLと結果を含める', () => {
    const rec = makeDummyRecord();

    const jaLocal = buildReplayShareText(rec, 'ja', 'http://localhost:5173/');
    expect(jaLocal).toContain('AI TANK CONTEST 対戦結果');
    expect(jaLocal).toContain('勝者: Chaser (180 tick / 3.0s)');
    expect(jaLocal).toContain('#AITankContest');
    expect(jaLocal).not.toContain('localhost');

    const enPublic = buildReplayShareText(rec, 'en', 'https://tank.example.com/contest');
    expect(enPublic).toContain('AI TANK CONTEST Result');
    expect(enPublic).toContain('Winner: Chaser (180 ticks / 3.0s)');
    expect(enPublic).toContain('#AITankContest');
    expect(enPublic).toContain('https://tank.example.com/contest');

    const xUrl = buildXShareUrl(enPublic);
    expect(xUrl.startsWith('https://twitter.com/intent/tweet?text=')).toBe(true);
    expect(decodeURIComponent(xUrl.split('text=')[1])).toBe(enPublic);
  });

  it('実試合の MatchRecord から全リプレイフレーム展開とシェア情報・mp4-muxerコンテナ初期化が動作する', async () => {
    const idleAI: AIModuleDefinition = {
      meta: { id: 'idle', name: 'Idle', version: '1.0.0' },
      createAI: () => ({ update() {} }),
    };
    const shooterAI: AIModuleDefinition = {
      meta: { id: 'shooter', name: 'Shooter', version: '1.0.0' },
      createAI: () => ({
        update(api) {
          api.shoot();
        },
      }),
    };

    const config: MatchConfig = {
      mode: '1v1',
      wallPresetId: 1,
      seed: 7,
      persistStateAcrossMatches: false,
      participants: [
        { slotIndex: 0, aiId: 'shooter', aiVersion: '1.0.0', name: 'Shooter', isHuman: false },
        { slotIndex: 1, aiId: 'idle', aiVersion: '1.0.0', name: 'Idle', isHuman: false },
      ],
    };
    const engine = new SimulationEngine(
      config,
      (p) => new InProcessAIRunner(p.slotIndex === 0 ? shooterAI : idleAI),
      'match-video-test',
    );
    const record = await engine.runToCompletion();
    const frames = expandReplayFrames(record);
    expect(frames.length).toBe(record.ticksElapsed + 1);

    const shareJa = buildReplayShareText(record, 'ja');
    expect(shareJa).toContain('勝者: Shooter');

    // mp4-muxer の ArrayBufferTarget + Muxer が正常に初期化・チャンク追加・終了でき MP4 ヘッダを生成すること
    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: 'avc', width: 1280, height: 720, frameRate: 60 },
      fastStart: 'in-memory',
    });
    muxer.addVideoChunkRaw(new Uint8Array([0, 0, 0, 2, 0x65, 0x88]), 'key', 0, 16667, {
      decoderConfig: {
        codec: 'avc1.4d002a',
        colorSpace: {
          primaries: 'bt709',
          transfer: 'iec61966-2-1',
          matrix: 'bt709',
          fullRange: false,
        },
        description: new Uint8Array([1, 77, 0, 42, 255, 225, 0, 4, 103, 77, 0, 42, 1, 0, 2, 104, 235]),
      },
    });
    muxer.finalize();
    const bytes = new Uint8Array(muxer.target.buffer);
    expect(bytes.byteLength).toBeGreaterThan(24);
    expect(String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7])).toBe('ftyp');
  });

  it('同名機体対戦時は getWinnerTankId が一意の機体IDを返し、formatWinnerName がスロット番号を付与する', () => {
    const mirrorRecord = makeDummyRecord({
      config: {
        mode: '1v1',
        wallPresetId: 1,
        seed: 7,
        persistStateAcrossMatches: false,
        participants: [
          { slotIndex: 0, aiId: 'chaser', aiVersion: '1.0.0', name: 'Chaser', isHuman: false },
          { slotIndex: 1, aiId: 'chaser', aiVersion: '1.0.0', name: 'Chaser', isHuman: false },
        ],
      },
      standings: [
        {
          rank: 1,
          tankId: 2,
          slotIndex: 1,
          aiId: 'chaser',
          aiVersion: '1.0.0',
          name: 'Chaser',
          alive: true,
          finalHp: 80,
          eliminatedTick: null,
        },
        {
          rank: 2,
          tankId: 1,
          slotIndex: 0,
          aiId: 'chaser',
          aiVersion: '1.0.0',
          name: 'Chaser',
          alive: false,
          finalHp: 0,
          eliminatedTick: 180,
        },
      ],
    });

    expect(getWinnerTankId(mirrorRecord)).toBe(2);
    expect(formatWinnerName(mirrorRecord, 'Unknown')).toBe('#2 Chaser');
    expect(buildReplayShareText(mirrorRecord, 'ja')).toContain('勝者: #2 Chaser');

    // 異なる名前の場合は従来通り機体名のみ
    const distinctRecord = makeDummyRecord();
    expect(getWinnerTankId(distinctRecord)).toBe(1);
    expect(formatWinnerName(distinctRecord, 'Unknown')).toBe('Chaser');

    // 引き分け・中断時は null
    expect(getWinnerTankId(makeDummyRecord({ isDraw: true }))).toBeNull();
    expect(getWinnerTankId(makeDummyRecord({ aborted: true }))).toBeNull();
  });
});

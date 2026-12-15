import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { WallSegment } from '../../tank-api.d.ts';
import { MAX_TICKS, TANK_MAX_HP, TICK_RATE } from '../core/constants.ts';
import { getWallPreset } from '../core/presets.ts';
import { expandReplayFrames } from '../core/replay.ts';
import type { MatchRecord, ReplayFrame } from '../core/types.ts';
import { getModeLabel, getWallPresetLabel, type Locale, tForLocale } from '../i18n/index.ts';
import { drawArenaScene, formatWinnerName, getTankColor, getWinnerTankId } from './renderer.ts';

export const VIDEO_WIDTH = 1280;
export const VIDEO_HEIGHT = 720;
export const VIDEO_HUD_HEIGHT = 58;
export const VIDEO_FPS = TICK_RATE;
export const VIDEO_END_HOLD_FRAMES = 90;

export interface ExportedReplayVideo {
  readonly matchId: string;
  readonly blob: Blob;
  readonly fileName: string;
  readonly mimeType: string;
  readonly extension: 'mp4' | 'webm';
  readonly encoderKind: 'webcodecs-mp4' | 'mediarecorder';
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frameCount: number;
  readonly durationSeconds: number;
}

export interface ExportReplayVideoOptions {
  readonly locale: Locale;
  readonly fps?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (done: number, total: number) => void;
}

const MEDIARECORDER_MIME_CANDIDATES: ReadonlyArray<{ mimeType: string; ext: 'mp4' | 'webm' }> = [
  { mimeType: 'video/mp4;codecs=avc1', ext: 'mp4' },
  { mimeType: 'video/mp4', ext: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
  { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
  { mimeType: 'video/webm', ext: 'webm' },
];

const WEBCODECS_AVC_CANDIDATES = [
  'avc1.4d002a',
  'avc1.42002a',
  'avc1.64002a',
  'avc1.4d001f',
  'avc1.42001f',
] as const;

export function selectSupportedMediaRecorderMime(
  isTypeSupported?: (mime: string) => boolean,
): { mimeType: string; ext: 'mp4' | 'webm' } | null {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (m: string) => MediaRecorder.isTypeSupported(m)
      : null);

  if (!checker) {
    return typeof MediaRecorder !== 'undefined' ? { mimeType: 'video/webm', ext: 'webm' } : null;
  }
  for (const candidate of MEDIARECORDER_MIME_CANDIDATES) {
    try {
      if (checker(candidate.mimeType)) {
        return candidate;
      }
    } catch {
      // ignore unsupported check error
    }
  }
  return null;
}

export function formatVideoFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildOutcomeBannerText(
  record: MatchRecord,
  locale: Locale,
): { title: string; subtitle: string; isWarn: boolean } {
  const presetName = getWallPresetLabel(record.config.wallPresetId, locale);
  const subtitle = tForLocale(locale, 'share.outcomeSub', {
    ticks: record.ticksElapsed,
    seconds: record.durationSeconds.toFixed(1),
    preset: presetName,
  });

  if (record.aborted) {
    return {
      title: tForLocale(locale, 'share.outcomeAbortedTitle'),
      subtitle,
      isWarn: true,
    };
  }
  if (record.isDraw) {
    return {
      title: tForLocale(locale, 'share.outcomeDrawTitle'),
      subtitle,
      isWarn: false,
    };
  }
  return {
    title: tForLocale(locale, 'share.outcomeWinTitle', {
      name: formatWinnerName(record, tForLocale(locale, 'common.unknown')),
    }),
    subtitle,
    isWarn: false,
  };
}

function truncateLabel(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

/**
 * 1280×720 動画フレーム（CAD統合HUD + アリーナ盤面 + 終盤勝者テロップ）を描画する。
 */
export function renderReplayVideoCompositeFrame(
  ctx: CanvasRenderingContext2D,
  frame: ReplayFrame,
  walls: readonly WallSegment[],
  record: MatchRecord,
  locale: Locale,
  showOutcomeBanner: boolean,
): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  // 1. アリーナ盤面（下部領域）
  drawArenaScene(
    ctx,
    { x: 0, y: VIDEO_HUD_HEIGHT, width: VIDEO_WIDTH, height: VIDEO_HEIGHT - VIDEO_HUD_HEIGHT },
    1.2,
    frame,
    walls,
    { winnerTankId: showOutcomeBanner ? getWinnerTankId(record) : null },
  );

  // 2. 上部 HUD バー（#F8FAFC サブ背景 ＋ #CBD5E1 下線）
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HUD_HEIGHT);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, VIDEO_HUD_HEIGHT - 0.5);
  ctx.lineTo(VIDEO_WIDTH, VIDEO_HUD_HEIGHT - 0.5);
  ctx.stroke();

  // 左側: ブランドロゴマーク + モード・壁プリセット
  const logoCx = 26;
  const logoCy = 29;
  ctx.fillStyle = '#15803D';
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, 11, 0.16, Math.PI * 2 - 0.16);
  ctx.arc(logoCx, logoCy, 5, Math.PI * 2 - 0.34, 0.34, true);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 13.5px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('AI TANK CONTEST', 46, 26);

  const modeLabel = getModeLabel(record.config.mode, locale);
  const presetLabel = getWallPresetLabel(record.config.wallPresetId, locale);
  ctx.fillStyle = '#475569';
  ctx.font = '500 11.5px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
  ctx.fillText(`${modeLabel} · ${presetLabel}`, 46, 44);

  // 右側: tick / 秒数（等幅数値）
  const maxSecs = (MAX_TICKS / TICK_RATE).toFixed(0);
  const timeText = `tick ${frame.tick} / ${MAX_TICKS}`;
  const secText = `${frame.elapsedTime.toFixed(1)}s / ${maxSecs}s`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = "700 12.5px 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";
  ctx.fillText(timeText, VIDEO_WIDTH - 20, 26);
  ctx.fillStyle = '#475569';
  ctx.font = "500 11.5px 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";
  ctx.fillText(secText, VIDEO_WIDTH - 20, 44);

  // 中央: 各機体ステータス（矩形スウォッチ + 名前 + HPバー + HP値）
  const tanks = frame.tanks;
  const tanksLeft = 285;
  const tanksRight = VIDEO_WIDTH - 190;
  const availSpan = Math.max(240, tanksRight - tanksLeft);
  const slotWidth = Math.min(200, availSpan / Math.max(1, tanks.length));
  const totalSlotsW = slotWidth * tanks.length;
  const startX = tanksLeft + (availSpan - totalSlotsW) / 2;

  for (let i = 0; i < tanks.length; i++) {
    const t = tanks[i];
    const x = startX + i * slotWidth + 6;
    const w = slotWidth - 12;
    const color = getTankColor(t.id);

    ctx.save();
    if (!t.alive) ctx.globalAlpha = 0.42;

    // 矩形スウォッチ
    ctx.fillStyle = color;
    ctx.fillRect(x, 13, 10, 10);

    // 機体名 + HP数値
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 12.5px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    ctx.textAlign = 'left';
    const hpStr = String(t.hp);
    const hpW = ctx.measureText(hpStr).width + 8;
    const nameLabel = truncateLabel(ctx, `#${t.id} ${t.name}`, Math.max(40, w - 16 - hpW));
    ctx.fillText(nameLabel, x + 15, 22);

    ctx.textAlign = 'right';
    ctx.font = "700 12px 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";
    ctx.fillStyle = t.hp > 40 ? '#0F172A' : '#DC2626';
    ctx.fillText(hpStr, x + w, 22);

    // 矩形HPバー
    const barY = 34;
    const barH = 7;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, barY, w, barH);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, barY, w, barH);

    const ratio = Math.max(0, Math.min(1, t.hp / TANK_MAX_HP));
    if (ratio > 0) {
      ctx.fillStyle = ratio > 0.4 ? color : '#DC2626';
      ctx.fillRect(x, barY, Math.max(2, w * ratio), barH);
    }

    ctx.restore();
  }

  // 3. 決着・終了テロップ（最終フレームホールド中: シャープなCAD矩形カード）
  if (showOutcomeBanner) {
    const banner = buildOutcomeBannerText(record, locale);
    ctx.font = '700 21px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    const titleW = ctx.measureText(banner.title).width;
    ctx.font = "500 12.5px 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";
    const subW = ctx.measureText(banner.subtitle).width;

    const cardW = Math.min(VIDEO_WIDTH - 80, Math.max(320, Math.max(titleW, subW) + 72));
    const cardH = 72;
    const cardX = (VIDEO_WIDTH - cardW) / 2;
    const cardY = VIDEO_HEIGHT - cardH - 28;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.fillRect(cardX, cardY, cardW, cardH);

    ctx.strokeStyle = banner.isWarn ? '#B45309' : '#0F172A';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cardX, cardY, cardW, cardH);

    // 左アクセントライン
    ctx.fillStyle = banner.isWarn ? '#B45309' : '#0284C7';
    ctx.fillRect(cardX, cardY, 4, cardH);

    ctx.textAlign = 'center';
    ctx.fillStyle = banner.isWarn ? '#B45309' : '#0F172A';
    ctx.font = '700 20px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    ctx.fillText(banner.title, VIDEO_WIDTH / 2 + 2, cardY + 32);

    ctx.fillStyle = '#475569';
    ctx.font = "500 12.5px 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";
    ctx.fillText(banner.subtitle, VIDEO_WIDTH / 2 + 2, cardY + 54);
  }

  ctx.restore();
}

function createAbortError(): DOMException {
  return new DOMException('Video export aborted', 'AbortError');
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function pickSupportedVideoEncoderConfig(
  width: number,
  height: number,
  fps: number,
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }
  if (typeof VideoEncoder.isConfigSupported !== 'function') {
    return null;
  }
  for (const codec of WEBCODECS_AVC_CANDIDATES) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: 4_500_000,
      framerate: fps,
      hardwareAcceleration: 'no-preference',
    };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) {
        return support.config ?? config;
      }
    } catch {
      // try next profile
    }
  }
  return null;
}

async function encodeWithWebCodecsMp4(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  frames: readonly ReplayFrame[],
  walls: readonly WallSegment[],
  record: MatchRecord,
  fps: number,
  locale: Locale,
  encoderConfig: VideoEncoderConfig,
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<ExportedReplayVideo> {
  const totalFrames = frames.length + VIDEO_END_HOLD_FRAMES;
  const frameDurationUs = Math.round(1_000_000 / fps);

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: {
      codec: 'avc',
      width: VIDEO_WIDTH,
      height: VIDEO_HEIGHT,
      frameRate: fps,
    },
    fastStart: 'in-memory',
  });

  let encodeError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure(encoderConfig);

  try {
    const lastFrame = frames[frames.length - 1];
    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) {
        throw createAbortError();
      }
      if (encodeError) {
        throw encodeError;
      }

      const isHold = i >= frames.length;
      const frame = isHold ? lastFrame : frames[i];
      renderReplayVideoCompositeFrame(ctx, frame, walls, record, locale, isHold);

      const timestampUs = Math.round((i * 1_000_000) / fps);
      const vf = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });
      try {
        encoder.encode(vf, { keyFrame: i % (fps * 2) === 0 });
      } finally {
        vf.close();
      }

      while (encoder.encodeQueueSize > 8) {
        if (signal?.aborted) throw createAbortError();
        if (encodeError) throw encodeError;
        await yieldToUi();
      }

      if (i % 12 === 0 || i === totalFrames - 1) {
        onProgress?.(i + 1, totalFrames);
        await yieldToUi();
      }
    }

    if (signal?.aborted) throw createAbortError();
    if (encodeError) throw encodeError;

    await encoder.flush();
    if (encodeError) throw encodeError;

    muxer.finalize();
    const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
    return {
      matchId: record.matchId,
      blob,
      fileName: `ai-tank-${record.matchId}.mp4`,
      mimeType: 'video/mp4',
      extension: 'mp4',
      encoderKind: 'webcodecs-mp4',
      width: VIDEO_WIDTH,
      height: VIDEO_HEIGHT,
      fps,
      frameCount: totalFrames,
      durationSeconds: totalFrames / fps,
    };
  } finally {
    if (encoder.state !== 'closed') {
      try {
        encoder.close();
      } catch {
        // ignore close error
      }
    }
  }
}

async function encodeWithMediaRecorder(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  frames: readonly ReplayFrame[],
  walls: readonly WallSegment[],
  record: MatchRecord,
  fps: number,
  locale: Locale,
  mime: { mimeType: string; ext: 'mp4' | 'webm' },
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<ExportedReplayVideo> {
  if (typeof canvas.captureStream !== 'function') {
    throw new Error(tForLocale(locale, 'share.unsupportedBrowser'));
  }

  const totalFrames = frames.length + VIDEO_END_HOLD_FRAMES;
  const lastFrame = frames[frames.length - 1];
  renderReplayVideoCompositeFrame(ctx, frames[0], walls, record, locale, false);

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    mimeType: mime.mimeType,
    videoBitsPerSecond: 4_500_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const stopTracks = () => {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  };

  const blobPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error('MediaRecorder encoding failed'));
    recorder.onstop = () => {
      stopTracks();
      resolve(new Blob(chunks, { type: mime.mimeType }));
    };
  });

  recorder.start(250);
  const startMs = performance.now();

  try {
    let rendered = 0;
    while (rendered < totalFrames) {
      if (signal?.aborted) {
        if (recorder.state !== 'inactive') recorder.stop();
        stopTracks();
        throw createAbortError();
      }

      const elapsedFrames = Math.min(
        totalFrames - 1,
        Math.floor(((performance.now() - startMs) / 1000) * fps),
      );
      const isHold = elapsedFrames >= frames.length;
      const frame = isHold ? lastFrame : frames[elapsedFrames];
      renderReplayVideoCompositeFrame(ctx, frame, walls, record, locale, isHold);

      rendered = elapsedFrames + 1;
      onProgress?.(rendered, totalFrames);

      if (elapsedFrames >= totalFrames - 1) {
        break;
      }
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      });
    }

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    const blob = await blobPromise;
    return {
      matchId: record.matchId,
      blob,
      fileName: `ai-tank-${record.matchId}.${mime.ext}`,
      mimeType: mime.mimeType,
      extension: mime.ext,
      encoderKind: 'mediarecorder',
      width: VIDEO_WIDTH,
      height: VIDEO_HEIGHT,
      fps,
      frameCount: totalFrames,
      durationSeconds: totalFrames / fps,
    };
  } catch (err) {
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    stopTracks();
    throw err;
  }
}

/**
 * MatchRecord から 1280×720 動画を生成する。
 * WebCodecs (VideoEncoder + mp4-muxer) による高速 MP4 出力を優先し、
 * 非対応環境では MediaRecorder（WebM 等）へ自動フォールバックする。
 */
export async function exportReplayVideo(
  record: MatchRecord,
  options: ExportReplayVideoOptions,
): Promise<ExportedReplayVideo> {
  const fps = options.fps ?? VIDEO_FPS;
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const frames = expandReplayFrames(record);
  const walls = getWallPreset(record.config.wallPresetId).walls;

  const canvas = document.createElement('canvas');
  canvas.width = VIDEO_WIDTH;
  canvas.height = VIDEO_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const encoderConfig = await pickSupportedVideoEncoderConfig(VIDEO_WIDTH, VIDEO_HEIGHT, fps);
  if (encoderConfig) {
    try {
      return await encodeWithWebCodecsMp4(
        canvas,
        ctx,
        frames,
        walls,
        record,
        fps,
        options.locale,
        encoderConfig,
        options.signal,
        options.onProgress,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // WebCodecs 実行時エラー時は MediaRecorder フォールバックを試行
    }
  }

  const mime = selectSupportedMediaRecorderMime();
  if (!mime) {
    throw new Error(tForLocale(options.locale, 'share.unsupportedBrowser'));
  }

  return encodeWithMediaRecorder(
    canvas,
    ctx,
    frames,
    walls,
    record,
    fps,
    options.locale,
    mime,
    options.signal,
    options.onProgress,
  );
}

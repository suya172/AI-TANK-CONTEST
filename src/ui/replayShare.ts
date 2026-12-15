import type { MatchRecord } from '../core/types.ts';
import { getModeLabel, getWallPresetLabel, type Locale, tForLocale } from '../i18n/index.ts';
import { formatWinnerName } from './renderer.ts';
import type { ExportedReplayVideo } from './replayVideo.ts';

function isPublicHttpUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';
  } catch {
    return false;
  }
}

/**
 * 試合結果から SNS 投稿用のサマリーテキストを生成する。
 */
export function buildReplayShareText(
  record: MatchRecord,
  locale: Locale,
  pageUrl?: string,
): string {
  const mode = getModeLabel(record.config.mode, locale);
  const preset = getWallPresetLabel(record.config.wallPresetId, locale);
  const matchup = record.config.participants.map((p) => p.name).join(' vs ');

  let resultLine: string;
  if (record.aborted) {
    resultLine = tForLocale(locale, 'share.tweetAborted', {
      ticks: record.ticksElapsed,
    });
  } else if (record.isDraw) {
    resultLine = tForLocale(locale, 'share.tweetDraw', {
      ticks: record.ticksElapsed,
      seconds: record.durationSeconds.toFixed(1),
    });
  } else {
    resultLine = tForLocale(locale, 'share.tweetWinner', {
      name: formatWinnerName(record, tForLocale(locale, 'common.unknown')),
      ticks: record.ticksElapsed,
      seconds: record.durationSeconds.toFixed(1),
    });
  }

  const lines = [
    tForLocale(locale, 'share.tweetHeader'),
    tForLocale(locale, 'share.tweetModeWall', { mode, preset }),
    resultLine,
    tForLocale(locale, 'share.tweetMatchup', { matchup }),
    '#AITankContest',
  ];

  if (pageUrl && isPublicHttpUrl(pageUrl)) {
    lines.push(pageUrl);
  }
  return lines.join('\n');
}

/**
 * X (Twitter) 投稿インテント URL を構築する。
 */
export function buildXShareUrl(text: string): string {
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

export function createVideoShareFile(exported: ExportedReplayVideo): File {
  return new File([exported.blob], exported.fileName, { type: exported.mimeType });
}

export function canShareVideoFile(exported: ExportedReplayVideo): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    const file = createVideoShareFile(exported);
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export async function shareVideoNative(
  exported: ExportedReplayVideo,
  shareText: string,
): Promise<'shared' | 'cancelled'> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    throw new Error('Web Share API is unavailable');
  }
  const file = createVideoShareFile(exported);
  try {
    await navigator.share({
      title: 'AI TANK CONTEST',
      text: shareText,
      files: [file],
    });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    throw err;
  }
}

export function downloadExportedVideo(exported: ExportedReplayVideo): void {
  const url = URL.createObjectURL(exported.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = exported.fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback to execCommand below
  }

  if (typeof document === 'undefined') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(ta);
  return ok;
}

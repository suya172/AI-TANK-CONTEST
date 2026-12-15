import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Film,
  RefreshCw,
  Share2,
  X,
} from 'lucide';
import type { MatchRecord } from '../../core/types.ts';
import { getLocale, onLocaleChange, t } from '../../i18n/index.ts';
import { createLucideIcon, setElementWithIcon, setStatusWithIcon } from '../icons.ts';
import {
  buildReplayShareText,
  buildXShareUrl,
  canShareVideoFile,
  copyTextToClipboard,
  downloadExportedVideo,
  shareVideoNative,
} from '../replayShare.ts';
import {
  type ExportedReplayVideo,
  exportReplayVideo,
  formatVideoFileSize,
} from '../replayVideo.ts';
import { showToast } from '../toast.ts';

class ReplayShareModalController {
  private readonly backdrop: HTMLElement;
  private readonly dialog: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly closeIconBtn: HTMLButtonElement;
  private readonly progressWrap: HTMLElement;
  private readonly progressTrack: HTMLElement;
  private readonly progressFill: HTMLElement;
  private readonly statusBanner: HTMLElement;
  private readonly videoEl: HTMLVideoElement;
  private readonly shareTextLabel: HTMLLabelElement;
  private readonly shareTextarea: HTMLTextAreaElement;
  private readonly downloadBtn: HTMLButtonElement;
  private readonly nativeShareBtn: HTMLButtonElement;
  private readonly postXBtn: HTMLButtonElement;
  private readonly copyTextBtn: HTMLButtonElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly footerCloseBtn: HTMLButtonElement;
  private readonly hintEl: HTMLElement;

  private readonly cache = new Map<string, ExportedReplayVideo>();
  private currentRecord: MatchRecord | null = null;
  private currentVideo: ExportedReplayVideo | null = null;
  private currentObjectUrl: string | null = null;
  private abortController: AbortController | null = null;
  private triggerEl: HTMLElement | null = null;
  private lastStatus:
    | { kind: 'preparing' }
    | { kind: 'generating'; done: number; total: number; pct: number }
    | { kind: 'ready'; video: ExportedReplayVideo }
    | { kind: 'error'; message: string }
    | { kind: 'downloaded'; fileName: string }
    | { kind: 'nativeShared' }
    | { kind: 'nativeCancelled' }
    | { kind: 'nativeFailed'; message: string }
    | { kind: 'xOpened' }
    | { kind: 'copied' }
    | { kind: 'copyFailed' } = { kind: 'preparing' };

  constructor() {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'modal-backdrop hidden';
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) {
        this.close();
      }
    });

    this.dialog = document.createElement('div');
    this.dialog.className = 'modal-dialog';
    this.dialog.setAttribute('role', 'dialog');
    this.dialog.setAttribute('aria-modal', 'true');
    this.dialog.setAttribute('aria-labelledby', 'share-modal-title');
    this.dialog.tabIndex = -1;

    // ヘッダー
    const header = document.createElement('div');
    header.className = 'modal-header';
    this.titleEl = document.createElement('h2');
    this.titleEl.id = 'share-modal-title';
    this.titleEl.className = 'modal-title';

    this.closeIconBtn = document.createElement('button');
    this.closeIconBtn.type = 'button';
    this.closeIconBtn.className = 'modal-close-btn';
    this.closeIconBtn.appendChild(createLucideIcon(X, { size: 16 }));
    this.closeIconBtn.addEventListener('click', () => this.close());
    header.append(this.titleEl, this.closeIconBtn);

    // 本体
    const body = document.createElement('div');
    body.className = 'modal-body';

    this.progressWrap = document.createElement('div');
    this.progressTrack = document.createElement('div');
    this.progressTrack.className = 'progress-track';
    this.progressTrack.style.marginTop = '0';
    this.progressTrack.setAttribute('role', 'progressbar');
    this.progressTrack.setAttribute('aria-valuemin', '0');
    this.progressTrack.setAttribute('aria-valuemax', '100');
    this.progressTrack.setAttribute('aria-valuenow', '0');
    this.progressFill = document.createElement('div');
    this.progressFill.className = 'progress-fill';
    this.progressTrack.appendChild(this.progressFill);
    this.progressWrap.appendChild(this.progressTrack);

    this.statusBanner = document.createElement('div');
    this.statusBanner.className = 'status-banner mono';
    this.statusBanner.setAttribute('role', 'status');
    this.statusBanner.setAttribute('aria-live', 'polite');

    this.videoEl = document.createElement('video');
    this.videoEl.className = 'share-video-preview hidden';
    this.videoEl.controls = true;
    this.videoEl.playsInline = true;
    this.videoEl.loop = true;

    const textGroup = document.createElement('div');
    textGroup.className = 'form-group';
    textGroup.style.marginTop = '12px';
    this.shareTextLabel = document.createElement('label');
    this.shareTextLabel.className = 'form-label';
    this.shareTextLabel.htmlFor = 'share-summary-textarea';
    this.shareTextarea = document.createElement('textarea');
    this.shareTextarea.id = 'share-summary-textarea';
    this.shareTextarea.className = 'share-textarea mono';
    this.shareTextarea.rows = 5;
    textGroup.append(this.shareTextLabel, this.shareTextarea);

    const actions = document.createElement('div');
    actions.className = 'toolbar';
    actions.style.marginTop = '10px';
    actions.style.marginBottom = '6px';

    this.downloadBtn = document.createElement('button');
    this.downloadBtn.type = 'button';
    this.downloadBtn.className = 'primary';
    this.downloadBtn.disabled = true;
    this.downloadBtn.addEventListener('click', () => this.handleDownload());

    this.nativeShareBtn = document.createElement('button');
    this.nativeShareBtn.type = 'button';
    this.nativeShareBtn.disabled = true;
    this.nativeShareBtn.addEventListener('click', () => void this.handleNativeShare());

    this.postXBtn = document.createElement('button');
    this.postXBtn.type = 'button';
    this.postXBtn.addEventListener('click', () => void this.handlePostX());

    this.copyTextBtn = document.createElement('button');
    this.copyTextBtn.type = 'button';
    this.copyTextBtn.addEventListener('click', () => void this.handleCopyText());

    this.retryBtn = document.createElement('button');
    this.retryBtn.type = 'button';
    this.retryBtn.className = 'hidden';
    this.retryBtn.addEventListener('click', () => {
      if (this.currentRecord) {
        void this.startExport(this.currentRecord, true);
      }
    });

    actions.append(
      this.downloadBtn,
      this.nativeShareBtn,
      this.postXBtn,
      this.copyTextBtn,
      this.retryBtn,
    );

    this.hintEl = document.createElement('div');
    this.hintEl.className = 'field-hint';

    body.append(
      this.progressWrap,
      this.statusBanner,
      this.videoEl,
      textGroup,
      actions,
      this.hintEl,
    );

    // フッター
    const footer = document.createElement('div');
    footer.className = 'modal-footer';
    this.footerCloseBtn = document.createElement('button');
    this.footerCloseBtn.type = 'button';
    this.footerCloseBtn.addEventListener('click', () => this.close());
    footer.appendChild(this.footerCloseBtn);

    this.dialog.append(header, body, footer);
    this.backdrop.appendChild(this.dialog);
    document.body.appendChild(this.backdrop);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.backdrop.classList.contains('hidden')) {
        e.preventDefault();
        this.close();
      }
    });

    onLocaleChange(() => {
      this.applyLocale();
    });
    this.applyLocale();
  }

  private applyLocale(): void {
    setElementWithIcon(this.titleEl, Film, t('share.modalTitle'), {
      size: 16,
      className: 'icon-muted',
    });
    this.closeIconBtn.setAttribute('aria-label', t('share.closeBtn'));
    this.closeIconBtn.title = t('share.closeBtn');
    this.shareTextLabel.textContent = t('share.shareTextLabel');
    setElementWithIcon(this.downloadBtn, Download, t('share.downloadBtn'), { size: 14 });
    setElementWithIcon(this.nativeShareBtn, Share2, t('share.nativeShareBtn'), { size: 14 });
    setElementWithIcon(this.postXBtn, ExternalLink, t('share.postXBtn'), { size: 14 });
    setElementWithIcon(this.copyTextBtn, Copy, t('share.copyTextBtn'), { size: 14 });
    setElementWithIcon(this.retryBtn, RefreshCw, t('share.retryBtn'), { size: 14 });
    this.footerCloseBtn.textContent = t('share.closeBtn');

    if (this.currentRecord && !this.backdrop.classList.contains('hidden')) {
      this.shareTextarea.value = buildReplayShareText(
        this.currentRecord,
        getLocale(),
        window.location.href,
      );
      this.refreshHintText();
      this.renderStatus();
    }
  }

  open(record: MatchRecord, triggerEl?: HTMLElement | null): void {
    this.triggerEl = triggerEl ?? null;
    this.currentRecord = record;
    this.shareTextarea.value = buildReplayShareText(record, getLocale(), window.location.href);
    this.backdrop.classList.remove('hidden');
    this.applyLocale();
    this.dialog.focus();
    void this.startExport(record, false);
  }

  close(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.videoEl.pause();
    this.backdrop.classList.add('hidden');
    if (this.triggerEl && typeof this.triggerEl.focus === 'function') {
      this.triggerEl.focus();
      this.triggerEl = null;
    }
  }

  private clearVideoPreview(): void {
    this.videoEl.pause();
    this.videoEl.removeAttribute('src');
    this.videoEl.load();
    this.videoEl.classList.add('hidden');
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }
  }

  private async startExport(record: MatchRecord, forceRegenerate: boolean): Promise<void> {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }

    const locale = getLocale();
    const cacheKey = `${record.matchId}:${locale}`;
    if (!forceRegenerate && this.cache.has(cacheKey)) {
      const cached = this.cache.get(cacheKey)!;
      this.applyReadyVideo(cached);
      return;
    }

    this.currentVideo = null;
    this.clearVideoPreview();
    this.downloadBtn.disabled = true;
    this.nativeShareBtn.disabled = true;
    this.retryBtn.classList.add('hidden');
    this.progressWrap.classList.remove('hidden');
    this.setProgress(0);
    this.lastStatus = { kind: 'preparing' };
    this.renderStatus();

    const controller = new AbortController();
    this.abortController = controller;

    try {
      const exported = await exportReplayVideo(record, {
        locale,
        signal: controller.signal,
        onProgress: (done, total) => {
          if (controller.signal.aborted || this.currentRecord?.matchId !== record.matchId) return;
          const pct = total > 0 ? Math.round((done / total) * 100) : 0;
          this.setProgress(pct);
          this.lastStatus = { kind: 'generating', done, total, pct };
          this.renderStatus();
        },
      });
      if (controller.signal.aborted || this.currentRecord?.matchId !== record.matchId) {
        return;
      }

      if (this.cache.size >= 3) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey) this.cache.delete(oldestKey);
      }
      this.cache.set(cacheKey, exported);
      this.applyReadyVideo(exported);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      this.lastStatus = { kind: 'error', message: msg };
      this.renderStatus();
      this.retryBtn.classList.remove('hidden');
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  private applyReadyVideo(exported: ExportedReplayVideo): void {
    this.currentVideo = exported;
    this.setProgress(100);
    this.progressWrap.classList.add('hidden');
    this.retryBtn.classList.add('hidden');

    this.clearVideoPreview();
    this.currentObjectUrl = URL.createObjectURL(exported.blob);
    this.videoEl.src = this.currentObjectUrl;
    this.videoEl.classList.remove('hidden');

    this.downloadBtn.disabled = false;
    this.nativeShareBtn.disabled = !canShareVideoFile(exported);

    this.lastStatus = { kind: 'ready', video: exported };
    this.renderStatus();
    this.refreshHintText();
  }

  private refreshHintText(): void {
    const canNative = this.currentVideo ? canShareVideoFile(this.currentVideo) : false;
    const hints = [t('share.postXHint')];
    if (this.currentVideo && !canNative) {
      hints.push(t('share.nativeShareUnsupported'));
    }
    this.hintEl.textContent = hints.join(' ');
  }

  private handleDownload(): void {
    if (!this.currentVideo) return;
    downloadExportedVideo(this.currentVideo);
    this.lastStatus = { kind: 'downloaded', fileName: this.currentVideo.fileName };
    this.renderStatus();
  }

  private async handleNativeShare(): Promise<void> {
    if (!this.currentVideo) return;
    try {
      const result = await shareVideoNative(this.currentVideo, this.shareTextarea.value);
      this.lastStatus = { kind: result === 'shared' ? 'nativeShared' : 'nativeCancelled' };
    } catch (err) {
      this.lastStatus = {
        kind: 'nativeFailed',
        message: err instanceof Error ? err.message : String(err),
      };
    }
    this.renderStatus();
  }

  private async handlePostX(): Promise<void> {
    const text = this.shareTextarea.value;
    await copyTextToClipboard(text);
    window.open(buildXShareUrl(text), '_blank', 'noopener,noreferrer');
    this.lastStatus = { kind: 'xOpened' };
    this.renderStatus();
  }

  private async handleCopyText(): Promise<void> {
    const ok = await copyTextToClipboard(this.shareTextarea.value);
    this.lastStatus = { kind: ok ? 'copied' : 'copyFailed' };
    this.renderStatus();
    showToast(ok ? 'ok' : 'err', t(ok ? 'share.copyTextSuccess' : 'share.copyTextFailed'));
  }

  private setProgress(pct: number): void {
    const clamped = Math.max(0, Math.min(100, pct));
    this.progressFill.style.width = `${clamped}%`;
    this.progressTrack.setAttribute('aria-valuenow', String(clamped));
  }

  private renderStatus(): void {
    const s = this.lastStatus;
    switch (s.kind) {
      case 'preparing':
        setStatusWithIcon(this.statusBanner, Activity, t('share.preparing'), 'icon-ok');
        break;
      case 'generating':
        setStatusWithIcon(
          this.statusBanner,
          Activity,
          t('share.generating', { done: s.done, total: s.total, pct: s.pct }),
          'icon-ok',
        );
        break;
      case 'ready': {
        const meta = `${s.video.width}×${s.video.height}, ${s.video.durationSeconds.toFixed(1)}s, ${formatVideoFileSize(s.video.blob.size)}`;
        const key =
          s.video.encoderKind === 'webcodecs-mp4'
            ? 'share.readyWebCodecs'
            : 'share.readyMediaRecorder';
        setStatusWithIcon(this.statusBanner, CheckCircle2, t(key, { meta }), 'icon-ok');
        break;
      }
      case 'error':
        setStatusWithIcon(
          this.statusBanner,
          AlertTriangle,
          t('share.generateFailed', { msg: s.message }),
          'icon-danger',
        );
        break;
      case 'downloaded':
        setStatusWithIcon(
          this.statusBanner,
          CheckCircle2,
          t('share.downloadedStatus', { fileName: s.fileName }),
          'icon-ok',
        );
        break;
      case 'nativeShared':
        setStatusWithIcon(this.statusBanner, CheckCircle2, t('share.nativeShareSuccess'), 'icon-ok');
        break;
      case 'nativeCancelled':
        setStatusWithIcon(
          this.statusBanner,
          AlertTriangle,
          t('share.nativeShareCancelled'),
          'icon-warn',
        );
        break;
      case 'nativeFailed':
        setStatusWithIcon(
          this.statusBanner,
          AlertTriangle,
          t('share.nativeShareFailed', { msg: s.message }),
          'icon-danger',
        );
        break;
      case 'xOpened':
        setStatusWithIcon(this.statusBanner, CheckCircle2, t('share.postXOpened'), 'icon-ok');
        break;
      case 'copied':
        setStatusWithIcon(this.statusBanner, CheckCircle2, t('share.copyTextSuccess'), 'icon-ok');
        break;
      case 'copyFailed':
        setStatusWithIcon(
          this.statusBanner,
          AlertTriangle,
          t('share.copyTextFailed'),
          'icon-danger',
        );
        break;
    }
  }
}

let modalInstance: ReplayShareModalController | null = null;

export function openReplayShareModal(
  record: MatchRecord,
  triggerEl?: HTMLElement | null,
): void {
  if (!modalInstance) {
    modalInstance = new ReplayShareModalController();
  }
  modalInstance.open(record, triggerEl);
}

import React, { useCallback, useEffect, useState } from 'react';
import type { PluginListener } from '@tauri-apps/api/core';
import { useTranslation } from '@/hooks/useTranslation';
import { eventDispatcher } from '@/utils/event';
import {
  BAYBOOK_TOTAL_MODEL_BYTES,
  cancelBaybookDownload,
  deleteBaybookModel,
  downloadBaybookModel,
  getBaybookStatus,
  listenBaybookEvents,
  probeBaybookSources,
  setBaybookNpu,
  type BaybookDownloadSource,
  type BaybookProbeResult,
  type BaybookStatus,
} from '@/services/tts/providers/baybook';
import Alert from '@/components/Alert';
import ModalPortal from '@/components/ModalPortal';
import { Overlay } from '@/components/Overlay';
import { BoxedList, SettingsRow, SettingsSelect, SettingsSwitchRow } from './primitives';

const formatMB = (bytes: number) => `${Math.max(0, bytes / (1024 * 1024)).toFixed(0)} MB`;

const BaybookTTSSettingsCard: React.FC = () => {
  const _ = useTranslation();
  const [status, setStatus] = useState<BaybookStatus | null>(null);
  const [source, setSource] = useState<BaybookDownloadSource>('auto');
  const [probe, setProbe] = useState<BaybookProbeResult | null>(null);
  const [probing, setProbing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const next = await getBaybookStatus();
      setStatus(next);
      setSource(next.source);
    } catch {
      setStatus({
        supported: false,
        downloaded: false,
        downloading: false,
        downloadState: 'unsupported',
        downloadedBytes: 0,
        totalBytes: BAYBOOK_TOTAL_MODEL_BYTES,
        source: 'auto',
        useNpu: false,
        npuGeneration: 0,
        onNpu: false,
        threads: 0,
        modelLoaded: false,
      });
    }
  }, []);

  useEffect(() => {
    void refresh();
    let listener: PluginListener | null = null;
    listenBaybookEvents((next) => {
      setStatus((prev) => {
        if (prev?.downloadState !== 'ready' && next.downloadState === 'ready') {
          eventDispatcher.dispatch('toast', {
            type: 'success',
            message: _('Model downloaded and verified'),
          });
        } else if (
          prev?.downloadState !== 'error' &&
          next.downloadState === 'error' &&
          next.error
        ) {
          eventDispatcher.dispatch('toast', {
            type: 'error',
            message: _(next.error),
          });
        }
        return next;
      });
    })
      .then((l) => {
        listener = l;
      })
      .catch(() => {});
    return () => {
      listener?.unregister();
    };
  }, [refresh, _]);

  const handleProbe = async () => {
    setProbing(true);
    try {
      const result = await probeBaybookSources();
      setProbe(result);
    } catch {
      eventDispatcher.dispatch('toast', { type: 'error', message: _('Download failed') });
    } finally {
      setProbing(false);
    }
  };

  const handleDownload = async () => {
    setBusy(true);
    try {
      setStatus(await downloadBaybookModel(source));
    } catch (err) {
      eventDispatcher.dispatch('toast', {
        type: 'error',
        message: err instanceof Error ? err.message : _('Download failed'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      setStatus(await cancelBaybookDownload());
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = () => {
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    setShowDeleteConfirm(false);
    setBusy(true);
    try {
      setStatus(await deleteBaybookModel());
      eventDispatcher.dispatch('toast', { type: 'info', message: _('Model deleted') });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleNpu = async () => {
    if (!status) return;
    try {
      setStatus(await setBaybookNpu(!status.useNpu));
    } catch {
      // Keep previous toggle state on IPC error.
    }
  };

  const totalBytes = status?.totalBytes || BAYBOOK_TOTAL_MODEL_BYTES;
  const pct = Math.min(100, Math.round(((status?.downloadedBytes ?? 0) / totalBytes) * 100));

  const stateLabel = !status
    ? _('Checking compatibility…')
    : !status.supported
      ? _('Unsupported Device')
      : status.downloadState === 'ready'
        ? _('Model Ready')
        : status.downloadState === 'verifying'
          ? _('Verifying voice model…')
          : status.downloading || status.downloadState === 'probing'
            ? _('Downloading…')
            : '~1.06 GB';

  const sourceLabel = (id: string, fallback: string) => {
    const entry = probe?.sources[id];
    if (!entry) return fallback;
    if (!entry.ok) return `${fallback} (—)`;
    if (entry.bytesPerSec && entry.bytesPerSec > 0) {
      return `${fallback} (${(entry.bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s)`;
    }
    return `${fallback} (${entry.latencyMs}ms)`;
  };

  return (
    <BoxedList title={_('Baybook Neural Voice')} data-setting-id='settings.tts.baybook'>
      <div className='flex items-start justify-between gap-3 px-4 py-3.5'>
        <div className='min-w-0 flex-1'>
          <div className='text-base-content text-sm font-medium leading-snug'>
            {_('Local Neural TTS')}
          </div>
          <p className='text-base-content/65 mt-0.5 text-xs leading-relaxed'>
            {status && !status.supported
              ? _(
                  'Your device lacks ARMv8.2 i8mm/asimddp support required for Baybook Neural Voice.',
                )
              : status?.downloaded
                ? `${_('Ready offline')} · ${status.npuGeneration > 0 ? `Hexagon v${status.npuGeneration}` : `${status.threads}T CPU`}`
                : _('On-device AI voice (Android)')}
          </p>
        </div>
        <span className='badge badge-sm badge-ghost mt-0.5 shrink-0 whitespace-nowrap'>
          {stateLabel}
        </span>
      </div>

      {status?.supported && !status.downloaded && (
        <>
          <SettingsRow label={_('Download Source')}>
            <SettingsSelect
              value={source}
              ariaLabel={_('Download Source')}
              onChange={(e) => setSource(e.target.value as BaybookDownloadSource)}
              disabled={status.downloading}
              options={[
                { value: 'auto', label: _('Auto (Fastest)') },
                { value: 'modelscope', label: sourceLabel('modelscope', _('ModelScope (China)')) },
                { value: 'hf-mirror', label: sourceLabel('hf-mirror', _('HF Mirror')) },
                { value: 'huggingface', label: sourceLabel('huggingface', _('Hugging Face')) },
              ]}
            />
          </SettingsRow>

          {(status.downloading ||
            status.downloadState === 'verifying' ||
            status.downloadedBytes > 0) && (
            <div className='px-4 pb-3 pt-1'>
              <div className='text-base-content/70 mb-1.5 flex items-center justify-between text-xs tabular-nums'>
                <span>
                  {status.downloadState === 'verifying'
                    ? _('Verifying voice model…')
                    : status.downloadFile || _('Downloading voice model…')}
                </span>
                <span>
                  {formatMB(status.downloadedBytes)} / {formatMB(totalBytes)} ({pct}%)
                </span>
              </div>
              <div className='bg-[var(--surface-subtle)] h-1.5 w-full overflow-hidden rounded-full'>
                <div
                  className='bg-primary h-full rounded-full transition-all duration-200'
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          <div className='flex items-center justify-end gap-2 px-4 pb-3.5 pt-1'>
            <button
              type='button'
              disabled={probing || status.downloading}
              onClick={handleProbe}
              className='btn btn-ghost btn-sm shrink-0 rounded-full border border-[var(--border-subtle)] px-3.5'
            >
              {_('Speed Test')}
            </button>
            {status.downloading ? (
              <button
                type='button'
                disabled={busy}
                onClick={handleCancel}
                className='btn btn-ghost btn-sm rounded-full px-4'
              >
                {_('Cancel Download')}
              </button>
            ) : (
              <button
                type='button'
                disabled={busy}
                onClick={handleDownload}
                className='btn btn-primary btn-sm rounded-full px-4'
              >
                {_('Download Voice Model')}
              </button>
            )}
          </div>
        </>
      )}

      {status?.supported && status.downloaded && (
        <>
          {status.npuGeneration > 0 && (
            <SettingsSwitchRow
              label={_('Use NPU Acceleration')}
              description={_('Hexagon DSP acceleration (Qualcomm Snapdragon)')}
              checked={status.useNpu}
              onChange={() => void handleToggleNpu()}
              data-setting-id='settings.tts.baybookNpu'
            />
          )}
          <div className='flex items-center justify-end px-4 pb-3 pt-1'>
            <button
              type='button'
              disabled={busy}
              onClick={handleDelete}
              className='btn btn-ghost btn-sm text-error rounded-full px-4'
            >
              {_('Delete Model')}
            </button>
          </div>
        </>
      )}
      {showDeleteConfirm && (
        <ModalPortal showOverlay={false}>
          <Overlay className='z-0 bg-black/45' onDismiss={() => setShowDeleteConfirm(false)} />
          <div className='pointer-events-none fixed inset-0 z-10 flex items-end justify-center pb-6 sm:items-center sm:pb-0'>
            <div className='pointer-events-auto w-full'>
              <Alert
                variant='danger'
                title={_('Delete Model')}
                message={_('Delete downloaded Baybook voice model (~1.06 GB)?')}
                confirmLabel={_('Delete')}
                confirmButtonClassName='btn-error'
                onCancel={() => setShowDeleteConfirm(false)}
                onConfirm={confirmDelete}
              />
            </div>
          </div>
        </ModalPortal>
      )}
    </BoxedList>
  );
};

export default BaybookTTSSettingsCard;

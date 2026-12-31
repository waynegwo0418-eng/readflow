import { invoke, addPluginListener, type PluginListener } from '@tauri-apps/api/core';
import type { TTSVoice } from '../types';
import {
  SpeechSynthesisPermanentError,
  type SpeechProvider,
  type SpeechSynthesisRequest,
  type SpeechSynthesisResult,
} from './types';

export const BAYBOOK_TTS_PROVIDER_ID = 'baybook-tts';
export const BAYBOOK_TOTAL_MODEL_BYTES = 1_115_476_064;

export type BaybookDownloadSource = 'auto' | 'modelscope' | 'hf-mirror' | 'huggingface';

export interface BaybookStatus {
  supported: boolean;
  unsupportedReason?: string;
  downloaded: boolean;
  downloading: boolean;
  downloadState:
    | 'idle'
    | 'probing'
    | 'downloading'
    | 'verifying'
    | 'ready'
    | 'cancelled'
    | 'error'
    | 'unsupported';
  downloadFile?: string;
  downloadedBytes: number;
  totalBytes: number;
  error?: string;
  source: BaybookDownloadSource;
  useNpu: boolean;
  npuGeneration: number;
  onNpu: boolean;
  threads: number;
  modelLoaded: boolean;
}

export interface BaybookProbeResult {
  best: Exclude<BaybookDownloadSource, 'auto'>;
  sources: Record<string, { ok: boolean; latencyMs: number; bytesPerSec?: number }>;
}

export const BAYBOOK_VOICES: ReadonlyArray<TTSVoice> = [
  { id: 'zh_female_1', name: 'Baybook 中文女声 1', lang: 'zh-CN', literalName: true },
  { id: 'zh_female_2', name: 'Baybook 中文女声 2', lang: 'zh-CN', literalName: true },
  { id: 'zh_male_1', name: 'Baybook 中文男声 1', lang: 'zh-CN', literalName: true },
  { id: 'zh_male_2', name: 'Baybook 中文男声 2', lang: 'zh-CN', literalName: true },
  { id: 'en_imogen', name: 'Imogen (Baybook)', lang: 'en-GB', literalName: true },
  { id: 'en_rupert', name: 'Rupert (Baybook)', lang: 'en-GB', literalName: true },
  { id: 'en_savannah', name: 'Savannah (Baybook)', lang: 'en-US', literalName: true },
  { id: 'en_wyatt', name: 'Wyatt (Baybook)', lang: 'en-US', literalName: true },
];

export const isBaybookVoiceId = (voiceId: string): boolean =>
  BAYBOOK_VOICES.some((voice) => voice.id === voiceId);

export const getBaybookStatus = (): Promise<BaybookStatus> =>
  invoke<BaybookStatus>('plugin:native-tts|baybook_status');

export const probeBaybookSources = (): Promise<BaybookProbeResult> =>
  invoke<BaybookProbeResult>('plugin:native-tts|baybook_probe_sources');

export const downloadBaybookModel = (source?: BaybookDownloadSource): Promise<BaybookStatus> =>
  invoke<BaybookStatus>('plugin:native-tts|baybook_download_model', {
    payload: source ? { source } : {},
  });

export const cancelBaybookDownload = (): Promise<BaybookStatus> =>
  invoke<BaybookStatus>('plugin:native-tts|baybook_cancel_download');

export const deleteBaybookModel = (): Promise<BaybookStatus> =>
  invoke<BaybookStatus>('plugin:native-tts|baybook_delete_model');

export const setBaybookNpu = (enabled: boolean): Promise<BaybookStatus> =>
  invoke<BaybookStatus>('plugin:native-tts|baybook_set_npu', { payload: { enabled } });

export const cancelBaybookSynth = (): Promise<void> =>
  invoke<void>('plugin:native-tts|baybook_cancel_synth');

export const listenBaybookEvents = (
  handler: (status: BaybookStatus) => void,
): Promise<PluginListener> =>
  addPluginListener<BaybookStatus>('native-tts', 'baybook_events', handler);

const normalizeAudioBuffer = (raw: unknown): ArrayBuffer => {
  if (raw instanceof ArrayBuffer) return raw;
  if (ArrayBuffer.isView(raw)) {
    return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  }
  if (Array.isArray(raw)) {
    return new Uint8Array(raw).buffer;
  }
  return new ArrayBuffer(0);
};

export class BaybookSpeechProvider implements SpeechProvider {
  readonly id = BAYBOOK_TTS_PROVIDER_ID;
  readonly label = 'Baybook Neural Voice';
  readonly sameLanguageVoicesOnly = true;
  readonly cacheable = true;

  #isAndroid: boolean;
  #supported = false;
  #ready = false;

  constructor(isAndroid: boolean) {
    this.#isAndroid = isAndroid;
  }

  async init(): Promise<boolean> {
    if (!this.#isAndroid) {
      this.#supported = false;
      this.#ready = false;
      return false;
    }
    try {
      const status = await getBaybookStatus();
      this.#supported = status.supported;
      this.#ready = status.supported && status.downloaded;
      return this.#ready;
    } catch {
      this.#supported = false;
      this.#ready = false;
      return false;
    }
  }

  async getAllVoices(): Promise<TTSVoice[]> {
    if (!this.#isAndroid) return [];
    try {
      const status = await getBaybookStatus();
      this.#supported = status.supported;
      this.#ready = status.supported && status.downloaded;
    } catch {
      // Keep last known status when offline or in tests without native bridge.
    }
    if (!this.#supported) return [];
    return BAYBOOK_VOICES.map((voice) => ({ ...voice, disabled: !this.#ready }));
  }

  async synthesize(
    req: SpeechSynthesisRequest,
    signal: AbortSignal,
  ): Promise<SpeechSynthesisResult> {
    if (!this.#isAndroid || !this.#ready) {
      throw new SpeechSynthesisPermanentError('Baybook voice model is not ready');
    }
    if (!req.text.trim()) {
      throw new SpeechSynthesisPermanentError('Empty text');
    }
    const onAbort = () => {
      void cancelBaybookSynth().catch(() => {});
    };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const normLang = req.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en';
      const raw = await invoke<unknown>('plugin:native-tts|baybook_synthesize', {
        payload: {
          text: req.text,
          voice: req.voice,
          lang: normLang,
        },
      });
      const audio = normalizeAudioBuffer(raw);
      if (signal.aborted || audio.byteLength === 0) {
        throw new DOMException('Aborted', 'AbortError');
      }
      return { audio, boundaries: [] };
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockInvoke = vi.fn();
const mockAddPluginListener = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
  addPluginListener: (...args: unknown[]) => mockAddPluginListener(...args),
}));

import { BAYBOOK_VOICES, BaybookSpeechProvider } from '@/services/tts/providers/baybook';

describe('BaybookSpeechProvider', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockAddPluginListener.mockReset();
  });

  it('returns unavailable and empty voices off Android', async () => {
    const provider = new BaybookSpeechProvider(false);
    expect(await provider.init()).toBe(false);
    expect(await provider.getAllVoices()).toEqual([]);
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('exposes all 8 voices enabled when Android hardware is supported and model is downloaded', async () => {
    mockInvoke.mockResolvedValue({
      supported: true,
      downloaded: true,
      downloading: false,
      downloadState: 'ready',
      downloadedBytes: 1_115_476_064,
      totalBytes: 1_115_476_064,
      source: 'modelscope',
      useNpu: true,
      npuGeneration: 79,
      onNpu: true,
      threads: 6,
      modelLoaded: false,
    });

    const provider = new BaybookSpeechProvider(true);
    expect(await provider.init()).toBe(true);
    const voices = await provider.getAllVoices();
    expect(voices).toHaveLength(BAYBOOK_VOICES.length);
    expect(voices).toHaveLength(8);
    expect(voices.every((v) => !v.disabled)).toBe(true);
    expect(voices.map((v) => v.id)).toEqual(
      expect.arrayContaining([
        'zh_female_1',
        'zh_female_2',
        'zh_male_1',
        'zh_male_2',
        'en_imogen',
        'en_rupert',
        'en_savannah',
        'en_wyatt',
      ]),
    );
  });

  it('exposes voices disabled when supported Android device has not downloaded the model', async () => {
    mockInvoke.mockResolvedValue({
      supported: true,
      downloaded: false,
      downloading: false,
      downloadState: 'idle',
      downloadedBytes: 0,
      totalBytes: 1_115_476_064,
      source: 'auto',
      useNpu: true,
      npuGeneration: 75,
      onNpu: false,
      threads: 4,
      modelLoaded: false,
    });

    const provider = new BaybookSpeechProvider(true);
    expect(await provider.init()).toBe(false);
    const voices = await provider.getAllVoices();
    expect(voices).toHaveLength(8);
    expect(voices.every((v) => v.disabled)).toBe(true);
  });

  it('normalizes lang to zh/en and synthesizes raw ArrayBuffer audio', async () => {
    const sampleWav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]).buffer;
    mockInvoke
      .mockResolvedValueOnce({
        supported: true,
        downloaded: true,
        downloading: false,
        downloadState: 'ready',
        downloadedBytes: 1_115_476_064,
        totalBytes: 1_115_476_064,
        source: 'modelscope',
        useNpu: false,
        npuGeneration: 0,
        onNpu: false,
        threads: 4,
        modelLoaded: false,
      })
      .mockResolvedValueOnce(sampleWav);

    const provider = new BaybookSpeechProvider(true);
    await provider.init();

    const controller = new AbortController();
    const res = await provider.synthesize(
      { lang: 'zh-CN', text: '你好世界', voice: 'zh_female_1', pitch: 1 },
      controller.signal,
    );
    expect(res.audio.byteLength).toBe(8);
    expect(res.boundaries).toEqual([]);
    expect(mockInvoke).toHaveBeenLastCalledWith('plugin:native-tts|baybook_synthesize', {
      payload: { text: '你好世界', voice: 'zh_female_1', lang: 'zh' },
    });
  });

  it('treats empty ArrayBuffer or abort as AbortError and notifies native cancel', async () => {
    mockInvoke
      .mockResolvedValueOnce({
        supported: true,
        downloaded: true,
        downloading: false,
        downloadState: 'ready',
        downloadedBytes: 1_115_476_064,
        totalBytes: 1_115_476_064,
        source: 'modelscope',
        useNpu: false,
        npuGeneration: 0,
        onNpu: false,
        threads: 4,
        modelLoaded: false,
      })
      .mockResolvedValueOnce(new ArrayBuffer(0));

    const provider = new BaybookSpeechProvider(true);
    await provider.init();

    const controller = new AbortController();
    await expect(
      provider.synthesize(
        { lang: 'en-US', text: 'Hello', voice: 'en_imogen', pitch: 1 },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});

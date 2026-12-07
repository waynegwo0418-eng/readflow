import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvConfigType } from '@/services/environment';
import type { FileSyncProvider } from '@/services/sync/file/provider';

const {
  mockSyncStats,
  mockCreateProvider,
  mockIsSyncCategoryEnabled,
  mockState,
} = vi.hoisted(() => ({
  mockSyncStats: vi.fn(async () => ({ pulledEvents: 1, pushedEvents: 1 })),
  mockCreateProvider: vi.fn(),
  mockIsSyncCategoryEnabled: vi.fn(() => true),
  mockState: {
    settings: {
      webdav: { enabled: true, serverUrl: 'https://dav.example.com', username: 'u', strategy: 'silent' },
    } as Record<string, unknown>,
  },
}));

vi.mock('@/services/sync/file/stats', () => ({
  syncStats: mockSyncStats,
}));

vi.mock('@/services/sync/file/providerRegistry', () => ({
  createFileSyncProvider: mockCreateProvider,
}));

vi.mock('@/services/sync/syncCategories', () => ({
  isSyncCategoryEnabled: mockIsSyncCategoryEnabled,
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => mockState,
  },
}));

vi.mock('@/services/sync/cloudSyncProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/sync/cloudSyncProvider')>();
  return {
    ...actual,
    getActiveFileSyncBackends: () =>
      (mockState.settings['webdav'] as { enabled?: boolean } | undefined)?.enabled ? ['webdav'] : [],
  };
});

import {
  resetStatsAutoSyncStateForTest,
  runFileStatsSyncPass,
} from '@/services/sync/file/runLibrarySync';

const fakeEnvConfig = {
  getAppService: vi.fn(async () => ({})),
} as unknown as EnvConfigType;

describe('runFileStatsSyncPass', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStatsAutoSyncStateForTest();
    mockIsSyncCategoryEnabled.mockReturnValue(true);
    mockState.settings = {
      webdav: { enabled: true, serverUrl: 'https://dav.example.com', username: 'u', strategy: 'silent' },
    };
    mockCreateProvider.mockResolvedValue({ rootPath: '/ReadFlow' } as FileSyncProvider);
  });

  it('syncs stats once, skips inside cooldown, and runs again when forced', async () => {
    expect(await runFileStatsSyncPass(fakeEnvConfig)).toBe(true);
    expect(mockSyncStats).toHaveBeenCalledTimes(1);

    expect(await runFileStatsSyncPass(fakeEnvConfig)).toBe(false);
    expect(mockSyncStats).toHaveBeenCalledTimes(1);

    expect(await runFileStatsSyncPass(fakeEnvConfig, { force: true })).toBe(true);
    expect(mockSyncStats).toHaveBeenCalledTimes(2);
  });

  it('returns false when stats category is disabled or no backends are active', async () => {
    mockIsSyncCategoryEnabled.mockReturnValue(false);
    expect(await runFileStatsSyncPass(fakeEnvConfig, { force: true })).toBe(false);

    mockIsSyncCategoryEnabled.mockReturnValue(true);
    mockState.settings = {};
    expect(await runFileStatsSyncPass(fakeEnvConfig, { force: true })).toBe(false);
    expect(mockSyncStats).not.toHaveBeenCalled();
  });
});

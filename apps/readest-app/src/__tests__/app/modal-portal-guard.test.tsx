// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (s: string) => s,
}));

vi.mock('@/hooks/useEnsureSettingsLoaded', () => ({
  useEnsureSettingsLoaded: () => false,
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: null }),
}));

vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    systemUIVisible: false,
    statusBarHeight: 24,
    isIPhoneDuo: false,
  }),
}));

vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    acquireBackKeyInterception: vi.fn(),
    releaseBackKeyInterception: vi.fn(),
  }),
}));

import BookshelvesDialog from '@/app/library/components/BookshelvesDialog';

describe('ModalPortal full-screen click blocker regression guard', () => {
  afterEach(() => {
    cleanup();
  });

  it('never wraps BookshelvesDialog or ShareBookDialog in an unconditional ModalPortal', () => {
    const libraryPagePath = path.resolve(process.cwd(), 'src/app/library/page.tsx');
    const source = fs.readFileSync(libraryPagePath, 'utf8');

    expect(source).not.toMatch(/<ModalPortal[^>]*>\s*<BookshelvesDialog/);
    expect(source).toMatch(/\{shareDialogBook\s*&&\s*\(\s*<ModalPortal\s+showOverlay=\{false\}>/);
  });

  it('mounts zero capture-blocking overlays while BookshelvesDialog is closed', () => {
    render(<BookshelvesDialog />);
    expect(document.querySelectorAll('[data-capture-blocking-overlay="true"]').length).toBe(0);
  });
});

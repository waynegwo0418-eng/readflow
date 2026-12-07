// @vitest-environment happy-dom
/**
 * AboutWindow — the version label doubles as a copy-to-clipboard control.
 *
 * On mobile there is no way to select the version string to paste it into a
 * bug report (issue #5285), so tapping the label copies it. The label must
 * keep its plain-text look: no button chrome, same classes as before.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

const {
  mockWriteTextToClipboard,
  mockDispatch,
  mockIsTauriAppPlatform,
  mockInvoke,
} = vi.hoisted(() => ({
  mockWriteTextToClipboard: vi.fn(async () => true),
  mockDispatch: vi.fn(),
  mockIsTauriAppPlatform: vi.fn(() => false),
  mockInvoke: vi.fn(),
}));

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (s: string, params?: Record<string, unknown>) =>
    params ? s.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => String(params[k] ?? '')) : s,
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ appService: { hasUpdater: false } }),
}));

vi.mock('@/utils/ua', () => ({
  parseWebViewInfo: () => 'Chrome 148',
}));

vi.mock('@/services/environment', () => ({
  isTauriAppPlatform: () => mockIsTauriAppPlatform(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => mockInvoke(...args),
}));

vi.mock('@/utils/version', () => ({
  getAppVersion: () => '0.8.2',
}));

vi.mock('@/utils/clipboard', () => ({
  writeTextToClipboard: mockWriteTextToClipboard,
}));

vi.mock('@/utils/event', () => ({
  eventDispatcher: { dispatch: mockDispatch, on: vi.fn(), off: vi.fn() },
}));

vi.mock('next/image', () => ({
  default: ({ alt }: { alt: string }) => <span>{alt}</span>,
}));

vi.mock('@/components/Link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/components/Dialog', () => ({
  default: ({
    title,
    children,
    onClose,
  }: {
    title?: string;
    children: ReactNode;
    onClose: () => void;
  }) => (
    <div>
      {title && <h1>{title}</h1>}
      <button type='button' onClick={onClose}>
        Close dialog
      </button>
      {children}
    </div>
  ),
}));

import { AboutWindow, setAboutDialogVisible } from '@/components/AboutWindow';

const openDialog = async () => {
  render(
    <>
      <div id='about_window' />
      <AboutWindow />
    </>,
  );
  setAboutDialogVisible(true);
  return screen.findByText(/Version 0\.8\.2/);
};

describe('AboutWindow version label', () => {
  beforeEach(() => {
    mockWriteTextToClipboard.mockClear();
    mockDispatch.mockClear();
    mockIsTauriAppPlatform.mockReturnValue(false);
    mockInvoke.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it('copies the version and webview info when clicked', async () => {
    const label = await openDialog();

    fireEvent.click(label);

    await waitFor(() => expect(mockWriteTextToClipboard).toHaveBeenCalledTimes(1));
    expect(mockWriteTextToClipboard).toHaveBeenCalledWith('ReadFlow 0.8.2 (Chrome 148)');
  });

  it('upgrades the label with the native webview version when available', async () => {
    mockIsTauriAppPlatform.mockReturnValue(true);
    mockInvoke.mockResolvedValue({ engine: 'WebView2', version: '152.0.4191.66' });
    await openDialog();

    const label = await screen.findByText(/WebView2 152\.0\.4191\.66/);
    fireEvent.click(label);

    await waitFor(() => expect(mockWriteTextToClipboard).toHaveBeenCalledTimes(1));
    expect(mockWriteTextToClipboard).toHaveBeenCalledWith(
      'ReadFlow 0.8.2 (WebView2 152.0.4191.66)',
    );
  });

  it('keeps the UA-derived label when the native query fails', async () => {
    mockIsTauriAppPlatform.mockReturnValue(true);
    mockInvoke.mockRejectedValue(new Error('not allowed'));
    await openDialog();

    const label = await screen.findByText(/Chrome 148/);
    fireEvent.click(label);

    await waitFor(() => expect(mockWriteTextToClipboard).toHaveBeenCalledTimes(1));
    expect(mockWriteTextToClipboard).toHaveBeenCalledWith('ReadFlow 0.8.2 (Chrome 148)');
  });

  it('shows a toast confirming the copy', async () => {
    const label = await openDialog();

    fireEvent.click(label);

    await waitFor(() =>
      expect(mockDispatch).toHaveBeenCalledWith(
        'toast',
        expect.objectContaining({ message: 'Copied to clipboard' }),
      ),
    );
  });

  it('keeps the plain-text look of the label', async () => {
    const label = await openDialog();

    // Same typography classes as the non-clickable label it replaces, and no
    // daisyUI button chrome that would change how it renders.
    expect(label.className).toContain('text-neutral-content');
    expect(label.className).toContain('text-center');
    expect(label.className).toContain('text-sm');
    expect(label.className).not.toContain('btn');
  });

  it('exposes the label as an accessible control', async () => {
    const label = await openDialog();

    expect(label.tagName).toBe('BUTTON');
    expect(label.getAttribute('title')).toBe('Copy');
  });
});

describe('AboutWindow ReadFlow branding and releases link', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows ReadFlow title and links to the ReadFlow GitHub Releases page', async () => {
    await openDialog();

    expect(screen.getByText('About ReadFlow')).toBeTruthy();
    const releasesLink = screen.getByRole('link', { name: 'Check Releases on GitHub' });
    expect(releasesLink.getAttribute('href')).toBe(
      'https://github.com/waynegwo0418-eng/readflow/releases',
    );
  });
});

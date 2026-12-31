// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FontLayoutPanel } from '@/app/reader/components/footerbar/FontLayoutPanel';
import { saveViewSettings } from '@/helpers/settings';
import { useSettingsStore } from '@/store/settingsStore';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => (key: string) => key,
}));

vi.mock('@/context/EnvContext', () => ({
  useEnv: () => ({ envConfig: {}, appService: { isAndroidApp: false } }),
}));

vi.mock('@/helpers/settings', () => ({ saveViewSettings: vi.fn() }));

const setHoveredBookKeyMock = vi.fn();
vi.mock('@/store/readerStore', () => ({
  useReaderStore: () => ({
    getView: () => null,
    getViewSettings: () => ({
      defaultFontSize: 16,
      lineHeight: 1.6,
      marginTopPx: 44,
      gapPercent: 5,
    }),
    setHoveredBookKey: setHoveredBookKeyMock,
  }),
}));

afterEach(() => {
  cleanup();
  setHoveredBookKeyMock.mockReset();
  vi.mocked(saveViewSettings).mockClear();
  useSettingsStore.setState({
    requestedPanel: null,
    settingsDialogBookKey: '',
    isSettingsDialogOpen: false,
  });
});

describe('FontLayoutPanel More Settings', () => {
  it('deep-links to the Font panel and dismisses the footer bar', () => {
    render(
      <FontLayoutPanel
        bookKey='book-1'
        actionTab='font'
        bottomOffset='64px'
        marginIconSize={20}
        forceMobileLayout={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'More Settings' }));

    const state = useSettingsStore.getState();
    expect(state.requestedPanel).toBe('Font');
    expect(state.settingsDialogBookKey).toBe('book-1');
    expect(state.isSettingsDialogOpen).toBe(true);
    // The footer bar is tied to hoveredBookKey; leaving it set would strand the
    // bar behind the dialog, which is why the header button used to clear it.
    expect(setHoveredBookKeyMock).toHaveBeenCalledWith('');
  });

  it('persists all four page margins and gapPercent when moving the mobile margin slider', () => {
    render(
      <FontLayoutPanel
        bookKey='book-1'
        actionTab='font'
        bottomOffset='64px'
        marginIconSize={20}
        forceMobileLayout={true}
      />,
    );

    const sliders = screen.getAllByRole('slider');
    // Order: Font Size (0), Page Margin (1), Line Spacing (2)
    // Use 60 (different from initial 50) so React fires onChange.
    fireEvent.change(sliders[1]!, { target: { value: '60' } });

    expect(saveViewSettings).toHaveBeenCalledWith({}, 'book-1', 'marginTopPx', 53, false, false);
    expect(saveViewSettings).toHaveBeenCalledWith({}, 'book-1', 'marginBottomPx', 27, false, false);
    expect(saveViewSettings).toHaveBeenCalledWith({}, 'book-1', 'marginLeftPx', 27, false, false);
    expect(saveViewSettings).toHaveBeenCalledWith({}, 'book-1', 'marginRightPx', 27, false, false);
    expect(saveViewSettings).toHaveBeenCalledWith({}, 'book-1', 'gapPercent', 6, false, false);
  });
});

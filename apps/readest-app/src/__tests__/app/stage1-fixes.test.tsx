// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => (s: string) => s }));
vi.mock('@/context/EnvContext', () => ({ useEnv: () => ({ appService: null }) }));
vi.mock('@/store/themeStore', () => ({
  useThemeStore: () => ({
    safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0 },
    isIPhoneDuo: false,
  }),
}));
vi.mock('@/store/deviceStore', () => ({
  useDeviceControlStore: () => ({
    acquireBackKeyInterception: vi.fn(),
    releaseBackKeyInterception: vi.fn(),
  }),
}));

import { Toast } from '@/components/Toast';
import Slider from '@/components/Slider';
import NumberInput from '@/components/settings/NumberInput';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';
import { eventDispatcher } from '@/utils/event';
import {
  estimateViewportChars,
  reflowChapterDocument,
} from '@/services/transformers/senseGroupReflow';
import { segmentEnglishVstfDP } from '@/services/transformers/englishVstfEngine';
import { splitSentenceIntoBreathLines } from '@/services/transformers/chineseProsodyEngine';

const KeyTrapHarness = ({
  onCancel,
  onConfirm,
}: {
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  const ref = useKeyDownActions({ onCancel, onConfirm });
  return (
    <div ref={ref} tabIndex={-1} data-testid='dialog-shell'>
      <button type='button'>Cancel</button>
      <input type='text' aria-label='Name' />
    </div>
  );
};

describe('Stage 1 P0 regression suite', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  test('useKeyDownActions ignores Enter on focused buttons/inputs while honoring Escape and non-interactive Enter', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<KeyTrapHarness onCancel={onCancel} onConfirm={onConfirm} />);

    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    const nameInput = screen.getByRole('textbox', { name: 'Name' });
    const shell = screen.getByTestId('dialog-shell');

    fireEvent.keyDown(cancelBtn, { key: 'Enter' });
    fireEvent.keyDown(nameInput, { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.keyDown(shell, { key: 'Enter' });
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(cancelBtn, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test('NumberInput supports 0.05 step decrementing and negative numbers when min < 0', () => {
    const onOpacityChange = vi.fn();
    const { rerender } = render(
      <NumberInput
        label='Opacity'
        value={0.5}
        min={0}
        max={1}
        step={0.05}
        onChange={onOpacityChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Decrease' }));
    expect(onOpacityChange).toHaveBeenLastCalledWith(0.45);

    const onSpacingChange = vi.fn();
    rerender(
      <NumberInput
        label='Word Spacing'
        value={0}
        min={-4}
        max={10}
        step={0.5}
        onChange={onSpacingChange}
      />,
    );
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '-2' } });
    fireEvent.blur(input);
    expect(onSpacingChange).toHaveBeenLastCalledWith(-2);
  });

  test('Slider handles fractional steps and min === max safely without NaN', () => {
    const onChange = vi.fn();
    const { container } = render(
      <Slider label='Line' min={1} max={1} step={0.1} initialValue={1} onChange={onChange} />,
    );
    const range = container.querySelector('input[type="range"]') as HTMLInputElement;
    expect(range.value).toBe('0');
    fireEvent.change(range, { target: { value: '50' } });
    expect(onChange).toHaveBeenCalledWith(1);
  });

  test('Toast resets timeout, prevents clear races, and invokes actionLabel/onAction (Undo)', async () => {
    vi.useFakeTimers();
    const onUndo = vi.fn();
    render(<Toast />);

    await act(async () => {
      eventDispatcher.dispatch('toast', {
        message: 'Short toast',
        type: 'info',
        timeout: 1000,
      });
    });
    expect(screen.getByText('Short toast')).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(1050);
    });
    // Next toast arrives during the 300ms fade-out window and omits timeout (should reset to 5000ms)
    await act(async () => {
      eventDispatcher.dispatch('toast', {
        message: 'Highlight removed',
        type: 'info',
        actionLabel: 'Undo',
        onAction: onUndo,
      });
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByText('Highlight removed')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  test('senseGroupReflow preserves inline <a><img></a>, skips <math> and <br> poetry, and respects scrolled/maxInlineSize', () => {
    const html = `<html><body>
      <p>Before <a id="pic-1" href="#ref"><img src="x.png" alt="dot"/></a> after sentence one. Second sentence here.</p>
      <p>Line one<br/>Line two</p>
      <p><math><mi>x</mi><mo>=</mo><mn>1</mn></math> inline formula text.</p>
    </body></html>`;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const changed = reflowChapterDocument(doc, 'sentence', 'balanced', 'en', 40);
    expect(changed).toBe(1);
    expect(doc.querySelector('a#pic-1 img[src="x.png"]')).toBeTruthy();
    expect(doc.querySelectorAll('br')).toHaveLength(1);
    expect(doc.querySelector('math')?.parentElement?.hasAttribute('data-rf-orig-para')).toBe(false);

    const scrolledChars = estimateViewportChars(1440, 18, 24, 24, 100, 5, 2, true, 720);
    const pagedChars = estimateViewportChars(1440, 18, 24, 24, 100, 5, 2, false);
    expect(scrolledChars).toBeDefined();
    expect(pagedChars).toBeDefined();
    expect(scrolledChars!).toBeCloseTo(720 / 18, 2);
    expect(scrolledChars!).toBeGreaterThan(pagedChars!);
  });

  test('englishVstfEngine keeps accented words intact and chineseProsodyEngine resets indent on discourse pivots', () => {
    const lines = segmentEnglishVstfDP(
      'We met at a café in naïve optimism before heading home.',
      'balanced',
    );
    const joined = lines.map((l) => l.text).join('\n');
    expect(joined).toContain('café');
    expect(joined).toContain('naïve');

    const zhLines = splitSentenceIntoBreathLines(
      '虽然今天天气不好，但是我们依然按时出发去了图书馆。',
      { maxVisualLen: 19, strategy: 'syntax' },
    );
    const pivotLine = zhLines.find((l) => l.text.startsWith('但是'));
    expect(pivotLine?.level).toBe(1);
  });
});

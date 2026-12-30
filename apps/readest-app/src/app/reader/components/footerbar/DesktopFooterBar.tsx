import clsx from 'clsx';
import React, { useCallback, useEffect, useRef } from 'react';
import {
  ArrowUUpLeft,
  ArrowUUpRight,
  CaretDoubleLeft,
  CaretDoubleRight,
  CaretLeft,
  CaretRight,
  GearSix,
  Headphones,
} from '@/components/icons';
import { useReaderStore } from '@/store/readerStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useTranslation } from '@/hooks/useTranslation';
import type { FooterBarChildProps } from './types';
import { getNavigationIcon } from './utils';
import Button from '@/components/Button';
import PageJumpInput from './PageJumpInput';

const DesktopFooterBar: React.FC<FooterBarChildProps> = ({
  bookKey,
  gridInsets,
  progressValid,
  progressFraction,
  navigationHandlers,
  forceMobileLayout,
  onSpeakText,
  onOpenSettings,
}) => {
  const _ = useTranslation();
  const showTTSButton = useSettingsStore((s) => !!s.settings.showTTSButton);
  const { hoveredBookKey, getView, getViewState, getProgress, getViewSettings } = useReaderStore();
  const view = getView(bookKey);
  const progress = getProgress(bookKey);
  const viewState = getViewState(bookKey);
  const viewSettings = getViewSettings(bookKey);

  const [progressValue, setProgressValue] = React.useState(
    progressValid ? progressFraction * 100 : 0,
  );

  const rangeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (hoveredBookKey !== bookKey) {
      if (rangeInputRef.current && document.activeElement === rangeInputRef.current) {
        rangeInputRef.current.blur();
      }
    }
  }, [hoveredBookKey, bookKey]);

  // Synced during render, so a footer shown after page turns shows the current
  // position in the commit that shows it.
  const [shownFraction, setShownFraction] = React.useState<number | null>(null);
  if (progressValid && progressFraction !== shownFraction) {
    setShownFraction(progressFraction);
    setProgressValue(progressFraction * 100);
  }

  // The page label previews the slider while it is dragged, until the reader
  // relocates and reports the real page.
  const [previewFraction, setPreviewFraction] = React.useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreviewFraction(null);
  }, [progress]);

  const handleProgressChange = useCallback(
    (value: number) => {
      setProgressValue(value);
      setPreviewFraction(value / 100);
      navigationHandlers.onProgressChange(value);
    },
    [navigationHandlers],
  );

  const isMobile = window.innerWidth < 640 || window.innerHeight < 640;

  return (
    // overflow-y-hidden: `overflow-x-auto` alone makes the y axis `auto` too,
    // and the buttons' 44px touch halos reach 6px past this 32px row, so the
    // wheel scrolled the whole row up 6px (#7985).
    <div
      dir={viewSettings?.rtl ? 'rtl' : 'ltr'}
      className={clsx(
        'hidden h-8 w-full items-center gap-x-4 overflow-x-auto overflow-y-hidden px-4',
        !forceMobileLayout && 'sm:flex',
      )}
      style={{
        bottom: isMobile ? `${gridInsets.bottom * 0.33}px` : '0px',
        scrollbarWidth: 'none',
        msOverflowStyle: 'none',
      }}
    >
      {!viewSettings?.showPaginationButtons && (
        <Button
          icon={getNavigationIcon(
            viewSettings?.rtl,
            <CaretDoubleLeft size={16} />,
            <CaretDoubleRight size={16} />,
          )}
          onClick={navigationHandlers.onPrevSection}
          label={_('Previous Section')}
        />
      )}
      {!viewSettings?.showPaginationButtons && (
        <Button
          icon={getNavigationIcon(
            viewSettings?.rtl,
            <CaretLeft size={16} />,
            <CaretRight size={16} />,
          )}
          onClick={navigationHandlers.onPrevPage}
          label={_('Previous Page')}
        />
      )}
      <Button
        icon={getNavigationIcon(
          viewSettings?.rtl,
          <ArrowUUpLeft size={16} />,
          <ArrowUUpRight size={16} />,
        )}
        onClick={navigationHandlers.onGoBack}
        label={_('Go Back')}
        disabled={!view?.history.canGoBack}
      />
      <Button
        icon={getNavigationIcon(
          viewSettings?.rtl,
          <ArrowUUpRight size={16} />,
          <ArrowUUpLeft size={16} />,
        )}
        onClick={navigationHandlers.onGoForward}
        label={_('Go Forward')}
        disabled={!view?.history.canGoForward}
      />
      <PageJumpInput bookKey={bookKey} previewFraction={previewFraction} className='mx-2 text-sm' />
      <div className='relative mx-2 flex min-w-0 flex-1 items-center'>
        {previewFraction !== null && (
          <div
            className='rf-surface-glass pointer-events-none absolute -top-9 z-30 -translate-x-1/2 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums shadow-sm'
            style={{ left: `${Math.max(8, Math.min(92, previewFraction * 100))}%` }}
          >
            {progress?.sectionLabel ? `${progress.sectionLabel} · ` : ''}
            {Math.round(previewFraction * 100)}%
          </div>
        )}
        <input
          ref={rangeInputRef}
          type='range'
          className='text-base-content w-full min-w-0 accent-[var(--color-primary)]'
          min={0}
          max={100}
          step={0.1}
          aria-label={_('Jump to Location')}
          value={progressValue}
          onChange={(e) => handleProgressChange(parseFloat(e.target.value))}
        />
      </div>
      {showTTSButton && (
        <Button
          icon={
            <Headphones
              size={16}
              weight={viewState?.ttsEnabled ? 'duotone' : 'regular'}
              className={viewState?.ttsEnabled ? 'text-primary' : ''}
            />
          }
          onClick={onSpeakText!}
          label={_('Speak')}
        />
      )}
      <Button
        icon={<GearSix size={16} />}
        onClick={() => onOpenSettings?.()}
        label={_('Settings')}
      />
      {!viewSettings?.showPaginationButtons && (
        <Button
          icon={getNavigationIcon(
            viewSettings?.rtl,
            <CaretRight size={16} />,
            <CaretLeft size={16} />,
          )}
          onClick={navigationHandlers.onNextPage}
          label={_('Next Page')}
        />
      )}
      {!viewSettings?.showPaginationButtons && (
        <Button
          icon={getNavigationIcon(
            viewSettings?.rtl,
            <CaretDoubleRight size={16} />,
            <CaretDoubleLeft size={16} />,
          )}
          onClick={navigationHandlers.onNextSection}
          label={_('Next Section')}
        />
      )}
    </div>
  );
};

// Memoized so a footer that keeps its props (hidden, between page turns) skips
// its panels and buttons.
export default React.memo(DesktopFooterBar);

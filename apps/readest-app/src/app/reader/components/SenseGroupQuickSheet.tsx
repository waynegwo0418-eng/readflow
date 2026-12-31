'use client';

import clsx from 'clsx';
import React from 'react';
import BottomSheet from '@/components/BottomSheet';
import { Toggle } from '@/components/primitives/toggle';
import { useEnv } from '@/context/EnvContext';
import { saveViewSettings } from '@/helpers/settings';
import { useTranslation } from '@/hooks/useTranslation';
import { useBookData } from '@/store/bookDataStore';
import { useReaderStore } from '@/store/readerStore';
import type { ParaMarkerStyle } from '@/types/book';
import type { CascadeRhythm, ReflowMode } from '@/services/transformers/senseGroupEngine';

export interface ReflowPreviewSegment {
  text: string;
  isParaStart: boolean;
  indentLevel: number;
}

export function buildReflowPreviewSegments(
  mode: ReflowMode,
  rhythm: CascadeRhythm,
  isEnglish = false,
): ReflowPreviewSegment[] {
  if (isEnglish) {
    if (mode === 'original') {
      return [
        {
          text: 'Reading is a quiet journey where we pause between lines, tracing the shape of ideas and listening to the echo within.',
          isParaStart: true,
          indentLevel: 0,
        },
        {
          text: 'When typography learns to breathe, the eye no longer tires; every pause becomes a lantern for understanding.',
          isParaStart: true,
          indentLevel: 0,
        },
      ];
    }
    if (mode === 'sentence') {
      return [
        {
          text: 'Reading is a quiet journey where we pause between lines.',
          isParaStart: true,
          indentLevel: 0,
        },
        {
          text: 'We trace ideas and listen to the echo within.',
          isParaStart: false,
          indentLevel: 0,
        },
        {
          text: 'When typography breathes, every pause lights understanding.',
          isParaStart: true,
          indentLevel: 0,
        },
      ];
    }
    return [
      { text: 'Reading is a quiet journey,', isParaStart: true, indentLevel: 0 },
      { text: 'where we pause between lines,', isParaStart: false, indentLevel: 1 },
      { text: 'tracing the shape of ideas.', isParaStart: false, indentLevel: 2 },
      { text: 'When typography learns to breathe,', isParaStart: true, indentLevel: 0 },
      { text: 'every pause lights understanding.', isParaStart: false, indentLevel: 1 },
    ];
  }
  if (mode === 'original') {
    return [
      {
        text: '阅读是一场安静的远行，我们在字里行间停驻，辨认思想的轮廓，也听见自己内心细微的回响。',
        isParaStart: true,
        indentLevel: 0,
      },
      {
        text: '当排版学会呼吸，视线便不再疲惫；每一处停顿，都是文字递给理解的一盏灯。',
        isParaStart: true,
        indentLevel: 0,
      },
    ];
  }
  if (mode === 'sentence') {
    return [
      {
        text: '阅读是一场安静的远行，我们在字里行间停驻，辨认思想的轮廓。',
        isParaStart: true,
        indentLevel: 0,
      },
      {
        text: '我们也在这个过程里，听见自己内心细微的回响。',
        isParaStart: false,
        indentLevel: 0,
      },
      {
        text: '当排版学会呼吸，视线便不再疲惫。',
        isParaStart: true,
        indentLevel: 0,
      },
      {
        text: '每一处停顿，都是文字递给理解的一盏灯。',
        isParaStart: false,
        indentLevel: 0,
      },
    ];
  }
  // Sense-group cascade: chunk width adapts to selected rhythm
  if (rhythm === 'balanced') {
    return [
      { text: '阅读是一场安静的远行，', isParaStart: true, indentLevel: 0 },
      { text: '我们在字里行间停驻，', isParaStart: false, indentLevel: 1 },
      { text: '辨认思想的轮廓，', isParaStart: false, indentLevel: 1 },
      { text: '也听见内心的回响。', isParaStart: false, indentLevel: 2 },
      { text: '当排版学会呼吸，', isParaStart: true, indentLevel: 0 },
      { text: '视线便不再疲惫，', isParaStart: false, indentLevel: 1 },
      { text: '每一处停顿都是一盏灯。', isParaStart: false, indentLevel: 1 },
    ];
  }
  if (rhythm === 'relaxed') {
    return [
      { text: '阅读是一场安静的远行，我们在字里行间停驻，', isParaStart: true, indentLevel: 0 },
      { text: '辨认思想的轮廓，也听见自己内心的回响。', isParaStart: false, indentLevel: 1 },
      { text: '当排版学会呼吸，视线便不再疲惫，', isParaStart: true, indentLevel: 0 },
      { text: '每一处停顿，都是文字递给理解的一盏灯。', isParaStart: false, indentLevel: 1 },
    ];
  }
  if (rhythm === 'wide') {
    return [
      {
        text: '阅读是一场安静的远行，我们在字里行间停驻，辨认思想轮廓，',
        isParaStart: true,
        indentLevel: 0,
      },
      { text: '也听见自己内心细微的回响。', isParaStart: false, indentLevel: 1 },
      {
        text: '当排版学会呼吸，视线便不再疲惫，每一处停顿都是一盏灯。',
        isParaStart: true,
        indentLevel: 0,
      },
    ];
  }
  return [
    {
      text: '阅读是一场安静的远行，我们在字里行间停驻，辨认思想的轮廓，也听见内心细微的回响。',
      isParaStart: true,
      indentLevel: 0,
    },
    {
      text: '当排版学会呼吸，视线便不再疲惫；每一处停顿，都是文字递给理解的一盏灯。',
      isParaStart: true,
      indentLevel: 0,
    },
  ];
}

interface SenseGroupQuickSheetProps {
  isOpen: boolean;
  bookKey: string;
  onClose: () => void;
}

const SenseGroupQuickSheet: React.FC<SenseGroupQuickSheetProps> = ({
  isOpen,
  bookKey,
  onClose,
}) => {
  const _ = useTranslation();
  const { envConfig } = useEnv();
  const viewSettings = useReaderStore((s) => s.getViewSettings(bookKey));
  const recreateViewer = useReaderStore((s) => s.recreateViewer);
  const bookData = useBookData(bookKey);

  const isDisabled = !bookData?.book || !!bookData?.isFixedLayout;
  const reflowMode: ReflowMode = viewSettings?.reflowMode || 'original';
  const cascadeRhythm: CascadeRhythm = viewSettings?.cascadeRhythm || 'balanced';
  const cascadeIndent = viewSettings?.cascadeIndent !== false;
  const paraMarkerStyle: ParaMarkerStyle = viewSettings?.paraMarkerStyle || 'bar';
  const doubleClickSaveQuote = viewSettings?.doubleClickSaveQuote !== false;

  const isEnglishPreview = /^en\b/i.test(bookData?.book?.primaryLanguage ?? '');
  const previewSegments = buildReflowPreviewSegments(reflowMode, cascadeRhythm, isEnglishPreview);
  const [isApplying, setIsApplying] = React.useState(false);

  const handleSelectMode = async (nextMode: ReflowMode) => {
    if (isDisabled || isApplying || nextMode === reflowMode) return;
    setIsApplying(true);
    try {
      await saveViewSettings(envConfig, bookKey, 'reflowMode', nextMode, false, false);
      recreateViewer(envConfig, bookKey);
    } finally {
      setTimeout(() => setIsApplying(false), 300);
    }
  };

  const handleSelectRhythm = async (nextRhythm: CascadeRhythm) => {
    if (isDisabled || isApplying || nextRhythm === cascadeRhythm) return;
    setIsApplying(true);
    try {
      await saveViewSettings(envConfig, bookKey, 'cascadeRhythm', nextRhythm, false, false);
      recreateViewer(envConfig, bookKey);
    } finally {
      setTimeout(() => setIsApplying(false), 300);
    }
  };

  const handleToggleCascadeIndent = () => {
    if (isDisabled) return;
    void saveViewSettings(envConfig, bookKey, 'cascadeIndent', !cascadeIndent);
  };

  const handleSelectMarker = (nextStyle: ParaMarkerStyle) => {
    if (isDisabled || nextStyle === paraMarkerStyle) return;
    void saveViewSettings(envConfig, bookKey, 'paraMarkerStyle', nextStyle);
  };

  const handleToggleDoubleClickSave = () => {
    if (isDisabled) return;
    void saveViewSettings(envConfig, bookKey, 'doubleClickSaveQuote', !doubleClickSaveQuote);
  };

  const modeOptions: Array<{ value: ReflowMode; label: string }> = [
    { value: 'original', label: _('Original') },
    { value: 'sentence', label: _('Sentence per Paragraph') },
    { value: 'cascade', label: _('Sense-Group Cascade') },
  ];

  const rhythmOptions: Array<{ value: CascadeRhythm; label: string }> = [
    { value: 'balanced', label: _('Balanced (14–19)') },
    { value: 'relaxed', label: _('Relaxed (18–23)') },
    { value: 'wide', label: _('Wide (22–28)') },
    { value: 'expansive', label: _('Expansive (28–35)') },
  ];

  const markerOptions: Array<{ value: ParaMarkerStyle; label: string }> = [
    { value: 'bar', label: _('Left Gutter Bar') },
    { value: 'divider', label: _('Top Subtle Divider') },
    { value: 'dot', label: _('Leading Subtle Dot') },
    { value: 'none', label: _('Off') },
  ];

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={_('Sense-Group Reflow')}
      description={_('Shape reading rhythm with live preview')}
      contentClassName='space-y-4'
    >
      {/* Live Typography Preview Card */}
      <div
        data-testid='reflow-live-preview'
        className='rf-card bg-[var(--surface-subtle)] border-[var(--border-subtle)] rounded-2xl border p-4 font-serif text-sm leading-relaxed'
      >
        {previewSegments.map((seg, idx) => {
          const isSubseqPara = idx > 0 && seg.isParaStart;
          const showBar = reflowMode !== 'original' && paraMarkerStyle === 'bar' && seg.isParaStart;
          const showDivider =
            reflowMode !== 'original' && paraMarkerStyle === 'divider' && isSubseqPara;
          const showDot = reflowMode !== 'original' && paraMarkerStyle === 'dot' && seg.isParaStart;
          const indentEm =
            reflowMode === 'cascade' && cascadeIndent
              ? seg.indentLevel === 1
                ? 0.75
                : seg.indentLevel >= 2
                  ? 1.45
                  : 0
              : 0;

          return (
            <p
              key={`${reflowMode}-${cascadeRhythm}-${idx}`}
              className={clsx(
                'text-base-content/90 relative transition-all duration-150',
                isSubseqPara && !showDivider && 'mt-2.5',
                showBar && 'ps-[0.72em]',
                showDivider && 'mt-2.5 pt-[0.55em]',
              )}
              style={{
                paddingInlineStart:
                  indentEm > 0
                    ? `calc(${indentEm}em + ${reflowMode !== 'original' && paraMarkerStyle === 'bar' ? '0.72em' : '0em'})`
                    : undefined,
              }}
            >
              {showBar && (
                <span
                  aria-hidden='true'
                  className='bg-current pointer-events-none absolute opacity-35'
                  style={{
                    insetInlineStart: '0.12em',
                    insetBlockStart: 'calc(0.5lh - 0.42em)',
                    inlineSize: '2px',
                    blockSize: '0.84em',
                    borderRadius: '1px',
                  }}
                />
              )}
              {showDivider && (
                <span
                  aria-hidden='true'
                  className='bg-current pointer-events-none absolute opacity-25'
                  style={{
                    insetInlineStart: 0,
                    insetBlockStart: '0.12em',
                    inlineSize: '1.6em',
                    blockSize: '1.5px',
                    borderRadius: '1px',
                  }}
                />
              )}
              {showDot && (
                <span aria-hidden='true' className='me-[0.3em] font-bold opacity-45'>
                  ·
                </span>
              )}
              {seg.text}
            </p>
          );
        })}
      </div>

      {/* Reflow Mode */}
      <div className='space-y-2'>
        <span className='text-base-content/65 text-xs font-semibold'>{_('Reflow Mode')}</span>
        <div className='grid grid-cols-3 gap-1.5 sm:gap-2'>
          {modeOptions.map((opt) => {
            const active = reflowMode === opt.value;
            return (
              <button
                key={opt.value}
                type='button'
                disabled={isDisabled || isApplying}
                aria-pressed={active}
                onClick={() => void handleSelectMode(opt.value)}
                className={clsx(
                  'min-h-10 rounded-xl border px-1.5 py-2 text-[11px] font-medium leading-tight transition-all active:scale-[0.97] sm:px-2.5 sm:text-xs',
                  active
                    ? 'bg-primary text-primary-content border-primary shadow-xs'
                    : 'bg-base-100 border-base-content/12 text-base-content/80 hover:border-base-content/25',
                  isApplying && 'opacity-70',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Cascade Rhythm & Indentation */}
      {reflowMode === 'cascade' && (
        <div className='space-y-3'>
          <div className='space-y-2'>
            <span className='text-base-content/65 text-xs font-semibold'>{_('Line Rhythm')}</span>
            <div className='grid grid-cols-2 gap-2'>
              {rhythmOptions.map((opt) => {
                const active = cascadeRhythm === opt.value;
                return (
                  <button
                    key={opt.value}
                    type='button'
                    disabled={isDisabled}
                    aria-pressed={active}
                    onClick={() => void handleSelectRhythm(opt.value)}
                    className={clsx(
                      'rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-primary/12 border-primary text-primary'
                        : 'bg-base-100 border-base-content/12 text-base-content/75 hover:border-base-content/25',
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className='flex cursor-pointer items-center justify-between rounded-xl px-1 py-1'>
            <span className='text-sm font-medium'>{_('Cascade Indentation')}</span>
            <Toggle
              className='toggle-sm'
              checked={cascadeIndent}
              disabled={isDisabled}
              onChange={handleToggleCascadeIndent}
            />
          </label>
        </div>
      )}

      {/* Original Paragraph Marker */}
      {reflowMode !== 'original' && (
        <div className='space-y-2'>
          <span className='text-base-content/65 text-xs font-semibold'>
            {_('Original Paragraph Marker')}
          </span>
          <div className='grid grid-cols-2 gap-2'>
            {markerOptions.map((opt) => {
              const active = paraMarkerStyle === opt.value;
              return (
                <button
                  key={opt.value}
                  type='button'
                  disabled={isDisabled}
                  aria-pressed={active}
                  onClick={() => handleSelectMarker(opt.value)}
                  className={clsx(
                    'rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'bg-primary/12 border-primary text-primary'
                      : 'bg-base-100 border-base-content/12 text-base-content/75 hover:border-base-content/25',
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Double-Tap to Save Quote */}
      <label className='border-base-content/10 flex cursor-pointer items-center justify-between border-t pt-3'>
        <span className='text-sm font-medium'>{_('Double-Tap to Save Quote')}</span>
        <Toggle
          className='toggle-sm'
          checked={doubleClickSaveQuote}
          disabled={isDisabled}
          onChange={handleToggleDoubleClickSave}
        />
      </label>
    </BottomSheet>
  );
};

export default SenseGroupQuickSheet;

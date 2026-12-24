import clsx from 'clsx';
import React, { useEffect, useState } from 'react';
import { MdClose, MdFlag } from 'react-icons/md';
import ModalPortal from '@/components/ModalPortal';
import { useTranslation } from '@/hooks/useTranslation';

interface ReadingGoalSheetProps {
  isOpen: boolean;
  currentGoalMinutes: number;
  onSave: (minutes: number) => Promise<void> | void;
  onClose: () => void;
}

const PRESET_MINUTES = [15, 30, 45, 60, 90] as const;

export const ReadingGoalSheet: React.FC<ReadingGoalSheetProps> = ({
  isOpen,
  currentGoalMinutes,
  onSave,
  onClose,
}) => {
  const _ = useTranslation();
  const [minutes, setMinutes] = useState(currentGoalMinutes);
  const [customInput, setCustomInput] = useState(
    currentGoalMinutes > 0 ? String(currentGoalMinutes) : '30',
  );

  useEffect(() => {
    if (isOpen) {
      setMinutes(currentGoalMinutes);
      setCustomInput(currentGoalMinutes > 0 ? String(currentGoalMinutes) : '30');
    }
  }, [isOpen, currentGoalMinutes]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    await onSave(minutes);
    onClose();
  };

  return (
    <ModalPortal showOverlay={false}>
      <div
        className='fixed inset-0 z-[70] flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4'
        role='dialog'
        aria-modal='true'
        aria-label={_('Daily Reading Goal')}
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className='bg-base-100 eink:border-base-content w-full max-w-md rounded-t-3xl p-5 shadow-2xl eink:border sm:rounded-3xl'
          style={{
            paddingBottom: 'max(1.25rem, calc(env(safe-area-inset-bottom, 0px) + 1rem))',
          }}
        >
          <div className='flex items-center justify-between'>
            <div className='flex items-center gap-2'>
              <MdFlag className='text-primary h-5 w-5' />
              <h3 className='text-base font-bold'>{_('Daily Reading Goal')}</h3>
            </div>
            <button
              type='button'
              onClick={onClose}
              aria-label={_('Close')}
              className='btn btn-ghost btn-sm btn-circle'
            >
              <MdClose className='h-5 w-5' />
            </button>
          </div>

          <p className='text-base-content/65 mt-2 text-xs'>
            {_('Set a daily reading target to track check-in streaks on Home and Statistics.')}
          </p>

          <div className='mt-4 flex flex-wrap gap-2'>
            <button
              type='button'
              onClick={() => setMinutes(0)}
              className={clsx(
                'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                minutes === 0
                  ? 'bg-primary text-primary-content'
                  : 'bg-base-200 text-base-content/80 hover:bg-base-300',
              )}
            >
              {_('No target')}
            </button>
            {PRESET_MINUTES.map((preset) => (
              <button
                key={preset}
                type='button'
                onClick={() => {
                  setMinutes(preset);
                  setCustomInput(String(preset));
                }}
                className={clsx(
                  'rounded-full px-3.5 py-1.5 text-xs font-medium tabular-nums transition-colors',
                  minutes === preset
                    ? 'bg-primary text-primary-content'
                    : 'bg-base-200 text-base-content/80 hover:bg-base-300',
                )}
              >
                {_('{{count}} min', { count: preset })}
              </button>
            ))}
          </div>

          <div className='mt-4 flex items-center gap-3'>
            <label
              htmlFor='rf-goal-custom-input'
              className='text-base-content/80 text-xs font-medium'
            >
              {_('Custom target')}
            </label>
            <input
              id='rf-goal-custom-input'
              type='number'
              min={5}
              max={600}
              step={5}
              value={customInput}
              onChange={(e) => {
                const raw = e.target.value;
                setCustomInput(raw);
                const parsed = Number.parseInt(raw, 10);
                if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 600) {
                  setMinutes(parsed);
                }
              }}
              className='input input-bordered input-sm w-24 text-center tabular-nums'
            />
            <span className='text-base-content/60 text-xs'>{_('min / day')}</span>
          </div>

          <div className='mt-6 flex justify-end gap-2'>
            <button
              type='button'
              onClick={onClose}
              className='btn btn-ghost btn-sm rounded-full px-4'
            >
              {_('Cancel')}
            </button>
            <button
              type='button'
              onClick={() => void handleConfirm()}
              className='btn btn-primary btn-sm rounded-full px-5'
            >
              {_('Save')}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

export default ReadingGoalSheet;

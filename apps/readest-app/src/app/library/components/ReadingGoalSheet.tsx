import clsx from 'clsx';
import React, { useEffect, useState } from 'react';
import { BottomSheet } from '@/components/BottomSheet';
import { Flag } from '@/components/icons';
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

  const handleConfirm = async () => {
    await onSave(minutes);
    onClose();
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={_('Daily Reading Goal')}
      description={_(
        'Set a daily reading target to track check-in streaks on Home and Statistics.',
      )}
      className='sm:mx-auto sm:max-w-md sm:rounded-t-3xl'
      contentClassName='px-5 pb-4 pt-4'
    >
      <div className='flex items-center gap-2 text-xs font-medium text-base-content/70'>
        <Flag size={15} weight='duotone' className='text-primary' />
        <span>{minutes > 0 ? _('Goal: {{count}} min', { count: minutes }) : _('No target')}</span>
      </div>

      <div className='mt-3 flex flex-wrap gap-2'>
        <button
          type='button'
          onClick={() => setMinutes(0)}
          className={clsx(
            'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors active:scale-95',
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
              'rounded-full px-3.5 py-1.5 text-xs font-medium tabular-nums transition-colors active:scale-95',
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
        <label htmlFor='rf-goal-custom-input' className='text-base-content/80 text-xs font-medium'>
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
            if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 600) {
              setMinutes(parsed);
            }
          }}
          className='input input-bordered input-sm w-24 text-center tabular-nums'
        />
        <span className='text-base-content/60 text-xs'>{_('min / day')}</span>
      </div>

      <div className='mt-6 flex justify-end gap-2'>
        <button type='button' onClick={onClose} className='btn btn-ghost btn-sm rounded-full px-4'>
          {_('Cancel')}
        </button>
        <button
          type='button'
          disabled={(() => {
            const p = Number.parseInt(customInput, 10);
            return customInput.trim() === '' || !Number.isFinite(p) || p < 5 || p > 600;
          })()}
          onClick={() => void handleConfirm()}
          className='btn btn-primary btn-sm rounded-full px-5 disabled:opacity-40'
        >
          {_('Save')}
        </button>
      </div>
    </BottomSheet>
  );
};

export default ReadingGoalSheet;

import clsx from 'clsx';
import { useEffect, useRef } from 'react';
import {
  Archive,
  ArrowSquareOut,
  CheckCircle,
  CloudArrowDown,
  FolderSimplePlus,
  Info,
  ShareNetwork,
  Tag,
  TrashSimple,
  WifiHigh,
  XCircle,
} from '@/components/icons';
import { useKeyDownActions } from '@/hooks/useKeyDownActions';
import { useTranslation } from '@/hooks/useTranslation';
import { isMd5 } from '@/utils/md5';

interface SelectModeActionsProps {
  selectedBooks: string[];
  safeAreaBottom: number;
  // When false (Linux desktop, Windows desktop, web) the Send button is
  // hidden entirely — those platforms can't surface a system share sheet
  // so the affordance would be misleading. Note: this is *file send* (hands
  // the book file to the OS share sheet), distinct from "Share Book" in
  // the per-item context menu, which generates a remote share link.
  sendEnabled?: boolean;
  // False when nothing in the selection can be pulled from the cloud — every
  // selected book is either already on this device or was never uploaded.
  canDownload?: boolean;
  onOpen: () => void;
  onGroup: () => void;
  onTag: () => void;
  onDetails: () => void;
  onStatus: () => void;
  // Queues every cloud-only book in the selection, groups included (#5244).
  onDownload: () => void;
  // The macOS / iPad share popover is anchored to the selected book's
  // cover (located via its data-book-hash attribute), not to this
  // button — the user's visual focus is on the cover they just tapped.
  // On iOS / Android the share sheet is modal and ignores position.
  onSend: () => void;
  // Hidden unless the LocalSend integration is enabled on this device.
  // Sends the selected books to a nearby LocalSend peer; unlike onSend it
  // works on every Tauri platform (no OS share sheet involved).
  sendNearbyEnabled?: boolean;
  onSendNearby?: () => void;
  onPack?: () => void;
  onDelete: () => void;
  onCancel: () => void;
  // Reports the popup's rendered height (including its safe-area padding) so the
  // shelf can reserve matching trailing space and keep the last book from being
  // hidden behind this fixed bar (#5175). Reports 0 on unmount.
  onHeightChange?: (height: number) => void;
}

const SelectModeActions: React.FC<SelectModeActionsProps> = ({
  selectedBooks,
  safeAreaBottom,
  sendEnabled = true,
  canDownload = false,
  onOpen,
  onGroup,
  onTag,
  onDetails,
  onStatus,
  onDownload,
  onSend,
  sendNearbyEnabled = false,
  onSendNearby,
  onPack,
  onDelete,
  onCancel,
  onHeightChange,
}) => {
  const _ = useTranslation();

  const hasSelection = selectedBooks.length > 0;
  const hasValidBooks = selectedBooks.every((id) => isMd5(id));
  const hasSingleSelection = selectedBooks.length === 1;
  const rootRef = useRef<HTMLDivElement | null>(null);
  useKeyDownActions({ onCancel, elementRef: rootRef });

  useEffect(() => {
    if (!onHeightChange) return;
    const el = rootRef.current;
    if (!el) return;
    const report = () => onHeightChange(el.getBoundingClientRect().height);
    report();
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(report);
      observer.observe(el);
    }
    return () => {
      observer?.disconnect();
      onHeightChange(0);
    };
  }, [onHeightChange]);

  return (
    <div
      ref={rootRef}
      className='fixed bottom-0 left-0 right-0 z-40'
      style={{
        paddingBottom: `${safeAreaBottom + 16}px`,
      }}
    >
      <div
        className={clsx(
          'text-base-content text-xs shadow-[var(--shadow-float)]',
          'not-eink:rf-surface-glass not-eink:bg-[var(--surface-elevated)] eink:bg-base-100 border border-[var(--border-subtle)] eink:border-base-content',
          'mx-auto w-fit max-w-[calc(100vw-1rem)] rounded-2xl p-4',
          'flex flex-wrap items-center justify-center gap-x-6 gap-y-3',
          'max-[500px]:grid max-[500px]:grid-cols-4 max-[500px]:gap-x-6 max-[500px]:gap-y-3',
        )}
      >
        <button
          type='button'
          disabled={!hasSelection || !hasValidBooks}
          onClick={onOpen}
          className={clsx(
            'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
            (!hasSelection || !hasValidBooks) && 'btn-disabled opacity-50',
          )}
        >
          <ArrowSquareOut size={18} />
          <div>{_('Open')}</div>
        </button>
        <button
          type='button'
          disabled={!hasSelection}
          onClick={onGroup}
          className={clsx(
            'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
            !hasSelection && 'btn-disabled opacity-50',
          )}
        >
          <FolderSimplePlus size={18} />
          <div>{_('Group')}</div>
        </button>
        <button
          type='button'
          disabled={!hasSelection}
          onClick={onTag}
          className={clsx(
            'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
            !hasSelection && 'btn-disabled opacity-50',
          )}
        >
          <Tag size={18} />
          <div>{_('Tag')}</div>
        </button>
        <button
          type='button'
          disabled={!hasSelection || !hasValidBooks}
          onClick={onStatus}
          className={clsx(
            'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
            (!hasSelection || !hasValidBooks) && 'btn-disabled opacity-50',
          )}
        >
          <CheckCircle size={18} />
          <div>{_('Status')}</div>
        </button>
        <button
          type='button'
          disabled={!hasSingleSelection || !hasValidBooks}
          onClick={onDetails}
          className={clsx(
            'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
            (!hasSingleSelection || !hasValidBooks) && 'btn-disabled opacity-50',
          )}
        >
          <Info size={18} />
          <div>{_('Details')}</div>
        </button>
        <button
          type='button'
          disabled={!canDownload}
          onClick={onDownload}
          className={clsx(
            'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
            !canDownload && 'btn-disabled opacity-50',
          )}
        >
          <CloudArrowDown size={18} />
          <div>{_('Download')}</div>
        </button>
        {sendEnabled && (
          <button
            type='button'
            disabled={!hasSingleSelection || !hasValidBooks}
            onClick={onSend}
            className={clsx(
              'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
              (!hasSingleSelection || !hasValidBooks) && 'btn-disabled opacity-50',
            )}
          >
            <ShareNetwork size={18} />
            <div>{_('Send')}</div>
          </button>
        )}
        {sendNearbyEnabled && (
          <button
            type='button'
            disabled={!hasSelection || !hasValidBooks}
            onClick={onSendNearby}
            className={clsx(
              'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
              (!hasSelection || !hasValidBooks) && 'btn-disabled opacity-50',
            )}
          >
            <WifiHigh size={18} />
            <div>{_('Nearby')}</div>
          </button>
        )}
        {onPack && (
          <button
            type='button'
            disabled={!hasSelection || !hasValidBooks}
            onClick={onPack}
            className={clsx(
              'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
              (!hasSelection || !hasValidBooks) && 'btn-disabled opacity-50',
            )}
          >
            <Archive size={18} />
            <div>{_('Pack')}</div>
          </button>
        )}
        <button
          type='button'
          disabled={!hasSelection}
          onClick={onDelete}
          className={clsx(
            'flex flex-col items-center justify-center gap-1 transition-transform active:scale-95',
            !hasSelection && 'btn-disabled opacity-50',
          )}
        >
          <TrashSimple size={18} className='text-error' />
          <div className='text-error'>{_('Delete')}</div>
        </button>
        <button
          type='button'
          onClick={onCancel}
          className='flex flex-col items-center justify-center gap-1 transition-transform active:scale-95'
        >
          <XCircle size={18} />
          <div>{_('Cancel')}</div>
        </button>
      </div>
    </div>
  );
};

export default SelectModeActions;

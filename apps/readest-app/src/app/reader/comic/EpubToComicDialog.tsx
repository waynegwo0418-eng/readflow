'use client';

import React, { useEffect, useState } from 'react';
import { MdMenuBook, MdOutlinePhotoLibrary } from 'react-icons/md';
import { useTranslation } from '@/hooks/useTranslation';
import Dialog from '@/components/Dialog';
import { inspectEpubComicImages } from './comicArchive';

interface EpubToComicDialogProps {
  isOpen: boolean;
  file: File | null;
  bookTitle: string;
  onConfirm: () => void;
  onClose: () => void;
}

const EpubToComicDialog: React.FC<EpubToComicDialogProps> = ({
  isOpen,
  file,
  bookTitle,
  onConfirm,
  onClose,
}) => {
  const _ = useTranslation();
  const [scanning, setScanning] = useState(false);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!isOpen || !file) return;
    let cancelled = false;
    setScanning(true);
    setPageCount(null);
    setError(false);

    inspectEpubComicImages(file)
      .then((res) => {
        if (!cancelled) {
          setPageCount(res.pageCount);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setScanning(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, file]);

  if (!isOpen) return null;

  const canSwitch = !scanning && !error && pageCount !== null && pageCount > 0;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={_('Switch to Comic Reader')}
      boxClassName='sm:h-auto! sm:max-w-[440px]!'
    >
      <div className='flex flex-col gap-4 px-5 pb-6 pt-2'>
        <div className='bg-base-200/70 flex items-center gap-3 rounded-2xl p-3.5'>
          <div className='bg-primary/15 text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-xl'>
            <MdOutlinePhotoLibrary className='h-5 w-5' />
          </div>
          <div className='min-w-0 flex-1'>
            <p className='text-base-content truncate text-sm font-semibold'>{bookTitle}</p>
            <p className='text-base-content/65 mt-0.5 text-xs'>
              {scanning
                ? _('Scanning EPUB pages...')
                : error
                  ? _('Unable to scan images in this EPUB.')
                  : pageCount === 0
                    ? _('No comic images found in this EPUB.')
                    : _('Detected {{count}} illustrated pages ready for Comic Mode.', {
                        count: pageCount ?? 0,
                      })}
            </p>
          </div>
        </div>

        <p className='text-base-content/70 text-xs leading-relaxed'>
          {_(
            'Comic Reader supports LTR, RTL manga, Webtoon vertical strip, double-page spreads, and pinch zoom. Reading progress stays synced and you can return to Standard Reader anytime.',
          )}
        </p>

        <div className='flex items-center justify-end gap-2 pt-1'>
          <button type='button' onClick={onClose} className='btn btn-ghost btn-sm rounded-full'>
            {_('Cancel')}
          </button>
          <button
            type='button'
            disabled={!canSwitch}
            onClick={() => {
              onClose();
              onConfirm();
            }}
            className='btn btn-primary btn-sm gap-1.5 rounded-full px-4'
          >
            <MdMenuBook className='h-4 w-4' />
            <span>{_('Open Comic Reader')}</span>
          </button>
        </div>
      </div>
    </Dialog>
  );
};

export default EpubToComicDialog;

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useTranslation } from '@/hooks/useTranslation';
import { getAppVersion } from '@/utils/version';
import type { ResolvedNightlyUpdate } from '@/helpers/updater';
import Dialog from '@/components/Dialog';
import Link from './Link';

export const UpdaterContent = ({
  latestVersion,
  checkUpdate = true,
}: {
  latestVersion?: string;
  lastVersion?: string;
  checkUpdate?: boolean;
  nightlyUpdate?: ResolvedNightlyUpdate;
}) => {
  const _ = useTranslation();
  const currentVersion = getAppVersion();

  return (
    <div className='bg-base-100 flex min-h-[260px] items-center justify-center p-6'>
      <div className='flex w-full max-w-xl flex-col items-center gap-4 text-center sm:flex-row sm:items-start sm:text-start'>
        <div className='flex shrink-0 items-center justify-center'>
          <Image src='/icon.png' alt='ReadFlow Logo' className='h-16 w-16' width={64} height={64} />
        </div>
        <div className='text-base-content flex flex-col gap-2 text-sm'>
          <h2 className='text-base font-bold'>
            {checkUpdate
              ? _('Check Releases on GitHub')
              : _('Version {{version}}', { version: latestVersion || currentVersion })}
          </h2>
          <p className='text-base-content/75'>{`ReadFlow ${currentVersion}`}</p>
          <div className='mt-2'>
            <Link
              href='https://github.com/waynegwo0418-eng/readflow/releases'
              className='btn btn-primary btn-sm'
            >
              GitHub Releases
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export const setUpdaterWindowVisible = (
  visible: boolean,
  latestVersion?: string,
  lastVersion?: string,
  checkUpdate = true,
  nightlyUpdate?: ResolvedNightlyUpdate,
) => {
  const dialog = document.getElementById('updater_window');
  if (dialog) {
    const event = new CustomEvent('setDialogVisibility', {
      detail: { visible, latestVersion, lastVersion, checkUpdate, nightlyUpdate },
    });
    dialog.dispatchEvent(event);
  }
};

export const UpdaterWindow = () => {
  const _ = useTranslation();
  const [latestVersion, setLatestVersion] = useState('');
  const [lastVersion, setLastVersion] = useState('');
  const [checkUpdate, setCheckUpdate] = useState(true);
  const [nightlyUpdate, setNightlyUpdate] = useState<ResolvedNightlyUpdate | undefined>(undefined);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const handleCustomEvent = (event: CustomEvent) => {
      const { visible, latestVersion, lastVersion, checkUpdate, nightlyUpdate } = event.detail;
      setIsOpen(visible);
      setCheckUpdate(checkUpdate);
      setNightlyUpdate(nightlyUpdate);
      if (latestVersion) {
        setLatestVersion(latestVersion);
      }
      if (lastVersion) {
        setLastVersion(lastVersion);
      }
    };

    const el = document.getElementById('updater_window');
    if (el) {
      el.addEventListener('setDialogVisibility', handleCustomEvent as EventListener);
    }

    return () => {
      if (el) {
        el.removeEventListener('setDialogVisibility', handleCustomEvent as EventListener);
      }
    };
  }, []);

  return (
    <Dialog
      id='updater_window'
      isOpen={isOpen}
      title={checkUpdate ? _('Software Update') : _("What's New in ReadFlow")}
      onClose={() => setIsOpen(false)}
      boxClassName='sm:w-[75%]! sm:h-auto sm:max-h-[85vh]! sm:max-w-2xl!'
    >
      {isOpen && (
        <UpdaterContent
          latestVersion={latestVersion ?? undefined}
          lastVersion={lastVersion ?? undefined}
          checkUpdate={checkUpdate}
          nightlyUpdate={nightlyUpdate}
        />
      )}
    </Dialog>
  );
};

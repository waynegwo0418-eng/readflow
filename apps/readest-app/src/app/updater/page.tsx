'use client';

import { useTheme } from '@/hooks/useTheme';
import { useTranslation } from '@/hooks/useTranslation';

const UpdaterPage = () => {
  useTheme();
  const _ = useTranslation();

  return (
    <div className='bg-base-100 flex min-h-screen flex-col items-center justify-center gap-3 px-6 py-8 text-center'>
      <h1 className='text-lg font-semibold'>ReadFlow</h1>
      <p className='text-base-content/70 text-sm'>{_('Check Releases on GitHub')}</p>
      <a
        href='https://github.com/waynegwo0418-eng/readflow/releases'
        target='_blank'
        rel='noreferrer'
        className='btn btn-primary btn-sm'
      >
        GitHub Releases
      </a>
    </div>
  );
};

export default UpdaterPage;

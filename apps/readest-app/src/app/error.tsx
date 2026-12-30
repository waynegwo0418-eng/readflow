'use client';

import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  ArrowLeft,
  Check,
  Copy,
  House,
  WarningCircle,
} from '@/components/icons';
import WindowButtons from '@/components/WindowButtons';
import { useEnv } from '@/context/EnvContext';
import { useTrafficLight } from '@/hooks/useTrafficLight';
import { useTranslation } from '@/hooks/useTranslation';
import { writeTextToClipboard } from '@/utils/clipboard';
import { parseWebViewInfo } from '@/utils/ua';
import { handleGlobalError } from '@/utils/error';

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  const _ = useTranslation();
  const { appService } = useEnv();
  const [browserInfo, setBrowserInfo] = useState('');
  const [copied, setCopied] = useState(false);
  const titlebarRef = useRef<HTMLDivElement>(null);
  const { isTrafficLightVisible } = useTrafficLight(titlebarRef);
  const windowButtonVisible = appService?.hasWindowBar && !isTrafficLightVisible;

  useEffect(() => {
    setBrowserInfo(parseWebViewInfo(appService));
  }, [appService]);

  useEffect(() => {
    if (error) handleGlobalError(error);
  }, [error]);

  const handleGoHome = () => {
    window.location.href = '/library';
  };

  const handleGoBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      handleGoHome();
    }
  };

  const handleCopyDiagnostics = async () => {
    const lines = [
      `Message: ${error.message}`,
      browserInfo ? `Browser: ${browserInfo}` : '',
      error.digest ? `Error ID: ${error.digest}` : '',
      error.stack ? `Stack:\n${error.stack.split('\n').slice(0, 8).join('\n')}` : '',
    ].filter(Boolean);
    await writeTextToClipboard(lines.join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className='bg-base-200 flex min-h-screen flex-col'>
      {appService?.hasWindowBar && (
        <div
          ref={titlebarRef}
          className={clsx(
            'titlebar z-20 flex h-10 w-full shrink-0 items-center justify-end pe-3 ps-4 sm:h-[44px] sm:pe-4',
            isTrafficLightVisible && 'pl-16!',
          )}
        >
          <WindowButtons
            headerRef={titlebarRef}
            showMinimize={windowButtonVisible}
            showMaximize={windowButtonVisible}
            showClose={windowButtonVisible}
          />
        </div>
      )}
      <div className='hero flex-1 px-4 py-8'>
        <div className='rf-card w-full max-w-xl rounded-3xl p-6 text-center sm:p-8'>
          <div className='bg-error/10 text-error mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl'>
            <WarningCircle size={34} weight='duotone' />
          </div>

          <h1 className='text-base-content mb-2 text-2xl font-bold tracking-tight sm:text-3xl'>
            {_('Something went wrong')}
          </h1>

          <p className='text-base-content/65 mb-6 text-sm leading-relaxed'>
            {_('Something went wrong. Please try again or return to your library.')}
          </p>

          <div className='bg-base-200/75 border-base-content/10 mb-6 overflow-hidden rounded-2xl border p-4 text-start'>
            <div className='mb-2 flex items-center justify-between gap-2'>
              <h3 className='text-base-content text-xs font-bold uppercase tracking-wider'>
                {_('Error Details:')}
              </h3>
              <button
                type='button'
                onClick={() => void handleCopyDiagnostics()}
                className='btn btn-ghost btn-xs gap-1 rounded-full'
              >
                {copied ? <Check size={14} weight='bold' /> : <Copy size={14} />}
                <span>{copied ? _('Copied') : _('Copy Diagnostics')}</span>
              </button>
            </div>
            <p className='overflow-wrap-anywhere text-error w-full break-words font-mono text-xs'>
              {error.message}
            </p>
            {browserInfo && (
              <p className='overflow-wrap-anywhere text-base-content/70 mt-2 w-full break-words font-mono text-xs'>
                Browser: {browserInfo}
              </p>
            )}
            {error.stack && (
              <p className='overflow-wrap-anywhere text-base-content/60 mt-2 w-full whitespace-pre-wrap break-words font-mono text-[11px]'>
                {error.stack.split('\n').slice(0, 3).join('\n')}
              </p>
            )}
            {error.digest && (
              <p className='overflow-wrap-anywhere text-base-content/50 mt-2 w-full break-words text-xs'>
                Error ID: {error.digest}
              </p>
            )}
          </div>

          <div className='flex flex-col gap-3'>
            <button type='button' onClick={reset} className='btn btn-primary rounded-full'>
              <ArrowCounterClockwise size={18} />
              {_('Try Again')}
            </button>

            <div className='flex gap-3'>
              <button
                type='button'
                onClick={handleGoBack}
                className='btn btn-ghost border-base-content/10 flex-1 rounded-full border'
              >
                <ArrowLeft size={16} />
                {_('Go Back')}
              </button>

              <button
                type='button'
                onClick={handleGoHome}
                className='btn btn-ghost border-base-content/10 flex-1 rounded-full border'
              >
                <House size={16} />
                {_('Your Library')}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

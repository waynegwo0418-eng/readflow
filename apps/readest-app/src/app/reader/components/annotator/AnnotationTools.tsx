import type React from 'react';
import {
  BookBookmark,
  BookOpenText,
  Copy,
  Headphones,
  Highlighter,
  Image,
  Link,
  MagnifyingGlass,
  NotePencil,
  Plus,
  QrCode,
  Scan,
  ShareNetwork,
  Sparkle,
  Translate,
  Wrench,
} from '@/components/icons';
import { AnnotationToolType } from '@/types/annotator';
import { isSystemDictionarySupported } from '@/services/dictionaries/systemDictionary';
import { useSettingsStore } from '@/store/settingsStore';
import { stubTranslation as _ } from '@/utils/misc';

type AnnotationToolButton = {
  type: AnnotationToolType;
  label: string;
  tooltip: string;
  Icon: React.ElementType;
  quickAction?: boolean;
};

function createAnnotationToolButtons<T extends AnnotationToolType>(
  buttons: AnnotationToolType extends T
    ? {
        [K in T]: {
          type: K;
          label: string;
          tooltip: string;
          Icon: React.ElementType;
          quickAction?: boolean;
        };
      }[T][]
    : never,
): AnnotationToolButton[] {
  return buttons;
}

export const annotationToolButtons = createAnnotationToolButtons([
  {
    type: 'copy',
    label: _('Copy'),
    tooltip: _('Copy text after selection'),
    Icon: Copy,
    quickAction: true,
  },
  {
    type: 'copylink',
    label: _('Copy Link'),
    tooltip: _('Copy link to text after selection'),
    Icon: Link,
  },
  {
    type: 'highlight',
    label: _('Highlight'),
    tooltip: _('Highlight text after selection'),
    Icon: Highlighter,
    quickAction: true,
  },
  {
    type: 'annotate',
    label: _('Annotate'),
    tooltip: _('Annotate text after selection'),
    Icon: NotePencil,
  },
  {
    type: 'search',
    label: _('Search'),
    tooltip: _('Search text after selection'),
    Icon: MagnifyingGlass,
    quickAction: true,
  },
  {
    type: 'dictionary',
    label: _('Dictionary'),
    tooltip: _('Look up text in dictionary after selection'),
    Icon: BookOpenText,
    quickAction: true,
  },
  {
    type: 'contextdictionary',
    label: _('Context Dictionary'),
    tooltip: _('Look up text in the context dictionary after selection'),
    Icon: Sparkle,
  },
  {
    type: 'xray',
    label: _('X-Ray'),
    tooltip: _('Look up text in the X-Ray after selection'),
    Icon: Scan,
  },
  {
    type: 'systemdictionary',
    label: _('System Dictionary'),
    tooltip: _('Look up text in the system dictionary after selection'),
    Icon: BookBookmark,
    quickAction: true,
  },
  {
    type: 'vocabulary',
    label: _('Add to Vocabulary'),
    tooltip: _('Add the selected word to the vocabulary list'),
    Icon: Plus,
  },
  {
    type: 'translate',
    label: _('Translate'),
    tooltip: _('Translate text after selection'),
    Icon: Translate,
    quickAction: true,
  },
  {
    type: 'tts',
    label: _('Speak'),
    tooltip: _('Read text aloud after selection'),
    Icon: Headphones,
    quickAction: true,
  },
  {
    type: 'proofread',
    label: _('Proofread'),
    tooltip: _('Proofread text after selection'),
    Icon: Wrench,
  },
  {
    type: 'share',
    label: _('Share'),
    tooltip: _('Share text after selection'),
    Icon: ShareNetwork,
    quickAction: true,
  },
  {
    type: 'shareqr',
    label: _('Share as QR Code'),
    tooltip: _('Show a QR code for the selected text'),
    Icon: QrCode,
  },
  {
    type: 'quotecard',
    label: _('Quote Card'),
    tooltip: _('Create a quote card image from the selection'),
    Icon: Image,
  },
]);

export const annotationToolQuickActions = annotationToolButtons.filter(
  (button) => button.quickAction,
);

// The quick actions to offer here: System Dictionary needs the OS's (#8016),
// and Speak only appears when Read-Aloud (TTS) is enabled in Behavior settings.
export const getOfferedQuickActions = () => {
  const showTTSButton = !!useSettingsStore.getState().settings?.showTTSButton;
  return annotationToolQuickActions.filter(
    (button) =>
      (button.type !== 'systemdictionary' || isSystemDictionarySupported()) &&
      (button.type !== 'tts' || showTTSButton),
  );
};

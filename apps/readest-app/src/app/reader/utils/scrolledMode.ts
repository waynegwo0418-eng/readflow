import type { EnvConfigType } from '@/services/environment';
import type { ViewSettings } from '@/types/book';
import type { FoliateView } from '@/types/view';
import { getCurrentRendererLayout } from '@/hooks/useDuoPose';
import { applyPageTurnAttributes } from '@/app/reader/hooks/useCapturedTurn';
import { saveViewSettings } from '@/helpers/settings';
import { getStyles } from '@/utils/style';

export function applyScrolledModeChange(params: {
  envConfig: EnvConfigType;
  bookKey: string;
  nextScrolled: boolean;
  viewSettings: ViewSettings;
  view: FoliateView | null | undefined;
  isFixedLayout: boolean;
  setViewSettings: (key: string, viewSettings: ViewSettings) => void;
}): ViewSettings {
  const { envConfig, bookKey, nextScrolled, viewSettings, view, isFixedLayout, setViewSettings } =
    params;

  viewSettings.scrolled = nextScrolled;
  if (!nextScrolled) {
    viewSettings.webtoonMode = false;
  }
  const updated: ViewSettings = { ...viewSettings };

  view?.renderer.setAttribute('flow', nextScrolled ? 'scrolled' : 'paginated');
  view?.renderer.setAttribute(
    'max-inline-size',
    `${getCurrentRendererLayout(updated).maxInlineSize}px`,
  );
  view?.renderer.setStyles?.(getStyles(updated));
  if (view) {
    applyPageTurnAttributes(view, updated, isFixedLayout);
  }
  setViewSettings(bookKey, updated);
  void saveViewSettings(envConfig, bookKey, 'scrolled', nextScrolled, false, false);
  if (!nextScrolled && viewSettings.webtoonMode) {
    void saveViewSettings(envConfig, bookKey, 'webtoonMode', false, false, false);
  }
  return updated;
}

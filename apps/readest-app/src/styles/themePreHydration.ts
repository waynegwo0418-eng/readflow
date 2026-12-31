// Standalone inline script injected into <head> before hydration so the first
// painted frame matches the active light/dark/custom theme without white/dark flash.
export const THEME_PRE_HYDRATION_SCRIPT = `(() => {
  try {
    var builtinBg = {
      'default-light': '#F6F3EC', 'default-dark': '#141312',
      'oled-light': '#ffffff', 'oled-dark': '#000000',
      'gray-light': '#e0e0e0', 'gray-dark': '#444444',
      'sepia-light': '#f1e8d0', 'sepia-dark': '#342e25',
      'grass-light': '#d7dbbd', 'grass-dark': '#333627',
      'cherry-light': '#f0d1d5', 'cherry-dark': '#462f32',
      'sky-light': '#cedef5', 'sky-dark': '#282e47',
      'solarized-light': '#fdf6e3', 'solarized-dark': '#002b36',
      'gruvbox-light': '#fbf1c7', 'gruvbox-dark': '#282828',
      'nord-light': '#eceff4', 'nord-dark': '#2e3440',
      'contrast-light': '#ffffff', 'contrast-dark': '#000000',
      'sunset-light': '#fff7f0', 'sunset-dark': '#3c2b25'
    };
    var isReader = typeof location !== 'undefined' && location.pathname.indexOf('/reader') === 0;
    var mode = (isReader
      ? localStorage.getItem('themeMode')
      : (localStorage.getItem('libraryThemeMode') || localStorage.getItem('themeMode'))) || 'auto';
    var color = (isReader
      ? localStorage.getItem('themeColor')
      : (localStorage.getItem('libraryThemeColor') || localStorage.getItem('themeColor'))) || (window.__READEST_IS_EINK ? 'contrast' : 'default');
    var isDark = mode === 'dark'
      ? true
      : mode === 'light'
        ? false
        : mode === 'ambient'
          ? localStorage.getItem('ambientIsDarkMode') === 'true'
          : !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var themeKey = color + '-' + (isDark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', themeKey);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    var bg = builtinBg[themeKey] || '';
    var customRaw = localStorage.getItem('customThemes');
    if (customRaw) {
      var customList = JSON.parse(customRaw);
      if (Array.isArray(customList)) {
        for (var i = 0; i < customList.length; i++) {
          var t = customList[i];
          if (t && t.name === color) {
            var palette = isDark ? (t.colors && t.colors.dark) : (t.colors && t.colors.light);
            var customBg = palette && (palette.bg || palette['base-100']);
            if (customBg) {
              bg = customBg;
            }
            break;
          }
        }
      }
    }
    if (!bg) bg = isDark ? '#141312' : '#F6F3EC';
    document.documentElement.style.backgroundColor = bg;
    document.documentElement.dataset.prepaintBg = '1';
  } catch (_) {}
})();`;

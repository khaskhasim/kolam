(function attachTheme(window) {
  const STORAGE_KEY = 'iotpond-theme';
  const THEMES = ['dark', 'light'];

  function getStoredTheme() {
    try {
      const value = window.localStorage.getItem(STORAGE_KEY);
      return THEMES.includes(value) ? value : null;
    } catch (error) {
      return null;
    }
  }

  function getSystemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark';
  }

  function getResolvedTheme() {
    return getStoredTheme() || getSystemTheme();
  }

  function applyTheme(theme, persist = true) {
    const resolvedTheme = THEMES.includes(theme) ? theme : getResolvedTheme();
    document.documentElement.setAttribute('data-theme', resolvedTheme);
    document.documentElement.style.colorScheme = resolvedTheme;

    if (persist) {
      try {
        window.localStorage.setItem(STORAGE_KEY, resolvedTheme);
      } catch (error) {
        // abaikan kegagalan penyimpanan preferensi
      }
    }

    window.dispatchEvent(new window.CustomEvent('iotpond:themechange', {
      detail: { theme: resolvedTheme }
    }));

    return resolvedTheme;
  }

  function initializeThemeToggle(button, options = {}) {
    if (!button) return;

    const iconElement = options.iconElement || null;
    const labelElement = options.labelElement || null;
    const labels = options.labels || {
      dark: 'Mode Gelap',
      light: 'Mode Terang'
    };
    const icons = options.icons || {
      dark: '🌙',
      light: '☀️'
    };

    function render(theme) {
      const nextTheme = theme === 'dark' ? 'light' : 'dark';
      button.setAttribute('aria-label', `Aktifkan ${labels[nextTheme]}`);
      button.setAttribute('title', `Aktifkan ${labels[nextTheme]}`);
      button.dataset.theme = theme;

      if (iconElement) {
        iconElement.textContent = icons[theme];
      } else {
        button.textContent = icons[theme];
      }

      if (labelElement) {
        labelElement.textContent = labels[theme];
      }
    }

    render(getResolvedTheme());
    button.addEventListener('click', () => {
      const currentTheme = document.documentElement.getAttribute('data-theme') || getResolvedTheme();
      render(applyTheme(currentTheme === 'dark' ? 'light' : 'dark'));
    });

    window.addEventListener('iotpond:themechange', event => {
      render(event.detail?.theme || getResolvedTheme());
    });
  }

  window.IotPondTheme = {
    STORAGE_KEY,
    getResolvedTheme,
    applyTheme,
    initializeThemeToggle
  };
})(window);

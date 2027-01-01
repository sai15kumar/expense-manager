// Light, dark or the device's setting. Runs before the page is drawn, so the wrong colours never flash.
(() => {
  const KEY = 'expenseManager_theme';
  const device = window.matchMedia('(prefers-color-scheme: dark)');
  let choice = 'device';
  try { const saved = localStorage.getItem(KEY); if (saved === 'light' || saved === 'dark') choice = saved; } catch {}
  function apply() {
    const dark = choice === 'device' ? device.matches : choice === 'dark';
    document.documentElement.dataset.look = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#11141d' : '#f5f5f2');
  }
  device.addEventListener('change', apply);
  apply();
  window.appTheme = {
    get: () => choice,
    set(next) { choice = next; try { if (next === 'device') localStorage.removeItem(KEY); else localStorage.setItem(KEY, next); } catch {} apply(); },
  };
})();

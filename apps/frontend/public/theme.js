// Applies the saved light / dark mode and colour (preset or custom) before
// Angular starts (no flash); ThemeService keeps them in step afterwards.
// A file, not an inline script: the admin CSP only allows scripts from 'self'.
(function () {
  var mode = localStorage.getItem('theme') || 'system';
  var dark =
    mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  var root = document.documentElement;
  var color = localStorage.getItem('theme-color') || 'zinc';
  root.dataset.theme = color;
  // Custom colour: same tokens and readable text as ThemeService sets
  var hex = localStorage.getItem('theme-custom');
  if (color === 'custom' && /^#[0-9a-f]{6}$/i.test(hex || '')) {
    var l = [1, 3, 5].map(function (i) {
      return parseInt(hex.slice(i, i + 2), 16) / 255;
    });
    var fg =
      0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] > 0.6 ? 'oklch(0.205 0 0)' : 'oklch(0.985 0 0)';
    ['--primary', '--chart-1', '--sidebar-primary'].forEach(function (t) {
      root.style.setProperty(t, hex);
    });
    ['--primary-foreground', '--sidebar-primary-foreground'].forEach(function (t) {
      root.style.setProperty(t, fg);
    });
  }
})();

// Applies the saved light / dark theme before Angular starts (no flash).
// A file, not an inline script: the admin CSP only allows scripts from 'self'.
(function () {
  var mode = localStorage.getItem('theme') || 'system';
  var dark =
    mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();

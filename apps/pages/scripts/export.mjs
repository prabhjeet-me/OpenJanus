// Copies the prerendered pages into container/html, the layout nginx serves:
// `/404` -> 404.html, `/` -> index.html, styles -> /_openjanus/css/index.css.
// Scripts are removed: error pages must work without JavaScript, under any
// site's Content-Security-Policy, and when the upstream is down.
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const dist = new URL('../dist/pages/', import.meta.url);
const browser = new URL('browser/', dist);
const out = new URL('../../../container/html/', import.meta.url);

const { routes } = JSON.parse(await readFile(new URL('prerendered-routes.json', dist), 'utf8'));

// Rebuilt from scratch: a removed page must not survive
await rm(out, { recursive: true, force: true });
await mkdir(new URL('_openjanus/css/', out), { recursive: true });
await copyFile(new URL('index.css', browser), new URL('_openjanus/css/index.css', out));

for (const route of Object.keys(routes)) {
  const name = route.slice(1);
  const html = (
    await readFile(new URL(name ? `${name}/index.html` : 'index.html', browser), 'utf8')
  )
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>\s*/g, '')
    .replace(/<link rel="modulepreload"[^>]*>/g, '')
    .replace('href="index.css"', 'href="/_openjanus/css/index.css"')
    // Angular's empty placeholder comments (control flow anchors)
    .replace(/<!---->/g, '');
  await writeFile(new URL(`${name || 'index'}.html`, out), html);
}

console.log(`Exported ${Object.keys(routes).length} pages to container/html`);

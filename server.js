#!/usr/bin/env node
/*
 * One Node process serving the four exported templates under their sub-paths,
 * plus a small root page that links to each.
 */
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');

const app = express();
const SITE = path.join(__dirname, 'site');
const PORT = process.env.PORT || 10000;

const PREFIXES = [
  { slug: 'hotel', i18n: true, defaultLocale: 'en' },
  { slug: 'restaurant', i18n: false },
  { slug: 'design', i18n: true, defaultLocale: 'en' },
  { slug: 'landing', i18n: true, defaultLocale: 'en' },
];

app.disable('x-powered-by');
app.set('strict routing', true);

app.get('/', (_req, res) => {
  const page = path.join(SITE, 'index.html');
  if (!fs.existsSync(page)) return res.status(503).type('text/plain').send('Site is still building.');
  res.type('html').sendFile(page);
});

for (const p of PREFIXES) {
  const dir = path.join(SITE, p.slug);
  if (!fs.existsSync(dir)) {
    console.warn(`[warn] missing export for /${p.slug}`);
  }
  // Bare sub-path redirects to where that template actually starts. The trailing-slash
  // form is handled separately, and only for the i18n templates, so a request never
  // redirects to itself.
  const start = p.i18n ? `/${p.slug}/${p.defaultLocale}/` : `/${p.slug}/`;
  app.get(`/${p.slug}`, (_req, res) => res.redirect(302, start));
  if (p.i18n) {
    app.get(`/${p.slug}/`, (_req, res) => res.redirect(302, start));
  }
  app.use(
    `/${p.slug}`,
    express.static(dir, {
      index: ['index.html'],
      extensions: ['html'],
      redirect: true,
      maxAge: '1h',
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      },
    })
  );
}

app.get('/healthz', (_req, res) => res.json({ ok: true, prefixes: PREFIXES.map((p) => p.slug) }));

app.use((req, res) => {
  res.status(404).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Not found</title>
<style>body{background:#0b0b0c;color:#f2efe9;font-family:ui-sans-serif,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}
main{text-align:center;padding:24px}a{color:#b9b4a9;margin:0 8px}</style></head>
<body><main><h1 style="font-weight:300">404</h1>
<p style="color:#a8a29a">No page at <code>${req.path.replace(/[<>&"]/g, '')}</code>.</p>
<p><a href="/">All templates</a>${PREFIXES.map((p) => `<a href="/${p.slug}/">${p.slug}</a>`).join('')}</p></main></body></html>`);
});

app.listen(PORT, () => console.log(`showcase listening on ${PORT}`));

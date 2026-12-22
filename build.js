#!/usr/bin/env node
/*
 * Builds the four free StudioMeyer Next.js templates and assembles them into
 * ./site, one sub-path per template. Each template stays MIT-licensed and is
 * cloned from its own public repository at build time; nothing is rewritten
 * beyond the minimum needed to serve it under a sub-path.
 */
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const WORK = path.join(ROOT, '.work');
const SITE = path.join(ROOT, 'site');

const TEMPLATES = [
  {
    slug: 'hotel',
    name: 'Hotel',
    blurb: 'Luxury boutique hotel template — Can Serena, Mallorca. Rooms, wellness, dining, experiences, booking widget. English / German / Spanish.',
    repo: 'https://github.com/studiomeyer-ai/hotel-template.git',
    i18n: true,
    extraInstallArgs: [],
  },
  {
    slug: 'restaurant',
    name: 'Restaurant',
    blurb: 'Restaurant template with menu, story and reservation sections.',
    repo: 'https://github.com/studiomeyer-ai/restaurant-template.git',
    i18n: false,
    extraInstallArgs: [],
  },
  {
    slug: 'design',
    name: 'Design',
    blurb: 'Design studio template with animated sections and a dark editorial look. English / German / Spanish.',
    repo: 'https://github.com/studiomeyer-ai/design-template.git',
    i18n: true,
    extraInstallArgs: ['--legacy-peer-deps'],
  },
  {
    slug: 'landing',
    name: 'Landing',
    blurb: 'Free landing page template with scroll animations. English / German / Spanish.',
    repo: 'https://github.com/studiomeyer-ai/free-landing-template.git',
    i18n: true,
    extraInstallArgs: [],
  },
];

function run(cmd, cwd) {
  console.log(`\n$ ${cmd}   (${cwd})`);
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', CI: '1' } });
}

function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
  console.log(`patched ${path.relative(ROOT, file)}`);
}

function rm(file) {
  fs.rmSync(file, { recursive: true, force: true });
  console.log(`removed ${path.relative(ROOT, file)}`);
}

function forceStatic(dir) {
  for (const base of ['app', 'src/app'].map((p) => path.join(dir, p))) {
    if (!fs.existsSync(base)) continue;
    for (const name of ['robots.ts', 'sitemap.ts']) {
      const file = path.join(base, name);
      if (!fs.existsSync(file)) continue;
      const src = fs.readFileSync(file, 'utf8');
      if (src.includes('force-static')) continue;
      fs.writeFileSync(file, "export const dynamic = 'force-static';\n" + src);
      console.log(`forced static: ${path.relative(ROOT, file)}`);
    }
  }
}



// A few templates reference icons they never shipped (favicon.ico, icon.png,
// apple-touch-icon.png). A browser requests those, so a missing file is a 404 in
// the network log. Write a valid placeholder when the export has no such file.
function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function makePng(size, rgb) {
  const zlib = require('node:zlib');
  const stride = size * 3 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * stride + 1 + x * 3;
      raw[i] = rgb[0];
      raw[i + 1] = rgb[1];
      raw[i + 2] = rgb[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeIco(png32) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry[0] = 32;
  entry[1] = 32;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png32.length, 8);
  entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, png32]);
}

function ensureIcons(dir) {
  const rgb = [17, 17, 17];
  const wanted = [
    ['favicon.ico', () => makeIco(makePng(32, rgb))],
    ['icon.png', () => makePng(512, rgb)],
    ['apple-touch-icon.png', () => makePng(180, rgb)],
  ];
  for (const [name, make] of wanted) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) continue;
    fs.writeFileSync(file, make());
    console.log('placeholder icon: ' + path.basename(path.dirname(dir)) + '/' + name);
  }
}

// Static export only prefixes Next's own URLs with the basePath. Plain <img src="/x">,
// srcset candidates, url(/x) in CSS and inline styles keep pointing at the origin root,
// so after export we rewrite every root-absolute reference that matches a file this
// template actually ships. External URLs, anchors and page routes are left alone.
function rewriteAssets(dir, slug) {
  const files = new Set();
  const exts = new Set(['.html', '.css', '.js', '.json', '.webmanifest', '.xml', '.txt', '.svg']);
  (function walk(d, rel) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else files.add(r);
    }
  })(dir, '');

  let refs = 0;
  let changedFiles = 0;

  (function walk(d, rel) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { walk(full, rel ? rel + '/' + e.name : e.name); continue; }
      if (!exts.has(path.extname(e.name).toLowerCase())) continue;

      const orig = fs.readFileSync(full, 'utf8');
      let out = orig;

      out = out.replace(/(["'( ,])\/(?!\/)([A-Za-z0-9_\-./%~]+)/g, (m, pre, relPath) => {
        const clean = relPath.replace(/[.,;:]+$/, '');
        let decoded = clean;
        try { decoded = decodeURIComponent(clean); } catch (_) {}
        if (!files.has(clean) && !files.has(decoded)) return m;
        refs++;
        return pre + '/' + slug + '/' + clean;
      });

      out = out.replace(/(\\\/)(?!\/)([A-Za-z0-9_\-./%~]+)/g, (m, pre, relPath) => {
        const clean = relPath.replace(/[.,;:]+$/, '');
        let decoded = clean;
        try { decoded = decodeURIComponent(clean); } catch (_) {}
        if (!files.has(clean) && !files.has(decoded)) return m;
        refs++;
        return '\\/' + slug + '/' + clean;
      });

      if (out !== orig) {
        fs.writeFileSync(full, out);
        changedFiles++;
      }
    }
  })(dir, '');

  console.log(`asset rewrite (${slug}): ${refs} references in ${changedFiles} files`);
}

function configFor(slug) {
  const common = `  output: 'export',
  basePath: '/${slug}',
  trailingSlash: true,
  images: {
    unoptimized: true,
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: 'images.pexels.com' },
      { protocol: 'https', hostname: 'cdn.pixabay.com' },
    ],
  },`;
  return { common };
}

function patchHotel(dir) {
  rm(path.join(dir, 'src/middleware.ts'));
  const { common } = configFor('hotel');
  write(
    path.join(dir, 'next.config.ts'),
    `import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
${common}
};

export default withNextIntl(nextConfig);
`
  );
}

function patchRestaurant(dir) {
  const { common } = configFor('restaurant');
  write(
    path.join(dir, 'next.config.js'),
    `/** @type {import('next').NextConfig} */
const nextConfig = {
${common}
  reactStrictMode: true,
};

module.exports = nextConfig;
`
  );
}

function patchDesign(dir) {
  rm(path.join(dir, 'middleware.ts'));
  rm(path.join(dir, 'app/api'));
  rm(path.join(dir, 'app/llms.txt'));
  const layoutFile = path.join(dir, 'app/[locale]/layout.tsx');
  if (fs.existsSync(layoutFile)) {
    let src = fs.readFileSync(layoutFile, 'utf8');
    src = src.replace(
      "import { getTranslations } from 'next-intl/server';",
      "import { getTranslations, setRequestLocale } from 'next-intl/server';"
    );
    src = src.replace(
      '  const messages = await getMessages();',
      '  setRequestLocale(locale);\n  const messages = await getMessages({ locale });'
    );
    fs.writeFileSync(layoutFile, src);
    console.log('patched app/[locale]/layout.tsx for static rendering');
  }
  const { common } = configFor('design');
  write(
    path.join(dir, 'next.config.ts'),
    `import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
${common}
};

export default withNextIntl(nextConfig);
`
  );
}

function patchLanding(dir) {
  rm(path.join(dir, 'src/middleware.ts'));
  const { common } = configFor('landing');
  write(
    path.join(dir, 'next.config.mjs'),
    `import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
${common}
  reactStrictMode: true,
};

export default withNextIntl(nextConfig);
`
  );
  if (fs.existsSync(path.join(dir, 'next.config.ts'))) rm(path.join(dir, 'next.config.ts'));
  const demoBanner = path.join(dir, 'src/components/DemoBanner.tsx');
  if (!fs.existsSync(demoBanner)) {
    write(
      demoBanner,
      "'use client';\n\n// The published landing template imports this component but does not ship it.\n// It only renders when DEMO_MODE is on, so it renders nothing by default.\ntype DemoBannerProps = { templateName?: string; buyUrl?: string };\n\nexport function DemoBanner(_props: DemoBannerProps) {\n  return null;\n}\n"
    );
  }
  if (fs.existsSync(path.join(dir, 'next.config.js'))) rm(path.join(dir, 'next.config.js'));
}

const PATCHERS = { hotel: patchHotel, restaurant: patchRestaurant, design: patchDesign, landing: patchLanding };

function rootPage(built) {
  const cards = built
    .map(
      (t) => `      <a class="card" href="/${t.slug}/">
        <span class="num">0${built.indexOf(t) + 1}</span>
        <h2>${t.name}</h2>
        <p>${t.blurb}</p>
        <span class="go">Open /${t.slug}/ &rarr;</span>
      </a>`
    )
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>StudioMeyer free templates — live showcase</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b0b0c; color: #f2efe9; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  main { max-width: 1080px; margin: 0 auto; padding: 72px 24px 96px; }
  h1 { font-size: clamp(2rem, 5vw, 3.2rem); font-weight: 300; letter-spacing: -0.02em; margin: 0 0 12px; }
  .lede { color: #a8a29a; font-size: 1.05rem; line-height: 1.6; max-width: 60ch; margin: 0 0 56px; }
  .grid { display: grid; gap: 20px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
  .card { display: block; padding: 28px 24px 24px; border: 1px solid #26262a; border-radius: 14px; background: #121214; text-decoration: none; color: inherit; transition: border-color .2s ease, transform .2s ease; }
  .card:hover { border-color: #4a4a52; transform: translateY(-2px); }
  .num { display: block; color: #6b6b74; font-size: .8rem; letter-spacing: .18em; margin-bottom: 18px; }
  h2 { font-size: 1.35rem; font-weight: 400; margin: 0 0 10px; }
  .card p { color: #a8a29a; font-size: .92rem; line-height: 1.55; margin: 0 0 20px; }
  .go { color: #e8e3d8; font-size: .88rem; }
  footer { margin-top: 64px; padding-top: 24px; border-top: 1px solid #26262a; color: #7c7c84; font-size: .85rem; line-height: 1.7; }
  footer a { color: #b9b4a9; }
</style>
</head>
<body>
<main>
  <h1>Four free templates, one live site</h1>
  <p class="lede">Each template runs on its own sub-path from a single Node process. Every one is the unmodified StudioMeyer template apart from the base path and static-export settings needed to host it here. Demo content ships with the templates; all of it is fictional.</p>
  <div class="grid">
${cards}
  </div>
  <footer>
    Templates by <a href="https://studiomeyer.io" rel="noopener">StudioMeyer</a>, MIT licensed. Source: <a href="https://github.com/studiomeyer-ai" rel="noopener">github.com/studiomeyer-ai</a>.
    Hotel template forked to <a href="https://github.com/misa-ai-a/hotel-template" rel="noopener">misa-ai-a/hotel-template</a>.
  </footer>
</main>
</body>
</html>
`;
}

function main() {
  fs.rmSync(SITE, { recursive: true, force: true });
  fs.mkdirSync(SITE, { recursive: true });
  fs.mkdirSync(WORK, { recursive: true });

  const only = process.env.ONLY ? process.env.ONLY.split(',').map((x) => x.trim()) : null;
  const targets = only ? TEMPLATES.filter((t) => only.includes(t.slug)) : TEMPLATES;
  const built = [];
  const failed = [];

  for (const t of targets) {
    const dir = path.join(WORK, t.slug);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      run(`git clone --depth 1 ${t.repo} ${JSON.stringify(dir)}`, WORK);
      PATCHERS[t.slug](dir);
      forceStatic(dir);
      run(`npm install --no-audit --no-fund ${t.extraInstallArgs.join(' ')}`.trim(), dir);
      if (t.slug === 'hotel') {
        run('npm run build -- --webpack', dir);
      } else {
        run('npm run build', dir);
      }
      const out = path.join(dir, 'out');
      if (!fs.existsSync(out)) throw new Error('no out/ directory after build');
      fs.cpSync(out, path.join(SITE, t.slug), { recursive: true });
      ensureIcons(path.join(SITE, t.slug));
      rewriteAssets(path.join(SITE, t.slug), t.slug);
      const license = path.join(dir, 'LICENSE');
      if (fs.existsSync(license)) fs.copyFileSync(license, path.join(SITE, t.slug, 'LICENSE'));
      built.push(t);
      console.log(`\n=== ${t.slug} built ===`);
    } catch (err) {
      console.error(`\n!!! ${t.slug} failed: ${err.message}`);
      failed.push({ slug: t.slug, message: err.message });
    }
  }

  fs.writeFileSync(path.join(SITE, 'index.html'), rootPage(built.length ? built : TEMPLATES));
  fs.writeFileSync(
    path.join(ROOT, 'build-report.json'),
    JSON.stringify({ built: built.map((t) => t.slug), failed }, null, 2)
  );

  console.log(`\nbuilt: ${built.map((t) => t.slug).join(', ') || 'none'}`);
  if (failed.length) console.error(`failed: ${failed.map((f) => f.slug).join(', ')}`);
  if (!built.length) process.exit(1);
}

main();

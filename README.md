# StudioMeyer template showcase

Four free, MIT-licensed Next.js templates by [StudioMeyer](https://studiomeyer.io), served from a single Node process on a single host, each under its own sub-path:

| Path | Template | Upstream |
| --- | --- | --- |
| `/hotel/` | Hotel (Can Serena, Mallorca) | [studiomeyer-ai/hotel-template](https://github.com/studiomeyer-ai/hotel-template) |
| `/restaurant/` | Restaurant | [studiomeyer-ai/restaurant-template](https://github.com/studiomeyer-ai/restaurant-template) |
| `/design/` | Design studio | [studiomeyer-ai/design-template](https://github.com/studiomeyer-ai/design-template) |
| `/landing/` | Landing page | [studiomeyer-ai/free-landing-template](https://github.com/studiomeyer-ai/free-landing-template) |

The root page (`/`) links to all four.

## How it works

`build.js` clones each template's public repository, applies the minimum change needed to serve it under a sub-path (static export, `basePath`, `trailingSlash`, unoptimized images, middleware removed because static export has none), runs `npm install && npm run build`, and copies each `out/` directory into `site/<slug>/`. Each template's `LICENSE` is copied alongside its export.

`server.js` is an Express static server that mounts each export at its sub-path, redirects the bare sub-path to the default locale, and serves the generated root page.

## Local run

```bash
npm install
node build.js      # clones + builds all four into ./site
node server.js     # http://localhost:10000
```

On Render the build command is `node build.js` and the start command is `node server.js` (`render.yaml` describes the service).

## Attribution

All four templates are the work of StudioMeyer and remain MIT licensed. This repository only adds the build/serve glue; the templates themselves are used as published, with demo content unchanged.

# Game Shelf API search (pre-integration build)

## Included files
- `app.js`, `index.html`, `styles.css`: replace the corresponding three files in the GitHub Pages repository.
- `cloudflare-worker.js`: Worker source; **do not upload this as a public static file to GitHub Pages**. It is deployed separately to Cloudflare later.

## Current status
The PWA search UI is added, but `API_PROXY_URL` in `app.js` is intentionally blank. Search remains disabled until the Cloudflare Worker has been deployed and its URL is configured. No API key or secret is included in these files.

## Planned Worker secrets
- `TWITCH_CLIENT_ID`
- `TWITCH_CLIENT_SECRET`

Use Cloudflare Worker Secrets for both values. Never put them in `app.js`, `index.html`, `styles.css`, or a public GitHub repository.

## Important data-quality limitation
IGDB is a global catalogue. Japanese regional release dates, Japanese package variants, and Japan-specific box art are not guaranteed. Candidate data is copied into the editor for review; the user must confirm the platform and fields before saving. This initial build does not auto-save search results and does not download a cover image automatically.

## API implementation
Worker endpoint: `GET /api/search?q=<title>`. It returns up to 20 IGDB candidates. CORS is currently open (`*`) for the initial personal PWA integration; before broad/public use, restrict `Access-Control-Allow-Origin` to the exact GitHub Pages origin.

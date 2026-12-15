# Pinterest access and daily Pin publishing

The repository supports a **single Nook & Proper Pinterest account**. It does not create Pinterest Pins until the Pinterest app has production write access, that account has authorized the app, and the GitHub publisher secrets are configured.

## Pinterest app approval requirements

Pinterest's Trial access previously returned code 29 when the app called `POST /v5/pins`. Trial access is not enough to publish Pins to the real account. In the Pinterest developer portal, request production/Standard access and enable the `pins:write` scope. The authorization flow requests:

- `pins:write` — create Pins
- `boards:read` — list destination boards
- `boards:write` — create a board when needed

Pinterest must permit these scopes for the app. Asking for a scope in code does not grant it.

## Vercel setup

Set these environment variables on the production Vercel deployment:

- `PINTEREST_APP_ID`
- `PINTEREST_APP_SECRET`
- `PINTEREST_REDIRECT_URI` = `https://nookandproper.vercel.app/api/pinterest/callback`
- `PINTEREST_OAUTH_SCOPES` (optional; defaults to the scopes listed above, comma-separated)
- `NP_API_KEY` (existing private key used to protect the site's Pinterest API endpoints)
- `PINTEREST_REFRESH_TOKEN` (added after the one-time OAuth connection below)

The exact redirect URI must also be registered in the Pinterest developer app settings. Keep all secrets in Vercel; never add them to Git or send them in chat.

## Connect the account once

1. Deploy this code to the production Vercel site.
2. Visit `https://nookandproper.vercel.app/api/pinterest/connect` over HTTPS.
3. Enter the `NP_API_KEY` in the form. After it is accepted, select the visible **Open Pinterest authorization** button; the route creates the signed OAuth `state` and shows the Pinterest consent page link.
4. Review and approve the permissions on Pinterest.
5. Pinterest returns to `/api/pinterest/callback`. The callback validates the signed state and exchanges the authorization code.
6. Copy the one-time refresh token into Vercel as `PINTEREST_REFRESH_TOKEN`, then redeploy.

The callback displays a sensitive refresh token once because this project does not currently have a token vault/database to persist it. Do not record, screenshot, or share that callback page. The consent screen itself can be screen-recorded for an app review, but stop recording before the callback page loads.

## Daily Pinterest publisher

`.github/workflows/pinterest-daily.yml` runs daily at 20:00 Abu Dhabi time and can also be started manually from GitHub Actions. It reads newly added entries in `content/feed.json`, posts up to three Pins to the configured board, and commits returned Pin IDs to `content/pinterest-published.json` to avoid reposting successful items.

Before enabling the workflow, add these **GitHub Actions secrets**:

- `NP_API_KEY` — must match the Vercel `NP_API_KEY`
- `PINTEREST_BOARD_ID` — the destination board's ID

The first run intentionally records the existing feed as a baseline and does not publish historical entries. Subsequent runs publish newly added feed posts. It does not generate content or images; existing site content-generation/publishing must add entries and images first. Pinterest Pins link to the Nook & Proper article page (`/p/<slug>`), not directly to Amazon. The article contains the tagged Amazon link and affiliate disclosure.

## App-review demo recording

The checked-in `nook-and-proper-pinterest-demo.mp4` is an older code walkthrough. `demo/nook-and-proper-pinterest-upgrade-draft.mp4` adds narration and an explicit placeholder, but is **not submission-ready** until the placeholder is replaced with a real Pinterest consent-screen recording. Follow `demo/README.md` for the safe recording steps. Never record the callback page or any token. Production Pin creation cannot be demonstrated until Pinterest grants the app `pins:write`/production access.

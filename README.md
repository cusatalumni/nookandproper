# Kada Finds — pin blog

Static affiliate site. `build.py` renders `content/` into `out/`, which Vercel serves.

## How it fits together

| File | Job |
|---|---|
| `content/site.json` | brand, tag, the five category articles |
| `content/queue.json` | the 20-product queue: headline, price, spec, image, link, status |
| `content/feed.json` | the daily posts shown under each category |
| `pin_factory.py` | composites a 1000×1500 pin from a product photo (no image credits) |
| `daily.py` | `--plan` / `--run` / `--post` — the daily rotation |
| `add_post.py` | appends one daily blog post |
| `build.py` | renders `out/index.html` |
| `pinterest_publish.py` | publishes newly added feed posts to Pinterest, linking to their site pages |
| `api/pinterest/connect.js` | starts the single-account Pinterest OAuth flow |
| `.github/workflows/pinterest-daily.yml` | scheduled daily Pinterest publisher |
| `out/` | **the deployed site** — commit this |

## Deploy (Vercel via GitHub)

1. Create the GitHub repo, push this folder.
2. Vercel → Add New → Project → import the repo.
3. Framework preset: **Other**. Build command: **empty**. Output directory: **out**.
4. Deploy. Every push to `main` redeploys automatically.

## Daily run

```
python3 daily.py --post      # today's 3 pins (marks them posted)
python3 add_post.py ...      # one blog paragraph per pin
python3 build.py             # rebuild out/
git add -A && git commit -m "daily pins" && git push
```

## Pinterest publishing

See [`pinterest-app-access.md`](pinterest-app-access.md) for production-access prerequisites and setup. Pinterest publishing requires the Pinterest app to have production `pins:write` permission, the account's refresh token stored in Vercel, and `NP_API_KEY` plus `PINTEREST_BOARD_ID` configured as GitHub Actions secrets. The first scheduled publisher run baselines existing feed posts; only newly added posts are sent to Pinterest. Pins link to the matching Nook & Proper product page, which contains the Amazon affiliate link and disclosure.

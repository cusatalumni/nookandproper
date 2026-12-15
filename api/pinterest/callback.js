// Pinterest OAuth callback for the single account this site publishes to.
// A valid, signed state cookie is required. The refresh token is shown only to the
// admin who started the flow so it can be copied into Vercel's secret env settings.
import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "np_pinterest_oauth";

function secureHeaders(res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>\"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[ch]);
}

function queryValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function cookieValue(req, name) {
  const raw = String(req.headers.cookie || "");
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

function same(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}

function page(res, status, title, body) {
  secureHeaders(res);
  return res.status(status).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:720px;margin:9vh auto;padding:0 22px;color:#241f1b;background:#faf6f0}h1{font:600 32px Georgia,serif}.box{background:#fffdfa;border:1px solid #e6dcd0;border-radius:16px;padding:24px}p{color:#6d635a}textarea{box-sizing:border-box;width:100%;height:112px;padding:12px;border:1px solid #cfc2b5;border-radius:8px;font:13px/1.5 ui-monospace,monospace;word-break:break-all}button{margin-top:12px;padding:12px 22px;border:0;border-radius:24px;background:#a8593c;color:white;font:inherit;font-weight:700;cursor:pointer}.warning{color:#8b2f1c;font-weight:700}</style>
<main><h1>${escapeHtml(title)}</h1><div class="box">${body}</div></main></html>`);
}

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).send("GET only");
  const state = String(queryValue(req.query.state) || "");
  const cookie = cookieValue(req, COOKIE);
  const [cookieState, signature] = cookie.split(".");
  const appSecret = process.env.PINTEREST_APP_SECRET;
  if (!appSecret || !state || !cookieState || !signature || !same(state, cookieState)) {
    res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/api/pinterest/callback; Max-Age=0`);
    return page(res, 400, "Pinterest connection not verified", "<p>The OAuth state check failed or expired. Start again from the private Connect Pinterest page.</p>");
  }
  const expected = createHmac("sha256", appSecret).update(state).digest("hex");
  if (!same(signature, expected)) {
    res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/api/pinterest/callback; Max-Age=0`);
    return page(res, 400, "Pinterest connection not verified", "<p>The OAuth state check failed. Start again from the private Connect Pinterest page.</p>");
  }
  res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/api/pinterest/callback; Max-Age=0`);

  const error = queryValue(req.query.error);
  if (error) return page(res, 400, "Pinterest authorization not completed", "<p>Authorization was declined or cancelled. No token was saved. You can close this page and try again.</p>");
  const code = queryValue(req.query.code);
  if (!code) return page(res, 400, "Pinterest authorization incomplete", "<p>Pinterest did not return an authorization code. Start again from the private Connect Pinterest page.</p>");

  const appId = process.env.PINTEREST_APP_ID;
  const redirectUri = process.env.PINTEREST_REDIRECT_URI;
  if (!appId || !appSecret || !redirectUri) {
    return page(res, 500, "Pinterest setup incomplete", "<p>Set PINTEREST_APP_ID, PINTEREST_APP_SECRET, and PINTEREST_REDIRECT_URI in Vercel, then redeploy.</p>");
  }

  try {
    const response = await fetch("https://api.pinterest.com/v5/oauth/token", {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${appId}:${appSecret}`).toString("base64"),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ grant_type: "authorization_code", code: String(code), redirect_uri: redirectUri }),
    });
    const result = await response.json();
    if (!response.ok || !result.refresh_token) {
      return page(res, 400, "Pinterest token exchange failed", `<p>Pinterest rejected the authorization-code exchange (HTTP ${response.status}). Check that the Vercel redirect URI exactly matches the Pinterest app settings, and that the requested scopes are enabled.</p>`);
    }

    const token = escapeHtml(result.refresh_token);
    const markup = `<p>Authorization succeeded. Copy the refresh token below into the Vercel environment variable <b>PINTEREST_REFRESH_TOKEN</b>, then redeploy. The app does not store it in the repository.</p><p class="warning">Treat this value as a password. Do not record, screenshot, or share this page.</p><textarea id="refresh" readonly spellcheck="false">${token}</textarea><br><button type="button" onclick="navigator.clipboard.writeText(document.getElementById('refresh').value).then(()=>this.textContent='Copied')">Copy refresh token</button><p>After storing it in Vercel, remove this page from your browser history.</p>`;
    return page(res, 200, "Pinterest authorization complete", markup);
  } catch (e) {
    return page(res, 500, "Pinterest connection failed", `<p>The token exchange could not be completed: ${escapeHtml(e.message || e)}. Try again later.</p>`);
  }
}

// Admin-only OAuth starter for the site's single Pinterest publishing account.
// The refresh token is still copied into Vercel env vars after consent; it is never
// written to the repository or sent to a third-party service.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const DEFAULT_SCOPES = ["boards:read", "boards:write", "pins:write"];
const COOKIE = "np_pinterest_oauth";

function secureHeaders(res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
}

function signedState(state, secret) {
  return createHmac("sha256", secret).update(state).digest("hex");
}

function equal(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  return left.length === right.length && timingSafeEqual(left, right);
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = typeof req.body === "string" ? req.body : "";
  if (!raw) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) throw new Error("request body too large");
      chunks.push(chunk);
    }
    raw = Buffer.concat(chunks).toString("utf8");
  }
  const type = String(req.headers["content-type"] || "");
  if (type.includes("application/json")) return JSON.parse(raw || "{}");
  return Object.fromEntries(new URLSearchParams(raw));
}

function setupPage(res, message = "") {
  secureHeaders(res);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(200).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect Pinterest · Nook &amp; Proper</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:620px;margin:9vh auto;padding:0 22px;color:#241f1b;background:#faf6f0}h1{font:600 34px Georgia,serif}p{color:#6d635a}.box{background:#fffdfa;border:1px solid #e6dcd0;border-radius:16px;padding:24px}label{display:block;font-weight:650;margin:18px 0 6px}input{box-sizing:border-box;width:100%;padding:13px;border:1px solid #cfc2b5;border-radius:8px;font:inherit}button,.button{display:inline-block;margin-top:18px;padding:12px 22px;border:0;border-radius:24px;background:#a8593c;color:white;font:inherit;font-weight:700;text-decoration:none;cursor:pointer}.note{font-size:14px}</style>
<main><h1>Connect Pinterest</h1><div class="box"><p>This one-time setup connects the Nook &amp; Proper publisher to the Pinterest account you authorize. Pinterest will show the requested permissions before approval.</p>${message ? `<p role="alert"><b>${message}</b></p>` : ""}<form method="post" action="/api/pinterest/connect"><label for="api_key">Publisher admin key</label><input id="api_key" name="api_key" type="password" autocomplete="current-password" required><p class="note">Enter the existing NP_API_KEY from your private Vercel project settings. It is checked by this site and is not sent to Pinterest. Never paste it into chat or record it.</p><button type="submit">Continue to Pinterest</button></form></div></main></html>`);
}

function continuePage(res, authorizationUrl) {
  secureHeaders(res);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  const href = authorizationUrl.replace(/&/g, "&amp;").replace(/\"/g, "&quot;");
  return res.status(200).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Continue to Pinterest</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:620px;margin:9vh auto;padding:0 22px;color:#241f1b;background:#faf6f0}h1{font:600 34px Georgia,serif}p{color:#6d635a}.box{background:#fffdfa;border:1px solid #e6dcd0;border-radius:16px;padding:24px}.button{display:inline-block;margin-top:12px;padding:12px 22px;border-radius:24px;background:#a8593c;color:white;font-weight:700;text-decoration:none}</style>
<main><h1>Continue to Pinterest</h1><div class="box"><p>Your admin key was accepted. The signed OAuth state is ready. Select the button below to open Pinterest and review its consent screen.</p><a class="button" href="${href}">Open Pinterest authorization</a><p>If you do not continue within 10 minutes, restart from the Connect Pinterest page.</p></div></main></html>`);
}

export default async function handler(req, res) {
  secureHeaders(res);
  if (req.method === "GET") return setupPage(res);
  if (req.method !== "POST") return res.status(405).send("Method not allowed");

  const appId = process.env.PINTEREST_APP_ID;
  const appSecret = process.env.PINTEREST_APP_SECRET;
  const adminKey = process.env.NP_API_KEY;
  const redirectUri = process.env.PINTEREST_REDIRECT_URI;
  if (!appId || !appSecret || !adminKey || !redirectUri) {
    return res.status(500).send("Pinterest OAuth setup is incomplete. Set PINTEREST_APP_ID, PINTEREST_APP_SECRET, NP_API_KEY, and PINTEREST_REDIRECT_URI in Vercel.");
  }

  let body;
  try {
    body = await readBody(req);
  } catch {
    return res.status(400).send("Invalid request body");
  }
  if (!equal(body.api_key, adminKey)) return res.status(401).send("Admin key not accepted");

  let redirect;
  try {
    redirect = new URL(redirectUri);
  } catch {
    return setupPage(res, "PINTEREST_REDIRECT_URI is not a valid URL. Check the Vercel setting.");
  }
  const requestHost = String(req.headers.host || "").toLowerCase();
  if (redirect.protocol !== "https:" || (requestHost && redirect.host.toLowerCase() !== requestHost)) {
    return setupPage(res, "The Vercel site you opened does not match PINTEREST_REDIRECT_URI. Start from the production nookandproper.vercel.app URL, and make the Pinterest and Vercel redirect URIs match exactly.");
  }

  const state = randomBytes(32).toString("hex");
  const signature = signedState(state, appSecret);
  res.setHeader("Set-Cookie", `${COOKIE}=${state}.${signature}; HttpOnly; Secure; SameSite=Lax; Path=/api/pinterest/callback; Max-Age=600`);

  const scopes = (process.env.PINTEREST_OAUTH_SCOPES || DEFAULT_SCOPES.join(","))
    .split(",").map((s) => s.trim()).filter(Boolean);
  const authorize = new URL("https://www.pinterest.com/oauth/");
  authorize.searchParams.set("client_id", appId);
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", scopes.join(","));
  authorize.searchParams.set("state", state);
  return continuePage(res, authorize.toString());
}

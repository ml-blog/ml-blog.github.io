// ML Blog GitHub 로그인 도우미 (Cloudflare Worker)
// 사이트(/auth)가 GitHub 에서 받은 로그인 코드를 보내면, GitHub App 비밀키로 접근 토큰과 바꿔 돌려준다.
// 비밀키는 공개 사이트에 둘 수 없고 GitHub 는 브라우저에서 바로 바꾸는 것을 막아 두어서 이 작은 서버가 필요하다.
//  - POST { code, redirect_uri }  → 새 로그인
//  - POST { refresh_token }       → 8시간마다 끝나는 토큰을 다시 받기
//  - GET /town (WebSocket)        → 마을 실시간 방: 같이 접속한 사람 보기, 연구실 메모 (town.js)
// 설정: wrangler.toml 의 GITHUB_CLIENT_ID·ALLOWED_ORIGINS, 비밀키는 `wrangler secret put GITHUB_CLIENT_SECRET`
// 배포 방법은 auth-worker/README.md

export { TownRoom } from "./town.js";

const KEEP = ["access_token", "expires_in", "refresh_token", "refresh_token_expires_in", "token_type", "scope", "error", "error_description"];

export default {
  async fetch(req, env) {
    const allowed = String(env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const origin = req.headers.get("Origin") ?? "";
    // 우리 사이트에서 온 요청만 받는다
    if (!allowed.includes(origin)) return new Response("forbidden", { status: 403 });
    // 마을 실시간 방: 마을은 하나라 늘 같은 방으로 보낸다
    if (new URL(req.url).pathname === "/town") {
      if (req.headers.get("Upgrade") !== "websocket") return new Response("websocket only", { status: 426 });
      return env.TOWN.get(env.TOWN.idFromName("town")).fetch(req);
    }
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return new Response("method not allowed", { status: 405, headers: cors });

    const body = await req.json().catch(() => ({}));
    const params = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET });
    if (typeof body.code === "string" && body.code) {
      params.set("code", body.code);
      if (typeof body.redirect_uri === "string") params.set("redirect_uri", body.redirect_uri);
    } else if (typeof body.refresh_token === "string" && body.refresh_token) {
      params.set("grant_type", "refresh_token");
      params.set("refresh_token", body.refresh_token);
    } else {
      return Response.json({ error: "bad_request", error_description: "code 나 refresh_token 이 필요해요." }, { status: 400, headers: cors });
    }

    const r = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "ml-blog-auth" },
      body: params,
    });
    const j = await r.json().catch(() => ({ error: "github_error", error_description: `GitHub 응답 ${r.status}` }));
    const out = Object.fromEntries(KEEP.filter((k) => j[k] !== undefined).map((k) => [k, j[k]]));
    return Response.json(out, { status: j.error || !r.ok ? 400 : 200, headers: { ...cors, "Cache-Control": "no-store" } });
  },
};

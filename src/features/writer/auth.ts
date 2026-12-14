// 글쓰기(/write)·프로필(/profile) 화면과 오른쪽 위 내 아바타 메뉴가 같이 쓰는 로그인.
// 헤더는 모든 페이지에 들어가니 여기에는 가벼운 것만 둔다 (writer.ts 를 통째로 불러오지 않도록).
//
// GitHub 로 로그인 (GitHub App "ml-blog-app", ml-blog 조직):
//   1. startLogin()  → github.com 승인 화면
//   2. GitHub 가 /auth?code=… 로 돌려보냄 → finishLogin() 이 code 를 Worker(auth-worker/) 에 보내 토큰으로 바꾼다
//   3. 토큰은 8시간이면 끝나서, 끝나기 전에 refresh_token 으로 다시 받는다 (freshToken)
// 설정: src/config/features.json 의 writing.client_id · writing.auth_url (Worker 주소)
import features from "@/config/features.json";

// 접근 토큰 (GitHub 로그인은 localStorage, 예전 방식 토큰은 "기억하기" 를 안 고르면 sessionStorage)
export const TOKEN_KEY = "ml-blog-gh-token";
// 로그인한 GitHub 계정 {login, avatar}: 헤더 메뉴가 매번 GitHub 에 묻지 않도록 토큰과 같은 곳에 둔다
export const USER_KEY = "ml-blog-gh-user";
// GitHub 로그인의 토큰 다시 받기용 값과 토큰이 끝나는 시각(ms)
const REFRESH_KEY = "ml-blog-gh-refresh";
const EXPIRES_KEY = "ml-blog-gh-expires";
// GitHub 로그인(앱)으로 받은 토큰이면 "app" (오류 안내를 토큰 방식과 다르게 한다)
const VIA_KEY = "ml-blog-gh-via";
// 로그인 중 GitHub 에 다녀오는 동안 기억할 값 {state, back}
const PENDING_KEY = "ml-blog-gh-login";
// 로그인·로그아웃하면 window 에 이 이벤트를 보낸다 (헤더 메뉴와 글쓰기 화면이 서로 맞춘다)
export const AUTH_EVENT = "ml-blog-auth";

export type AuthUser = { login: string; avatar: string };

// 로그인한 사람이 이 참여자(id)인지: 참여자 id 는 GitHub 아이디를 소문자·영문·숫자·- 로 줄인 것
export function isMe(id: string, user = storedUser()): boolean {
  if (!user || !id) return false;
  const login = user.login.toLowerCase();
  const clean = login.replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return id === login || id === clean;
}

const writing = features.writing as { client_id?: string; auth_url?: string; org?: string };
export const ORG = writing.org ?? "";
// client_id 와 Worker 주소가 둘 다 있어야 GitHub 로그인 버튼을 쓴다 (없으면 예전 토큰 입력)
export const oauthReady = () => Boolean(writing.client_id && writing.auth_url);

export const viaApp = () => localStorage.getItem(VIA_KEY) === "app";
// 예전 방식 토큰으로 로그인하면 앱 표시를 지운다
export const forgetApp = () => {
  for (const k of [REFRESH_KEY, EXPIRES_KEY, VIA_KEY]) localStorage.removeItem(k);
};

export const storedToken = () => sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || "";

export function storedUser(): AuthUser | null {
  try {
    const u = JSON.parse(sessionStorage.getItem(USER_KEY) || localStorage.getItem(USER_KEY) || "null");
    return u && typeof u.login === "string" ? u : null;
  } catch {
    return null;
  }
}

export function logout() {
  for (const store of [sessionStorage, localStorage]) for (const k of [TOKEN_KEY, USER_KEY, REFRESH_KEY, EXPIRES_KEY, VIA_KEY]) store.removeItem(k);
  window.dispatchEvent(new Event(AUTH_EVENT));
}

const redirectUri = () => `${location.origin}/auth`;

// 1. GitHub 승인 화면으로. 로그인이 끝나면 back 페이지로 돌아온다
export function startLogin(back = location.pathname + location.search) {
  if (!oauthReady()) return;
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ state, back: back.startsWith("/") && !back.startsWith("//") ? back : "/" }));
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", writing.client_id!);
  url.searchParams.set("redirect_uri", redirectUri());
  url.searchParams.set("state", state);
  location.href = url.toString();
}

type TokenReply = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  error?: string;
  error_description?: string;
};

async function askWorker(body: Record<string, string>): Promise<TokenReply> {
  const r = await fetch(writing.auth_url!, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ error: "worker_error", error_description: `로그인 서버 응답 ${r.status}` }));
}

function saveTokens(j: TokenReply) {
  localStorage.setItem(TOKEN_KEY, j.access_token!);
  localStorage.setItem(VIA_KEY, "app");
  if (j.refresh_token) localStorage.setItem(REFRESH_KEY, j.refresh_token);
  if (j.expires_in) localStorage.setItem(EXPIRES_KEY, String(Date.now() + j.expires_in * 1000));
  else localStorage.removeItem(EXPIRES_KEY);
  // 계정 정보는 글쓰기 화면이 확인한 뒤 다시 저장한다
  localStorage.removeItem(USER_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}

// 2. /auth 에서: code 를 토큰으로 바꾸고 돌아갈 페이지를 돌려준다
export async function finishLogin(params: URLSearchParams): Promise<string> {
  let pending: { state?: string; back?: string } = {};
  try {
    pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "{}");
  } catch {
    /* 무시 */
  }
  sessionStorage.removeItem(PENDING_KEY);
  if (params.get("error")) throw new Error(params.get("error") === "access_denied" ? "GitHub 에서 승인을 취소했어요." : `GitHub 오류: ${params.get("error_description") ?? params.get("error")}`);
  const code = params.get("code");
  if (!code || !pending.state || params.get("state") !== pending.state)
    throw new Error("로그인 정보가 맞지 않아요. 로그인을 처음부터 다시 해 주세요.");
  const j = await askWorker({ code, redirect_uri: redirectUri() });
  if (!j.access_token) throw new Error(`로그인하지 못했어요 (${j.error_description ?? j.error ?? "알 수 없는 오류"}).`);
  saveTokens(j);
  window.dispatchEvent(new Event(AUTH_EVENT));
  return pending.back ?? "/";
}

// 3. 토큰이 끝났거나 곧 끝나면 다시 받는다. 다시 받을 수 없으면 "" (다시 로그인)
let refreshing: Promise<string> | null = null;
export async function refreshLogin(): Promise<string> {
  const refresh = localStorage.getItem(REFRESH_KEY);
  if (!refresh || !oauthReady()) return "";
  refreshing ??= askWorker({ refresh_token: refresh })
    .then((j) => {
      if (!j.access_token) return "";
      saveTokens(j);
      return j.access_token;
    })
    .catch(() => "")
    .finally(() => (refreshing = null));
  return refreshing;
}

export async function freshToken(): Promise<string> {
  const token = storedToken();
  const expires = Number(localStorage.getItem(EXPIRES_KEY) ?? 0);
  if (token && expires && expires - Date.now() < 5 * 60_000) return (await refreshLogin()) || "";
  return token;
}

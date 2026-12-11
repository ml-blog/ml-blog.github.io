// 로그인한 사람의 토큰으로 저장소 파일 하나를 읽고 고쳐 커밋한다 (홈의 이번 주 논문, 건의사항 보드).
// 글쓰기 화면(writer.ts)은 여러 파일을 한 커밋으로 올려서 따로 Git Data API 를 쓴다.
import features from "@/config/features.json";
import { freshToken, refreshLogin } from "./auth";

const { repo, branch } = features.writing;
export const REPO = repo;
export const BRANCH = branch;

// UTF-8 ↔ base64 (GitHub API)
export function textToBase64(text: string) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export const base64ToText = (b64: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

const LOGIN_AGAIN = "로그인이 끝났어요. 오른쪽 위에서 다시 로그인해 주세요.";
const contentsUrl = (path: string) => `https://api.github.com/repos/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;

// 토큰을 붙여 부르고, 8시간짜리 GitHub 로그인 토큰이 끝났으면 한 번 다시 받는다
async function call(url: string, init: RequestInit = {}): Promise<Response> {
  let token = await freshToken();
  if (!token) throw new Error(LOGIN_AGAIN);
  const go = () =>
    fetch(url, {
      ...init,
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    });
  let r = await go();
  if (r.status === 401) {
    token = await refreshLogin();
    if (!token) throw new Error(LOGIN_AGAIN);
    r = await go();
  }
  if (r.status === 401) throw new Error(LOGIN_AGAIN);
  return r;
}

// 파일 읽기 (없으면 null)
export async function readRepoFile(path: string): Promise<{ text: string; sha: string } | null> {
  const r = await call(`${contentsUrl(path)}?ref=${encodeURIComponent(branch)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${path} 을(를) 읽지 못했어요 (GitHub ${r.status}).`);
  const j = await r.json();
  return { text: base64ToText(j.content), sha: j.sha };
}

// 파일을 고쳐 커밋. change 는 지금 내용(없으면 null)을 받아 새 내용을 돌려준다.
// 그 사이 다른 사람이 고쳤으면(409) 새 내용으로 한 번 더 해 본다
export async function updateRepoFile(path: string, message: string, change: (cur: string | null) => string, retry = true): Promise<string> {
  const cur = await readRepoFile(path);
  const next = change(cur?.text ?? null);
  const r = await call(contentsUrl(path), {
    method: "PUT",
    body: JSON.stringify({ message: message.slice(0, 72), content: textToBase64(next), branch, ...(cur ? { sha: cur.sha } : {}) }),
  });
  if (r.ok) return next;
  if ((r.status === 409 || r.status === 422) && retry) return updateRepoFile(path, message, change, false);
  if (r.status === 409) throw new Error("그 사이 다른 사람이 고쳤어요. 새로 고친 뒤 다시 해 주세요.");
  if (r.status === 403 || r.status === 404) throw new Error(`${repo} 에 저장할 권한이 없어요. ml-blog 조직 멤버인지 확인해 주세요.`);
  const j = await r.json().catch(() => ({}));
  throw new Error(`저장하지 못했어요 (GitHub ${r.status}${j.message ? `: ${j.message}` : ""}).`);
}

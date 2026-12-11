// /write 글쓰기 · /profile 내 프로필 화면: GitHub 토큰으로 로그인하면 이 저장소에 바로 커밋한다.
// 두 화면은 같은 로그인(토큰)을 쓰고, 오른쪽 위 내 아바타 메뉴(src/layouts/components/UserMenu.astro)도 이 로그인을 본다.
//  - 새 논문 리뷰        → src/content/blog/<id>/<주소>.md (+ 이미지 src/content/blog/<id>/img/)
//  - 내 글 수정        → 같은 파일을 Markdown 그대로 고친다 (이미지 추가 가능)
//  - 이번 주 논문은 홈 화면에서 바로 고친다 (src/features/writer/thisWeek.ts)
//  - 프로필 (/profile)   → src/content/authors/<id>.md + src/participants/<id>/profile.json
// 한 번 저장 = 커밋 하나. 커밋되면 GitHub Actions 가 검사·빌드·배포를 한다 (1~2분).
import { toEmbed } from "@/features/music/embed";
import { slug } from "github-slugger";
import { AVATAR_PRESETS, BACKGROUNDS, PRESET_IDS, TOWN_ME_KEY, bgColor, presetPhotoUrl } from "@/features/town/avatar";
import { AUTH_EVENT, ORG, TOKEN_KEY, USER_KEY, type AuthUser, forgetApp, freshToken, logout, oauthReady, refreshLogin, startLogin, storedToken, viaApp } from "./auth";
import kitPrompt from "@/avatars/avatar-generation-kit/prompt.md?raw";

// 아바타 생성 키트 프롬프트에서 사람이 AI에 붙여 넣을 부분만 (Character brief ~ Negative constraints)
const AVATAR_PROMPT = (() => {
  const body = kitPrompt.slice(kitPrompt.indexOf("## Character brief"), kitPrompt.indexOf("## Batch workflow")).trim();
  return `Use the attached image as the visual style reference.\n\n${body}\n`;
})();

export type WriterAuthor = {
  id: string;
  name: string;
  description?: string;
  music?: string;
  greeting?: string;
  nowReading?: string;
  preset?: string;
  background?: string;
};
export type WriterData = {
  repo: string;
  branch: string;
  authors: WriterAuthor[];
  posts: { id: string; title: string; author: string; path: string }[];
  categories: string[];
};

type User = AuthUser;
type Tab = "post" | "edit" | "profile";
export type WriterMode = "write" | "edit" | "profile";
type Upload = { file: File; name: string };

const API = "https://api.github.com";
const MAX_IMAGE = 5 * 1024 * 1024;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
// YAML 앞머리: 문자열은 JSON 문자열로 쓰면 YAML 에서도 그대로 읽힌다
const q = (s: string) => JSON.stringify(s);
// 파일·글 주소: 영문 소문자·숫자·하이픈
const cleanName = (s: string) =>
  slug(s)
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

// UTF-8 ↔ base64 (GitHub API)
function textToBase64(text: string) {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const base64ToText = (b64: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));
const fileToBase64 = (f: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error(`${f.name} 을(를) 읽지 못했어요.`));
    r.readAsDataURL(f);
  });

// 논문 링크 → 제목·저자·연도·학회 (브라우저에서 바로: arXiv 는 DataCite, 다른 DOI 는 Crossref)
const authorsText = (names: string[]) => {
  const list = names.map((n) => n.trim()).filter(Boolean);
  if (!list.length) return "";
  return list.length <= 2 ? list.join(", ") : `${list[0].split(/\s+/).at(-1)} et al.`;
};
const clean = (s?: string) => (s ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
export async function lookupPaper(url: string) {
  const arxiv = /arxiv\.org\/(?:abs|pdf|html)\/([0-9]{4}\.[0-9]{4,5})/i.exec(url)?.[1];
  const doi = arxiv ? `10.48550/arXiv.${arxiv}` : /(10\.\d{4,9}\/[^\s?#]+)/.exec(decodeURIComponent(url))?.[1];
  if (!doi) throw new Error("arXiv 나 DOI 링크만 자동으로 채울 수 있어요. 직접 적어 주세요.");
  if (arxiv) {
    const r = await fetch(`https://api.datacite.org/dois/${doi}`);
    if (!r.ok) throw new Error("arXiv 에서 논문을 찾지 못했어요.");
    const a = (await r.json()).data.attributes;
    return {
      title: clean(a.titles?.[0]?.title),
      authors: authorsText((a.creators ?? []).map((c: { name?: string; givenName?: string; familyName?: string }) => (c.givenName ? `${c.givenName} ${c.familyName}` : (c.name ?? "")))),
      year: String(a.publicationYear ?? ""),
      venue: "",
    };
  }
  const r = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  if (!r.ok) throw new Error("DOI 로 논문을 찾지 못했어요.");
  const m = (await r.json()).message;
  return {
    title: clean(m.title?.[0]),
    authors: authorsText((m.author ?? []).map((a: { given?: string; family?: string }) => [a.given, a.family].filter(Boolean).join(" "))),
    year: String((m.issued ?? m.published)?.["date-parts"]?.[0]?.[0] ?? ""),
    venue: clean(m["short-container-title"]?.[0] ?? m["container-title"]?.[0]),
  };
}

export function buildPostMarkdown(f: {
  title: string;
  description: string;
  date: Date;
  author: string;
  category: string;
  tags: string[];
  paper: { title: string; authors: string; year: string; venue: string; url: string };
  thumbnail: string;
  body: string;
}) {
  // 날짜는 한국 시간으로 (예: 2026-12-05T10:30:00+09:00)
  const kst = new Date(f.date.getTime() + 9 * 3600_000).toISOString().slice(0, 19) + "+09:00";
  const lines: string[] = ["---", `title: ${q(f.title)}`];
  if (f.description) lines.push(`description: ${q(f.description)}`);
  lines.push(`date: ${kst}`, `author: ${f.author}`, `categories: [${q(f.category || "Others")}]`, `tags: [${f.tags.map(q).join(", ")}]`);
  if (f.paper.title || f.paper.url) {
    lines.push("paper:");
    if (f.paper.url) lines.push(`  url: ${q(f.paper.url)}`);
    if (f.paper.title) lines.push(`  title: ${q(f.paper.title)}`);
    if (f.paper.authors) lines.push(`  authors: ${q(f.paper.authors)}`);
    if (/^\d{4}$/.test(f.paper.year)) lines.push(`  year: ${f.paper.year}`);
    if (f.paper.venue) lines.push(`  venue: ${q(f.paper.venue)}`);
  }
  if (f.thumbnail) lines.push(`thumbnail: ${q(f.thumbnail)}`);
  lines.push("draft: false", "---", "", f.body.trim(), "");
  return lines.join("\n");
}


// 참여자 소개 .md: 이름·한 줄 소개·음악·본문만 바꾸고 나머지(image, email, social …)는 그대로 둔다
function buildAuthorMarkdown(f: { name: string; description: string; github: string; music: string; body: string; existing?: string }) {
  const front = f.existing?.split(/\n---\s*\n/)[0].replace(/^---\s*\n/, "") ?? "";
  const keys = new Set(["title", "description", "music"]);
  const kept = front
    .split(/\n(?=[^\s#-][^\n:]*:)/)
    .filter((block) => block.trim() && !keys.has(block.split(":")[0].trim()));
  if (!kept.some((b) => b.startsWith("social:")))
    kept.push(["social:", "  - name: github", "    icon: FaGithub", `    link: https://github.com/${f.github}`].join("\n"));
  if (!kept.some((b) => b.startsWith("features:"))) kept.unshift("features: []");
  // 한 줄 소개는 선택: 비우면 줄을 넣지 않는다
  const lines = [`title: ${q(f.name)}`, ...(f.description ? [`description: ${q(f.description)}`] : []), ...(f.music ? [`music: ${q(f.music)}`] : []), ...kept];
  return ["---", ...lines, "---", "", f.body.trim(), ""].join("\n");
}

export function mountWriter(el: HTMLElement, data: WriterData, mode: WriterMode = "write") {
  let token = storedToken();
  let user: User | null = null;
  // 화면 하나에 하나만: /write 글쓰기, /edit 내 글 수정, /profile 내 프로필 (오른쪽 위 내 아바타 메뉴에서 간다)
  let tab: Tab = mode === "profile" ? "profile" : mode === "edit" ? "edit" : "post";
  let busy = false;
  let uploads: Upload[] = [];
  let editing: { path: string; sha: string; author: string } | null = null;

  // ---------- GitHub API ----------
  const gh = async (path: string, init: RequestInit = {}, again = true): Promise<Response> => {
    const r = await fetch(`${API}${path}`, {
      ...init,
      // 브라우저가 1분 동안 기억해 둔 옛 응답(이전 커밋 등)을 쓰면 저장이 "not a fast forward" 로 막힌다
      cache: "no-store",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init.headers ?? {}),
      },
    });
    // GitHub 로그인 토큰은 8시간이면 끝난다: 한 번 다시 받아 본다
    if (r.status === 401 && again) {
      const next = await refreshLogin();
      if (next) {
        token = next;
        return gh(path, init, false);
      }
    }
    if (r.status === 401) {
      forget();
      throw new Error("로그인이 만료됐어요. 다시 로그인해 주세요.");
    }
    return r;
  };
  const ghJson = async (path: string, method = "GET", body?: unknown) => {
    const r = await gh(path, body ? { method, body: JSON.stringify(body) } : { method });
    const j = await r.json().catch(() => ({}));
    if (r.status === 403 && /personal access token/i.test(j.message ?? "")) throw Object.assign(new Error(tokenHelp()), { status: 403 });
    if (!r.ok) throw Object.assign(new Error(`GitHub 오류 (${r.status}${j.message ? `: ${j.message}` : ""})`), { status: r.status });
    return j;
  };
  const repo = `/repos/${data.repo}`;
  const contents = (path: string) => `${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
  const getFile = async (path: string) => {
    const r = await gh(`${contents(path)}?ref=${encodeURIComponent(data.branch)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`GitHub 오류 (${r.status})`);
    const j = await r.json();
    return { sha: j.sha as string, text: base64ToText(j.content) };
  };
  const listDir = async (path: string): Promise<string[]> => {
    const r = await gh(`${contents(path)}?ref=${encodeURIComponent(data.branch)}`);
    if (!r.ok) return [];
    const j = await r.json();
    return Array.isArray(j) ? j.map((f: { name: string }) => f.name) : [];
  };

  // 파일 여러 개를 커밋 하나로 (Git Data API). 그 사이 다른 커밋이 끼어들면 한 번 다시 한다
  type NewFile = { path: string; text?: string; base64?: string };
  // 그사이 다른 사람(건의사항 메모 등)이 먼저 커밋했으면 최신 커밋 위에 다시 쌓아 몇 번 더 해 본다
  const commit = async (files: NewFile[], message: string, tries = 3): Promise<void> => {
    const ref = await ghJson(`${repo}/git/ref/heads/${encodeURIComponent(data.branch)}`);
    const head = ref.object.sha as string;
    const parent = await ghJson(`${repo}/git/commits/${head}`);
    const tree = await Promise.all(
      files.map(async (f) => {
        const blob = await ghJson(`${repo}/git/blobs`, "POST", { content: f.base64 ?? textToBase64(f.text ?? ""), encoding: "base64" });
        return { path: f.path, mode: "100644", type: "blob", sha: blob.sha };
      }),
    );
    const newTree = await ghJson(`${repo}/git/trees`, "POST", { base_tree: parent.tree.sha, tree });
    const c = await ghJson(`${repo}/git/commits`, "POST", { message, tree: newTree.sha, parents: [head] });
    try {
      await ghJson(`${repo}/git/refs/heads/${encodeURIComponent(data.branch)}`, "PATCH", { sha: c.sha });
    } catch (e) {
      if (tries > 1 && (e as { status?: number }).status === 422) return commit(files, message, tries - 1);
      if ((e as { status?: number }).status === 422) throw new Error("그사이 다른 저장이 겹쳤어요. 잠시 뒤 다시 저장해 주세요.");
      throw e;
    }
  };

  const forget = () => {
    token = "";
    user = null;
    logout();
  };

  // 계정은 쓸 수 있는데 토큰이 막힌 경우 (GitHub: "Resource not accessible by personal access token")
  const tokenHelp = () => {
    const owner = data.repo.split("/")[0];
    if (viaApp())
      return [
        `GitHub 로그인은 됐지만 ${data.repo} 에 저장할 수 없어요. 조직 관리자에게 확인해 달라고 해 주세요:`,
        `① GitHub App "ml-blog-app" 가 ${owner} 조직의 ${data.repo.split("/")[1]} 저장소에 설치돼 있는지`,
        `② 앱의 Repository permissions → Contents 가 Read and write 인지 (바꿨으면 조직 Settings → GitHub Apps 에서 새 권한을 승인)`,
      ].join("\n");
    return [
      `토큰에 ${data.repo} 에 쓸 권한이 없어요 (계정 권한은 괜찮아요). 토큰 설정을 확인해 주세요:`,
      `① Resource owner 가 내 계정이 아니라 ${owner} 인지`,
      `② Repository permissions → Contents 가 Read and write 인지`,
      `③ ${owner} 조직이 토큰 승인을 요구하면, 조직 관리자가 Settings → Personal access tokens → Pending requests 에서 승인했는지`,
      `토큰 설정을 바꾼 뒤 다시 로그인해 주세요.`,
    ].join("\n");
  };

  // 토큰 확인: 누구인지, 이 저장소에 쓸 수 있는지
  const verify = async (): Promise<string | null> => {
    const me = await fetch(`${API}/user`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
    if (me.status === 401) return "토큰이 맞지 않거나 만료됐어요.";
    if (!me.ok) return `GitHub 오류 (${me.status})`;
    const u = await me.json();
    // 조직 멤버만: 초대를 받았는데 수락 전이면 그것도 알려 준다
    if (ORG) {
      const m = await fetch(`${API}/user/memberships/orgs/${ORG}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
      if (m.status === 404) return `${u.login} 계정은 ${ORG} 조직 멤버가 아니에요. 조직 관리자에게 초대해 달라고 해 주세요.`;
      if (m.ok && (await m.json()).state === "pending")
        return `${ORG} 조직 초대를 아직 수락하지 않았어요. https://github.com/orgs/${ORG}/invitation 에서 수락한 뒤 다시 로그인해 주세요.`;
      // 403 은 예전 방식 토큰이 조직 정보를 못 보는 경우: 아래 저장소 권한으로 판단한다
    }
    const r = await fetch(`${API}${repo}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
    if (!r.ok) return `저장소 ${data.repo} 에 접근할 수 없어요. 토큰의 Repository access 에 이 저장소가 들어 있는지 확인해 주세요.`;
    const j = await r.json();
    if (!j.permissions?.push)
      return `${u.login} 계정은 ${data.repo} 에 쓸 권한이 없어요. 저장소 관리자에게 협업자(Collaborator)로 추가해 달라고 해 주세요.`;
    // 계정 권한과 별개로 토큰이 쓸 수 있는지: 빈 blob 을 하나 만들어 본다 (커밋에 안 붙어서 저장소는 그대로)
    const probe = await fetch(`${API}${repo}/git/blobs`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      body: JSON.stringify({ content: "", encoding: "utf-8" }),
    });
    if (probe.status === 403 || probe.status === 404) return tokenHelp();
    user = { login: u.login, avatar: u.avatar_url };
    (localStorage.getItem(TOKEN_KEY) ? localStorage : sessionStorage).setItem(USER_KEY, JSON.stringify(user));
    window.dispatchEvent(new Event(AUTH_EVENT));
    return null;
  };

  // GitHub 아이디 → 참여자 id (소문자, 영문·숫자·-). 이미 등록된 참여자면 그 id
  const myId = () => {
    const login = user!.login.toLowerCase();
    return data.authors.find((a) => a.id === login)?.id ?? cleanName(login);
  };
  const me = () => data.authors.find((a) => a.id === myId());

  // ---------- 화면 조각 ----------
  const errorBox = (msg: string) => (msg ? `<p class="writer-error" role="alert">${esc(msg)}</p>` : "");
  // 저장·올리기가 끝나면 화면 아래에 잠깐 뜨는 알림 (몇 초 뒤 저절로 사라진다)
  const done = (title: string, note: string, link?: { href: string; label: string }) =>
    `<span class="writer-toast-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
    <span class="writer-toast-text"><b>${title}</b><small>${note}</small></span>
    ${link ? `<a class="writer-toast-link" href="${esc(link.href)}">${esc(link.label)}</a>` : ""}`;
  let toastTimer = 0;
  const toast = (html: string) => {
    document.querySelector(".writer-toast")?.remove();
    clearTimeout(toastTimer);
    if (!html) return;
    const t = document.createElement("div");
    t.className = "writer-toast";
    t.setAttribute("role", "status");
    t.innerHTML = `${html}<button type="button" class="writer-toast-close" aria-label="닫기">×</button>`;
    el.append(t);
    const close = () => {
      t.classList.add("is-out");
      setTimeout(() => t.remove(), 250);
    };
    t.querySelector("button")!.addEventListener("click", close);
    toastTimer = window.setTimeout(close, 7000);
  };

  const renderLogin = (msg = "") => {
    el.innerHTML = `<div class="writer-card writer-login">
      <h2 class="writer-title">GitHub 로 로그인</h2>
      <p class="writer-text">${
        mode === "profile"
          ? "로그인하면 참여자로 등록하고, 내 소개와 마을 캐릭터를 고칠 수 있어요."
          : "로그인하면 논문 리뷰를 올리고 고칠 수 있어요."
      }
        저장하면 <b>${esc(data.repo)}</b> 저장소에 바로 커밋되고 1~2분 뒤 사이트에 반영돼요.</p>
      ${
        oauthReady()
          ? `${errorBox(msg)}
        <div class="writer-actions"><span class="writer-help">${esc(ORG || data.repo.split("/")[0])} 조직 멤버면 바로 들어올 수 있어요.</span>
          <button type="button" class="btn btn-primary btn-sm" data-w-oauth>GitHub 로 로그인</button></div>
      <details class="writer-help-box"><summary>토큰으로 로그인 (예전 방식)</summary>`
          : ""
      }
      <form data-w-token class="writer-form">
        <label>GitHub 토큰<input name="token" type="password" autocomplete="off" placeholder="github_pat_…" required /></label>
        ${oauthReady() ? "" : errorBox(msg)}
        <div class="writer-actions">
          <label class="writer-check"><input type="checkbox" name="remember" /> 이 브라우저에 기억하기</label>
          <button type="submit" class="btn btn-primary btn-sm">로그인</button>
        </div>
      </form>
      <details class="writer-help-box"><summary>토큰은 어떻게 만들어요?</summary>
        <ol>
          <li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">새 토큰 만들기 (Fine-grained)</a>를 엽니다.</li>
          <li>Resource owner 는 <b>${esc(data.repo.split("/")[0])}</b>, Repository access 는 <b>Only select repositories</b> → <b>${esc(data.repo)}</b>.</li>
          <li>Repository permissions 에서 <b>Contents</b> 를 <b>Read and write</b> 로 바꾸고 만듭니다.</li>
          <li>나온 토큰(github_pat_…)을 위 칸에 붙여 넣습니다.</li>
        </ol>
        <p>조직이 토큰 승인을 요구하면 만든 직후에는 "pending" 상태라 읽기만 되고 저장이 안 돼요. 조직 관리자에게 승인해 달라고 하세요.</p>
        <p>토큰은 이 브라우저에만 저장되고 GitHub 말고는 어디에도 보내지 않아요. 저장소에 쓸 권한이 없으면 관리자에게 협업자로 추가해 달라고 하세요.</p>
      </details>${oauthReady() ? "</details>" : ""}
    </div>`;
  };

  // 누구로 로그인했는지·로그아웃은 오른쪽 위 내 아바타 메뉴에 있다
  const head = () => "";

  // 이미지 넣기: 고르면 본문 커서 자리에 ![](./img/파일) 을 넣고, 저장할 때 같이 올린다
  const imagePicker = (withThumb: boolean) => `<fieldset class="writer-box">
      <legend>그림</legend>
      <label class="writer-file">그림 파일 고르기 (png·jpg·gif·webp·svg, 5MB 이하)
        <input type="file" data-w-images accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" multiple /></label>
      <ul class="writer-uploads" data-w-uploads></ul>
      ${
        withThumb
          ? `<label>썸네일 (목록·공유 카드 그림)<select name="thumbnail" data-w-thumb><option value="">본문의 첫 그림 (자동)</option></select></label>`
          : ""
      }
      <p class="writer-help">본문에 <code>![설명](./img/파일.png "캡션")</code> 이 들어가요. 따옴표 안 캡션은 그림 아래에 보여요. 논문 그림이면 캡션에 출처를 적어 주세요.</p>
    </fieldset>`;

  const postForm = () => {
    const mine = me();
    const authorOpts = data.authors
      .map((a) => `<option value="${esc(a.id)}"${mine?.id === a.id ? " selected" : ""}>${esc(a.name)}</option>`)
      .join("");
    return `<form data-w-post class="writer-form">
        ${mine ? "" : `<p class="writer-note">아직 참여자로 등록되지 않았어요. <a class="writer-link" href="/profile">프로필 등록</a>을 먼저 하면 내 이름으로 올릴 수 있어요.</p>`}
        <div class="writer-row">
          <label>글쓴이<select name="author" required>${authorOpts}</select></label>
          <label>분야<input name="category" list="writer-cats" placeholder="예: NLP" required /></label>
          <datalist id="writer-cats">${data.categories.map((c) => `<option value="${esc(c)}"></option>`).join("")}</datalist>
        </div>
        <label>글 제목<input name="title" required maxlength="120" placeholder="예: LoRA: 적은 파라미터로 대형 모델 미세조정하기" /></label>
        <fieldset class="writer-box">
          <legend>논문 정보</legend>
          <div class="writer-inline">
            <label>링크 (arXiv·DOI)<input name="paperUrl" type="url" placeholder="https://arxiv.org/abs/…" /></label>
            <button type="button" class="btn btn-outline-primary btn-sm" data-w-fill>링크로 채우기</button>
          </div>
          <label>논문 제목<input name="paperTitle" required placeholder="LoRA: Low-Rank Adaptation of Large Language Models" /></label>
          <div class="writer-row">
            <label>저자<input name="paperAuthors" placeholder="Hu et al." /></label>
            <label>연도<input name="paperYear" inputmode="numeric" pattern="\\d{4}" maxlength="4" placeholder="2021" /></label>
            <label>학회·저널<input name="paperVenue" placeholder="ICLR 2022" /></label>
          </div>
          <p class="writer-help">arXiv·DOI 링크를 넣고 <b>링크로 채우기</b>를 누르면 비어 있는 칸이 채워져요. 학회는 직접 적어 주세요.</p>
          <p class="writer-help" data-w-slug>글 주소는 논문 제목으로 자동으로 정해져요.</p>
        </fieldset>
        <label>태그<input name="tags" placeholder="쉼표로 구분: fine-tuning, llm" /></label>
        <label>본문 (Markdown · 수식 $…$ · 제목은 ## 부터)<textarea name="body" rows="16" required placeholder="## 문제&#10;&#10;## 방법&#10;&#10;## 논문 결과&#10;&#10;## 정리"></textarea></label>
        ${imagePicker(true)}
        <div data-w-msg></div>
        <div class="writer-actions"><span class="writer-help">올리면 바로 공개돼요.</span>
          <button type="submit" class="btn btn-primary btn-sm" data-w-submit>올리기</button></div>
      </form>`;
  };

  // 내 글 수정: Papers 화면처럼 내 글 카드 목록 → 누르면 그 글 편집기
  // 카드는 write.astro 가 빌드 때 썸네일까지 그려 둔 <template data-writer-cards> 에서 내 것만 꺼내 쓴다
  const editForm = () => {
    const mine = data.posts.filter((p) => p.author === myId());
    if (!mine.length) return `<p class="writer-text">아직 올린 글이 없어요. <a class="writer-link" href="/write">글쓰기</a>에서 먼저 올려 보세요.</p>`;
    return `<div class="row" data-w-list></div>
      <form data-w-edit class="writer-form" hidden>
        <div class="writer-edit-head">
          <button type="button" class="writer-link" data-w-back>← 글 목록</button>
          <b data-w-editing-title></b>
        </div>
        <div data-w-editor hidden>
          <label>글 전체 (맨 위 --- 사이는 제목·날짜·논문 정보예요)<textarea name="text" rows="22"></textarea></label>
          ${imagePicker(false)}
          <div data-w-msg></div>
          <div class="writer-actions"><span class="writer-help">썸네일을 바꾸려면 위쪽에 <code>thumbnail: "./img/파일.png"</code> 를 적어요.</span>
            <button type="submit" class="btn btn-primary btn-sm" data-w-submit>저장</button></div>
        </div>
      </form>`;
  };

  // 프로필 사진 = 마을 캐릭터: 후보 그림 하나 + 배경색
  // 지금 프로필의 캐릭터·배경 (등록 전이면 마을에서 고른 캐릭터)
  const startLook = (a?: WriterAuthor) => {
    let town: { preset?: string; bg?: string } = {};
    try {
      town = JSON.parse(localStorage.getItem(TOWN_ME_KEY) ?? "{}")?.look ?? {};
    } catch {
      /* 무시 */
    }
    const preset = a?.preset && a.preset in AVATAR_PRESETS ? a.preset : town.preset && town.preset in AVATAR_PRESETS ? town.preset : PRESET_IDS[0];
    const bg = bgColor(a?.background) ?? (a ? undefined : bgColor(town.bg)) ?? AVATAR_PRESETS[preset].bg;
    return { preset, bg };
  };
  const lookPicker = (a?: WriterAuthor) => {
    const { preset, bg } = startLook(a);
    return `<fieldset class="writer-box" data-w-look${user && tab === "profile" ? " hidden" : ""}>
      <legend>캐릭터 (마을 캐릭터와 같아요)</legend>
      <div class="writer-looks">
        ${PRESET_IDS.map(
          (p) => `<label class="writer-look" title="${esc(AVATAR_PRESETS[p].name)}">
            <input type="radio" name="preset" value="${esc(p)}"${p === preset ? " checked" : ""} />
            <span class="writer-look-pic" style="background:${esc(bg)}"><img src="${presetPhotoUrl(p)}" alt="" width="128" height="128" loading="lazy" /></span>
            <span>${esc(AVATAR_PRESETS[p].name)}</span></label>`,
        ).join("")}
      </div>
      <div class="writer-swatches" role="radiogroup" aria-label="배경색">
        ${BACKGROUNDS.map(
          (b) => `<label class="writer-swatch" title="${esc(b.name)}"><input type="radio" name="background" value="${esc(b.id)}"${b.color === bg ? " checked" : ""} />
            <span style="background:${esc(b.color)}"></span></label>`,
        ).join("")}
      </div>
      <details class="writer-help-box">
        <summary>마음에 드는 캐릭터가 없나요? 내 AI로 만들기</summary>
        <ol>
          <li><a href="/avatars/reference.png" download="ml-blog-avatar-reference.png">기준 그림</a>을 내려받습니다. 지금 후보들의 그림체예요.</li>
          <li><button type="button" class="writer-link" data-w-copy-prompt>프롬프트 복사</button> 를 누르고, "Character brief" 의 <code>{{…}}</code> 칸만 원하는 모습(이름·머리·옷·소품·동그라미 색)으로 바꿉니다.</li>
          <li>ChatGPT·Gemini 같은 이미지 생성 AI에 기준 그림을 첨부하고 프롬프트를 붙여 넣습니다. 그림체가 기준 그림과 다르면 다시 만들어 달라고 하세요.</li>
          <li>받은 그림(정사각형 PNG, 한 장에 한 명)을 저장소 관리자에게 보내면 후보로 넣어 줍니다. 들어가면 여기서 고를 수 있어요.</li>
        </ol>
      </details>
    </fieldset>`;
  };

  let profileFiles: { md: { sha: string; text: string } | null; json: { sha: string; text: string } | null } = { md: null, json: null };
  const bodyOf = (md?: string) => (md ? md.split(/\n---\s*\n/).slice(1).join("\n---\n").trim() : "");

  // 음악 미리 보기: Crew 페이지의 "요즘 듣는 음악" 과 같은 플레이어
  const musicPreview = (raw?: string) => {
    const url = raw?.trim();
    if (!url) return "";
    const embed = toEmbed(url);
    const head = `<p class="writer-profile-music-head">요즘 듣는 음악</p>`;
    if (!embed) return `${head}<p class="writer-help">YouTube·Spotify·SoundCloud 주소면 여기서 플레이어로 보여요.</p>`;
    return `${head}<iframe src="${esc(embed.src)}" title="음악 미리 보기 (${esc(embed.provider)})" height="${embed.height}" loading="lazy" allow="encrypted-media; picture-in-picture" scrolling="no"></iframe>`;
  };

  // 프로필 화면: 왼쪽에 지금 모습(캐릭터·이름·한 줄 소개·인사말 미리 보기)과 캐릭터 고르기, 오른쪽에 고칠 칸들
  const profileForm = () => {
    const a = me();
    const look = startLook(a);
    const name = a?.name ?? user!.login;
    return `<form data-w-profile class="writer-form writer-profile">
      <aside class="writer-profile-side">
        <div class="writer-profile-card">
          <span class="writer-profile-pic-wrap"><button type="button" class="writer-profile-pic" data-w-pv-pic data-w-look-toggle aria-expanded="false" aria-label="캐릭터 바꾸기" style="background:${esc(look.bg)}"><img src="${presetPhotoUrl(look.preset)}" alt="" width="128" height="128" /><span class="writer-profile-edit" aria-hidden="true">바꾸기</span></button></span>
          <b class="writer-profile-name" data-w-pv="name">${esc(name)}</b>
          <span class="writer-profile-id">@${esc(myId())}</span>
          <p class="writer-profile-desc" data-w-pv="description" data-empty="한 줄 소개">${esc(a?.description ?? "")}</p>
        </div>
        <div class="writer-profile-music" data-w-pv-music>${musicPreview(a?.music)}</div>
        ${lookPicker(a)}
      </aside>
      <div class="writer-profile-main">
        <label>이름<input name="name" required maxlength="30" value="${esc(a?.name ?? user!.login)}" /></label>
        <label>한 줄 소개 (선택)<input name="description" maxlength="80" value="${esc(a?.description ?? "")}" placeholder="논문을 읽고 정리하는 걸 좋아합니다." /></label>
        <label>마을 인사말 (선택)<input name="greeting" maxlength="60" value="${esc(a?.greeting ?? "")}" placeholder="안녕하세요! 오늘은 어떤 논문 읽으러 왔어요?" /></label>
        <label>요즘 읽는 논문 (선택)<input name="nowReading" maxlength="60" value="${esc(a?.nowReading ?? "")}" /></label>
        <label>음악 (YouTube·Spotify 주소, 선택)<input name="music" type="url" value="${esc(a?.music ?? "")}" /></label>
        <label>자기소개 (선택)<textarea name="body" rows="7" placeholder="어떤 분야에 관심 있는지, 무엇을 읽고 싶은지">${esc(bodyOf(profileFiles.md?.text))}</textarea></label>
        <div data-w-msg></div>
        <div class="writer-actions"><span></span><button type="submit" class="btn btn-primary btn-sm" data-w-submit>${a ? "저장" : "등록"}</button></div>
      </div>
      </form>`;
  };

  const render = async (msg = "") => {
    uploads = [];
    editing = null;
    const body =
      tab === "post" ? postForm() : tab === "edit" ? editForm() : `<p class="writer-text">프로필 불러오는 중…</p>`;
    el.innerHTML = `<div class="writer-card">${head()}${body}</div>`;
    if (tab === "profile") {
      let err = "";
      try {
        const id = myId();
        profileFiles = { md: await getFile(`src/content/authors/${id}.md`), json: await getFile(`src/participants/${id}/profile.json`) };
      } catch (e) {
        err = (e as Error).message;
      }
      el.innerHTML = `<div class="writer-card">${head()}${profileForm()}</div>`;
      if (err) showMsg(err);
    }
    if (tab === "post") wireSlug();
    if (tab === "edit") fillPostList();
    toast(msg);
  };

  const showMsg = (msg: string) => {
    const slot = el.querySelector("[data-w-msg]");
    if (slot) slot.innerHTML = errorBox(msg);
  };

  // 글 주소: 논문 제목에서 짧은 영어 단어 1~2개.
  // "LoRA: Low-Rank …" 처럼 콜론 앞이 짧은 이름이면 그 이름(lora), 아니면 뜻 있는 앞 단어 두 개(attention-need).
  // 다른 글과 겹치면 연도, 그래도 겹치면 숫자를 붙인다.
  const postSlug = (title: string, year = "") => {
    const stop = new Set("a an the of for and or to in on at by with via from into is are be your you we our how why what when do does all toward towards using based".split(" "));
    const head = title.includes(":") ? cleanName(title.split(":")[0]) : "";
    const words = cleanName(title).split("-").filter((w) => w && !stop.has(w));
    let base = head && head.split("-").length <= 2 ? head : words.slice(0, 2).join("-");
    if (!base) base = `review-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`;
    const taken = new Set(data.posts.map((p) => p.id));
    if (!taken.has(base)) return base;
    const y = /^\d{4}$/.test(year) ? year : String(new Date().getFullYear());
    if (!taken.has(`${base}-${y}`)) return `${base}-${y}`;
    for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  };

  // 논문 제목·글 제목을 쓰면 자동으로 정해질 글 주소를 미리 보여 준다
  const wireSlug = () => {
    const form = el.querySelector<HTMLFormElement>("[data-w-post]");
    if (!form) return;
    const out = form.querySelector<HTMLElement>("[data-w-slug]")!;
    const show = () => {
      const id = postSlug(val(form, "paperTitle") || val(form, "title"), val(form, "paperYear"));
      out.innerHTML = id ? `글 주소: <b>/blog/${esc(id)}</b> (논문 제목으로 자동)` : "글 주소는 논문 제목으로 자동으로 정해져요.";
    };
    for (const n of ["paperTitle", "title", "paperYear"]) (form.elements.namedItem(n) as HTMLInputElement).addEventListener("input", show);
  };

  // 고른 그림: 이름을 정리하고 본문 커서 자리에 넣는다
  const addImages = (input: HTMLInputElement) => {
    const form = input.closest("form")!;
    const area = form.querySelector<HTMLTextAreaElement>("textarea")!;
    const lines: string[] = [];
    for (const file of Array.from(input.files ?? [])) {
      if (file.size > MAX_IMAGE) {
        showMsg(`${file.name} 은(는) 5MB 보다 커요. 줄여서 다시 골라 주세요.`);
        continue;
      }
      const ext = (file.name.split(".").pop() ?? "png").toLowerCase().replace("jpeg", "jpg");
      let base = cleanName(file.name.replace(/\.[^.]+$/, "")) || "image";
      while (uploads.some((u) => u.name === `${base}.${ext}`)) base += "-2";
      const name = `${base}.${ext}`;
      uploads.push({ file, name });
      lines.push(`![](./img/${name})`);
    }
    input.value = "";
    if (lines.length) {
      const at = area.selectionStart ?? area.value.length;
      const text = `\n\n${lines.join("\n\n")}\n\n`;
      area.value = area.value.slice(0, at) + text + area.value.slice(at);
      area.focus();
    }
    renderUploads(form);
  };
  const renderUploads = (form: HTMLFormElement) => {
    const list = form.querySelector("[data-w-uploads]")!;
    list.innerHTML = uploads
      .map((u, i) => `<li><img src="${URL.createObjectURL(u.file)}" alt="" /><code>./img/${esc(u.name)}</code>
        <button type="button" class="writer-link" data-w-unupload="${i}">빼기</button></li>`)
      .join("");
    const thumb = form.querySelector<HTMLSelectElement>("[data-w-thumb]");
    if (thumb) {
      const cur = thumb.value;
      thumb.innerHTML =
        `<option value="">본문의 첫 그림 (자동)</option>` +
        uploads.map((u) => `<option value="./img/${esc(u.name)}"${cur === `./img/${u.name}` ? " selected" : ""}>${esc(u.name)}</option>`).join("");
    }
  };

  // 저장소에 이미 같은 이름의 그림이 있으면 이름 뒤에 숫자를 붙이고 본문의 경로도 같이 바꾼다
  const imageFiles = async (author: string, body: string) => {
    const renamed = new Map<string, string>();
    if (!uploads.length) return { files: [] as NewFile[], body, renamed };
    const taken = new Set(await listDir(`src/content/blog/${author}/img`));
    const files: NewFile[] = [];
    for (const u of uploads) {
      let name = u.name;
      for (let n = 2; taken.has(name); n++) name = u.name.replace(/(\.[^.]+)$/, `-${n}$1`);
      taken.add(name);
      if (name !== u.name) {
        body = body.split(`./img/${u.name}`).join(`./img/${name}`);
        renamed.set(`./img/${u.name}`, `./img/${name}`);
      }
      files.push({ path: `src/content/blog/${author}/img/${name}`, base64: await fileToBase64(u.file) });
    }
    return { files, body, renamed };
  };

  // ---------- 저장 ----------
  const val = (form: HTMLFormElement, n: string) => ((form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? "").trim();

  const savePost = async (form: HTMLFormElement) => {
    const v = (n: string) => val(form, n);
    const author = v("author");
    const title = v("title");
    if (!author) throw new Error("글쓴이를 골라 주세요. 참여자가 아니면 프로필 등록을 먼저 해 주세요.");
    const id = postSlug(v("paperTitle") || title, v("paperYear"));
    const path = `src/content/blog/${author}/${id}.md`;
    if (await getFile(path)) throw new Error(`"${id}" 주소를 쓰는 글이 이미 있어요. 잠시 뒤 다시 올려 주세요.`);
    const { files, body, renamed } = await imageFiles(author, v("body"));
    const thumb = renamed.get(v("thumbnail")) ?? v("thumbnail");
    const md = buildPostMarkdown({
      title,
      description: "",
      // 빌드 시각보다 미래면 사이트가 글을 숨기므로 1분 전 시각으로 둔다
      date: new Date(Date.now() - 60_000),
      author,
      category: v("category"),
      tags: v("tags")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      paper: { title: v("paperTitle"), authors: v("paperAuthors"), year: v("paperYear"), venue: v("paperVenue"), url: v("paperUrl") },
      thumbnail: thumb,
      body,
    });
    await commit([{ path, text: md }, ...files], `Add review: ${v("paperTitle") || title}`);
    data.posts.push({ id, title, author, path });
    if (!data.categories.includes(v("category"))) data.categories.push(v("category"));
    return done("글을 올렸어요", "1~2분 뒤 사이트에 나타나요", { href: `/blog/${id}/`, label: "글 보기" });
  };

  // 내 글 카드를 목록에 넣는다. 빌드 뒤에 올린 글·초안처럼 카드가 없는 글은 제목만 있는 카드로
  const fillPostList = () => {
    const list = el.querySelector<HTMLElement>("[data-w-list]");
    if (!list) return;
    const cards = document.querySelector<HTMLTemplateElement>("template[data-writer-cards]")?.content;
    for (const p of data.posts.filter((x) => x.author === myId())) {
      const built = cards?.querySelector<HTMLElement>(`[data-w-open="${CSS.escape(p.id)}"]`);
      if (built) list.append(built.cloneNode(true));
      else
        list.insertAdjacentHTML(
          "beforeend",
          `<div class="writer-post mb-14 md:col-6 lg:col-4" data-w-open="${esc(p.id)}" title="눌러서 고치기"><div class="post-card group">
            <a href="#" class="writer-post-thumb" aria-label="${esc(p.title)}"></a>
            <h3 class="mb-3 break-keep text-xl leading-snug"><a href="#" class="post-card-title">${esc(p.title)}</a></h3>
            <p class="text-sm text-text-light dark:text-darkmode-text-light">아직 사이트에 반영 전이거나 작성 중인 글</p></div></div>`,
        );
    }
  };

  // 카드를 누르면: 목록을 숨기고 그 글을 불러와 편집기를 연다
  const openPost = async (id: string) => {
    const list = el.querySelector<HTMLElement>("[data-w-list]")!;
    const form = el.querySelector<HTMLFormElement>("[data-w-edit]")!;
    list.hidden = true;
    form.hidden = false;
    form.querySelector<HTMLElement>("[data-w-editing-title]")!.textContent = data.posts.find((p) => p.id === id)?.title ?? id;
    showMsg("");
    try {
      await loadForEdit(form, id);
    } catch (err) {
      showMsg((err as Error).message);
    }
    el.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const backToList = () => {
    editing = null;
    uploads = [];
    el.querySelector<HTMLElement>("[data-w-list]")!.hidden = false;
    el.querySelector<HTMLFormElement>("[data-w-edit]")!.hidden = true;
  };

  const loadForEdit = async (form: HTMLFormElement, id: string) => {
    const box = form.querySelector<HTMLElement>("[data-w-editor]")!;
    box.hidden = true;
    editing = null;
    uploads = [];
    renderUploads(form);
    if (!id) return;
    const post = data.posts.find((p) => p.id === id);
    if (!post) return;
    const { author, path } = post;
    const file = await getFile(path);
    if (!file) throw new Error("글 파일을 찾지 못했어요. 이미 지워졌거나 아직 배포 전일 수 있어요.");
    editing = { path, sha: file.sha, author };
    (form.elements.namedItem("text") as HTMLTextAreaElement).value = file.text;
    box.hidden = false;
  };

  const saveEdit = async (form: HTMLFormElement) => {
    if (!editing) throw new Error("고칠 글을 먼저 골라 주세요.");
    const text = (form.elements.namedItem("text") as HTMLTextAreaElement).value;
    if (!/^---\s*\n[\s\S]*?\n---\s*\n/.test(text)) throw new Error("맨 위 --- 사이(제목·날짜 등)가 깨졌어요. --- 두 줄을 남겨 주세요.");
    const { files, body } = await imageFiles(editing.author, text);
    const id = editing.path.split("/").pop()!.replace(/\.md$/, "");
    await commit([{ path: editing.path, text: body.endsWith("\n") ? body : body + "\n" }, ...files], `Update review: ${id}`);
    return done("저장했어요", "1~2분 뒤 사이트에 반영돼요", { href: `/blog/${id}/`, label: "글 보기" });
  };

  const saveProfile = async (form: HTMLFormElement) => {
    const v = (n: string) => val(form, n);
    const id = myId();
    if (!id) throw new Error("GitHub 아이디로 참여자 id 를 만들 수 없어요.");
    const isNew = !me();
    const md = buildAuthorMarkdown({
      name: v("name"),
      description: v("description"),
      github: user!.login,
      music: v("music"),
      body: v("body") || `ML Blog 참여자 ${v("name")}입니다.`,
      existing: profileFiles.md?.text,
    });
    // profile.json: 인사말·읽는 중·캐릭터만 바꾸고, 연구실 색·등록일 같은 다른 값은 그대로
    let json: Record<string, unknown> = { $schema: "../../../.astro/collections/profiles.schema.json" };
    try {
      if (profileFiles.json) json = JSON.parse(profileFiles.json.text);
    } catch {
      /* 깨진 파일이면 새로 쓴다 */
    }
    if (!json.joined) {
      const d = new Date(Date.now() + 9 * 3600_000);
      json.joined = d.toISOString().slice(0, 10);
    }
    const preset = (form.querySelector<HTMLInputElement>("input[name=preset]:checked")?.value ?? PRESET_IDS[0]) as string;
    const background = form.querySelector<HTMLInputElement>("input[name=background]:checked")?.value;
    json.avatar = { preset, ...(background && bgColor(background) !== AVATAR_PRESETS[preset]?.bg ? { background } : {}) };
    json.greeting = v("greeting") || undefined;
    json.now_reading = v("nowReading") || undefined;
    const files: NewFile[] = [
      { path: `src/content/authors/${id}.md`, text: md },
      { path: `src/participants/${id}/profile.json`, text: JSON.stringify(json, null, 2) + "\n" },
    ];
    // 새 참여자: 글 템플릿도 같이 만든다 (author 만 내 id 로)
    if (isNew) {
      const tpl = await getFile("src/participants/_template/post.md");
      if (tpl) files.push({ path: `src/content/blog/${id}/_template.md`, text: tpl.text.replace(/^author:.*$/m, `author: ${id}`) });
    }
    await commit(files, `${isNew ? "Add" : "Update"} ${id} profile`);
    const entry: WriterAuthor = { id, name: v("name"), description: v("description") || undefined, music: v("music") || undefined, greeting: v("greeting") || undefined, nowReading: v("nowReading") || undefined, preset, background };
    const cur = data.authors.findIndex((a) => a.id === id);
    if (cur >= 0) data.authors[cur] = entry;
    else data.authors.push(entry);
    // 마을의 내 캐릭터도 같은 모습으로
    try {
      const town = JSON.parse(localStorage.getItem(TOWN_ME_KEY) ?? "{}") ?? {};
      localStorage.setItem(TOWN_ME_KEY, JSON.stringify({ ...town, name: town.name ?? v("name"), look: { preset, ...(background ? { bg: bgColor(background) } : {}) }, v: 2 }));
    } catch {
      /* 무시 */
    }
    return isNew
      ? done(`${esc(v("name"))} 님, 환영해요!`, "1~2분 뒤 Crew 와 마을에 나타나요")
      : done("프로필을 저장했어요", "1~2분 뒤 사이트에 반영돼요", { href: `/crew/${myId()}/`, label: "보러 가기" });
  };

  const open = async () => {
    token = await freshToken();
    if (!token) return renderLogin();
    if (!user) {
      el.innerHTML = `<div class="writer-card"><p class="writer-text">GitHub 확인 중…</p></div>`;
      const err = await verify().catch(() => "GitHub 에 연결하지 못했어요.");
      if (err) {
        forget();
        return renderLogin(err);
      }
    }
    await render();
  };

  // ---------- 이벤트 ----------
  el.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement;
    const tabBtn = t.closest<HTMLElement>("[data-w-tab]");
    const card = t.closest<HTMLElement>("[data-w-open]");
    if (card) {
      e.preventDefault();
      await openPost(card.dataset.wOpen!);
      return;
    }
    if (t.closest("[data-w-back]")) {
      backToList();
      return;
    }
    if (t.closest("[data-w-oauth]")) {
      startLogin();
      return;
    }
    if (tabBtn) {
      tab = tabBtn.dataset.wTab as Tab;
      await render();
    } else if (t.closest("[data-w-fill]")) {
      const form = t.closest("form")!;
      const btn = t.closest<HTMLButtonElement>("[data-w-fill]")!;
      const field = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
      btn.disabled = true;
      try {
        const info = await lookupPaper(field("paperUrl").value.trim());
        const set = (n: string, v: string) => {
          if (v && !field(n).value.trim()) field(n).value = v;
        };
        set("paperTitle", info.title);
        set("paperAuthors", info.authors);
        set("paperYear", info.year);
        set("paperVenue", info.venue);
        field("paperTitle").dispatchEvent(new Event("input"));
        showMsg("");
      } catch (err) {
        showMsg((err as Error).message);
      } finally {
        btn.disabled = false;
      }
    } else if (t.closest("[data-w-copy-prompt]")) {
      const btn = t.closest<HTMLButtonElement>("[data-w-copy-prompt]")!;
      await navigator.clipboard.writeText(AVATAR_PROMPT);
      btn.textContent = "복사했어요";
      setTimeout(() => (btn.textContent = "프롬프트 복사"), 2000);
    } else if (t.closest("[data-w-unupload]")) {
      const i = Number(t.closest<HTMLElement>("[data-w-unupload]")!.dataset.wUnupload);
      const form = t.closest("form")!;
      const area = form.querySelector<HTMLTextAreaElement>("textarea")!;
      const [u] = uploads.splice(i, 1);
      area.value = area.value.replace(new RegExp(`\\n*!\\[[^\\]]*\\]\\(\\./img/${u.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^)]*\\)\\n*`), "\n\n");
      renderUploads(form);
    }
  });

  el.addEventListener("change", async (e) => {
    const t = e.target as HTMLElement;
    if (t.matches("[data-w-images]")) addImages(t as HTMLInputElement);
    else if (t.matches("input[name=background]")) {
      const color = bgColor((t as HTMLInputElement).value);
      if (color) el.querySelectorAll<HTMLElement>(".writer-look-pic, [data-w-pv-pic]").forEach((p) => (p.style.background = color));
    } else if (t.matches("input[name=preset]")) {
      const img = el.querySelector<HTMLImageElement>("[data-w-pv-pic] img");
      if (img) img.src = presetPhotoUrl((t as HTMLInputElement).value);
    }
  });

  // 프로필의 내 캐릭터를 누르면 캐릭터·배경 고르기를 펼치고 접는다
  el.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-w-look-toggle]");
    const box = btn && el.querySelector<HTMLElement>("[data-w-look]");
    if (!btn || !box) return;
    box.hidden = !box.hidden;
    btn.setAttribute("aria-expanded", String(!box.hidden));
    if (!box.hidden) box.querySelector<HTMLInputElement>("input:checked")?.focus({ preventScroll: true });
  });

  // 프로필 칸을 고치면 왼쪽 미리 보기도 바로 바뀐다
  el.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    const pv = t.form?.matches("[data-w-profile]") ? el.querySelector<HTMLElement>(`[data-w-pv="${t.name}"]`) : null;
    if (pv) pv.textContent = t.value.trim() || (t.name === "name" ? (user?.login ?? "") : "");
    // 음악 주소는 다 적을 때까지 잠깐 기다렸다가 플레이어를 다시 그린다
    if (t.name === "music" && t.form?.matches("[data-w-profile]")) {
      clearTimeout(musicTimer);
      musicTimer = setTimeout(() => {
        const box = el.querySelector<HTMLElement>("[data-w-pv-music]");
        if (box) box.innerHTML = musicPreview(t.value);
      }, 500);
    }
  });
  let musicTimer: ReturnType<typeof setTimeout> | undefined;

  el.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    if (busy) return;
    if (form.matches("[data-w-token]")) {
      const fd = new FormData(form);
      token = String(fd.get("token") ?? "").trim();
      forgetApp();
      (fd.get("remember") ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
      user = null;
      await open();
      return;
    }
    const save = form.matches("[data-w-post]")
      ? savePost
      : form.matches("[data-w-edit]")
        ? saveEdit
        : form.matches("[data-w-profile]")
          ? saveProfile
          : null;
    if (!save) return;
    busy = true;
    const btn = form.querySelector<HTMLButtonElement>("[data-w-submit]")!;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "저장하는 중…";
    try {
      const done = await save(form);
      await render(done);
      el.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (err) {
      btn.disabled = false;
      btn.textContent = label;
      if (!token) return renderLogin((err as Error).message);
      showMsg((err as Error).message);
    } finally {
      busy = false;
    }
  });

  // 오른쪽 위 메뉴에서 로그아웃하면 이 화면도 로그인 화면으로
  window.addEventListener(AUTH_EVENT, () => {
    if (storedToken() || !user) return;
    token = "";
    user = null;
    renderLogin();
  });

  void open();
}

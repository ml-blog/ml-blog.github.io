// /write 글쓰기 · /profile 내 프로필 화면: GitHub 토큰으로 로그인하면 이 저장소에 바로 커밋한다.
// 두 화면은 같은 로그인(토큰)을 쓰고, 오른쪽 위 내 아바타 메뉴(src/layouts/components/UserMenu.astro)도 이 로그인을 본다.
//  - 새 논문 리뷰        → src/content/blog/<id>/<주소>.md (+ 이미지 src/content/blog/<id>/img/)
//  - 글 수정          → 같은 파일을 칸(제목·분야·논문 정보·본문…)으로 나눠 고친다. Markdown 그대로도 가능 (이미지 추가 가능). 글 삭제도 여기서 (글 + 그 글만 쓰던 그림)
//  - 이번 주 논문은 홈 화면에서 바로 고친다 (src/features/writer/thisWeek.ts)
//  - 프로필 (/profile)   → src/content/authors/<id>.md + src/participants/<id>/profile.json
// 한 번 저장 = 커밋 하나. 커밋되면 GitHub Actions 가 검사·빌드·배포를 한다 (1~2분).
// 쓰는 사람을 돕는 것: 임시 저장(이 브라우저), 올리기 전 형식 검사(./lint.ts), 배포 결과 알림(./deploy.ts),
// 그림 붙여넣기·끌어다 놓기·큰 그림 줄이기(./images.ts), 서식 단축키(./mdtools.ts), 태그 자동 완성, 논문 정보 채우기(./paper.ts)
import { toEmbed } from "@/features/music/embed";
import { slug } from "github-slugger";
import { AVATAR_PRESETS, BACKGROUNDS, PRESET_IDS, TOWN_ME_KEY, bgColor, presetPhotoUrl } from "@/features/town/avatar";
import { AUTH_EVENT, ORG, TOKEN_KEY, USER_KEY, type AuthUser, forgetApp, freshToken, logout, oauthReady, refreshLogin, startLogin, storedToken, viaApp } from "./auth";
import kitPrompt from "@/avatars/avatar-generation-kit/prompt.md?raw";
import { renderPreview } from "./preview";
import { lookupPaper, pickTags } from "./paper";
import { fixBody, lintPost, type Issue } from "./lint";
import { watchDeploy, type DeployState } from "./deploy";
import { prepareImage, isImage } from "./images";
import { handleShortcut, insert } from "./mdtools";
import { markRemoved } from "@/lib/removedPosts";
import { deleteCommentsFor } from "@/features/comments/members";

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
  posts: { id: string; title: string; author: string; path: string; draft?: boolean }[];
  categories: string[];
  tags: string[];
};

type User = AuthUser;
type Tab = "post" | "edit" | "profile";
export type WriterMode = "write" | "edit" | "profile";
type Upload = { file: File; name: string; note?: string };

const API = "https://api.github.com";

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

// 논문 링크·제목 → 제목·저자·연도·학회는 ./paper.ts
export { lookupPaper } from "./paper";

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
  draft?: boolean;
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
  lines.push(`draft: ${f.draft ? "true" : "false"}`, "---", "", f.body.trim(), "");
  return lines.join("\n");
}


// ---------- 글 수정: 맨 위 --- 사이(앞부분)를 칸으로 나눠 고친다 ----------
// 칸으로 고치는 항목만 읽고 다시 쓴다. date·author 처럼 칸에 없는 항목과 주석은 원래 줄 그대로 둔다.
// 형식이 특이해서 읽지 못하면 오류를 던지고, 화면은 "Markdown 그대로 고치기"로 연다.
export type PostFields = {
  title: string;
  description: string;
  categories: string[];
  tags: string[];
  paper: { url: string; title: string; authors: string; year: string; venue: string };
  thumbnail: string;
  draft: boolean;
};
const FIELD_KEYS = ["title", "description", "categories", "tags", "paper", "thumbnail", "draft"] as const;
type FieldKey = (typeof FIELD_KEYS)[number];
const PAPER_KEYS = ["url", "title", "authors", "year", "venue"] as const;

export function splitFront(text: string) {
  const m = text.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!m) return null;
  return { front: m[1], body: text.slice(m[0].length).replace(/^\r?\n/, "") };
}
// 앞부분을 맨 앞 칸에서 시작하는 "key:" 줄마다 덩어리로 나눈다 (들여 쓴 줄·주석은 앞 덩어리에 붙는다)
const frontBlocks = (front: string) => (front.trim() ? front.split(/\r?\n(?=[A-Za-z_][\w-]*[ \t]*:)/) : []);
const blockKey = (block: string) => block.match(/^([A-Za-z_][\w-]*)[ \t]*:/)?.[1] ?? "";

const unreadable = () => new Error("앞부분 형식이 특이해서 칸으로 나눌 수 없어요.");
// 따옴표 없는 값·"큰따옴표"·'작은따옴표' 값 하나
function yamlScalar(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (s.startsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      throw unreadable();
    }
  }
  if (s.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/.test(s)) throw unreadable();
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (/^[|>&*!{[]/.test(s)) throw unreadable();
  return s.replace(/\s+#.*$/, "");
}
// [a, "b, c"] 처럼 한 줄 목록
function yamlFlowList(raw: string): string[] {
  const s = raw.trim();
  if (!s.startsWith("[") || !s.endsWith("]")) return [yamlScalar(s)].filter(Boolean);
  const items: string[] = [];
  let cur = "";
  let quote = "";
  for (const ch of s.slice(1, -1)) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ",") {
      items.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (quote) throw unreadable();
  items.push(cur);
  return items.map(yamlScalar).filter(Boolean);
}
// 덩어리 하나에서 값과, 뒤에 붙은 주석 줄(지우지 않고 남긴다)을 꺼낸다
function readBlock(block: string) {
  const [first, ...rest] = block.split(/\r?\n/);
  const inline = first.replace(/^[^:]*:/, "");
  const comments = rest.filter((l) => /^#/.test(l));
  const children = rest.filter((l) => l.trim() && !/^#/.test(l) && !/^\s+#/.test(l));
  return { inline, children, comments };
}

export function readPostFields(front: string): PostFields {
  const f: PostFields = {
    title: "",
    description: "",
    categories: [],
    tags: [],
    paper: { url: "", title: "", authors: "", year: "", venue: "" },
    thumbnail: "",
    draft: false,
  };
  for (const block of frontBlocks(front)) {
    const key = blockKey(block);
    if (!(FIELD_KEYS as readonly string[]).includes(key)) continue;
    const { inline, children } = readBlock(block);
    if (key === "categories" || key === "tags") {
      f[key] = inline.trim()
        ? yamlFlowList(inline)
        : children.map((l) => {
            const m = l.match(/^\s*-\s+(.*)$/);
            if (!m) throw unreadable();
            return yamlScalar(m[1]);
          });
    } else if (key === "paper") {
      if (inline.trim()) throw unreadable();
      for (const l of children) {
        const m = l.match(/^\s+([\w-]+)\s*:(.*)$/);
        if (!m || !(PAPER_KEYS as readonly string[]).includes(m[1])) throw unreadable();
        f.paper[m[1] as (typeof PAPER_KEYS)[number]] = yamlScalar(m[2]);
      }
    } else if (key === "draft") {
      const v = yamlScalar(inline);
      if (v !== "true" && v !== "false") throw unreadable();
      f.draft = v === "true";
    } else {
      if (children.length) throw unreadable();
      f[key as "title" | "description" | "thumbnail"] = yamlScalar(inline);
    }
  }
  return f;
}

// 칸 값으로 앞부분을 다시 쓴다. 바뀌지 않은 항목은 원래 줄 그대로, 없던 항목은 끝에 더한다
export function writePostFields(front: string, f: PostFields) {
  const old = readPostFields(front);
  const line = (key: FieldKey): string[] => {
    switch (key) {
      case "title":
        return [`title: ${q(f.title)}`];
      case "description":
        return f.description ? [`description: ${q(f.description)}`] : [];
      case "categories":
        return [`categories: [${(f.categories.length ? f.categories : ["Others"]).map(q).join(", ")}]`];
      case "tags":
        return [`tags: [${f.tags.map(q).join(", ")}]`];
      case "paper": {
        const p = f.paper;
        if (!PAPER_KEYS.some((k) => p[k])) return [];
        const out = ["paper:"];
        if (p.url) out.push(`  url: ${q(p.url)}`);
        if (p.title) out.push(`  title: ${q(p.title)}`);
        if (p.authors) out.push(`  authors: ${q(p.authors)}`);
        if (/^\d{4}$/.test(p.year)) out.push(`  year: ${p.year}`);
        if (p.venue) out.push(`  venue: ${q(p.venue)}`);
        return [out.join("\n")];
      }
      case "thumbnail":
        return f.thumbnail ? [`thumbnail: ${q(f.thumbnail)}`] : [];
      case "draft":
        return [`draft: ${f.draft}`];
    }
  };
  const same = (k: FieldKey) => JSON.stringify(old[k]) === JSON.stringify(f[k]);
  const done = new Set<string>();
  const out: string[] = [];
  for (const block of frontBlocks(front)) {
    const key = blockKey(block) as FieldKey;
    if (!(FIELD_KEYS as readonly string[]).includes(key) || done.has(key)) {
      out.push(block);
      continue;
    }
    done.add(key);
    if (same(key)) out.push(block);
    else out.push(...line(key), ...readBlock(block).comments);
  }
  // 앞부분에 없던 항목: draft 앞에 넣는다 (draft 가 없으면 끝에)
  const missing = FIELD_KEYS.filter((k) => !done.has(k) && !same(k)).flatMap(line);
  const at = out.findIndex((b) => blockKey(b) === "draft");
  out.splice(at < 0 ? out.length : at, 0, ...missing);
  return out.join("\n");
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
  // 화면 하나에 하나만: /write 글쓰기, /edit 글 수정, /profile 내 프로필 (오른쪽 위 내 아바타 메뉴에서 간다)
  let tab: Tab = mode === "profile" ? "profile" : mode === "edit" ? "edit" : "post";
  let busy = false;
  let uploads: Upload[] = [];
  let editing: { path: string; sha: string; author: string } | null = null;
  // 마지막으로 만든 커밋과, 배포가 끝나면 보여 줄 글 주소 (배포 결과 알림)
  let lastSha = "";
  let lastHref = "";
  // 글쓰기에서 "임시 저장"을 눌렀는지 (draft: true 로 올린다)
  let saveAsDraft = false;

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
  // remove: true 면 그 파일을 지운다 (글 삭제)
  type NewFile = { path: string; text?: string; base64?: string; remove?: boolean };
  // 그사이 다른 사람(건의사항 메모 등)이 먼저 커밋했으면 최신 커밋 위에 다시 쌓아 몇 번 더 해 본다
  const commit = async (files: NewFile[], message: string, tries = 3): Promise<void> => {
    const ref = await ghJson(`${repo}/git/ref/heads/${encodeURIComponent(data.branch)}`);
    const head = ref.object.sha as string;
    const parent = await ghJson(`${repo}/git/commits/${head}`);
    const tree = await Promise.all(
      files.map(async (f) => {
        if (f.remove) return { path: f.path, mode: "100644", type: "blob", sha: null };
        const blob = await ghJson(`${repo}/git/blobs`, "POST", { content: f.base64 ?? textToBase64(f.text ?? ""), encoding: "base64" });
        return { path: f.path, mode: "100644", type: "blob", sha: blob.sha };
      }),
    );
    const newTree = await ghJson(`${repo}/git/trees`, "POST", { base_tree: parent.tree.sha, tree });
    const c = await ghJson(`${repo}/git/commits`, "POST", { message, tree: newTree.sha, parents: [head] });
    try {
      await ghJson(`${repo}/git/refs/heads/${encodeURIComponent(data.branch)}`, "PATCH", { sha: c.sha });
      lastSha = c.sha;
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
          <button type="button" class="btn btn-primary btn-sm" data-w-oauth>GitHub 로 로그인</button></div>`
          : // GitHub 로그인 앱을 아직 설정하지 않았을 때만 토큰으로 들어온다 (features.json writing.client_id)
            `<form data-w-token class="writer-form">
        <label>GitHub 토큰<input name="token" type="password" autocomplete="off" placeholder="github_pat_…" required /></label>
        ${errorBox(msg)}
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
      </details>`
      }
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

  // 본문 칸 + 쓰기/미리 보기 전환. 미리 보기는 사이트 글 화면(.content)처럼 수식·그림·캡션까지 그린다
  const mdEditor = (label: string, textarea: string) => `<div class="writer-md" data-w-md>
      <div class="writer-md-head"><span>${label}</span>
        <div class="writer-md-tabs" role="group" aria-label="본문 보기">
          <button type="button" data-w-md-tab="write" aria-pressed="true">쓰기</button>
          <button type="button" data-w-md-tab="preview" aria-pressed="false">미리 보기</button>
        </div></div>
      ${textarea}
      <div class="writer-md-preview content" data-w-md-preview></div>
    </div>`;

  const postForm = () => {
    // 글쓴이는 고르지 않는다: 로그인한 내 프로필로 올린다
    const mine = me();
    return `<form data-w-post class="writer-form">
        ${mine ? "" : `<p class="writer-note">아직 참여자로 등록되지 않았어요. <a class="writer-link" href="/profile">프로필 등록</a>을 먼저 하면 내 이름으로 올릴 수 있어요.</p>`}
        <label>글 제목<input name="title" required maxlength="120" placeholder="예: LoRA: 적은 파라미터로 대형 모델 미세조정하기" /></label>
        <label>분야<input name="category" list="writer-cats" placeholder="예: NLP" required /></label>
        <datalist id="writer-cats">${data.categories.map((c) => `<option value="${esc(c)}"></option>`).join("")}</datalist>
        <fieldset class="writer-box">
          <legend>논문 정보</legend>
          <div class="writer-inline">
            <label>링크 (arXiv·DOI·ACL·OpenReview…)<input name="paperUrl" type="url" placeholder="https://arxiv.org/abs/…" /></label>
            <button type="button" class="btn btn-outline-primary btn-sm" data-w-fill>정보 채우기</button>
          </div>
          <label>논문 제목<input name="paperTitle" required placeholder="LoRA: Low-Rank Adaptation of Large Language Models" /></label>
          <div class="writer-row">
            <label>저자<input name="paperAuthors" placeholder="Hu et al." /></label>
            <label>연도<input name="paperYear" inputmode="numeric" pattern="\\d{4}" maxlength="4" placeholder="2021" /></label>
            <label>학회·저널<input name="paperVenue" placeholder="ICLR 2022" /></label>
          </div>
          <label class="writer-tags">태그<input name="tags" autocomplete="off" placeholder="쉼표로 구분: fine-tuning, llm" /><span class="writer-suggest" data-w-suggest hidden></span></label>
          <p class="writer-help">링크를 넣고 <b>정보 채우기</b>를 누르면 비어 있는 칸이 태그까지 채워져요. arXiv 논문은 실린 학회도 찾아요. OpenReview 처럼 직접 못 읽는 링크는 논문 제목을 적고 누르면 제목으로 찾아요.</p>
        </fieldset>
        ${mdEditor("본문 (Markdown · 수식 $…$ · 제목은 ## 부터)", `<textarea name="body" rows="16" aria-label="본문" placeholder="## 문제&#10;&#10;## 방법&#10;&#10;## 논문 결과&#10;&#10;## 정리"></textarea>`)}
        ${imagePicker(true)}
        <div data-w-lint></div>
        <div data-w-msg></div>
        <div class="writer-actions"><span class="writer-help">올리면 바로 공개돼요. <b>임시 저장</b>은 사이트에 안 보이게 저장해 두고, 글 수정에서 이어 써요.</span>
          <button type="submit" class="btn btn-outline-primary btn-sm" data-w-save-draft>임시 저장</button>
          <button type="submit" class="btn btn-primary btn-sm" data-w-submit>올리기</button></div>
      </form>`;
  };

  // 글 수정: Papers 화면처럼 내 글 카드 목록 → 누르면 그 글 편집기
  // 카드는 write.astro 가 빌드 때 썸네일까지 그려 둔 <template data-writer-cards> 에서 내 것만 꺼내 쓴다
  const editForm = () => {
    return `<div class="row" data-w-list></div>
      <p class="writer-text" data-w-list-note>내 글을 불러오는 중…</p>
      <form data-w-edit class="writer-form" hidden>
        <div class="writer-edit-head">
          <button type="button" class="writer-link" data-w-back>← 글 목록</button>
          <b data-w-editing-title></b>
          <button type="button" class="writer-delete" data-w-delete hidden>글 삭제</button>
        </div>
        <div class="writer-edit-body" data-w-editor hidden>
          <div class="writer-edit-body" data-w-fields>
            <div class="writer-row">
              <label>분야<input name="category" list="writer-cats" placeholder="예: NLP" /></label>
              <datalist id="writer-cats">${data.categories.map((c) => `<option value="${esc(c)}"></option>`).join("")}</datalist>
            </div>
            <label>글 제목<input name="title" maxlength="120" /></label>
            <label>한 줄 요약 (선택 · 목록과 공유 카드에 보여요)<input name="description" maxlength="200" /></label>
            <fieldset class="writer-box">
              <legend>논문 정보</legend>
              <div class="writer-inline">
                <label>링크 (arXiv·DOI·ACL·OpenReview…)<input name="paperUrl" type="url" placeholder="https://arxiv.org/abs/…" /></label>
                <button type="button" class="btn btn-outline-primary btn-sm" data-w-fill>정보 채우기</button>
              </div>
              <label>논문 제목<input name="paperTitle" /></label>
              <div class="writer-row">
                <label>저자<input name="paperAuthors" placeholder="Hu et al." /></label>
                <label>연도<input name="paperYear" inputmode="numeric" maxlength="4" placeholder="2021" /></label>
                <label>학회·저널<input name="paperVenue" placeholder="ICLR 2022" /></label>
              </div>
              <label class="writer-tags">태그<input name="tags" autocomplete="off" placeholder="쉼표로 구분: fine-tuning, llm" /><span class="writer-suggest" data-w-suggest hidden></span></label>
            </fieldset>
            ${mdEditor("본문 (Markdown · 수식 $…$ · 제목은 ## 부터)", `<textarea name="body" rows="18" aria-label="본문"></textarea>`)}
          </div>
          <div data-w-raw hidden>${mdEditor("글 전체 (맨 위 --- 사이는 제목·날짜·논문 정보예요)", `<textarea name="text" rows="22" aria-label="글 전체"></textarea>`)}</div>
          ${imagePicker(true)}
          <label class="writer-check" data-w-draft-row><input type="checkbox" name="draft" /> 작성 중으로 두기 (사이트에 안 보여요)</label>
          <div data-w-lint></div>
          <div data-w-msg></div>
          <div class="writer-actions">
            <button type="button" class="writer-link writer-help" data-w-mode>Markdown 그대로 고치기</button>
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
    if (tab === "post") {
      wireSlug();
      const form = el.querySelector<HTMLFormElement>("[data-w-post]");
      if (form) offerDraft(form);
    }
    if (tab === "edit") fillPostList();
    toast(msg);
  };

  // ---------- 임시 저장 ----------
  // 글쓰기·글 수정 칸을 고칠 때마다 잠깐 뒤 이 브라우저(localStorage)에 저장해 두고,
  // 다음에 같은 화면(같은 글)을 열면 "이어 쓰기"를 묻는다. 올리거나 저장하면 지운다.
  // 고른 그림 파일은 저장할 수 없어서 이름만 기억해 두고 다시 고르라고 알려 준다.
  const DRAFT_PREFIX = "ml-blog-draft:";
  type Draft = { at: number; values: Record<string, string | boolean>; raw?: boolean; uploads: string[] };
  let editBaseline = "";
  let draftTimer: ReturnType<typeof setTimeout> | undefined;
  const draftKey = (form: HTMLFormElement) =>
    form.matches("[data-w-post]")
      ? `${DRAFT_PREFIX}write:${myId() || user?.login || ""}`
      : form.matches("[data-w-edit]") && editing
        ? `${DRAFT_PREFIX}edit:${editing.path}`
        : "";
  const readValues = (form: HTMLFormElement) => {
    const v: Record<string, string | boolean> = {};
    for (const c of Array.from(form.elements) as HTMLInputElement[]) {
      if (!c.name || ["file", "submit", "button"].includes(c.type)) continue;
      v[c.name] = c.type === "checkbox" ? c.checked : c.value;
    }
    return v;
  };
  const writeValues = (form: HTMLFormElement, v: Draft["values"]) => {
    for (const [name, value] of Object.entries(v)) {
      const c = form.elements.namedItem(name) as HTMLInputElement | null;
      if (!c || c.type === "file") continue;
      if (c.type === "checkbox") c.checked = Boolean(value);
      else c.value = String(value);
    }
  };
  const readDraft = (key: string): Draft | null => {
    try {
      const d = JSON.parse(localStorage.getItem(key) ?? "null");
      return d && typeof d.values === "object" ? d : null;
    } catch {
      return null;
    }
  };
  const saveDraft = (form: HTMLFormElement) => {
    const key = draftKey(form);
    if (!key || !form.isConnected) return;
    const values = readValues(form);
    const snap = JSON.stringify(values);
    const empty = !String(values.body ?? values.text ?? "").trim() && !String(values.title ?? "").trim();
    // "이어 쓰기"를 묻는 중이면: 빈 칸 때문에 저장해 둔 것을 지우지 않는다.
    // 그 사이 새로 쓰기 시작했으면 새 내용이 저장되니 묻는 줄은 치운다
    const asking = form.querySelector("[data-w-draft]");
    if (asking && (empty || (form.matches("[data-w-edit]") && snap === editBaseline))) return;
    asking?.remove();
    // 아무것도 안 썼거나, 글 수정에서 불러온 그대로면 저장할 것이 없다
    if (empty || (form.matches("[data-w-edit]") && snap === editBaseline)) {
      localStorage.removeItem(key);
      return;
    }
    const d: Draft = { at: Date.now(), values, uploads: uploads.map((u) => u.name) };
    if (form.matches("[data-w-edit]")) d.raw = isRaw(form);
    try {
      localStorage.setItem(key, JSON.stringify(d));
    } catch {
      /* 저장 공간이 꽉 찼으면 조용히 넘어간다 */
    }
  };
  const scheduleDraft = (form: HTMLFormElement | null) => {
    if (!form || !form.matches("[data-w-post], [data-w-edit]")) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => saveDraft(form), 700);
  };
  // 화면을 떠나기 직전에 남은 것을 바로 저장한다
  window.addEventListener("pagehide", () => {
    clearTimeout(draftTimer);
    const form = el.querySelector<HTMLFormElement>("[data-w-post], [data-w-edit]:not([hidden])");
    if (form) saveDraft(form);
  });
  const draftWhen = (at: number) => {
    const d = new Date(at);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  // 저장해 둔 것이 있으면 폼 맨 위에 "이어 쓰기 / 버리기" 줄을 띄운다
  const offerDraft = (form: HTMLFormElement) => {
    form.querySelector("[data-w-draft]")?.remove();
    const key = draftKey(form);
    const d = key ? readDraft(key) : null;
    if (!d) return;
    if (form.matches("[data-w-edit]") && JSON.stringify(d.values) === editBaseline) {
      localStorage.removeItem(key);
      return;
    }
    const lost = d.uploads.length ? `<small>고른 그림(${d.uploads.map(esc).join(", ")})은 다시 골라 주세요.</small>` : "";
    const bar = document.createElement("div");
    bar.className = "writer-draft";
    bar.dataset.wDraft = "";
    bar.innerHTML = `<span><b>임시 저장된 내용이 있어요</b> · ${esc(draftWhen(d.at))}${lost}</span>
      <button type="button" class="btn btn-primary btn-sm" data-w-draft-restore>이어 쓰기</button>
      <button type="button" class="writer-link" data-w-draft-drop>버리기</button>`;
    const anchor = form.querySelector("[data-w-editor]") ?? form;
    anchor.prepend(bar);
  };
  const restoreDraft = (form: HTMLFormElement) => {
    const key = draftKey(form);
    const d = key ? readDraft(key) : null;
    form.querySelector("[data-w-draft]")?.remove();
    if (!d) return;
    if (form.matches("[data-w-edit]")) {
      setRaw(form, Boolean(d.raw));
      writeValues(form, d.values);
      setThumbOptions(form, String(d.values.thumbnail ?? ""), String(d.values.body ?? ""));
      form.querySelectorAll<HTMLElement>("[data-w-md]").forEach((b) => setPreview(b, false));
    } else {
      writeValues(form, d.values);
      (form.elements.namedItem("paperTitle") as HTMLInputElement | null)?.dispatchEvent(new Event("input"));
    }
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
    const out = form.querySelector<HTMLElement>("[data-w-slug]");
    if (!out) return; // 글 주소 안내 줄은 화면에서 뺐다 (주소는 그래도 논문 제목으로 자동)
    const show = () => {
      const id = postSlug(val(form, "paperTitle") || val(form, "title"), val(form, "paperYear"));
      out.innerHTML = id ? `글 주소: <b>/blog/${esc(id)}</b> (논문 제목으로 자동)` : "글 주소는 논문 제목으로 자동으로 정해져요.";
    };
    for (const n of ["paperTitle", "title", "paperYear"]) (form.elements.namedItem(n) as HTMLInputElement).addEventListener("input", show);
  };

  // 그림을 넣을 본문 칸: 글 수정에서 칸으로 고치는 중이면 본문, Markdown 그대로면 글 전체 칸
  const activeArea = (form: HTMLFormElement) =>
    [...form.querySelectorAll<HTMLTextAreaElement>("textarea")].find((t) => !t.closest("[hidden]")) ?? form.querySelector<HTMLTextAreaElement>("textarea")!;

  // ---------- 본문 미리 보기 ----------
  // 그림 주소: 방금 고른 그림은 이 브라우저의 파일로, 저장소에 있는 ./img/… 은 GitHub 의 원본 파일로 보여 준다
  const previewUrls = new Map<File, string>();
  const imageUrl = (form: HTMLFormElement) => (src: string) => {
    const m = src.match(/^\.\/img\/(.+)$/);
    if (!m) return src;
    const name = decodeURIComponent(m[1]);
    const up = uploads.find((u) => u.name === name);
    if (up) {
      if (!previewUrls.has(up.file)) previewUrls.set(up.file, URL.createObjectURL(up.file));
      return previewUrls.get(up.file)!;
    }
    const author = editing?.author || (me()?.id ?? "");
    return `https://raw.githubusercontent.com/${data.repo}/${data.branch}/src/content/blog/${author}/img/${encodeURIComponent(name)}`;
  };
  const drawPreview = (box: HTMLElement) => {
    const form = box.closest("form")!;
    const area = box.querySelector<HTMLTextAreaElement>("textarea")!;
    const out = box.querySelector<HTMLElement>("[data-w-md-preview]")!;
    // 글 전체 칸이면 맨 위 --- 사이는 빼고 본문만
    const md = area.name === "text" ? (splitFront(area.value)?.body ?? area.value) : area.value;
    out.innerHTML = md.trim() ? renderPreview(md, imageUrl(form)) : `<p class="writer-help">아직 쓴 내용이 없어요.</p>`;
  };
  const setPreview = (box: HTMLElement, on: boolean) => {
    box.classList.toggle("is-preview", on);
    box.querySelectorAll<HTMLElement>("[data-w-md-tab]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.wMdTab === "preview") === on)));
    if (on) drawPreview(box);
  };
  // 그림을 넣거나 뺀 뒤, 미리 보기 중이면 다시 그린다
  const refreshPreview = (form: HTMLFormElement) => form.querySelectorAll<HTMLElement>("[data-w-md].is-preview").forEach(drawPreview);

  // 고른·붙여넣은·끌어다 놓은 그림: 크면 줄이고, 이름을 정리하고, 본문 커서 자리에 넣는다
  const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)}MB`;
  const addFiles = async (form: HTMLFormElement, files: File[], area = activeArea(form)) => {
    const lines: string[] = [];
    const errors: string[] = [];
    for (const original of files) {
      let file: File;
      try {
        file = await prepareImage(original);
      } catch (err) {
        errors.push((err as Error).message);
        continue;
      }
      const ext = (file.name.split(".").pop() ?? "png").toLowerCase().replace("jpeg", "jpg");
      let base = cleanName(file.name.replace(/\.[^.]+$/, "")) || "image";
      while (uploads.some((u) => u.name === `${base}.${ext}`)) base += "-2";
      const name = `${base}.${ext}`;
      const note = file !== original && file.size < original.size ? `${mb(original.size)} → ${mb(file.size)} 로 줄였어요` : "";
      uploads.push({ file, name, note });
      lines.push(`![](./img/${name})`);
    }
    showMsg(errors.join(" "));
    if (lines.length) {
      const before = area.value.slice(0, area.selectionStart ?? area.value.length);
      const lead = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
      insert(area, `${lead}${lines.join("\n\n")}\n\n`);
    }
    renderUploads(form);
    refreshPreview(form);
    scheduleDraft(form);
  };
  const addImages = (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    void addFiles(input.closest("form")!, files);
  };
  const renderUploads = (form: HTMLFormElement) => {
    const list = form.querySelector("[data-w-uploads]")!;
    list.innerHTML = uploads
      .map((u, i) => `<li><img src="${URL.createObjectURL(u.file)}" alt="" /><code>./img/${esc(u.name)}</code>${u.note ? `<small>${esc(u.note)}</small>` : ""}
        <button type="button" class="writer-link" data-w-unupload="${i}">빼기</button></li>`)
      .join("");
    const thumb = form.querySelector<HTMLSelectElement>("[data-w-thumb]");
    if (thumb) {
      const cur = thumb.value;
      // 글 수정에서는 이미 본문에 있는 그림(data-base)도 후보로 둔다
      const base: string[] = JSON.parse(thumb.dataset.base ?? "[]");
      const opts = [...base.map((src) => ({ value: src, label: src.replace(/^\.\/img\//, "") })), ...uploads.map((u) => ({ value: `./img/${u.name}`, label: `${u.name} (새 그림)` }))];
      thumb.innerHTML =
        `<option value="">본문의 첫 그림 (자동)</option>` +
        opts.map((o) => `<option value="${esc(o.value)}"${cur === o.value ? " selected" : ""}>${esc(o.label)}</option>`).join("");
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
    const author = me()?.id ?? "";
    const title = v("title");
    if (!author) throw new Error("참여자로 등록해야 글을 올릴 수 있어요. 프로필 등록을 먼저 해 주세요.");
    // 본문 칸은 미리 보기 중에 숨겨질 수 있어서 브라우저 필수 검사 대신 여기서 확인한다
    if (!v("body")) throw new Error("본문을 적어 주세요.");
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
      draft: saveAsDraft,
    });
    await commit([{ path, text: md }, ...files], `${saveAsDraft ? "Add draft" : "Add review"}: ${v("paperTitle") || title}`);
    data.posts.push({ id, title, author, path, draft: saveAsDraft });
    if (!data.categories.includes(v("category"))) data.categories.push(v("category"));
    lastHref = `/blog/${id}`;
    for (const t of list(v("tags"))) if (!data.tags.includes(t)) data.tags.push(t);
    if (saveAsDraft) {
      lastSha = ""; // 사이트에 안 나오니 배포를 지켜볼 것이 없다
      return done("임시 저장했어요", "사이트에는 안 보여요. 글 수정에서 이어 쓰고, 다 쓰면 '작성 중' 표시를 끄고 저장해요", { href: "/edit", label: "글 수정" });
    }
    return done("글을 올렸어요", "사이트에 반영되는 것을 지켜보고 있어요");
  };

  // 내 글 카드를 목록에 넣는다. 빌드 뒤에 올린 글·초안처럼 카드가 없는 글은 제목만 있는 카드로
  const card = (p: WriterData["posts"][number]) =>
    `<div class="writer-post mb-14 md:col-6 lg:col-4" data-w-open="${esc(p.id)}" title="눌러서 고치기"><div class="post-card group">
      <a href="#" class="writer-post-thumb" aria-label="${esc(p.title)}"></a>
      <h3 class="mb-3 break-keep text-xl leading-snug"><a href="#" class="post-card-title">${esc(p.title)}</a></h3>
      <p class="text-sm text-text-light dark:text-darkmode-text-light">${p.draft ? "작성 중 · 사이트에 안 보여요" : "아직 사이트에 반영 전인 글"}</p></div></div>`;
  // 내 글 카드: 빌드 때 그려 둔 공개 글 + 저장소에서 바로 읽은 작성 중·배포 전 글
  // (작성 중 글은 공개 화면 HTML 에 넣지 않으니 로그인한 뒤 여기서 읽는다)
  const fillPostList = async () => {
    const list = el.querySelector<HTMLElement>("[data-w-list]");
    const note = el.querySelector<HTMLElement>("[data-w-list-note]");
    if (!list) return;
    const id = myId();
    const cards = document.querySelector<HTMLTemplateElement>("template[data-writer-cards]")?.content;
    for (const p of data.posts.filter((x) => x.author === id && !x.draft)) {
      const built = cards?.querySelector<HTMLElement>(`[data-w-open="${CSS.escape(p.id)}"]`);
      list.insertAdjacentHTML("beforeend", built ? built.outerHTML : card(p));
    }
    try {
      const dir = `src/content/blog/${id}`;
      const names = (await listDir(dir)).filter((n) => n.endsWith(".md") && !n.startsWith("_"));
      const known = new Set(data.posts.filter((p) => p.author === id).map((p) => p.id));
      const extra = await Promise.all(
        names
          .map((n) => n.replace(/\.md$/, ""))
          .filter((pid) => !known.has(pid))
          .map(async (pid) => {
            const file = await getFile(`${dir}/${pid}.md`);
            let title = pid;
            let draft = false;
            try {
              const f = readPostFields(splitFront(file?.text ?? "")?.front ?? "");
              title = f.title || pid;
              draft = f.draft;
            } catch {
              /* 제목을 못 읽으면 파일 이름 */
            }
            return { id: pid, title, author: id, path: `${dir}/${pid}.md`, draft };
          }),
      );
      // 작성 중 글을 맨 앞에
      for (const p of extra.sort((a, b) => Number(b.draft) - Number(a.draft))) {
        data.posts.push(p);
        list.insertAdjacentHTML(p.draft ? "afterbegin" : "beforeend", card(p));
      }
    } catch {
      /* 저장소를 못 읽으면 공개 글만 */
    }
    if (note) note.innerHTML = list.children.length ? "" : `아직 올린 글이 없어요. <a class="writer-link" href="/write">글쓰기</a>에서 먼저 올려 보세요.`;
    if (note && !note.textContent) note.remove();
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

  // 편집기에 든 글: 칸으로 고치는 중이면 front(원래 앞부분)를 기억해 두고 저장할 때 바뀐 칸만 다시 쓴다
  let editFront = "";
  const field = (form: HTMLFormElement, n: string) => form.elements.namedItem(n) as HTMLInputElement;
  const list = (s: string) =>
    s
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
  // 본문에 쓴 그림(./img/… 등)을 썸네일 후보로
  const bodyImages = (text: string) => [...new Set([...text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g)].map((m) => m[1]))];
  const setThumbOptions = (form: HTMLFormElement, current: string, body: string) => {
    const sel = form.querySelector<HTMLSelectElement>("[data-w-thumb]");
    if (!sel) return;
    sel.dataset.base = JSON.stringify([...new Set([current, ...bodyImages(body)].filter(Boolean))]);
    renderUploads(form);
    sel.value = current;
  };
  const fillFields = (form: HTMLFormElement, text: string) => {
    const parts = splitFront(text);
    if (!parts) throw new Error("맨 위 --- 사이(제목·날짜 등)가 깨졌어요.");
    const f = readPostFields(parts.front);
    editFront = parts.front;
    const set = (n: string, v: string) => (field(form, n).value = v);
    set("title", f.title);
    set("description", f.description);
    set("category", f.categories.join(", "));
    set("tags", f.tags.join(", "));
    set("paperUrl", f.paper.url);
    set("paperTitle", f.paper.title);
    set("paperAuthors", f.paper.authors);
    set("paperYear", f.paper.year);
    set("paperVenue", f.paper.venue);
    set("body", parts.body);
    field(form, "draft").checked = f.draft;
    setThumbOptions(form, f.thumbnail, parts.body);
  };
  const fieldsToText = (form: HTMLFormElement) => {
    const v = (n: string) => val(form, n);
    const year = v("paperYear");
    if (!v("title")) throw new Error("글 제목을 적어 주세요.");
    if (year && !/^\d{4}$/.test(year)) throw new Error("논문 연도는 2021 처럼 네 자리 숫자로 적어 주세요.");
    const front = writePostFields(editFront, {
      title: v("title"),
      description: v("description"),
      categories: list(v("category")),
      tags: list(v("tags")),
      paper: { url: v("paperUrl"), title: v("paperTitle"), authors: v("paperAuthors"), year, venue: v("paperVenue") },
      thumbnail: v("thumbnail"),
      draft: field(form, "draft").checked,
    });
    const body = field(form, "body").value.replace(/\s+$/, "");
    return `---\n${front}\n---\n\n${body}\n`;
  };
  const isRaw = (form: HTMLFormElement) => !form.querySelector<HTMLElement>("[data-w-raw]")!.hidden;
  // 칸 ↔ Markdown 그대로: 지금 고친 내용을 들고 간다
  const setRaw = (form: HTMLFormElement, raw: boolean) => {
    form.querySelector<HTMLElement>("[data-w-fields]")!.hidden = raw;
    form.querySelector<HTMLElement>("[data-w-raw]")!.hidden = !raw;
    form.querySelector<HTMLElement>("[data-w-draft-row]")!.hidden = raw;
    const thumb = form.querySelector<HTMLElement>("[data-w-thumb]")?.closest("label");
    if (thumb) thumb.hidden = raw;
    form.querySelector<HTMLElement>("[data-w-mode]")!.textContent = raw ? "칸으로 나눠 고치기" : "Markdown 그대로 고치기";
  };
  const switchMode = (form: HTMLFormElement) => {
    const raw = form.querySelector<HTMLTextAreaElement>("textarea[name=text]")!;
    try {
      if (isRaw(form)) fillFields(form, raw.value);
      else raw.value = fieldsToText(form);
      setRaw(form, !isRaw(form));
      form.querySelectorAll<HTMLElement>("[data-w-md]").forEach((b) => setPreview(b, false));
      showMsg("");
    } catch (err) {
      showMsg((err as Error).message);
    }
  };

  const loadForEdit = async (form: HTMLFormElement, id: string) => {
    const box = form.querySelector<HTMLElement>("[data-w-editor]")!;
    box.hidden = true;
    form.querySelector<HTMLElement>("[data-w-delete]")!.hidden = true;
    form.querySelector("[data-w-draft]")?.remove();
    editBaseline = "";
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
    let note = "";
    try {
      fillFields(form, file.text);
      setRaw(form, false);
    } catch (err) {
      setRaw(form, true);
      note = `${(err as Error).message} 이 글은 Markdown 그대로 고쳐 주세요.`;
    }
    form.querySelectorAll<HTMLElement>("[data-w-md]").forEach((b) => setPreview(b, false));
    box.hidden = false;
    form.querySelector<HTMLElement>("[data-w-delete]")!.hidden = false;
    if (note) showMsg(note);
    // 불러온 그대로의 값: 이것과 같으면 임시 저장하지 않는다
    editBaseline = JSON.stringify(readValues(form));
    offerDraft(form);
  };

  const saveEdit = async (form: HTMLFormElement) => {
    if (!editing) throw new Error("고칠 글을 먼저 골라 주세요.");
    const text = isRaw(form) ? (form.elements.namedItem("text") as HTMLTextAreaElement).value : fieldsToText(form);
    if (!/^---\s*\n[\s\S]*?\n---\s*\n/.test(text)) throw new Error("맨 위 --- 사이(제목·날짜 등)가 깨졌어요. --- 두 줄을 남겨 주세요.");
    const { files, body } = await imageFiles(editing.author, text);
    const id = editing.path.split("/").pop()!.replace(/\.md$/, "");
    await commit([{ path: editing.path, text: body.endsWith("\n") ? body : body + "\n" }, ...files], `Update review: ${id}`);
    lastHref = `/blog/${id}`;
    return done("저장했어요", "사이트에 반영되는 것을 지켜보고 있어요");
  };

  // 글 삭제: 글 파일과, 이 글만 쓰던 그림(./img/…)을 커밋 하나로 지운다.
  // 같은 사람의 다른 글(템플릿 포함)이 같이 쓰는 그림은 남긴다
  const deletePost = async () => {
    if (!editing) throw new Error("지울 글을 먼저 골라 주세요.");
    if (editing.author !== myId()) throw new Error("내 글만 지울 수 있어요.");
    const { path, author } = editing;
    const file = await getFile(path);
    if (!file) throw new Error("글 파일을 찾지 못했어요. 이미 지워졌을 수 있어요.");
    const imgRefs = (text: string) => new Set([...text.matchAll(/\.\/img\/([^)\s"'?#]+)/g)].map((m) => decodeURIComponent(m[1])));
    const mine = imgRefs(file.text);
    const name = path.split("/").pop()!;
    const others = (await listDir(`src/content/blog/${author}`)).filter((f) => f.endsWith(".md") && f !== name);
    for (const f of others) {
      const t = (await getFile(`src/content/blog/${author}/${f}`))?.text ?? "";
      for (const used of imgRefs(t)) mine.delete(used);
    }
    const inDir = new Set(await listDir(`src/content/blog/${author}/img`));
    const images = [...mine].filter((n) => inDir.has(n)).map((n) => ({ path: `src/content/blog/${author}/img/${n}`, remove: true }));
    const id = name.replace(/\.md$/, "");
    // 좋아요 수(src/data/likes.json)에서도 뺀다
    const extra: NewFile[] = [];
    const likes = await getFile("src/data/likes.json").catch(() => null);
    if (likes) {
      try {
        const all = JSON.parse(likes.text) as Record<string, number>;
        if (`/blog/${id}` in all) {
          delete all[`/blog/${id}`];
          extra.push({ path: "src/data/likes.json", text: JSON.stringify(all, null, 2) + "\n" });
        }
      } catch {
        /* 못 읽으면 그대로 둔다 */
      }
    }
    await commit([{ path, remove: true }, ...images, ...extra], `Remove review: ${id}`);
    // 이 브라우저의 목록·마을에서 바로 숨기고, 글의 댓글 모음도 지운다
    markRemoved(id);
    const commentsGone = await deleteCommentsFor(id);
    data.posts = data.posts.filter((p) => p.path !== path);
    editing = null;
    lastHref = "";
    localStorage.removeItem(`${DRAFT_PREFIX}edit:${path}`);
    return done("글을 지웠어요", commentsGone ? "댓글까지 지웠어요. 사이트에서 사라지는 것을 지켜보고 있어요" : "댓글은 지우지 못했어요. 사이트에서 사라지는 것을 지켜보고 있어요");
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

  // ---------- 올리기 전 형식 검사 ----------
  // 그림 폴더 목록은 글쓴이마다 한 번만 읽는다
  const imgDirs = new Map<string, Promise<Set<string>>>();
  const repoImages = (author: string) => {
    if (!imgDirs.has(author)) imgDirs.set(author, listDir(`src/content/blog/${author}/img`).then((l) => new Set(l)).catch(() => new Set<string>()));
    return imgDirs.get(author)!;
  };
  let lintIssues: Issue[] = [];
  const lintForm = async (form: HTMLFormElement) => {
    const raw = form.matches("[data-w-edit]") && isRaw(form);
    let title = "";
    let categories: string[] | null = null;
    let tags: string[] = [];
    let body = "";
    let paper = { url: "", title: "", year: "" };
    if (raw) {
      const text = field(form, "text").value;
      const parts = splitFront(text);
      body = parts?.body ?? text;
      try {
        const f = readPostFields(parts?.front ?? "");
        ({ title, categories, tags } = f);
        paper = { url: f.paper.url, title: f.paper.title, year: f.paper.year };
      } catch {
        title = "?"; // 앞부분 검사는 배포 때 맡긴다
      }
    } else {
      title = val(form, "title");
      categories = list(val(form, "category"));
      tags = list(val(form, "tags"));
      body = field(form, "body").value;
      paper = { url: val(form, "paperUrl"), title: val(form, "paperTitle"), year: val(form, "paperYear") };
    }
    const author = editing?.author || (me()?.id ?? "");
    const inRepo = author ? await repoImages(author) : new Set<string>();
    return lintPost({
      title,
      categories,
      tags,
      body,
      paper,
      hasImage: (name) => inRepo.has(name) || uploads.some((u) => u.name === name),
      knownCategories: data.categories,
      knownTags: data.tags,
    }).map((i) => (raw && i.fix && (i.fix.kind === "category" || i.fix.kind === "tag") ? { ...i, fix: undefined } : i));
  };
  const showLint = (form: HTMLFormElement, issues: Issue[]) => {
    lintIssues = issues;
    const slot = form.querySelector<HTMLElement>("[data-w-lint]");
    if (!slot) return;
    if (!issues.length) {
      slot.innerHTML = "";
      return;
    }
    const errors = issues.some((i) => i.level === "error");
    slot.innerHTML = `<div class="writer-lint" role="alert">
      <b>${errors ? "올리기 전에 고쳐 주세요" : "올리기 전에 확인해 주세요"}</b>
      <ul>${issues
        .map(
          (i, n) => `<li class="is-${i.level}"><span>${esc(i.msg)}</span>${i.fix ? `<button type="button" class="writer-link" data-w-lint-fix="${n}">고치기</button>` : ""}</li>`,
        )
        .join("")}</ul>
      ${errors ? "" : `<small>괜찮으면 한 번 더 누르면 그대로 올려요.</small>`}
    </div>`;
  };
  const applyFix = async (form: HTMLFormElement, n: number) => {
    const fix = lintIssues[n]?.fix;
    if (!fix) return;
    if (fix.kind === "category" || fix.kind === "tag") {
      const input = field(form, fix.kind === "category" ? "category" : "tags");
      input.value = list(input.value)
        .map((x) => (x === fix.from ? fix.to : x))
        .join(", ");
    } else {
      const area = activeArea(form);
      if (area.name === "text") {
        const parts = splitFront(area.value);
        if (parts) area.value = area.value.slice(0, area.value.length - parts.body.length) + fixBody(parts.body, fix);
      } else area.value = fixBody(area.value, fix);
    }
    scheduleDraft(form);
    refreshPreview(form);
    showLint(form, await lintForm(form));
  };

  // ---------- 배포 결과 알림 ----------
  // 화면 아래 왼쪽 작은 카드. 다른 화면으로 가도 15분 안이면 이 화면을 다시 열 때 이어서 지켜본다
  const DEPLOY_KEY = "ml-blog-deploy-watch";
  let stopDeploy: (() => void) | null = null;
  const deployCard = (st: DeployState, href: string) => {
    let card = document.querySelector<HTMLElement>(".writer-deploy");
    if (!card) {
      card = document.createElement("div");
      card.className = "writer-deploy";
      card.setAttribute("role", "status");
      document.body.append(card);
    }
    card.dataset.phase = st.phase;
    const link =
      st.phase === "success"
        ? href
          ? `<a href="${esc(href)}">글 보기</a>`
          : ""
        : st.url && st.phase !== "waiting"
          ? `<a href="${esc(st.url)}" target="_blank" rel="noopener">${st.phase === "failure" ? "자세히" : "진행 보기"}</a>`
          : "";
    card.innerHTML = `<span class="writer-deploy-dot" aria-hidden="true"></span><span>${esc(st.text)}</span>${link}
      <button type="button" aria-label="닫기">×</button>`;
    card.querySelector("button")!.addEventListener("click", () => {
      stopDeploy?.();
      localStorage.removeItem(DEPLOY_KEY);
      card!.remove();
    });
  };
  const followDeploy = (sha: string, href: string, at = Date.now()) => {
    stopDeploy?.();
    localStorage.setItem(DEPLOY_KEY, JSON.stringify({ sha, href, at }));
    deployCard({ phase: "waiting", text: "배포를 시작하는 중…" }, href);
    stopDeploy = watchDeploy(data.repo, sha, (st) => {
      deployCard(st, href);
      if (st.phase !== "waiting" && st.phase !== "running") localStorage.removeItem(DEPLOY_KEY);
    });
  };
  try {
    const w = JSON.parse(localStorage.getItem(DEPLOY_KEY) ?? "null");
    if (w?.sha && Date.now() - w.at < 15 * 60_000) followDeploy(w.sha, w.href ?? "", w.at);
    else localStorage.removeItem(DEPLOY_KEY);
  } catch {
    localStorage.removeItem(DEPLOY_KEY);
  }

  // ---------- 태그 자동 완성 ----------
  // 쉼표 뒤 지금 쓰는 태그와 비슷한 기존 태그를 보여 준다 (누르거나 ↓·Enter 로 고른다)
  const tagSuggest = (input: HTMLInputElement) => {
    const box = input.parentElement?.querySelector<HTMLElement>("[data-w-suggest]");
    if (!box) return;
    const parts = input.value.split(",");
    const cur = parts.at(-1)!.trim().toLowerCase();
    const used = new Set(parts.slice(0, -1).map((t) => t.trim()));
    const hits = cur
      ? data.tags.filter((t) => !used.has(t) && t.toLowerCase().includes(cur) && t.toLowerCase() !== cur).sort((a, b) => Number(!a.toLowerCase().startsWith(cur)) - Number(!b.toLowerCase().startsWith(cur)))
      : [];
    box.hidden = !hits.length;
    box.innerHTML = hits
      .slice(0, 6)
      .map((t, i) => `<button type="button" data-w-tag="${esc(t)}"${i === 0 ? ' class="is-on"' : ""}>${esc(t)}</button>`)
      .join("");
  };
  const pickTag = (input: HTMLInputElement, tag: string) => {
    const parts = input.value.split(",").slice(0, -1).map((t) => t.trim()).filter(Boolean);
    input.value = [...parts, tag].join(", ") + ", ";
    input.focus();
    tagSuggest(input);
    scheduleDraft(input.form);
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
    const tagBtn = t.closest<HTMLElement>("[data-w-tag]");
    if (tagBtn) {
      pickTag(tagBtn.closest("label")!.querySelector("input")!, tagBtn.dataset.wTag!);
      return;
    }
    const fixBtn = t.closest<HTMLElement>("[data-w-lint-fix]");
    if (fixBtn) {
      await applyFix(fixBtn.closest("form")!, Number(fixBtn.dataset.wLintFix));
      return;
    }
    if (t.closest("[data-w-draft-restore]")) {
      restoreDraft(t.closest("form")!);
      return;
    }
    if (t.closest("[data-w-draft-drop]")) {
      const form = t.closest("form")!;
      localStorage.removeItem(draftKey(form));
      form.querySelector("[data-w-draft]")?.remove();
      return;
    }
    const mdTab = t.closest<HTMLElement>("[data-w-md-tab]");
    if (mdTab) {
      setPreview(mdTab.closest<HTMLElement>("[data-w-md]")!, mdTab.dataset.wMdTab === "preview");
      return;
    }
    if (t.closest("[data-w-mode]")) {
      switchMode(t.closest("form")!);
      return;
    }
    const del = t.closest<HTMLButtonElement>("[data-w-delete]");
    if (del) {
      if (busy || !editing) return;
      const title = el.querySelector<HTMLElement>("[data-w-editing-title]")?.textContent || "이 글";
      if (!confirm(`「${title}」 글을 지울까요?\n\n사이트의 모든 목록에서 사라지고, 이 글에만 쓴 그림과 댓글·좋아요도 같이 지워져요.\n되돌리려면 저장소 기록에서 복구해야 해요.`)) return;
      busy = true;
      del.disabled = true;
      del.textContent = "지우는 중…";
      try {
        const msg = await deletePost();
        const sha = lastSha;
        await render(msg);
        if (sha) followDeploy(sha, "");
        el.scrollIntoView({ block: "start", behavior: "smooth" });
      } catch (err) {
        del.disabled = false;
        del.textContent = "글 삭제";
        if (!token) return renderLogin((err as Error).message);
        showMsg((err as Error).message);
      } finally {
        busy = false;
      }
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
        const info = await lookupPaper(field("paperUrl").value.trim(), field("paperTitle").value.trim());
        const set = (n: string, v: string) => {
          if (v && !field(n).value.trim()) field(n).value = v;
        };
        set("paperTitle", info.title);
        set("paperAuthors", info.authors);
        set("paperYear", info.year);
        set("paperVenue", info.venue);
        // 태그 칸이 비어 있으면 논문 핵심어로 채운다 (사이트에 있는 태그를 먼저)
        if (field("tags") && !field("tags").value.trim()) {
          const tags = pickTags(info.keywords, data.tags, info.title);
          if (tags.length) field("tags").value = tags.join(", ");
        }
        field("paperTitle").dispatchEvent(new Event("input"));
        field("tags")?.dispatchEvent(new Event("input", { bubbles: true }));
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
      const area = activeArea(form);
      const [u] = uploads.splice(i, 1);
      area.value = area.value.replace(new RegExp(`\\n*!\\[[^\\]]*\\]\\(\\./img/${u.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^)]*\\)\\n*`), "\n\n");
      renderUploads(form);
      refreshPreview(form);
    }
  });

  el.addEventListener("change", async (e) => {
    const t = e.target as HTMLElement;
    scheduleDraft((t as HTMLInputElement).form ?? null);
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
    scheduleDraft(t.form ?? null);
    if (t.name === "tags" && t.closest(".writer-tags")) tagSuggest(t);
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
    saveAsDraft = Boolean((e as SubmitEvent).submitter?.matches("[data-w-save-draft]"));
    const btn = saveAsDraft ? form.querySelector<HTMLButtonElement>("[data-w-save-draft]")! : form.querySelector<HTMLButtonElement>("[data-w-submit]")!;
    const label = btn.textContent;
    btn.disabled = true;
    const isPost = form.matches("[data-w-post], [data-w-edit]");
    if (isPost) {
      // 형식 검사: 오류면 멈추고, 경고만이면 처음 한 번은 보여 주고 같은 내용으로 다시 누르면 올린다
      btn.textContent = "검사하는 중…";
      const issues = await lintForm(form).catch(() => [] as Issue[]);
      const snap = JSON.stringify(readValues(form)) + uploads.map((u) => u.name).join();
      const hasError = issues.some((i) => i.level === "error");
      // 임시 저장은 경고로 멈추지 않는다 (오류는 배포를 막으니 고쳐야 한다)
      if (hasError || (!saveAsDraft && issues.length && form.dataset.lintSeen !== snap)) {
        form.dataset.lintSeen = snap;
        showLint(form, issues);
        showMsg("");
        form.querySelector("[data-w-lint]")?.scrollIntoView({ block: "center", behavior: "smooth" });
        btn.disabled = false;
        btn.textContent = label;
        busy = false;
        return;
      }
      showLint(form, []);
    }
    btn.textContent = "저장하는 중…";
    const key = isPost ? draftKey(form) : "";
    try {
      lastSha = "";
      lastHref = "";
      const done = await save(form);
      const sha = lastSha;
      const href = lastHref;
      clearTimeout(draftTimer);
      if (key) localStorage.removeItem(key);
      await render(done);
      if (sha && isPost) followDeploy(sha, href);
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

  // 단축키: 본문 칸에서 Ctrl/Cmd+B·I·K 서식, 글 칸 어디서나 Ctrl/Cmd+S 저장. 태그 후보는 ↑↓·Enter·Esc
  el.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    const form = t.closest<HTMLFormElement>("[data-w-post], [data-w-edit]");
    if (!form) return;
    const box = t.matches("input[name=tags]") ? t.parentElement?.querySelector<HTMLElement>("[data-w-suggest]") : null;
    if (box && !box.hidden) {
      const items = [...box.querySelectorAll<HTMLElement>("[data-w-tag]")];
      const i = items.findIndex((b) => b.classList.contains("is-on"));
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const next = (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items.forEach((b, n) => b.classList.toggle("is-on", n === next));
        return;
      }
      if (e.key === "Enter" && i >= 0) {
        e.preventDefault();
        pickTag(t as HTMLInputElement, items[i].dataset.wTag!);
        return;
      }
      if (e.key === "Escape") {
        box.hidden = true;
        return;
      }
    }
    const area = t.matches("[data-w-md] textarea") ? (t as HTMLTextAreaElement) : null;
    // 글쓰기에서는 Ctrl/Cmd+S 가 바로 공개하지 않게 "임시 저장"으로
    handleShortcut(e, area, () => form.requestSubmit(form.querySelector<HTMLButtonElement>("[data-w-save-draft]") ?? undefined));
  });
  el.addEventListener("focusout", (e) => {
    const t = e.target as HTMLElement;
    if (t.matches("input[name=tags]")) setTimeout(() => t.parentElement?.querySelector<HTMLElement>("[data-w-suggest]")?.setAttribute("hidden", ""), 150);
  });
  // 그림 붙여넣기 (화면 캡처 → Ctrl/Cmd+V) 와 끌어다 놓기
  const imagesIn = (dt: DataTransfer | null) => Array.from(dt?.files ?? []).filter(isImage);
  el.addEventListener("paste", (e) => {
    const area = (e.target as HTMLElement).closest<HTMLTextAreaElement>("[data-w-md] textarea");
    const files = imagesIn(e.clipboardData);
    if (!area || !files.length) return;
    e.preventDefault();
    void addFiles(area.form!, files, area);
  });
  el.addEventListener("dragover", (e) => {
    const box = (e.target as HTMLElement).closest<HTMLElement>("[data-w-md]");
    if (!box || !e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    box.classList.add("is-drop");
  });
  el.addEventListener("dragleave", (e) => (e.target as HTMLElement).closest<HTMLElement>("[data-w-md]")?.classList.remove("is-drop"));
  el.addEventListener("drop", (e) => {
    const box = (e.target as HTMLElement).closest<HTMLElement>("[data-w-md]");
    if (!box) return;
    box.classList.remove("is-drop");
    const files = imagesIn(e.dataTransfer);
    if (!files.length) return;
    e.preventDefault();
    const area = box.querySelector<HTMLTextAreaElement>("textarea")!;
    void addFiles(area.form!, files, area);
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

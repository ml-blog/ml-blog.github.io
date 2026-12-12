// 로그인한 사람의 댓글 창: 사이트 로그인(GitHub App "ml-blog-app") 토큰으로 GitHub Discussions 에 바로 읽고 쓴다.
// giscus 를 따로 로그인하지 않아도 된다. 로그인 안 한 손님은 Feature.astro 가 예전처럼 giscus 창을 띄운다.
//
// giscus 와 같은 글(Discussion)을 쓴다: 제목 = 글 주소(예: blog/lora), 본문 끝 <!-- sha1: … --> (giscus strict 모드).
// 그래서 어느 쪽으로 남긴 댓글이든 양쪽에 다 보인다.
// 앱에 Discussions 읽기·쓰기 권한이 있어야 한다 (auth-worker/README.md "댓글"). 없으면 canUseMemberComments() 가 false.
import config from "@/config/config.json";
import features from "@/config/features.json";
import { freshToken, refreshLogin, storedToken, storedUser } from "@/features/writer/auth";

const settings = features.comments as { repo: string; repo_id: string; category: string; category_id: string };
const [OWNER, NAME] = settings.repo.split("/");
const APP = "ml-blog-app";

type Author = { login: string; avatarUrl: string; url: string } | null;
type Comment = {
  id: string;
  author: Author;
  bodyHTML: string;
  createdAt: string;
  isMinimized: boolean;
  viewerCanDelete: boolean;
  replies?: { nodes: Comment[] };
};
type Discussion = { id: string; title: string; body: string; url: string; comments: { totalCount: number; nodes: Comment[] } };

// ---------- GitHub GraphQL ----------
class GqlError extends Error {
  forbidden = false;
}
async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  let token = await freshToken();
  if (!token) throw new GqlError("로그인이 끝났어요. 오른쪽 위에서 다시 로그인해 주세요.");
  const go = () =>
    fetch("https://api.github.com/graphql", {
      method: "POST",
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
  let r = await go();
  if (r.status === 401) {
    token = await refreshLogin();
    if (!token) throw new GqlError("로그인이 끝났어요. 오른쪽 위에서 다시 로그인해 주세요.");
    r = await go();
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors?.length) {
    const msg: string = j.errors?.[0]?.message ?? j.message ?? `GitHub ${r.status}`;
    const e = new GqlError(`댓글을 처리하지 못했어요 (${msg}).`);
    e.forbidden = r.status === 403 || /not accessible by integration|FORBIDDEN/i.test(msg + JSON.stringify(j.errors ?? ""));
    throw e;
  }
  return j.data as T;
}

// 앱 설치에 Discussions 쓰기 권한이 있는지 (탭마다 한 번만 묻는다)
const PERM_KEY = "ml-blog-comments-perm";
export async function canUseMemberComments(): Promise<boolean> {
  const token = storedToken();
  if (!token) return false;
  const mark = token.slice(-8);
  const cached = sessionStorage.getItem(PERM_KEY);
  if (cached?.startsWith(`${mark}:`)) return cached.endsWith(":1");
  try {
    const t = (await freshToken()) || token;
    const r = await fetch("https://api.github.com/user/installations", {
      cache: "no-store",
      headers: { Authorization: `Bearer ${t}`, Accept: "application/vnd.github+json" },
    });
    if (!r.ok) return false;
    const j = await r.json();
    type Inst = { app_slug?: string; account?: { login?: string }; permissions?: Record<string, string> };
    const ok = (j.installations as Inst[] | undefined)?.some(
      (i) => i.app_slug === APP && i.account?.login?.toLowerCase() === OWNER.toLowerCase() && i.permissions?.discussions === "write",
    );
    sessionStorage.setItem(PERM_KEY, `${mark}:${ok ? 1 : 0}`);
    return Boolean(ok);
  } catch {
    return false;
  }
}

// ---------- 이 글의 Discussion 찾기·만들기 (giscus 와 같은 규칙) ----------
// giscus 의 term: 주소에서 맨 앞 / 와 확장자를 뺀 것 (홈은 "index")
const termOf = (path: string) => (path.length < 2 ? "index" : path.substring(1).replace(/\.\w+$/, ""));
async function sha1(text: string) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

const COMMENT_FIELDS = `id author { login avatarUrl url } bodyHTML createdAt isMinimized viewerCanDelete`;
const DISCUSSION_FIELDS = `id title body url comments(first: 100) { totalCount nodes { ${COMMENT_FIELDS} replies(first: 50) { nodes { ${COMMENT_FIELDS} } } } }`;

async function findDiscussion(term: string, hash: string): Promise<Discussion | null> {
  const match = (d: Discussion | null | undefined) => Boolean(d && d.title === term && d.body.includes(hash));
  // 1) giscus 처럼 본문의 sha1 으로 검색
  const q = `repo:${settings.repo} category:"${settings.category}" in:body ${hash}`;
  const s = await gql<{ search: { nodes: (Discussion | null)[] } }>(
    `query($q: String!) { search(type: DISCUSSION, query: $q, first: 5) { nodes { ... on Discussion { ${DISCUSSION_FIELDS} } } } }`,
    { q },
  );
  const hit = s.search.nodes.find(match);
  if (hit) return hit;
  // 2) 방금 만든 글은 검색에 늦게 잡혀서, 같은 분류의 최근 글을 제목으로도 찾아본다
  const l = await gql<{ repository: { discussions: { nodes: Discussion[] } } }>(
    `query($o: String!, $n: String!, $c: ID!) { repository(owner: $o, name: $n) { discussions(first: 50, categoryId: $c, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ${DISCUSSION_FIELDS} } } } }`,
    { o: OWNER, n: NAME, c: settings.category_id },
  );
  return l.repository.discussions.nodes.find(match) ?? null;
}

async function createDiscussion(term: string, hash: string): Promise<Discussion> {
  const meta = (n: string) => document.querySelector<HTMLMetaElement>(`meta[property='og:${n}'],meta[name='${n}']`)?.content ?? "";
  // 개발 서버(localhost)에서 만들어도 실제 사이트 주소가 들어가게
  const back = config.site.base_url.replace(/\/$/, "") + location.pathname;
  const body = `${meta("description")}\n\n${back}\n\n<!-- sha1: ${hash} -->`;
  const r = await gql<{ createDiscussion: { discussion: Discussion } }>(
    `mutation($r: ID!, $c: ID!, $t: String!, $b: String!) { createDiscussion(input: { repositoryId: $r, categoryId: $c, title: $t, body: $b }) { discussion { ${DISCUSSION_FIELDS} } } }`,
    { r: settings.repo_id, c: settings.category_id, t: term, b: body },
  );
  return r.createDiscussion.discussion;
}

// ---------- 화면 ----------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const when = (iso: string) =>
  new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .format(new Date(iso))
    .replace(/\.\s?/g, ".")
    .replace(/\.(\d{2}:)/, " $1")
    .replace(/\.$/, "");

// 크루(참여자)면 프로필 이름·캐릭터로, 아니면 GitHub 이름·사진으로 (Feature.astro 가 빌드 때 넘겨 준다)
type Crew = { id: string; name: string; photo: string; bg: string };
let crew: Crew[] = [];
const crewOf = (login?: string) => {
  const id = (login ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  return id ? crew.find((c) => c.id === id) : undefined;
};
const pic = (size: number, login?: string, avatarUrl?: string) => {
  const c = crewOf(login);
  if (c) return `<span class="cm-pic" style="width:${size}px;height:${size}px;background:${esc(c.bg)}"><img src="${esc(c.photo)}" alt="" width="${size}" height="${size}" /></span>`;
  return avatarUrl ? `<img src="${esc(avatarUrl)}" alt="" width="${size}" height="${size}" />` : `<span class="cm-noimg"></span>`;
};

const form = (reply?: string) => {
  const u = storedUser();
  const me = crewOf(u?.login);
  return `<form class="cm-form" data-cm-form${reply ? ` data-cm-reply="${esc(reply)}"` : ""}>
    ${
      reply
        ? ""
        : `<div class="cm-me">${pic(24, u?.login, u?.avatar)}<b>${esc(me?.name ?? u?.login ?? "")}</b><span>이름으로 남겨요</span></div>`
    }
    <textarea name="body" rows="${reply ? 2 : 3}" aria-label="${reply ? "답글" : "댓글"}" placeholder="${reply ? "답글을 남겨 주세요" : "댓글을 남겨 주세요"}"></textarea>
    <div class="cm-actions"><span class="cm-msg" data-cm-msg role="status"></span>
      ${reply ? `<button type="button" class="cm-link" data-cm-cancel>취소</button>` : ""}
      <button type="submit" class="btn btn-primary btn-sm">${reply ? "답글 남기기" : "댓글 남기기"}</button></div>
  </form>`;
};

const item = (c: Comment, isReply = false): string => {
  const a = c.author;
  const who = crewOf(a?.login);
  const name = who?.name ?? a?.login ?? "(지워진 계정)";
  const href = who ? `/crew/${who.id}` : a?.url;
  const body = c.isMinimized ? `<p class="cm-hidden">숨겨진 댓글이에요.</p>` : c.bodyHTML;
  return `<li class="cm-item" data-cm-id="${esc(c.id)}">
    <div class="cm-head">
      ${pic(28, a?.login, a?.avatarUrl)}
      <b>${href ? `<a href="${esc(href)}"${who ? "" : ' target="_blank" rel="noopener"'}>${esc(name)}</a>` : esc(name)}</b>
      <time datetime="${esc(c.createdAt)}">${when(c.createdAt)}</time>
    </div>
    <div class="cm-body content">${body}</div>
    <div class="cm-tools">
      ${isReply ? "" : `<button type="button" class="cm-link" data-cm-reply-open>답글</button>`}
      ${c.viewerCanDelete ? `<button type="button" class="cm-link cm-del" data-cm-del>삭제</button>` : ""}
    </div>
    ${isReply ? "" : `<ol class="cm-replies">${(c.replies?.nodes ?? []).map((r) => item(r, true)).join("")}</ol><div data-cm-reply-slot></div>`}
  </li>`;
};

// 로그인한 사람의 댓글 창을 host 안에 그린다. 권한 문제로 못 쓰면 onFallback() 으로 giscus 로 돌린다
export function mountMemberComments(host: HTMLElement, onFallback: () => void) {
  try {
    crew = JSON.parse(host.dataset.crew ?? "[]");
  } catch {
    crew = [];
  }
  const term = termOf(location.pathname);
  let discussion: Discussion | null = null;
  let hash = "";

  const draw = () => {
    const list = discussion?.comments.nodes ?? [];
    host.innerHTML = `<div class="cm">
      ${form()}
      ${list.length ? `<ol class="cm-list">${list.map((c) => item(c)).join("")}</ol>` : `<p class="cm-empty">아직 댓글이 없어요. 첫 댓글을 남겨 보세요.</p>`}
      ${discussion?.url ? `<p class="cm-foot">GitHub Discussions 에 저장돼요 · <a href="${esc(discussion.url)}" target="_blank" rel="noopener">GitHub 에서 보기</a></p>` : ""}
    </div>`;
  };

  const load = async () => {
    hash ||= await sha1(term);
    discussion = await findDiscussion(term, hash);
    draw();
    // 이 글의 댓글을 봤으니 아바타 메뉴의 새 댓글 수에서 뺀다
    if (term.startsWith("blog/")) {
      markCommentsSeen(term.slice(5));
      window.dispatchEvent(new Event("ml-blog-comments-seen"));
    }
  };

  const fail = (err: unknown, msgBox?: Element | null) => {
    if (err instanceof GqlError && err.forbidden) {
      sessionStorage.removeItem(PERM_KEY);
      onFallback();
      return;
    }
    const m = (err as Error).message;
    if (msgBox) msgBox.textContent = m;
    else host.innerHTML = `<p class="cm-error">${esc(m)}</p>`;
  };

  host.addEventListener("submit", async (e) => {
    const f = (e.target as HTMLElement).closest<HTMLFormElement>("[data-cm-form]");
    if (!f) return;
    e.preventDefault();
    const area = f.querySelector<HTMLTextAreaElement>("textarea")!;
    const btn = f.querySelector<HTMLButtonElement>("button[type=submit]")!;
    const msg = f.querySelector("[data-cm-msg]");
    const text = area.value.trim();
    if (!text) {
      if (msg) msg.textContent = "내용을 적어 주세요.";
      area.focus();
      return;
    }
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = "남기는 중…";
    if (msg) msg.textContent = "";
    try {
      hash ||= await sha1(term);
      discussion ??= (await findDiscussion(term, hash)) ?? (await createDiscussion(term, hash));
      await gql(
        `mutation($d: ID!, $b: String!, $r: ID) { addDiscussionComment(input: { discussionId: $d, body: $b, replyToId: $r }) { comment { id } } }`,
        { d: discussion.id, b: text, r: f.dataset.cmReply ?? null },
      );
      await load();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = label;
      fail(err, msg);
    }
  });

  host.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement;
    const li = t.closest<HTMLElement>("[data-cm-id]");
    if (t.closest("[data-cm-reply-open]") && li) {
      const slot = li.querySelector<HTMLElement>(":scope > [data-cm-reply-slot]")!;
      if (!slot.innerHTML) slot.innerHTML = form(li.dataset.cmId);
      slot.querySelector("textarea")?.focus();
    } else if (t.closest("[data-cm-cancel]")) {
      t.closest("[data-cm-reply-slot]")!.innerHTML = "";
    } else if (t.closest("[data-cm-del]") && li) {
      if (!confirm("이 댓글을 지울까요? 되돌릴 수 없어요.")) return;
      const btn = t.closest<HTMLButtonElement>("[data-cm-del]")!;
      btn.disabled = true;
      try {
        await gql(`mutation($id: ID!) { deleteDiscussionComment(input: { id: $id }) { comment { id } } }`, { id: li.dataset.cmId });
        await load();
      } catch (err) {
        btn.disabled = false;
        alert((err as Error).message);
      }
    }
  });

  host.innerHTML = `<p class="cm-empty">댓글 불러오는 중…</p>`;
  load().catch((err) => fail(err));
}

// ---------- 내 글에 달린 새 댓글 (오른쪽 위 아바타 메뉴) ----------
// 내 글(blog/<id>) 의 Discussion 에서, 다른 사람이 마지막으로 본 시각 뒤에 남긴 댓글·답글을 센다.
// 처음 볼 때는 "지금"을 본 시각으로 잡는다 (예전 댓글까지 새 댓글로 세지 않게).
// 탭마다 5분에 한 번만 GitHub 에 묻는다.
export type NewComments = { total: number; posts: { id: string; count: number; latest: string }[] };
const SEEN_KEY = "ml-blog-comments-seen";
const CACHE_KEY = "ml-blog-comments-new";
const seenAt = (login: string): string => {
  const all = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}") as Record<string, string>;
  if (!all[login]) {
    all[login] = new Date().toISOString();
    localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  }
  return all[login];
};
// 한 글을 열어 봤으면 그 글은 본 것으로 (postId 없으면 전부)
export function markCommentsSeen(postId?: string) {
  const login = storedUser()?.login;
  if (!login) return;
  if (!postId) {
    const all = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
    all[login] = new Date().toISOString();
    localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } else {
    const per = JSON.parse(localStorage.getItem(`${SEEN_KEY}:${login}`) ?? "{}");
    per[postId] = new Date().toISOString();
    localStorage.setItem(`${SEEN_KEY}:${login}`, JSON.stringify(per));
  }
  sessionStorage.removeItem(CACHE_KEY);
}
export async function newCommentsOnMyPosts(postIds: string[], force = false): Promise<NewComments> {
  const login = storedUser()?.login;
  const none = { total: 0, posts: [] };
  if (!login || !postIds.length || !storedToken()) return none;
  const since = seenAt(login);
  const per = JSON.parse(localStorage.getItem(`${SEEN_KEY}:${login}`) ?? "{}") as Record<string, string>;
  const cacheTag = `${login}:${since}:${JSON.stringify(per)}`;
  try {
    const c = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? "null");
    if (!force && c?.tag === cacheTag && Date.now() - c.at < 5 * 60_000) return c.value;
  } catch {
    /* 다시 묻는다 */
  }
  if (!(await canUseMemberComments())) return none;
  type Node = { author: { login: string } | null; createdAt: string };
  const d = await gql<{
    repository: { discussions: { nodes: { title: string; comments: { nodes: (Node & { replies: { nodes: Node[] } })[] } }[] } };
  }>(
    `query($owner: String!, $name: String!, $cat: ID!) { repository(owner: $owner, name: $name) {
      discussions(first: 50, categoryId: $cat, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { title
        comments(last: 30) { nodes { author { login } createdAt replies(last: 20) { nodes { author { login } createdAt } } } } } } } }`,
    { owner: OWNER, name: NAME, cat: settings.category_id },
  );
  const mine = new Set(postIds);
  const posts: NewComments["posts"] = [];
  for (const disc of d.repository.discussions.nodes) {
    const id = disc.title.replace(/^blog\//, "");
    if (!disc.title.startsWith("blog/") || !mine.has(id)) continue;
    const after = per[id] && per[id] > since ? per[id] : since;
    const fresh = disc.comments.nodes
      .flatMap((c) => [c, ...c.replies.nodes])
      .filter((c) => c.createdAt > after && c.author?.login.toLowerCase() !== login.toLowerCase());
    if (fresh.length) posts.push({ id, count: fresh.length, latest: fresh.map((c) => c.createdAt).sort().at(-1)! });
  }
  posts.sort((a, b) => b.latest.localeCompare(a.latest));
  const value = { total: posts.reduce((n, p) => n + p.count, 0), posts };
  sessionStorage.setItem(CACHE_KEY, JSON.stringify({ tag: cacheTag, at: Date.now(), value }));
  return value;
}

// 글을 지우면 그 글의 댓글 모음(Discussion)도 지운다. 없으면 아무것도 안 한다.
// 앱 권한이 없거나 실패하면 false (글 삭제는 그대로 진행된다)
export async function deleteCommentsFor(postId: string): Promise<boolean> {
  try {
    const term = `blog/${postId}`;
    const found = await findDiscussion(term, await sha1(term));
    if (!found) return true;
    await gql(`mutation($id: ID!) { deleteDiscussion(input: { id: $id }) { clientMutationId } }`, { id: found.id });
    return true;
  } catch {
    return false;
  }
}

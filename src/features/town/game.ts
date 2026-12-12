import { removedIds } from "@/lib/removedPosts";
import {
  BACKGROUNDS,
  cleanLook,
  profileLook,
  presetLook,
  presetPhotoUrl,
  photoUrl,
  whenPictureReady,
  pictureOf,
  PRESET_IDS,
  AVATAR_PRESETS,
  drawPerson,
  shade,
  randomLook,
  presetFromSeed,
  type Look,
  setHiResDraw,
  TOWN_ME_KEY,
} from "./avatar";
import {
  FONT,
  dayPhase,
  drawBench,
  drawBoard,
  drawBubble,
  drawBush,
  drawDuck,
  drawExp,
  drawFence,
  drawFountain,
  drawItem,
  drawLab,
  drawLamp,
  drawLibrary,
  drawNameTag,
  drawSignpost,
  drawTree,
  drawWallPaper,
  renderBackground,
  renderRoom,
  drawRoomLabels,
} from "./draw";
import { buildExp, buildLab, buildLibrary, type Room } from "./interior";
import { connectPresence, type Memo, type PeerState, type Presence } from "./presence";
import { freshToken, oauthReady, startLogin, storedToken, storedUser } from "@/features/writer/auth";
import type { Building, Interactable, Rect, Seat, TownAuthor, TownData, TownPost } from "./types";
import { T, buildWorld, distToRect, inRect, seeded, type World } from "./world";
import { giscusTheme } from "../comments/theme";

const SPEED = 170;
const REACH = 30;
const RADIUS = 9;
const EMOTES = ["👋", "❤️", "😂", "💡"];
const ME_KEY = TOWN_ME_KEY;
const LIKE_KEY = "ml-blog-likes";
const READ_KEY = "ml-blog-town-read";
const BANNERS = ["#c8574d", "#5c7fc4", "#e6b84a", "#8f7bc8"];

type Actor = {
  x: number;
  y: number;
  dir: number;
  moving: boolean;
  emote?: string;
  emoteAt?: number;
};
type Npc = Actor & {
  authorId: string;
  name: string;
  look: Look;
  greeting?: string;
  home: { x: number; y: number };
  target: { x: number; y: number } | null;
  wait: number;
  latest?: TownPost;
};
type Peer = PeerState & { rx: number; ry: number; seen: number };
type Focus = Interactable | Npc;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const day = (iso: string) => iso.slice(0, 10).replaceAll("-", ".");

function loadMe() {
  // 이름·모습은 브라우저에 기억하고, id 는 탭마다 따로 둔다 (같은 브라우저의 두 탭도 서로 보이게)
  let saved: { name?: string; look?: unknown; v?: number } = {};
  try {
    saved = JSON.parse(localStorage.getItem(ME_KEY) ?? "{}") ?? {};
  } catch {}
  let id = sessionStorage.getItem(ME_KEY + "-id");
  if (!id) {
    id = Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem(ME_KEY + "-id", id);
  }
  const me = {
    id,
    name: saved.name || `손님-${id.slice(0, 4)}`,
    // v2 부터 손님 기본 모습은 그림 캐릭터. 예전에 저장된 픽셀 모습(직접 꾸민 표시 없음)은 그림 캐릭터로 바꾼다
    // 저장된 후보·배경만 쓴다 (예전 픽셀 모습·직접 만든 그림 표시는 버리고 무작위 후보)
    look: (({ own, ...look }) => look)(cleanLook(saved.look, randomLook())),
  };
  localStorage.setItem(ME_KEY, JSON.stringify({ name: me.name, look: me.look, v: 2 }));
  return me;
}
const readJson = <V>(key: string): Record<string, V> => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
};
const likedSet = () => new Set(Object.keys(readJson<boolean>(LIKE_KEY)));
const readSet = () => new Set(Object.keys(readJson<number>(READ_KEY)));
const markRead = (id: string) => {
  const r = readJson<number>(READ_KEY);
  r[id] = Date.now();
  localStorage.setItem(READ_KEY, JSON.stringify(r));
};

// 연구실 화이트보드 메모: 마을 실시간 방에 붙으면 모두와 나누고, 못 붙으면 이 브라우저에만 저장
const MEMO_KEY = "ml-blog-town-memos";
const idOf = (login: string) => login.toLowerCase().replace(/[^a-z0-9-]/g, "");
const loadMemos = (lab: string): Memo[] => {
  const all = readJson<Memo[]>(MEMO_KEY);
  return Array.isArray(all[lab]) ? all[lab] : [];
};
const saveMemos = (lab: string, memos: Memo[]) => {
  const all = readJson<Memo[]>(MEMO_KEY);
  all[lab] = memos.slice(-12);
  localStorage.setItem(MEMO_KEY, JSON.stringify(all));
};

export function mountTown(root: HTMLElement): () => void {
  const data: TownData = JSON.parse(root.dataset.town!);
  const world: World = buildWorld(data);
  const bg = renderBackground(world);
  const catUrl = (c: string) => data.posts.find((p) => p.category === c)?.categoryUrl ?? "/categories";
  const library = world.buildings.find((b) => b.kind === "library")!;

  const canvas = root.querySelector<HTMLCanvasElement>("[data-town-canvas]")!;
  const ctx = canvas.getContext("2d")!;
  const mini = root.querySelector<HTMLCanvasElement>("[data-town-minimap]")!;
  const mctx = mini.getContext("2d")!;

  // 픽셀 느낌: 월드는 PIX 배 작은 캔버스에 그린 뒤 계단 현상 그대로 확대한다.
  // PIX = 1 이면 월드 한 픽셀 = 화면 1px 로, 캐릭터 그림(한 칸 = 1px)과 해상도가 같다.
  // 글자·캐릭터 그림은 모아 두었다가 원래 해상도로 덧그린다.
  const PIX = 1;
  const low = document.createElement("canvas");
  const lctx = low.getContext("2d")!;
  type QueuedText = { m: DOMMatrix; font: string; fill: CanvasRenderingContext2D["fillStyle"]; align: CanvasTextAlign; base: CanvasTextBaseline; alpha: number; text: string; x: number; y: number; max?: number };
  const textQueue: QueuedText[] = [];
  lctx.fillText = (text: string, x: number, y: number, max?: number) => {
    textQueue.push({ m: lctx.getTransform(), font: lctx.font, fill: lctx.fillStyle, align: lctx.textAlign, base: lctx.textBaseline, alpha: lctx.globalAlpha, text, x, y, max });
  };
  // 캐릭터 그림도 글자처럼 모았다가 원래 해상도로 덧그린다 (저해상도 층에 그리면 픽셀이 반으로 줄어든다)
  type QueuedSprite = { m: DOMMatrix; alpha: number; args: [CanvasImageSource, number, number, number, number, number, number, number, number] };
  const spriteQueue: QueuedSprite[] = [];
  setHiResDraw((c, img, ...rest) => {
    if (c !== lctx) return false;
    spriteQueue.push({ m: lctx.getTransform(), alpha: lctx.globalAlpha, args: [img, ...rest] });
    return true;
  });
  const panel = root.querySelector<HTMLElement>("[data-town-panel]")!;
  const statusEl = root.querySelector<HTMLElement>("[data-town-status]")!;
  const search = root.querySelector<HTMLInputElement>("[data-town-search]")!;
  const results = root.querySelector<HTMLElement>("[data-town-results]")!;
  const nameInput = root.querySelector<HTMLInputElement>("[data-town-name]")!;
  const editBtn = root.querySelector<HTMLButtonElement>("[data-town-edit]")!;
  const editor = root.querySelector<HTMLElement>("[data-town-editor]")!;

  const me = loadMe();
  // 로그인한 참여자는 마을에서도 내 프로필 이름·캐릭터로 다닌다 (다른 사람에게도 그렇게 보인다)
  const signedIn = storedToken() ? storedUser() : null;
  const myAuthor = signedIn ? data.authors.find((a) => a.id === idOf(signedIn.login)) : undefined;
  if (myAuthor) {
    me.name = myAuthor.name;
    me.look = profileLook(myAuthor.look, myAuthor.id);
  } else if (signedIn) me.name = signedIn.login; // 로그인했지만 프로필 등록 전: GitHub 아이디로
  // 마을에서 방금 올려 아직 배포되지 않은 글 (배포된 목록에 나타나면 지운다)
  const pendingIds = new Set<string>();
  const paintEditBtn = () => {
    editBtn.style.background = `${pictureOf(me.look).bg} url(${photoUrl(me.look)}) center / cover no-repeat`;
  };
  nameInput.value = me.name;
  paintEditBtn();

  // 여러 사람이 겹치지 않게 광장 안에서 조금씩 다른 곳에서 시작한다
  const player: Actor = {
    x: world.spawn.x + (Math.random() - 0.5) * T * 4,
    y: world.spawn.y + (Math.random() - 0.5) * 8,
    dir: 0,
    moving: false,
  };
  let moveTarget: { x: number; y: number } | null = null;
  let sidestep = 0;
  let pendingOpen: Interactable | null = null;
  let focus: Focus | null = null;
  let dismissedPanel: Focus | null = null;
  let liked = likedSet();
  let phase = dayPhase();
  const keys = new Set<string>();
  const peers = new Map<string, Peer>();
  let presence: Presence | null = null;
  // 마을 실시간 방에서 받은 연구실 메모
  const sharedMemos = new Map<string, Memo[]>();
  const memosOf = (lab: string): Memo[] => (presence?.shared ? (sharedMemos.get(lab) ?? []) : loadMemos(lab));
  const myLogin = () => presence?.me?.()?.login ?? null;
  let alive = true;
  // 건물 안에 들어가 있으면 room 이 채워진다
  let room: Room | null = null;
  let roomBg: HTMLCanvasElement | null = null;
  let lastBuilding: Building | null = null;
  // 자리에 앉아 있으면 그 자리
  let sitting: Seat | null = null;
  let recIdx = 0;
  let opinionOpen = false;
  let highlight: string | null = null; // 검색으로 찾아온 논문
  const area = (): { w: number; h: number; solids: Rect[]; interactables: Interactable[] } => room ?? world;
  const sceneId = () => (room ? room.scene : "town");

  // 참여자 NPC: 자기 연구실 앞을 돌아다닌다
  const rnd = seeded(Date.now() & 0xffff);
  const npcs: Npc[] = world.buildings
    .filter((b) => b.kind === "lab" && b.author)
    .map((b) => {
      const a = b.author!;
      const home = { x: b.door.x, y: b.door.y + T * 1.4 };
      return {
        authorId: a.id,
        name: a.name,
        // src/participants/<id>/profile.json 의 avatar, 비어 있으면 id 로 정해지는 기본값
        look: profileLook(a.look, a.id),
        greeting: a.greeting,
        home,
        x: home.x,
        y: home.y,
        dir: 0,
        moving: false,
        target: null,
        wait: 1 + rnd() * 2,
        latest: [...b.posts].sort((p, q) => q.date.localeCompare(p.date))[0],
      };
    });
  // 그 참여자가 지금 직접 접속해 있으면(나 자신이거나 로그인한 다른 사람) 대신 돌아다니던 NPC 는 숨긴다
  const shownNpcs = () =>
    npcs.filter((n) => !(myAuthor && n.authorId === myAuthor.id) && ![...peers.values()].some((p) => p.login === n.authorId));

  // ---------- 화면 크기 ----------
  let vw = 0;
  let vh = 0;
  let dpr = 1;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    vw = canvas.clientWidth;
    vh = canvas.clientHeight;
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    low.width = Math.ceil(vw / PIX);
    low.height = Math.ceil(vh / PIX);
    lctx.imageSmoothingEnabled = false;
    mini.width = Math.round(mini.clientWidth * dpr);
    mini.height = Math.round(mini.clientHeight * dpr);
    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  // 건물 안은 방 전체가 보이도록 지은 뒤 조금 확대해서 가구가 작아 보이지 않게 한다
  let roomZoom = 1;
  const camera = () => {
    const { w, h } = area();
    const z = room ? roomZoom : 1;
    const sw = vw / z;
    const sh = vh / z;
    const cx = w < sw ? (w - sw) / 2 : Math.max(0, Math.min(w - sw, player.x - sw / 2));
    const cy = h < sh ? (h - sh) / 2 : Math.max(0, Math.min(h - sh, player.y - sh / 2));
    return { cx, cy, z };
  };

  // ---------- 충돌 ----------
  const blocked = (x: number, y: number) => {
    const r: Rect = { x: x - RADIUS, y: y - RADIUS / 2, w: RADIUS * 2, h: RADIUS };
    return area().solids.some((s) => r.x < s.x + s.w && r.x + r.w > s.x && r.y < s.y + s.h && r.y + r.h > s.y);
  };
  const moveActor = (a: Actor, dx: number, dy: number) => {
    let moved = false;
    if (dx && !blocked(a.x + dx, a.y)) {
      a.x += dx;
      moved = true;
    }
    if (dy && !blocked(a.x, a.y + dy)) {
      a.y += dy;
      moved = true;
    }
    if (dx) a.dir = Math.sign(dx);
    return moved;
  };

  // ---------- 상호작용 ----------
  const isNpc = (f: unknown): f is Npc => !!f && (f as Npc).authorId !== undefined;
  const seatIt = (s: Seat) => area().interactables.find((i) => i.kind === "seat" && i.seat === s) ?? null;
  const nearest = (): Focus | null => {
    if (sitting) return seatIt(sitting);
    let best: Focus | null = null;
    let bd = REACH;
    for (const it of area().interactables) {
      const d = distToRect(player.x, player.y - 8, it.rect);
      if (d < bd) {
        bd = d;
        best = it;
      }
    }
    for (const n of room ? [] : shownNpcs()) {
      const d = Math.hypot(n.x - player.x, n.y - player.y) - 14;
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  };

  // 추천: 아직 안 읽은 글 → 좋아요 많은 글 → 최신 글
  const recommend = (scope: string | null) => {
    const read = readSet();
    const likedNow = likedSet();
    const seen = (p: TownPost) => read.has(p.id) || likedNow.has(`/blog/${p.id}`);
    const likes = (p: TownPost) => data.likes[`/blog/${p.id}`] ?? 0;
    return data.posts
      .filter((p) => !scope || p.author === scope)
      .sort((a, b) => Number(seen(a)) - Number(seen(b)) || likes(b) - likes(a) || b.date.localeCompare(a.date))
      .map((p) => ({ post: p, seen: seen(p), likes: likes(p) }));
  };
  const currentRec = () => {
    if (!sitting) return null;
    const list = recommend(sitting.scope);
    return list.length ? list[recIdx % list.length] : null;
  };

  // 사람·연구실에 다가갔을 때 함께 쓰는 프로필 카드
  const profileCard = (a: TownAuthor, kicker: string, quote?: string) => `<div class="town-house">
      <a class="town-house-photo" href="${a.url}" aria-label="${esc(a.name)} 프로필">${
        (() => {
          const pic = pictureOf(profileLook(a.look, a.id));
          return `<img src="${pic.photo}" alt="" style="background:${pic.bg}" />`;
        })()
      }</a>
      <div class="town-house-body">
        ${kicker ? `<p class="town-panel-kicker">${esc(kicker)}</p>` : ""}
        <p class="town-panel-title brand-name"><a href="${a.url}">${esc(a.name)}</a></p>
        ${quote ? `<p class="town-panel-text">“${esc(quote)}”</p>` : a.description ? `<p class="town-panel-text">${esc(a.description)}</p>` : ""}
        ${a.nowReading ? `<p class="town-house-reading">📖 요즘 읽는 중 · ${esc(a.nowReading)}</p>` : ""}
      </div>
    </div>`;
  const readBtn = (p: TownPost, label = "읽으러 가기") =>
    `<a class="btn btn-primary btn-sm" href="${p.url}" data-read="${esc(p.id)}">${label} <span class="opacity-60">(Enter)</span></a>`;
  const enterBtn = (label: string) =>
    `<div class="town-panel-actions"><button type="button" class="btn btn-primary btn-sm" data-town-enter>${label} <span class="opacity-60">(Enter)</span></button></div>`;

  const renderPanel = () => {
    const f = focus;
    if (dismissedPanel !== f) dismissedPanel = null;
    panel.classList.toggle("town-panel-wide", !!f && !isNpc(f) && f.kind === "opinion" && opinionOpen);
    if (!f || f === dismissedPanel) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const canClose = !isNpc(f) && (f.kind === "building" ? f.building.kind === "lab" : f.kind === "exit" && lastBuilding?.kind === "lab");
    panel.classList.toggle("town-panel-closable", canClose);
    let html = "";
    if (isNpc(f)) {
      const a = data.authors.find((x) => x.id === f.authorId)!;
      html = profileCard(a, "", f.greeting);
      if (f.latest) html += `<div class="town-panel-actions">${readBtn(f.latest, "최근 글 읽기")}</div>`;
    } else if (f.kind === "building") {
      const b = f.building;
      if (b.kind === "library") {
        const cats = new Set(data.posts.map((p) => p.category)).size;
        html = `<p class="town-panel-kicker">📚 도서관 · 카테고리 ${cats}개 · 논문 ${data.posts.length}편</p>
          <p class="town-panel-title">도서관</p>
          <p class="town-panel-text">카테고리별 책장에서 논문을 고르거나, 열람석에 앉아 읽을 논문을 추천받아 보세요.</p>${enterBtn("들어가기")}`;
      } else if (b.kind === "exp") {
        html = `<p class="town-panel-kicker">🧪 실험실</p>
          <p class="town-panel-title">실험실</p>
          <p class="town-panel-text">읽은 논문에 대한 생각, 해 보고 싶은 실험, 마을에 바라는 점을 의견 게시판에 남겨 주세요.</p>${enterBtn("들어가기")}`;
      } else {
        html = profileCard(b.author!, `${b.label} · 논문 ${b.posts.length}편`) + enterBtn("연구실 들어가기");
      }
    } else if (f.kind === "shelf") {
      const p = f.post;
      html = `<p class="town-panel-kicker">${esc(p.category)} · ${esc(p.authorName)} · ${day(p.date)}${pendingIds.has(p.id) ? " · ⏳ 배포 중" : ""}</p>
        <p class="town-panel-title">${esc(p.title)}</p>
        ${p.summary ? `<p class="town-panel-text">${esc(p.summary)}</p>` : ""}
        <div class="town-panel-actions">${readBtn(p)}</div>`;
    } else if (f.kind === "catshelf") {
      const read = readSet();
      html = `<p class="town-panel-kicker">📚 책장 · 논문 ${f.posts.length}편</p>
        <p class="town-panel-title">${esc(f.category)}</p>
        <ul class="town-pick">${f.posts
          .map(
            (p) => `<li${p.id === highlight ? ' class="is-hit"' : ""}><a href="${p.url}" data-read="${esc(p.id)}">
              <span>${read.has(p.id) ? "" : '<i class="town-new">NEW</i>'}${esc(p.title)}</span>
              <small>${esc(p.authorName)} · ${day(p.date)}</small></a></li>`,
          )
          .join("")}</ul>
        <div class="town-panel-actions"><a class="btn btn-outline-primary btn-sm" href="${f.url}">카테고리 페이지 <span class="opacity-60">(Enter)</span></a></div>`;
    } else if (f.kind === "seat") {
      const rec = sitting === f.seat ? currentRec() : null;
      const where = f.seat.scope ? `${data.authors.find((a) => a.id === f.seat.scope)?.name ?? ""}의 글 중에서` : "모든 글 중에서";
      if (sitting === f.seat) {
        html = rec
          ? `<p class="town-panel-kicker">💺 오늘 읽어 볼 논문 · ${where}</p>
            <p class="town-panel-title">${esc(rec.post.title)}</p>
            <p class="town-panel-text">${esc(rec.post.category)} · ${esc(rec.post.authorName)} · ${day(rec.post.date)}</p>
            ${rec.post.summary ? `<p class="town-panel-text">${esc(rec.post.summary)}</p>` : ""}
            <p class="town-house-reading">${rec.seen ? "다시 읽어 보기 좋은 글" : "아직 안 읽은 글"}${rec.likes ? ` · ❤️ ${rec.likes}` : ""}</p>
            <div class="town-panel-actions">${readBtn(rec.post)}
              <button type="button" class="btn btn-outline-primary btn-sm" data-town-next>다른 추천 <span class="opacity-60">(R)</span></button>
              <button type="button" class="btn btn-outline-primary btn-sm" data-town-stand>일어나기 <span class="opacity-60">(Esc)</span></button></div>`
          : `<p class="town-panel-kicker">💺 자리</p><p class="town-panel-text">아직 추천할 글이 없어요.</p>
            <div class="town-panel-actions"><button type="button" class="btn btn-outline-primary btn-sm" data-town-stand>일어나기</button></div>`;
      } else {
        html = `<p class="town-panel-kicker">💺 빈 자리</p>
          <p class="town-panel-text">앉으면 ${where} 읽을 논문을 추천해 드려요.</p>
          <div class="town-panel-actions"><button type="button" class="btn btn-primary btn-sm" data-town-sit>앉기 <span class="opacity-60">(Enter)</span></button></div>`;
      }
    } else if (f.kind === "opinion") {
      html = opinionOpen
        ? `<p class="town-panel-kicker">🧪 실험실 의견 게시판</p><div data-town-giscus class="town-giscus"></div>`
        : `<p class="town-panel-kicker">🧪 실험실</p>
          <p class="town-panel-title">💬 의견 게시판</p>
          <p class="town-panel-text">논문에 대한 생각, 다음에 읽고 싶은 논문, 마을에 바라는 점을 자유롭게 남겨 주세요.</p>
          <div class="town-panel-actions"><button type="button" class="btn btn-primary btn-sm" data-town-opinion>의견 보기·남기기 <span class="opacity-60">(Enter)</span></button></div>`;
    } else if (f.kind === "memo") {
      const memos = memosOf(f.lab);
      const shared = !!presence?.shared;
      const login = myLogin();
      const owner = data.authors.find((a) => a.id === f.lab);
      const canWrite = !shared || !!login;
      const canDel = (m: Memo) => !shared || (!!login && (idOf(m.login ?? "") === idOf(login) || f.lab === idOf(login)));
      html = `<p class="town-panel-kicker">🖊️ ${owner ? `${esc(owner.name)} 연구실 ` : ""}화이트보드</p>
        ${
          canWrite
            ? `<form data-town-memo class="town-memo-form">
          <input class="town-memo-input" name="memo" maxlength="60" autocomplete="off" placeholder="${owner && login && f.lab !== idOf(login) ? `${esc(owner.name)}님에게 메모 남기기` : "화이트보드에 메모 붙이기"}" aria-label="메모" />
          <button type="submit" class="btn btn-primary btn-sm">붙이기</button>
        </form>`
            : `<p class="town-panel-text">로그인한 멤버는 여기에 메모를 남길 수 있어요.</p>
        <div class="town-panel-actions"><button type="button" class="btn btn-primary btn-sm" data-town-login>GitHub 로 로그인</button></div>`
        }
        ${
          memos.length
            ? `<ul class="town-memos">${memos
                .map(
                  (m, i) => `<li><span>${esc(m.text)}</span><small>${esc(m.name)} · ${day(new Date(m.at).toISOString())}</small>
                  ${canDel(m) ? `<button type="button" data-memo-del="${esc(shared ? (m.id ?? "") : String(i))}" aria-label="메모 지우기">×</button>` : ""}</li>`,
                )
                .reverse()
                .join("")}</ul>`
            : ""
        }
        <p class="town-memo-note">${shared ? "연구실 주인과 마을에 오는 모두에게 보여요 · 쓴 사람과 연구실 주인이 지울 수 있어요" : "메모는 이 브라우저에만 저장돼요"} · 최대 60자</p>`;
    } else if (f.kind === "kiosk") {
      html = `<p class="town-panel-kicker">🔎 논문 검색대</p>
        <p class="town-panel-text">제목·카테고리·글쓴이로 찾으면 그 논문이 꽂힌 책장으로 데려다 줘요.</p>
        <div class="town-panel-actions"><button type="button" class="btn btn-primary btn-sm" data-town-find>검색하기 <span class="opacity-60">(Enter)</span></button></div>`;
    } else if (f.kind === "exit") {
      html = `<p class="town-panel-kicker">${room ? esc(room.title) : ""}</p>
        <p class="town-panel-title">밖으로 나갈까요?</p>
        <div class="town-panel-actions"><button type="button" class="btn btn-primary btn-sm" data-town-exit>나가기 <span class="opacity-60">(Enter)</span></button></div>`;
    } else if (f.kind === "board") {
      const w = data.thisWeek;
      html = `<p class="town-panel-kicker">📌 광장 게시판</p>`;
      html += w?.paper
        ? `<p class="town-panel-title">이번 주에 읽을 논문</p>
           <p class="town-panel-text"><b class="town-oneline" title="${esc(w.paper)}">${esc(w.paper)}</b>${w.presenter || w.date ? `${[w.presenter && `발표 ${esc(w.presenter)}`, w.date].filter(Boolean).join(" · ")}` : ""}</p>
           ${w.link ? `<div class="town-panel-actions"><a class="btn btn-primary btn-sm" href="${w.link}" target="_blank" rel="noopener noreferrer">논문 보기 <span class="opacity-60">(Enter)</span></a></div>` : ""}`
        : `<p class="town-panel-text">이번 주 논문이 아직 정해지지 않았어요.</p>`;
    }
    panel.innerHTML = html;
    // 버튼이 하나뿐인 카드는 버튼을 글 오른쪽에 둬서 카드 높이를 줄인다
    panel.classList.remove("town-panel-inline");
    const acts = panel.querySelector<HTMLElement>(":scope > .town-panel-actions");
    if (acts && acts.children.length === 1 && !panel.querySelector(".town-pick, .town-house, .town-oneline")) {
      const main = document.createElement("div");
      main.className = "town-panel-main";
      while (panel.firstChild && panel.firstChild !== acts) main.appendChild(panel.firstChild);
      panel.prepend(main);
      panel.classList.add("town-panel-inline");
    }
    if (canClose) {
      panel.insertAdjacentHTML("afterbegin", '<button type="button" class="btn town-panel-close" data-town-close aria-label="팝업 닫기">×</button>');
    }
    if (!isNpc(f) && f.kind === "opinion" && opinionOpen) mountGiscus(panel.querySelector("[data-town-giscus]")!);
  };

  // 실험실 의견 게시판: giscus (features.json 의 comments 설정을 그대로 쓴다)
  const mountGiscus = (host: HTMLElement) => {
    const c = data.comments;
    if (!c?.repo || !c.repoId || !c.categoryId) {
      host.innerHTML = `<p class="town-panel-text">아직 의견 게시판이 연결되지 않았어요. <code>src/config/features.json</code>의 <code>comments</code>(giscus) 설정을 채우면 여기에 의견을 남길 수 있어요.</p>`;
      return;
    }
    const s = document.createElement("script");
    s.src = "https://giscus.app/client.js";
    s.async = true;
    s.crossOrigin = "anonymous";
    const attrs: Record<string, string> = {
      "data-repo": c.repo,
      "data-repo-id": c.repoId,
      "data-category": c.category,
      "data-category-id": c.categoryId,
      "data-mapping": "specific",
      "data-term": "Town 실험실 의견 게시판",
      "data-strict": "1",
      "data-reactions-enabled": "0",
      "data-emit-metadata": "0",
      "data-input-position": "top",
      "data-theme": giscusTheme(document.documentElement.classList.contains("dark")),
      "data-lang": c.lang || "ko",
      "data-loading": "lazy",
    };
    for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
    host.appendChild(s);
  };

  const go = (p: TownPost) => {
    markRead(p.id);
    location.href = p.url;
  };
  const activate = (f: Focus | null) => {
    if (!f) return;
    if (isNpc(f)) {
      if (f.latest) go(f.latest);
    } else if (f.kind === "shelf") go(f.post);
    else if (f.kind === "building") enter(f.building);
    else if (f.kind === "catshelf") location.href = f.url;
    else if (f.kind === "seat") {
      if (sitting !== f.seat) sit(f.seat);
      else {
        const rec = currentRec();
        if (rec) go(rec.post);
      }
    } else if (f.kind === "opinion") {
      if (!opinionOpen) {
        opinionOpen = true;
        renderPanel();
      }
    } else if (f.kind === "memo") panel.querySelector<HTMLInputElement>("[data-town-memo] input")?.focus();
    else if (f.kind === "kiosk") search.focus();
    else if (f.kind === "exit") leaveRoom();
    else if (f.kind === "board" && data.thisWeek?.link) window.open(data.thisWeek.link, "_blank", "noopener");
  };

  // ---------- 앉기 ----------
  const sit = (s: Seat) => {
    sitting = s;
    player.x = s.x;
    player.y = s.y;
    player.moving = false;
    moveTarget = null;
    pendingOpen = null;
    recIdx = 0;
    focus = seatIt(s);
    renderPanel();
    broadcast(true);
  };
  const stand = () => {
    if (!sitting) return;
    if (sitting.up) {
      player.x = sitting.up.x;
      player.y = sitting.up.y;
    }
    sitting = null;
    focus = null;
    renderPanel();
    broadcast(true);
  };
  const nextRec = () => {
    if (!sitting) return;
    recIdx++;
    renderPanel();
  };

  // ---------- 건물 드나들기 ----------
  const enter = (b: Building, at?: { x: number; y: number }) => {
    lastBuilding = b;
    sitting = null;
    roomZoom = vw >= 640 ? 1.12 : 1; // 아주 조금만 확대
    const rw = vw / roomZoom;
    const rh = vh / roomZoom;
    room =
      b.kind === "library"
        ? buildLibrary(b, data.posts, rw, rh, catUrl)
        : b.kind === "exp"
          ? buildExp(b, rw, rh)
          : buildLab(b, rw, rh);
    if (b.kind === "lab" && b.author) presence?.askMemos?.(b.author.id);
    roomBg = renderRoom(room, phase.night);
    player.x = at?.x ?? room.spawn.x;
    player.y = at?.y ?? room.spawn.y;
    moveTarget = null;
    pendingOpen = null;
    focus = null;
    opinionOpen = false;
    renderPanel();
    mini.style.visibility = "hidden";
    broadcast(true);
  };
  const leaveRoom = () => {
    if (!room) return;
    room = null;
    roomBg = null;
    sitting = null;
    highlight = null;
    if (lastBuilding) {
      player.x = lastBuilding.door.x;
      player.y = lastBuilding.door.y + T * 1.1;
    }
    moveTarget = null;
    focus = null;
    renderPanel();
    mini.style.visibility = "";
    broadcast(true);
  };
  const onPanelClick = (ev: Event) => {
    const el = ev.target as HTMLElement;
    if (el.closest("[data-town-close]")) {
      dismissedPanel = focus;
      renderPanel();
      canvas.focus({ preventScroll: true });
      return;
    }
    const read = el.closest<HTMLElement>("[data-read]");
    if (read) return markRead(read.dataset.read!);
    if (el.closest("[data-town-enter]") && focus && !isNpc(focus) && focus.kind === "building") enter(focus.building);
    else if (el.closest("[data-town-exit]")) leaveRoom();
    else if (el.closest("[data-town-sit]") && focus && !isNpc(focus) && focus.kind === "seat") sit(focus.seat);
    else if (el.closest("[data-town-stand]")) stand();
    else if (el.closest("[data-town-next]")) nextRec();
    else if (el.closest("[data-town-opinion]")) activate(focus);
    else if (el.closest("[data-town-find]")) search.focus();
    else if (el.closest("[data-town-login]")) {
      if (oauthReady()) startLogin();
      else location.href = "/profile";
    } else if (el.closest("[data-memo-del]") && focus && !isNpc(focus) && focus.kind === "memo") {
      const key = el.closest<HTMLElement>("[data-memo-del]")!.dataset.memoDel!;
      if (presence?.shared) {
        if (confirm("이 메모를 삭제할까요?")) presence.delMemo?.(focus.lab, key);
        return;
      }
      const memos = loadMemos(focus.lab);
      memos.splice(Number(key), 1);
      saveMemos(focus.lab, memos);
      renderPanel();
    }
  };
  panel.addEventListener("click", onPanelClick);
  const onPanelSubmit = (ev: Event) => {
    const form = (ev.target as HTMLElement).closest<HTMLFormElement>("[data-town-memo]");
    if (!form || !focus || isNpc(focus) || focus.kind !== "memo") return;
    ev.preventDefault();
    const input = form.querySelector("input")!;
    const text = input.value.trim().slice(0, 60);
    if (!text) return;
    if (presence?.shared) {
      presence.addMemo?.(focus.lab, text, me.name);
      input.value = "";
      return;
    }
    saveMemos(focus.lab, [...loadMemos(focus.lab), { text, name: me.name, at: Date.now() }]);
    renderPanel();
    panel.querySelector<HTMLInputElement>("[data-town-memo] input")?.focus();
  };
  panel.addEventListener("submit", onPanelSubmit);

  // ---------- 입력 ----------
  const typing = (e: Event) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (typing(e)) return;
    const k = e.key.toLowerCase();
    if (k === "escape" && !editor.hasAttribute("hidden")) return setEditor(false);
    if (k === "escape" && sitting) return stand();
    if (k === "escape" && room) return leaveRoom();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
      keys.add(k);
      moveTarget = null;
      pendingOpen = null;
      e.preventDefault();
    } else if (k === "enter" || k === "e" || k === " ") {
      if ((k === "enter" || k === " ") && e.target instanceof HTMLElement && e.target.matches("[data-town-close]")) return;
      e.preventDefault();
      activate(focus);
    } else if (k === "r" && sitting) {
      nextRec();
    } else if (["1", "2", "3", "4"].includes(k)) {
      emote(EMOTES[Number(k) - 1]);
    }
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
  const onBlur = () => keys.clear();

  const toWorld = (ev: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const { cx, cy, z } = camera();
    return { x: (ev.clientX - rect.left) / z + cx, y: (ev.clientY - rect.top) / z + cy };
  };
  // 눌렀을 때 맞는 영역: 바닥 자리보다 위로 솟은 그림까지 포함
  const hitRect = (it: Interactable): Rect => {
    const r = it.rect;
    const up = (n: number) => ({ x: r.x, y: r.y - n, w: r.w, h: r.h + n });
    switch (it.kind) {
      case "shelf": {
        const wp = room?.papers.find((w) => w.post.id === it.post.id);
        return wp ? { x: wp.rect.x, y: wp.rect.y, w: wp.rect.w, h: r.y + r.h - wp.rect.y } : r;
      }
      case "catshelf":
        return up(T * 3.8);
      case "opinion":
        return up(T * 3);
      case "memo":
        return up(48);
      case "kiosk":
        return up(64);
      case "board":
        return up(66);
      case "building":
        return up(16);
      default:
        return r;
    }
  };
  const onPointerDown = (ev: PointerEvent) => {
    canvas.focus();
    const p = toWorld(ev);
    const npc = room ? undefined : shownNpcs().find((n) => Math.hypot(n.x - p.x, n.y - 18 - p.y) < 22);
    const hit: Focus | undefined = npc ?? area().interactables.find((it) => inRect(p.x, p.y, hitRect(it)));
    if (hit && focus === hit) return activate(hit);
    if (sitting) stand();
    if (!hit) {
      pendingOpen = null;
      moveTarget = p;
      return;
    }
    if (!isNpc(hit) && hit.kind === "seat") {
      // 가까운 자리는 바로 앉고, 먼 자리는 걸어간 뒤 앉는다
      if (Math.hypot(hit.seat.x - player.x, hit.seat.y - player.y) < 90) return sit(hit.seat);
      pendingOpen = hit;
      moveTarget = { x: hit.seat.x, y: hit.seat.y };
      return;
    }
    const r = isNpc(hit) ? { x: hit.x - 10, y: hit.y - 10, w: 20, h: 20 } : hit.rect;
    pendingOpen = isNpc(hit) ? null : hit;
    moveTarget = { x: r.x + r.w / 2, y: !isNpc(hit) && hit.kind === "exit" ? r.y + r.h / 2 : r.y + r.h + 16 };
  };

  // 미니맵 클릭 → 그곳으로 걸어간다
  const onMiniDown = (ev: PointerEvent) => {
    if (room) return;
    const rect = mini.getBoundingClientRect();
    const s = Math.min(rect.width / world.w, rect.height / world.h);
    const offX = (rect.width - world.w * s) / 2;
    const offY = (rect.height - world.h * s) / 2;
    if (sitting) stand();
    moveTarget = { x: (ev.clientX - rect.left - offX) / s, y: (ev.clientY - rect.top - offY) / s };
    pendingOpen = null;
  };

  // ---------- 이모티콘 ----------
  const emote = (e: string) => {
    player.emote = e;
    player.emoteAt = performance.now();
    broadcast(true);
  };
  const emoteBtns = [...root.querySelectorAll<HTMLButtonElement>("[data-emote]")];
  const onEmoteClick = (ev: Event) => emote((ev.currentTarget as HTMLElement).dataset.emote!);
  emoteBtns.forEach((b) => b.addEventListener("click", onEmoteClick));

  // ---------- 이름·캐릭터 색 ----------
  const saveMe = () => localStorage.setItem(ME_KEY, JSON.stringify({ name: me.name, look: me.look, v: 2 }));
  const onName = () => {
    me.name = nameInput.value.trim().slice(0, 12) || me.name;
    saveMe();
    broadcast(true);
  };
  nameInput.addEventListener("change", onName);

  // 꾸미기 창: 그림 캐릭터 중 하나와 배경색을 고른다 (옷·머리 꾸미기는 없다)
  const renderEditor = () => {
    const row = (title: string, body: string) => `<div class="town-editor-row"><span>${title}</span><div>${body}</div></div>`;
    editor.querySelector("[data-town-options]")!.innerHTML =
      `<img class="town-editor-preview" src="${photoUrl(me.look)}" style="background:${pictureOf(me.look)?.bg ?? "transparent"}" alt="내 캐릭터 미리보기" />
      <div class="town-editor-parts">${row(
        "캐릭터",
        PRESET_IDS.map((id) => {
          const on = me.look.preset === id;
          const label = esc(AVATAR_PRESETS[id].name);
          return `<button type="button" data-preset="${id}" aria-pressed="${on}" title="${label}" aria-label="${label}" class="town-part"><img src="${presetPhotoUrl(id)}" style="background:${pictureOf(me.look)?.bg ?? AVATAR_PRESETS[id].bg}" alt="" /></button>`;
        }).join(""),
      )}${row(
        "배경",
        BACKGROUNDS.map(
          (b) => `<button type="button" data-bg="${b.color}" aria-pressed="${pictureOf(me.look)?.bg === b.color}" title="${esc(b.name)}" aria-label="${esc(b.name)}" class="town-swatch" style="background:${b.color}"></button>`,
        ).join(""),
      )}</div>`;
    whenPictureReady(me.look, () => {
      renderEditor();
      paintEditBtn();
    });
  };
  const setEditor = (open: boolean) => {
    editor.hidden = !open;
    editBtn.setAttribute("aria-expanded", String(open));
    if (open) {
      renderEditor();
      // 창 왼쪽 밖으로 나가면 안으로 당긴다
      editor.style.right = "0px";
      const left = editor.getBoundingClientRect().left;
      if (left < 8) editor.style.right = `${left - 8}px`;
    }
  };
  const onEditClick = () => setEditor(editor.hasAttribute("hidden"));
  const onEditorClick = (ev: Event) => {
    const pre = (ev.target as HTMLElement).closest<HTMLElement>("[data-preset]");
    const bgBtn = (ev.target as HTMLElement).closest<HTMLElement>("[data-bg]");
    // 캐릭터를 바꿔도 고른 배경은 그대로
    if (pre)
      me.look = {
        ...presetLook(pre.dataset.preset as (typeof PRESET_IDS)[number]),
        ...(me.look.bg ? { bg: me.look.bg } : {}),
      };
    else if (bgBtn) me.look = { ...me.look, bg: bgBtn.dataset.bg };
    else return;
    saveMe();
    broadcast(true);
    paintEditBtn();
    renderEditor();
  };
  const onDocDown = (ev: PointerEvent) => {
    if (editor.hasAttribute("hidden")) return;
    const t = ev.target as Node;
    if (!editor.contains(t) && !editBtn.contains(t)) setEditor(false);
  };
  editBtn.addEventListener("click", onEditClick);
  editor.addEventListener("click", onEditorClick);
  document.addEventListener("pointerdown", onDocDown);

  // ---------- 검색: 도서관 그 책장 앞으로 순간이동 ----------
  const onSearch = () => {
    const q = search.value.trim().toLowerCase();
    if (!q) {
      results.hidden = true;
      results.innerHTML = "";
      return;
    }
    const hits = data.posts
      .filter((p) => `${p.title} ${p.category} ${p.authorName}`.toLowerCase().includes(q))
      .slice(0, 6);
    results.hidden = false;
    results.innerHTML = hits.length
      ? hits
          .map(
            (p) =>
              `<li><button type="button" data-teleport="${esc(p.id)}"><span>${esc(p.title)}</span><small>${esc(p.category)}</small></button></li>`,
          )
          .join("")
      : `<li class="town-results-empty">찾는 논문이 없어요</li>`;
  };
  const onResultClick = (ev: Event) => {
    const btn = (ev.target as HTMLElement).closest<HTMLElement>("[data-teleport]");
    if (!btn) return;
    const post = data.posts.find((p) => p.id === btn.dataset.teleport);
    if (!post) return;
    if (room?.scene !== "library") enter(library);
    const shelf = room!.shelves.find((s) => s.category === post.category);
    if (shelf) {
      player.x = shelf.rect.x + shelf.rect.w / 2;
      player.y = shelf.rect.y + shelf.rect.h + 12;
    }
    sitting = null;
    highlight = post.id;
    focus = null;
    moveTarget = null;
    search.value = "";
    onSearch();
    canvas.focus();
    broadcast(true);
  };
  search.addEventListener("input", onSearch);
  results.addEventListener("click", onResultClick);

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  canvas.addEventListener("pointerdown", onPointerDown);
  mini.addEventListener("pointerdown", onMiniDown);

  // ---------- 멀티플레이 ----------
  let lastSent = 0;
  let lastSentPos = "";
  const myState = (): PeerState => ({
    id: me.id,
    name: me.name,
    look: me.look,
    scene: sceneId(),
    sit: !!sitting,
    x: Math.round(player.x),
    y: Math.round(player.y),
    dir: player.dir,
    moving: player.moving,
    emote: player.emote,
    emoteAt: player.emoteAt ? Date.now() - (performance.now() - player.emoteAt) : undefined,
  });
  const broadcast = (force = false) => {
    if (!presence) return;
    const now = performance.now();
    const s = myState();
    const pos = `${s.x},${s.y},${s.moving},${s.scene},${s.sit}`;
    if (force || (pos !== lastSentPos && now - lastSent > 90) || now - lastSent > 2000) {
      presence.send(s);
      lastSent = now;
      lastSentPos = pos;
    }
  };
  const onPeer = (s: PeerState) => {
    if (!alive || s.id === me.id) return;
    if (s.leave) {
      peers.delete(s.id);
      return;
    }
    const prev = peers.get(s.id);
    s.name = String(s.name ?? "손님").slice(0, 12);
    s.look = s.look ? cleanLook(s.look, prev?.look ?? presetFromSeed(String(s.id))) : (prev?.look ?? presetFromSeed(String(s.id)));
    peers.set(s.id, { ...s, rx: prev?.rx ?? s.x, ry: prev?.ry ?? s.y, seen: performance.now() });
  };
  const labNow = () => (room && lastBuilding?.kind === "lab" ? lastBuilding.author?.id : undefined);
  (async () => ({ ...data.realtime, token: signedIn ? await freshToken().catch(() => null) : null }))()
    .then((cfg) =>
      connectPresence(cfg, {
        onState: onPeer,
        // 서버가 정해 준 내 id (같은 계정 탭 여러 개도 따로)
        onWelcome: (id) => {
          me.id = id;
          const lab = labNow();
          if (lab) presence?.askMemos?.(lab);
          broadcast(true);
        },
        onMemos: (lab, memos) => {
          sharedMemos.set(lab, memos);
          memoCache = null;
          if (focus && !isNpc(focus) && focus.kind === "memo" && focus.lab === lab) {
            renderPanel();
            panel.querySelector<HTMLInputElement>("[data-town-memo] input")?.focus();
          }
        },
        onError: (m) => toast(m),
      }),
    )
    .then((p) => {
      if (!alive) return p.close();
      presence = p;
      const lab = labNow();
      if (lab) p.askMemos?.(lab);
      broadcast(true);
      renderPanel();
    });
  const heartbeat = window.setInterval(() => broadcast(), 1000);
  const leave = () => presence?.send({ ...myState(), leave: true });
  window.addEventListener("pagehide", leave);

  // ---------- 새 글·이번 주 논문 실시간 반영 ----------
  const toastEl = root.querySelector<HTMLElement>("[data-town-toast]");
  let toastTimer = 0;
  const toast = (text: string) => {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastEl.classList.remove("is-on");
    void toastEl.offsetWidth;
    toastEl.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toastEl.hidden = true), 4500);
  };
  // 지워진 글을 빼고, 보고 있는 방이면 다시 짓는다
  const dropPosts = (ids: string[]) => {
    if (!ids.length) return;
    const gone = new Set(ids);
    const keep = (list: TownPost[]) => {
      for (let i = list.length - 1; i >= 0; i--) if (gone.has(list[i].id)) list.splice(i, 1);
    };
    keep(data.posts);
    for (const b of world.buildings) if (b.posts && b.posts !== data.posts) keep(b.posts);
    for (const n of npcs) if (n.latest && gone.has(n.latest.id)) n.latest = data.posts.filter((p) => p.author === n.authorId).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (room && lastBuilding) enter(lastBuilding, { x: player.x, y: player.y });
    else renderPanel();
  };
  const addPosts = (incoming: TownPost[], opts: { pending?: boolean; quiet?: boolean } = {}) => {
    if (!opts.pending) for (const p of incoming) pendingIds.delete(p.id);
    const fresh = incoming.filter((p) => !data.posts.some((x) => x.id === p.id));
    if (!fresh.length) return 0;
    for (const p of fresh) {
      data.posts.push(p); // 도서관 건물은 data.posts 를 그대로 쓴다
      if (opts.pending) pendingIds.add(p.id);
      const lab = world.buildings.find((b) => b.kind === "lab" && b.author?.id === p.author);
      if (lab && lab.posts !== data.posts) lab.posts.push(p);
      const npc = npcs.find((n) => n.authorId === p.author);
      if (npc && (!npc.latest || p.date > npc.latest.date)) npc.latest = p;
    }
    // 지금 보고 있는 방이면 책장·게시판을 다시 짓는다
    if (room && lastBuilding && (lastBuilding.kind === "library" || fresh.some((p) => lastBuilding!.author?.id === p.author)))
      enter(lastBuilding, { x: player.x, y: player.y });
    else renderPanel();
    if (!opts.quiet)
      toast(
        fresh.length === 1
          ? `📄 새 논문 · ${fresh[0].authorName} 「${fresh[0].title}」 · 이제 ${data.posts.length}편`
          : `📄 새 논문 ${fresh.length}편 · 이제 ${data.posts.length}편`,
      );
    return fresh.length;
  };
  const setThisWeek = (w: TownData["thisWeek"], announce = true) => {
    const before = data.thisWeek?.paper;
    data.thisWeek = w;
    renderPanel();
    if (announce && w?.paper && w.paper !== before) toast(`📌 이번 주 논문 · ${w.paper}`);
  };
  // 배포된 최신 목록을 1분마다 확인한다 (다른 사람이 올린 글도 새로고침 없이 나타난다)
  const pollLive = async () => {
    if (document.hidden) return;
    try {
      const res = await fetch(`/town-posts.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const j = (await res.json()) as { posts: TownPost[]; thisWeek?: TownData["thisWeek"] };
      if (!alive) return;
      addPosts(j.posts);
      // 지워진 글은 도서관·연구실에서도 뺀다 (방금 올려 배포 중인 글은 남긴다)
      dropPosts(data.posts.filter((p) => !pendingIds.has(p.id) && !j.posts.some((x) => x.id === p.id)).map((p) => p.id));
      // 제목·발표자·날짜·링크 중 하나라도 바뀌면 게시판을 바꾼다 (알림은 논문이 바뀔 때만)
      if (JSON.stringify(j.thisWeek ?? null) !== JSON.stringify(data.thisWeek ?? null))
        setThisWeek(j.thisWeek, j.thisWeek?.paper !== data.thisWeek?.paper);
    } catch {
      /* 오프라인이면 다음에 */
    }
  };
  // 이 브라우저에서 방금 지운 글은 배포 전이라도 바로 뺀다
  dropPosts([...removedIds()].filter((id) => data.posts.some((p) => p.id === id)));
  const liveTimer = window.setInterval(pollLive, 60_000);
  const onVisible = () => !document.hidden && void pollLive();
  document.addEventListener("visibilitychange", onVisible);

  // ---------- 루프 ----------
  let last = performance.now();
  let raf = 0;
  let phaseCheck = 0;
  let likedCheck = 0;

  const step = (now: number) => {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;

    // 플레이어 이동
    let dx = 0;
    let dy = 0;
    if (keys.has("arrowleft") || keys.has("a")) dx -= 1;
    if (keys.has("arrowright") || keys.has("d")) dx += 1;
    if (keys.has("arrowup") || keys.has("w")) dy -= 1;
    if (keys.has("arrowdown") || keys.has("s")) dy += 1;
    if ((dx || dy) && sitting) stand();
    if (!dx && !dy && moveTarget) {
      const tx = moveTarget.x - player.x;
      const ty = moveTarget.y - player.y;
      const d = Math.hypot(tx, ty);
      if (d < 4) moveTarget = null;
      else {
        dx = tx / d;
        dy = ty / d;
      }
    }
    const len = Math.hypot(dx, dy);
    player.moving = false;
    if (len && !sitting) {
      let moved = moveActor(player, (dx / len) * SPEED * dt, (dy / len) * SPEED * dt);
      if (!moved && moveTarget) {
        // 막히면 옆으로 비켜 돌아가 본다
        const side = sidestep || (moveTarget.x >= player.x ? 1 : -1);
        moved = moveActor(player, side * SPEED * dt, 0) || moveActor(player, -side * SPEED * dt, 0);
        sidestep = moved ? side : 0;
        if (!moved) moveTarget = null;
      } else sidestep = 0;
      player.moving = moved;
    }

    // NPC
    for (const n of npcs) {
      if (n.target) {
        const tx = n.target.x - n.x;
        const ty = n.target.y - n.y;
        const d = Math.hypot(tx, ty);
        n.moving = d > 3;
        if (!n.moving || !moveActor(n, (tx / d) * 55 * dt, (ty / d) * 55 * dt)) {
          n.target = null;
          n.moving = false;
          n.wait = 1.5 + rnd() * 3;
        }
      } else if ((n.wait -= dt) <= 0) {
        n.target = { x: n.home.x + (rnd() - 0.5) * T * 5, y: n.home.y + (rnd() - 0.3) * T * 1.4 };
      }
      if (!room && Math.hypot(n.x - player.x, n.y - player.y) < 60) {
        n.target = null;
        n.moving = false;
        n.dir = Math.sign(player.x - n.x) || n.dir;
      }
    }

    // 다른 사람 위치 보간
    for (const [id, p] of peers) {
      p.rx += (p.x - p.rx) * Math.min(1, dt * 10);
      p.ry += (p.y - p.ry) * Math.min(1, dt * 10);
      if (now - p.seen > 8000) peers.delete(id);
    }

    // 상호작용 대상
    const f = nearest();
    if (f !== focus) {
      focus = f;
      if (!f || isNpc(f) || f.kind !== "opinion") opinionOpen = false;
      renderPanel();
    }
    if (pendingOpen && focus === pendingOpen && !moveTarget) {
      const p = pendingOpen;
      pendingOpen = null;
      if (p.kind === "seat") sit(p.seat);
    }

    if (now - phaseCheck > 30000) {
      const night = phase.night;
      phase = dayPhase();
      if (room && night !== phase.night) roomBg = renderRoom(room, phase.night);
      phaseCheck = now;
    }
    if (now - likedCheck > 3000) {
      liked = likedSet();
      likedCheck = now;
    }

    broadcast();
    draw(t, now);
    raf = requestAnimationFrame(step);
  };

  let memoCache: { lab: string; at: number; memos: string[] } | null = null;
  const loadMemosCached = (lab: string) => {
    const now = performance.now();
    if (!memoCache || memoCache.lab !== lab || now - memoCache.at > 500)
      memoCache = { lab, at: now, memos: memosOf(lab).map((m) => m.text) };
    return memoCache.memos;
  };
  const focused = (pred: (f: Interactable) => boolean) => !!focus && !isNpc(focus) && pred(focus);
  const samePeers = () => [...peers.values()].filter((p) => (p.scene ?? "town") === sceneId());

  // 미리 그려 둔 바닥 그림은 부드럽게 줄여서 놓는다. 그냥 줄이면(최근접) 가는 선과 글자가
  // 띄엄띄엄 깨져서 매 프레임 그리는 건물·나무보다 훨씬 거칠어 보인다.
  const drawBackdrop = (img: HTMLCanvasElement) => {
    lctx.imageSmoothingEnabled = true;
    lctx.imageSmoothingQuality = "high";
    lctx.drawImage(img, 0, 0);
    lctx.imageSmoothingEnabled = false;
  };

  // 저해상도 층을 그대로 확대해 화면에 올리고, 그 층에 쌓인 월드 글자를 선명하게 덧그린 뒤 층을 비운다
  const upText = () => new DOMMatrix().scale(PIX * dpr, PIX * dpr);
  const flushLayer = (op: GlobalCompositeOperation = "source-over") => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.globalCompositeOperation = op;
    if (low.width && low.height) ctx.drawImage(low, 0, 0, low.width * PIX * dpr, low.height * PIX * dpr);
    ctx.globalCompositeOperation = "source-over";
    const up = upText();
    for (const q of spriteQueue) {
      ctx.setTransform(up.multiply(q.m));
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = q.alpha;
      ctx.drawImage(...q.args);
    }
    ctx.globalAlpha = 1;
    spriteQueue.length = 0;
    for (const q of textQueue) {
      ctx.setTransform(up.multiply(q.m));
      ctx.font = q.font;
      ctx.fillStyle = q.fill;
      ctx.textAlign = q.align;
      ctx.textBaseline = q.base;
      ctx.globalAlpha = q.alpha;
      ctx.fillText(q.text, q.x, q.y, q.max);
    }
    ctx.restore();
    textQueue.length = 0;
    lctx.save();
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.clearRect(0, 0, low.width, low.height);
    lctx.restore();
  };

  const draw = (t: number, now: number) => {
    const { cx, cy, z } = camera();
    // 카메라를 저해상도 픽셀 단위로 맞춰 움직일 때 지글거리지 않게 한다
    const ox = (Math.round((cx * z) / PIX) * PIX) / z;
    const oy = (Math.round((cy * z) / PIX) * PIX) / z;
    const g = lctx;
    textQueue.length = 0;
    spriteQueue.length = 0;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = room ? "#3b2d26" : "#8cc46a";
    g.fillRect(0, 0, low.width, low.height);
    g.save();
    g.scale(z / PIX, z / PIX);
    g.translate(-ox, -oy);

    // 깊이 순서(y)대로 그린다
    type D = { y: number; fn: () => void };
    const list: D[] = [];
    const others = samePeers();
    if (room) {
      const r = room;
      const boardMemos = r.kind === "lab" && r.author ? loadMemosCached(r.author.id) : [];
      drawBackdrop(roomBg!);
      drawRoomLabels(g, r);
      for (const wp of r.papers)
        list.push({
          y: 0,
          fn: () =>
            drawWallPaper(g, wp.rect, wp.post.title, liked.has(`/blog/${wp.post.id}`), t, focused((f) => f.kind === "shelf" && f.post.id === wp.post.id)),
        });
      // 참여자 lab.ts 의 draw (자유 꾸미기)
      if (r.config.draw) {
        g.save();
        try {
          r.config.draw(g, r, t);
        } catch (e) {
          console.warn(`[town] ${r.author?.id}/lab.ts draw 오류`, e);
        }
        g.restore();
      }
      for (const f of r.furniture) {
        if (f.type === "rug" || f.type === "window" || f.type === "flaskshelf") continue;
        const isFocus = focused((x) => x.rect === f.rect);
        // 벽 장식(액자·시계·포스터)은 벽에 붙어 있으니 맨 먼저 그린다
        const onWall = f.type === "frame" || f.type === "clock" || f.type === "poster";
        list.push({ y: onWall ? -1 : f.rect.y + f.rect.h, fn: () => drawItem(g, f, r, { night: phase.night, t, focused: isFocus, memos: f.type === "whiteboard" ? boardMemos : undefined }) });
      }
    } else {
      drawBackdrop(bg);
      drawDuck(g, world.pond, t);
      for (const b of world.buildings) {
        const isFocus = focused((f) => f.kind === "building" && f.building === b);
        list.push({
          y: b.rect.y + b.rect.h,
          fn: () =>
            b.kind === "library"
              ? drawLibrary(g, b.rect, phase.night, isFocus)
              : b.kind === "exp"
                ? drawExp(g, b.rect, t, phase.night, isFocus)
                : drawLab(g, b.rect, b.color, b.label, phase.night, isFocus),
        });
      }
      list.push({ y: world.board.y + world.board.h, fn: () => drawBoard(g, world.board, focused((f) => f.kind === "board"), data.thisWeek?.paper) });
      list.push({ y: world.fountain.y + world.fountain.ry * 0.6, fn: () => drawFountain(g, world.fountain, t) });
      for (const b of world.benches) list.push({ y: b.y + b.h, fn: () => drawBench(g, b) });
      world.lamps.forEach((l, i) => list.push({ y: l.y, fn: () => drawLamp(g, l.x, l.y, phase.night, BANNERS[i % BANNERS.length]) }));
      for (const tr of world.trees) list.push({ y: tr.y, fn: () => drawTree(g, tr, t) });
      for (const b of world.bushes) list.push({ y: b.y, fn: () => drawBush(g, b) });
      for (const fe of world.fences) list.push({ y: fe.y + fe.h, fn: () => drawFence(g, fe) });
      list.push({ y: world.sign.y, fn: () => drawSignpost(g, world.sign.x, world.sign.y, "🌲 연구의 숲") });
      for (const n of shownNpcs()) list.push({ y: n.y, fn: () => drawPerson(g, n.x, n.y, n.look, n.moving, t, n.dir, { seed: n.authorId }) });
    }
    for (const p of others)
      list.push({ y: p.sit ? p.ry + 3 : p.ry, fn: () => drawPerson(g, p.rx, p.ry, p.look, p.moving, t, p.dir, { sit: p.sit, seed: p.id }) });
    list.push({
      y: sitting ? (sitting.z ?? sitting.y) : player.y,
      fn: () => drawPerson(g, player.x, player.y, me.look, player.moving, t, player.dir, { sit: !!sitting, seed: me.id }),
    });
    // 깊이 순서대로 그리다가 글자가 쌓이면 지금까지 그린 층을 먼저 화면에 올리고 글자를 얹는다.
    // 그래야 게시판 앞에 선 캐릭터가 게시판 글씨를 가린다.
    for (const d of list.sort((a, b) => a.y - b.y)) {
      if (textQueue.length || spriteQueue.length) flushLayer();
      d.fn();
    }

    // 밤/저녁 색
    if (phase.overlay && !room) {
      flushLayer(); // 앞의 모든 층(글자 포함) 위에 색을 덮는다
      g.fillStyle = phase.overlay;
      g.fillRect(ox - 4, oy - 4, vw / z + 8, vh / z + 8);
    }
    if (phase.night && !room) {
      flushLayer();
      // 빈 층에 가로등 빛을 그려 화면에 더한다(lighter)
      for (const l of world.lamps) {
        const glow = g.createRadialGradient(l.x, l.y - 50, 2, l.x, l.y - 50, 90);
        glow.addColorStop(0, "rgba(255,220,140,0.45)");
        glow.addColorStop(1, "rgba(255,220,140,0)");
        g.fillStyle = glow;
        g.fillRect(l.x - 90, l.y - 140, 180, 180);
      }
      g.restore();
      flushLayer("lighter");
    } else {
      g.restore();
      flushLayer();
    }

    ctx.save();
    ctx.scale(z, z);
    ctx.translate(-ox, -oy);

    // 이름표·말풍선은 맨 위
    for (const n of room ? [] : shownNpcs()) {
      drawNameTag(ctx, n.x, n.y, n.name);
      if (focus === n) drawBubble(ctx, n.x, n.y, "최근 글 읽기");
    }
    for (const p of others) {
      drawNameTag(ctx, p.rx, p.ry, p.name, false, p.sit);
      if (p.emote && p.emoteAt && Date.now() - p.emoteAt < 2500) drawBubble(ctx, p.rx, p.ry, p.emote, true);
    }
    drawNameTag(ctx, player.x, player.y, me.name, true, !!sitting);
    const hint = (() => {
      if (!focus || isNpc(focus)) return null;
      switch (focus.kind) {
        case "shelf":
          return focus.post.title.length > 22 ? focus.post.title.slice(0, 21) + "…" : focus.post.title;
        case "building":
          return `${focus.building.label} 들어가기`;
        case "catshelf":
          return `📚 ${focus.category}`;
        case "seat":
          return sitting ? "📖 읽을 논문을 골라 봤어요" : "앉기";
        case "opinion":
          return "💬 의견 남기기";
        case "memo":
          return "🖊️ 메모 남기기";
        case "kiosk":
          return "🔎 논문 검색";
        case "exit":
          return "나가기";
        default:
          return null;
      }
    })();
    if (player.emote && player.emoteAt && now - player.emoteAt < 2500) drawBubble(ctx, player.x, player.y, player.emote, true);
    else if (hint) drawBubble(ctx, player.x, player.y + (sitting ? 8 : 0), hint);

    if (moveTarget) {
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(moveTarget.x, moveTarget.y, 8 + Math.sin(t * 8) * 2, 4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    if (!room) drawMinimap(cx, cy);
    const icon = room ? (room.kind === "library" ? "📚" : room.kind === "exp" ? "🧪" : "🔬") : "";
    statusEl.textContent = `${room ? `${icon} ${room.title} · ` : ""}${phase.label} · 📄 논문 ${data.posts.length}편 · 접속 ${peers.size + 1}명${presence && presence.mode !== "local" ? " (온라인)" : ""}`;
  };

  const drawMinimap = (cx: number, cy: number) => {
    const mw = mini.clientWidth;
    const mh = mini.clientHeight;
    const s = Math.min(mw / world.w, mh / world.h);
    const ox = (mw - world.w * s) / 2;
    const oy = (mh - world.h * s) / 2;
    mctx.clearRect(0, 0, mw, mh);
    mctx.fillStyle = "#a5d47f";
    mctx.fillRect(ox, oy, world.w * s, world.h * s);
    mctx.fillStyle = "#eadcbd";
    for (const p of world.paths) mctx.fillRect(ox + p.x * s, oy + p.y * s, Math.max(1, p.w * s), Math.max(1, p.h * s));
    const pz = world.plaza;
    mctx.beginPath();
    mctx.ellipse(ox + pz.x * s, oy + pz.y * s, pz.rx * s, pz.ry * s, 0, 0, Math.PI * 2);
    mctx.fill();
    const pd = world.pond;
    mctx.fillStyle = "#79c3e6";
    mctx.beginPath();
    mctx.ellipse(ox + pd.x * s, oy + pd.y * s, pd.rx * s, pd.ry * s, 0, 0, Math.PI * 2);
    mctx.fill();
    mctx.fillStyle = "#4f9a55";
    for (const tr of world.trees) mctx.fillRect(ox + tr.x * s - 1, oy + tr.y * s - 2, 2.5, 2.5);
    for (const b of world.buildings) {
      mctx.fillStyle = b.color;
      mctx.fillRect(ox + b.rect.x * s, oy + b.rect.y * s, b.rect.w * s, b.rect.h * s);
    }
    mctx.fillStyle = "#9a6a3f";
    mctx.fillRect(ox + world.board.x * s, oy + world.board.y * s, world.board.w * s, 3);
    mctx.strokeStyle = "rgba(0,0,0,0.5)";
    mctx.lineWidth = 1;
    mctx.strokeRect(ox + cx * s, oy + cy * s, vw * s, vh * s);
    const dot = (x: number, y: number, c: string, r = 3) => {
      mctx.fillStyle = c;
      mctx.beginPath();
      mctx.arc(ox + x * s, oy + y * s, r, 0, Math.PI * 2);
      mctx.fill();
    };
    for (const n of shownNpcs()) dot(n.x, n.y, "#ffffff", 2.5);
    for (const pr of samePeers()) dot(pr.rx, pr.ry, shade(pictureOf(pr.look).bg, -0.35), 2.5);
    dot(player.x, player.y, "#3b2d26", 3.5);
  };

  // /town?lab=<참여자 id> 로 열면 그 연구실 안에서 시작한다 (lab.ts 고치면서 바로 보기)
  const startLab = new URLSearchParams(location.search).get("lab");
  const startAt = startLab && world.buildings.find((b) => b.kind === "lab" && b.author?.id === startLab);
  if (startAt) {
    lastBuilding = startAt;
    player.x = startAt.door.x;
    player.y = startAt.door.y + T * 1.1;
    enter(startAt);
  }

  raf = requestAnimationFrame(step);
  canvas.focus({ preventScroll: true });

  // ---------- 정리 ----------
  return () => {
    alive = false;
    cancelAnimationFrame(raf);
    clearInterval(heartbeat);
    clearInterval(liveTimer);
    clearTimeout(toastTimer);
    document.removeEventListener("visibilitychange", onVisible);
    leave();
    presence?.close();
    ro.disconnect();
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("pagehide", leave);
    canvas.removeEventListener("pointerdown", onPointerDown);
    panel.removeEventListener("click", onPanelClick);
    panel.removeEventListener("submit", onPanelSubmit);
    mini.removeEventListener("pointerdown", onMiniDown);
    emoteBtns.forEach((b) => b.removeEventListener("click", onEmoteClick));
    nameInput.removeEventListener("change", onName);
    editBtn.removeEventListener("click", onEditClick);
    editor.removeEventListener("click", onEditorClick);
    document.removeEventListener("pointerdown", onDocDown);
    search.removeEventListener("input", onSearch);
    results.removeEventListener("click", onResultClick);
  };
}

export { FONT };

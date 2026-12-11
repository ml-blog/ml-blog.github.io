// 건의사항 보드 (/board): "이런 기능 만들어 주세요", "여기 고쳐 주세요" 를 화이트보드에 메모처럼 붙인다.
// 넓은 화이트보드를 확대·축소하고 빈 곳을 끌어 둘러본다. 로그인하면 메모를 끌어 옮길 수 있고, 놓은 자리가 저장된다.
// 메모는 저장소의 data/suggestions.json 하나에 모인다. 붙이기·상태 바꾸기·떼기 = 커밋 하나.
//  - 로그인한 사람: GitHub API 로 바로 읽고 쓴다 (src/features/writer/github.ts)
//  - 손님: raw.githubusercontent.com 으로 읽기만 (최대 몇 분 늦을 수 있다)
import { AUTH_EVENT, startLogin, storedToken, storedUser, oauthReady } from "@/features/writer/auth";
import { BRANCH, REPO, readRepoFile, updateRepoFile } from "@/features/writer/github";

export const BOARD_PATH = "data/suggestions.json";

export type Status = "todo" | "doing" | "done";
export type Note = {
  id: string;
  text: string;
  color: string;
  status: Status;
  login: string;
  name: string;
  avatar?: string;
  created: string;
  x?: number; // 화이트보드 위 자리 (px, 100% 기준). 없으면 차례대로 놓는다
  y?: number;
};
export type BoardPerson = { id: string; name: string; photo: string; bg: string };

const STATUS: Record<Status, string> = { todo: "요청", doing: "진행 중", done: "완료" };
// 메모지 색 (밝은 파스텔, 다크 모드에서도 같은 색 메모지에 검은 글씨)
export const COLORS = ["#fff9d6", "#ffe9ef", "#e4f2fd", "#e6f7e3", "#f2eaff"];

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const parse = (text: string | null): Note[] => {
  try {
    const list = JSON.parse(text ?? "[]");
    return Array.isArray(list) ? list.filter((n) => n && typeof n.id === "string" && typeof n.text === "string") : [];
  } catch {
    return [];
  }
};
const stringify = (notes: Note[]) => JSON.stringify(notes, null, 2) + "\n";

// 화이트보드 크기·메모 크기 (px, 100% 기준)
const NOTE_W = 224;
const GAP_X = 260;
const GAP_Y = 250;
const MIN_W = 1600;
const MIN_H = 1000;
const ZOOMS = [0.4, 0.5, 0.65, 0.8, 1, 1.25, 1.5];
const ZOOM_KEY = "ml-blog-board-zoom";

// 자리가 없는 메모는 붙인 차례대로 한 줄에 5개씩
const spotOf = (n: Note, i: number) =>
  typeof n.x === "number" && typeof n.y === "number" ? { x: n.x, y: n.y } : { x: 48 + (i % 5) * GAP_X, y: 56 + Math.floor(i / 5) * GAP_Y };

// 붙인 날짜·시각 (2026.12.11 14:05)
const stamp = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const two = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

// 메모마다 조금씩 다른 기울기 (id 로 정해져서 새로 고쳐도 같다)
const tilt = (id: string) => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return ((Math.abs(h) % 7) - 3) * 0.6;
};

export function mountBoard(root: HTMLElement, people: BoardPerson[]) {
  const view = root.querySelector<HTMLElement>("[data-b-view]")!;
  const sizer = root.querySelector<HTMLElement>("[data-b-sizer]")!;
  const grid = root.querySelector<HTMLElement>("[data-b-grid]")!;
  const status = root.querySelector<HTMLElement>("[data-b-status]")!;
  const addBtn = root.querySelector<HTMLButtonElement>("[data-b-add]")!;
  const zoomLabel = root.querySelector<HTMLElement>("[data-b-zoom-label]")!;
  let notes: Note[] = [];
  let filter: Status | "all" = "all";
  let composing: { x: number; y: number } | null = null;
  let busy = false;
  let scale = Number(localStorage.getItem(ZOOM_KEY)) || 1;
  let size = { w: MIN_W, h: MIN_H };

  const me = () => (storedToken() ? storedUser() : null);
  const personOf = (login: string) => people.find((p) => p.id === login.toLowerCase().replace(/[^a-z0-9-]/g, ""));

  const say = (msg: string, error = false) => {
    status.textContent = msg;
    status.classList.toggle("is-error", error);
  };

  const noteHtml = (n: Note, i: number) => {
    const user = me();
    const p = personOf(n.login);
    const pic = p
      ? `<span class="board-pic" style="background:${esc(p.bg)}"><img src="${esc(p.photo)}" alt="" /></span>`
      : n.avatar
        ? `<span class="board-pic"><img src="${esc(n.avatar)}" alt="" class="is-photo" /></span>`
        : "";
    const chip = user
      ? `<span class="board-state">
          <button type="button" class="board-chip is-${n.status}" data-b-state="${esc(n.id)}" aria-haspopup="menu" aria-expanded="false" title="상태 바꾸기"><i aria-hidden="true"></i>${STATUS[n.status]}<b aria-hidden="true">▾</b></button>
          <span class="board-state-menu" role="menu" hidden>
            ${(Object.keys(STATUS) as Status[]).map((k) => `<button type="button" role="menuitemradio" aria-checked="${k === n.status}" class="board-chip is-${k}" data-b-set="${k}" data-b-id="${esc(n.id)}"><i aria-hidden="true"></i>${STATUS[k]}</button>`).join("")}
          </span>
        </span>`
      : `<span class="board-chip is-${n.status}"><i aria-hidden="true"></i>${STATUS[n.status]}</span>`;
    const del = user && user.login === n.login ? `<button type="button" class="board-del" data-b-del="${esc(n.id)}" aria-label="메모 삭제" title="메모 삭제">×</button>` : "";
    const { x, y } = spotOf(n, i);
    const hidden = filter !== "all" && n.status !== filter;
    return `<article class="board-note is-${n.status}${n.status === "done" ? " is-done" : ""}${user ? " is-movable" : ""}"${hidden ? " hidden" : ""} data-b-note="${esc(n.id)}" style="--note:${esc(n.color)};--tilt:${tilt(n.id)}deg;left:${x}px;top:${y}px">
      <span class="board-pin" aria-hidden="true"></span>
      <header class="board-note-head"><time class="board-date" datetime="${esc(n.created)}">${stamp(n.created)}</time>${del}</header>
      <p class="board-text">${esc(n.text)}</p>
      <footer class="board-note-foot"><span class="board-who">${pic}${esc(p?.name ?? n.name)}</span>${chip}</footer>
    </article>`;
  };

  const composerHtml = (at: { x: number; y: number }) => `<form class="board-note board-compose" style="--note:${COLORS[0]};--tilt:0deg;left:${at.x}px;top:${at.y}px" data-b-form novalidate>
      <span class="board-pin" aria-hidden="true"></span>
      <textarea name="text" rows="5" maxlength="500" aria-describedby="board-hint" placeholder="예: 글에 북마크 기능이 있으면 좋겠어요"></textarea>
      <p class="board-hint" id="board-hint" data-b-hint hidden>건의할 내용을 한 줄이라도 적어 주세요</p>
      <div class="board-colors" role="radiogroup" aria-label="메모지 색">
        ${COLORS.map((c, i) => `<label><input type="radio" name="color" value="${c}"${i === 0 ? " checked" : ""} /><span style="background:${c}"></span></label>`).join("")}
      </div>
      <div class="board-compose-actions">
        <button type="button" class="board-btn" data-b-cancel>취소</button>
        <button type="submit" class="board-btn is-primary" data-b-save>붙이기</button>
      </div>
    </form>`;

  // 확대·축소: 화이트보드는 100% 크기로 그리고 scale 로 줄이고 늘린다. 스크롤 영역(sizer)은 줄인 크기에 맞춘다
  const applyZoom = () => {
    grid.style.width = `${size.w}px`;
    grid.style.height = `${size.h}px`;
    grid.style.transform = `scale(${scale})`;
    sizer.style.width = `${size.w * scale}px`;
    sizer.style.height = `${size.h * scale}px`;
    zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  };
  // 화면의 (cx, cy) 자리를 그대로 둔 채 배율을 바꾼다 (기본: 보이는 영역 가운데)
  const zoomTo = (next: number, cx = view.clientWidth / 2, cy = view.clientHeight / 2) => {
    next = Math.min(ZOOMS[ZOOMS.length - 1], Math.max(ZOOMS[0], next));
    const bx = (view.scrollLeft + cx) / scale;
    const by = (view.scrollTop + cy) / scale;
    scale = next;
    localStorage.setItem(ZOOM_KEY, String(scale));
    applyZoom();
    view.scrollLeft = bx * scale - cx;
    view.scrollTop = by * scale - cy;
  };
  const step = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= scale - 0.001);
    const at = i < 0 ? ZOOMS.length - 1 : i;
    const exact = Math.abs(ZOOMS[at] - scale) < 0.001;
    zoomTo(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, dir > 0 ? at + (exact ? 1 : 0) : at - 1))]);
  };
  // 메모가 다 보이게 맞추기
  const fit = () => {
    if (!notes.length) return zoomTo(1, 0, 0);
    const spots = notes.map(spotOf);
    const right = Math.max(...spots.map((s) => s.x)) + NOTE_W + 48;
    const bottom = Math.max(...spots.map((s) => s.y)) + GAP_Y;
    const want = Math.min(view.clientWidth / right, view.clientHeight / bottom, 1);
    scale = Math.max(ZOOMS[0], want);
    localStorage.setItem(ZOOM_KEY, String(scale));
    applyZoom();
    view.scrollLeft = 0;
    view.scrollTop = 0;
  };

  const render = () => {
    const spots = notes.map(spotOf);
    size = {
      w: Math.max(MIN_W, ...spots.map((s) => s.x + NOTE_W + 200)),
      h: Math.max(MIN_H, ...spots.map((s) => s.y + GAP_Y + 200)),
    };
    const shown = notes.filter((n) => filter === "all" || n.status === filter).length;
    const empty = !shown && !composing ? `<p class="board-empty">${filter === "all" ? "아직 붙은 메모가 없어요. 첫 건의를 남겨 주세요!" : "이 상태의 메모가 없어요."}</p>` : "";
    grid.innerHTML = notes.map(noteHtml).join("") + (composing ? composerHtml(composing) : "") + empty;
    applyZoom();
    root.querySelectorAll<HTMLElement>("[data-b-filter]").forEach((b) => {
      const k = b.dataset.bFilter as Status | "all";
      b.setAttribute("aria-pressed", String(k === filter));
      const count = k === "all" ? notes.length : notes.filter((n) => n.status === k).length;
      b.querySelector("small")!.textContent = String(count);
    });
    addBtn.textContent = me() ? "+ 메모 붙이기" : "로그인하고 메모 붙이기";
    if (composing) grid.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
  };

  const load = async () => {
    say("불러오는 중…");
    try {
      if (me()) notes = parse((await readRepoFile(BOARD_PATH))?.text ?? null);
      else {
        const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${BRANCH}/${BOARD_PATH}`, { cache: "no-store" });
        notes = r.ok ? parse(await r.text()) : [];
      }
      say(me() ? "" : "로그인하면 메모를 붙이고 상태를 바꿀 수 있어요.");
    } catch (e) {
      say((e as Error).message, true);
    }
    render();
  };

  // 저장소의 최신 메모에 바꿀 것만 더해 커밋하고, 그 결과로 다시 그린다
  const change = async (message: string, fn: (list: Note[]) => Note[]) => {
    if (busy) return;
    busy = true;
    say("저장하는 중…");
    try {
      notes = parse(await updateRepoFile(BOARD_PATH, message, (cur) => stringify(fn(parse(cur)))));
      say("저장했어요.");
      return true;
    } catch (e) {
      say((e as Error).message, true);
      return false;
    } finally {
      busy = false;
      render();
    }
  };

  addBtn.addEventListener("click", () => {
    if (!me()) return oauthReady() ? startLogin() : (location.href = "/profile");
    // 지금 보이는 영역 가운데쯤에 새 메모를 펼친다
    composing = {
      x: Math.round((view.scrollLeft + view.clientWidth / 2) / scale - NOTE_W / 2),
      y: Math.round((view.scrollTop + view.clientHeight / 2) / scale - 130),
    };
    composing.x = Math.max(16, composing.x);
    composing.y = Math.max(24, composing.y);
    render();
  });

  root.querySelector("[data-b-zoom-in]")!.addEventListener("click", () => step(1));
  root.querySelector("[data-b-zoom-out]")!.addEventListener("click", () => step(-1));
  root.querySelector("[data-b-zoom-fit]")!.addEventListener("click", fit);
  zoomLabel.addEventListener("click", () => zoomTo(1));
  // Ctrl(⌘)+휠, 트랙패드 집기로 확대·축소
  view.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = view.getBoundingClientRect();
      zoomTo(scale * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
    },
    { passive: false },
  );

  // 끌기: 메모를 잡으면 옮기고(로그인), 빈 곳을 잡으면 화이트보드를 둘러본다
  let drag: { id: string; el: HTMLElement; px: number; py: number; x: number; y: number; moved: boolean } | null = null;
  let pan: { px: number; py: number; sl: number; st: number } | null = null;
  view.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest("button, a, input, textarea, label, [data-b-form]")) return;
    const el = t.closest<HTMLElement>("[data-b-note]");
    if (el) {
      if (!me() || busy) return;
      const i = notes.findIndex((n) => n.id === el.dataset.bNote);
      if (i < 0) return;
      const { x, y } = spotOf(notes[i], i);
      drag = { id: notes[i].id, el, px: e.clientX, py: e.clientY, x, y, moved: false };
      el.classList.add("is-dragging");
      grid.appendChild(el); // 잡은 메모를 맨 위로
    } else if (e.pointerType === "mouse") {
      pan = { px: e.clientX, py: e.clientY, sl: view.scrollLeft, st: view.scrollTop };
      view.classList.add("is-panning");
    } else return;
    view.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  view.addEventListener("pointermove", (e) => {
    if (drag) {
      const dx = (e.clientX - drag.px) / scale;
      const dy = (e.clientY - drag.py) / scale;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      drag.el.style.left = `${Math.max(0, drag.x + dx)}px`;
      drag.el.style.top = `${Math.max(8, drag.y + dy)}px`;
    } else if (pan) {
      view.scrollLeft = pan.sl - (e.clientX - pan.px);
      view.scrollTop = pan.st - (e.clientY - pan.py);
    }
  });
  const drop = async () => {
    view.classList.remove("is-panning");
    pan = null;
    if (!drag) return;
    const d = drag;
    drag = null;
    d.el.classList.remove("is-dragging");
    if (!d.moved) return;
    const x = Math.round(parseFloat(d.el.style.left));
    const y = Math.round(parseFloat(d.el.style.top));
    // 다른 메모의 자리도 지금 보이는 대로 굳혀 둔다 (자리 없는 메모가 밀리지 않게), 옮긴 메모는 맨 뒤 = 맨 위
    const fix = (list: Note[]) => {
      const placed = list.map((n, i) => ({ ...n, ...spotOf(n, i) }));
      const moved = placed.find((n) => n.id === d.id);
      return moved ? [...placed.filter((n) => n.id !== d.id), { ...moved, x, y }] : placed;
    };
    notes = fix(notes);
    await change(`update: move board note`, fix);
  };
  view.addEventListener("pointerup", drop);
  view.addEventListener("pointercancel", drop);

  const closeMenu = (m: HTMLElement) => {
    m.hidden = true;
    m.previousElementSibling?.setAttribute("aria-expanded", "false");
    m.closest(".board-note")?.classList.remove("is-menu");
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") root.querySelectorAll<HTMLElement>(".board-state-menu:not([hidden])").forEach(closeMenu);
  });

  root.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement;
    const f = t.closest<HTMLElement>("[data-b-filter]");
    if (f) {
      filter = f.dataset.bFilter as Status | "all";
      render();
      return;
    }
    if (t.closest("[data-b-cancel]")) {
      composing = null;
      render();
      return;
    }
    // 상태 칩을 누르면 요청 / 진행 중 / 완료 중에서 고른다
    const opener = t.closest<HTMLElement>("[data-b-state]");
    const openMenus = () => root.querySelectorAll<HTMLElement>(".board-state-menu:not([hidden])");
    if (opener) {
      const menu = opener.nextElementSibling as HTMLElement;
      const wasOpen = !menu.hidden;
      openMenus().forEach((m) => closeMenu(m));
      if (!wasOpen) {
        menu.hidden = false;
        opener.setAttribute("aria-expanded", "true");
        opener.closest(".board-note")?.classList.add("is-menu");
      }
      return;
    }
    const set = t.closest<HTMLElement>("[data-b-set]");
    if (set) {
      const id = set.dataset.bId!;
      const to = set.dataset.bSet as Status;
      closeMenu(set.closest(".board-state-menu") as HTMLElement);
      if (notes.find((x) => x.id === id)?.status === to) return;
      notes = notes.map((x) => (x.id === id ? { ...x, status: to } : x));
      render();
      await change(`update: board note status to ${to}`, (list) => list.map((x) => (x.id === id ? { ...x, status: to } : x)));
      return;
    }
    openMenus().forEach((m) => closeMenu(m));
    const del = t.closest<HTMLElement>("[data-b-del]")?.dataset.bDel;
    if (del && confirm("이 메모를 삭제할까요?")) {
      await change(`remove: board note from ${me()?.login ?? "someone"}`, (list) => list.filter((x) => x.id !== del));
    }
  });

  // 메모지 색을 고르면 쓰는 메모 색도 바로 바꾼다
  const onField = (e: Event) => {
    const t = e.target as HTMLInputElement;
    if (t.name === "text") t.closest("[data-b-form]")?.querySelector<HTMLElement>("[data-b-hint]")?.setAttribute("hidden", "");
    if (t.name === "color") t.closest<HTMLElement>("[data-b-form]")?.style.setProperty("--note", t.value);
  };
  root.addEventListener("change", onField);
  root.addEventListener("input", onField);

  root.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const user = me();
    if (!user) return;
    const fd = new FormData(form);
    const text = String(fd.get("text") ?? "").trim();
    if (!text) {
      // 브라우저 기본 말풍선 대신 메모 안에 짧게 알려 주고 살짝 흔든다
      form.querySelector<HTMLElement>("[data-b-hint]")!.hidden = false;
      form.classList.remove("is-shake");
      void form.offsetWidth;
      form.classList.add("is-shake");
      form.querySelector("textarea")!.focus();
      return;
    }
    const person = personOf(user.login);
    const note: Note = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      color: String(fd.get("color") ?? COLORS[0]),
      status: "todo",
      login: user.login,
      name: person?.name ?? user.login,
      avatar: person ? undefined : user.avatar,
      created: new Date().toISOString(),
      x: composing?.x,
      y: composing?.y,
    };
    form.querySelector<HTMLButtonElement>("[data-b-save]")!.disabled = true;
    const at = composing;
    composing = null;
    const ok = await change(`add: board note from ${user.login}`, (list) => [...list, note]);
    if (!ok) {
      composing = at;
      render();
      (grid.querySelector("textarea") as HTMLTextAreaElement).value = text;
    }
  });

  window.addEventListener(AUTH_EVENT, () => void load());
  applyZoom();
  void load();
}

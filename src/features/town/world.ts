import type { Building, Interactable, Rect, TownData, TownPost } from "./types";
import avatarList from "../../avatars/avatars.json";
import { labConfig } from "./lab";

export const T = 32; // 타일 한 칸(px)

export type Tree = { x: number; y: number; r: number; kind: "round" | "pine" | "cherry" };
export type Bush = { x: number; y: number; flowers: boolean };

export type World = {
  w: number;
  h: number;
  buildings: Building[];
  plaza: { x: number; y: number; rx: number; ry: number };
  board: Rect;
  fountain: { x: number; y: number; rx: number; ry: number };
  benches: Rect[];
  lamps: { x: number; y: number }[];
  pond: { x: number; y: number; rx: number; ry: number };
  sign: { x: number; y: number };
  fences: Rect[];
  trees: Tree[];
  bushes: Bush[];
  flowers: { x: number; y: number; color: string }[];
  rocks: { x: number; y: number; r: number }[];
  paths: Rect[];
  solids: Rect[];
  interactables: Interactable[];
  spawn: { x: number; y: number };
};

// 같은 입력이면 늘 같은 배치가 나오도록 하는 난수
export function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
export function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

const LAB_COLORS = ["#8f7bc8", "#6f8fd0", "#c27ba0", "#6aa58a", "#d08f5b", "#7c8597"];

// 연구실 건물 색: 프로필 캐릭터의 배경색(연한 파스텔)과 같은 색조를 마을 건물처럼 진하고 또렷하게.
// lab.ts 의 color, 그다음 profile.json 의 lab.color 를 적으면 그 색을 그대로 쓴다.
const hexToHsl = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = (max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  return { h: (h + 360) % 360, s, l };
};
const hslToHex = (h: number, s: number, l: number) => {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};
const avatarBg = (look?: Record<string, string>) => {
  const v = look?.background;
  if (v && /^#[0-9a-f]{6}$/i.test(v)) return v;
  const named = avatarList.backgrounds.find((b) => b.id === v)?.color;
  if (named) return named;
  const preset = avatarList.avatars.find((a) => a.id === look?.preset)?.bg;
  return avatarList.backgrounds.find((b) => b.id === preset)?.color ?? preset;
};
export const labColorOf = (a: { id: string; look?: Record<string, string>; lab?: { color?: string } }) => {
  const own = labConfig(a.id).color ?? a.lab?.color;
  if (own && /^#[0-9a-f]{6}$/i.test(own)) return own;
  const bg = avatarBg(a.look);
  if (!bg || !/^#[0-9a-f]{6}$/i.test(bg)) return LAB_COLORS[hash(a.id) % LAB_COLORS.length];
  const { h, s } = hexToHsl(bg);
  // 회색 배경은 회색 건물, 나머지는 채도 50% · 밝기 62% (마을의 다른 건물 색과 비슷한 정도)
  return s < 0.08 ? hslToHex(h, 0.12, 0.6) : hslToHex(h, 0.5, 0.62);
};
const FLOWER_COLORS = ["#ffffff", "#ffd1dc", "#ffe27a", "#f6a5c0"];

export function buildWorld(data: TownData): World {
  const px = (t: number) => t * T;
  const nA = data.authors.length;
  // 참여자 연구실은 한 줄에 LABS_PER_ROW 개씩, 넘치면 아래에 새 줄을 만든다 (마을이 아래로 길어진다)
  const LAB_W = 6;
  const LAB_GAP = 3;
  const LABS_PER_ROW = 3;
  const ROW_PITCH = 9; // 연구실 줄 사이 간격(타일): 건물 5 + 문 앞 길 + 가로길 + 여백
  const rowCount = Math.max(1, Math.ceil(nA / LABS_PER_ROW));
  const rowWidth = (n: number) => n * LAB_W + Math.max(0, n - 1) * LAB_GAP;
  const labsW = rowWidth(Math.min(nA, LABS_PER_ROW));
  const W = Math.max(36, labsW + 12);
  const H = 31 + (rowCount - 1) * ROW_PITCH;
  const cx = W / 2;

  const solids: Rect[] = [];
  const interactables: Interactable[] = [];
  const paths: Rect[] = [];
  const buildings: Building[] = [];

  const addBuilding = (b: Building) => {
    buildings.push(b);
    solids.push(b.rect);
    interactables.push({ kind: "building", rect: b.rect, building: b });
  };

  // 1) 위쪽: 도서관 · 실험실
  const lib = { x: px(cx - 14), y: px(3), w: px(10), h: px(5.5) };
  addBuilding({
    kind: "library",
    id: "library",
    rect: lib,
    door: { x: lib.x + lib.w / 2, y: lib.y + lib.h },
    label: "도서관",
    color: "#6f8fd0",
    posts: data.posts,
  });
  const exp = { x: px(cx + 4), y: px(3), w: px(10), h: px(5.5) };
  addBuilding({
    kind: "exp",
    id: "exp",
    rect: exp,
    door: { x: exp.x + exp.w / 2, y: exp.y + exp.h },
    label: "실험실",
    color: "#8f7bc8",
    posts: [],
  });
  for (const b of [lib, exp]) paths.push({ x: b.x + b.w / 2 - px(1), y: b.y + b.h, w: px(2), h: px(2.6) });

  // 2) 가운데 광장: 게시판, 분수, 벤치, 가로등
  const plaza = { x: px(cx), y: px(14.6), rx: px(10), ry: px(4.6) };
  const board = { x: px(cx - 3), y: px(10.6), w: px(6), h: px(1.6) };
  solids.push(board);
  interactables.push({ kind: "board", rect: board });
  const fountain = { x: px(cx), y: px(15.6), rx: 56, ry: 34 };
  solids.push({ x: fountain.x - fountain.rx, y: fountain.y - fountain.ry * 0.5, w: fountain.rx * 2, h: fountain.ry * 1.4 });
  const benches = [
    { x: px(cx - 7.6), y: px(15.4), w: px(2.4), h: px(0.8) },
    { x: px(cx + 5.2), y: px(15.4), w: px(2.4), h: px(0.8) },
  ];
  solids.push(...benches);
  // 벤치에 앉으면 읽을 논문을 추천받는다
  for (const b of benches)
    for (const k of [0.28, 0.72]) {
      const sx = b.x + b.w * k;
      const seat = { x: sx, y: b.y + 2, z: b.y + b.h + 1, up: { x: sx, y: b.y + b.h + 16 }, scope: null };
      interactables.push({ kind: "seat", rect: { x: sx - 14, y: b.y - 14, w: 28, h: b.h + 16 }, seat });
    }
  const lamps = [
    { x: px(cx - 5), y: px(12.4) },
    { x: px(cx + 5), y: px(12.4) },
  ];
  for (const l of lamps) solids.push({ x: l.x - 5, y: l.y - 4, w: 10, h: 8 });

  // 3) 아래쪽: 참여자 연구실 (문이 아래를 본다). 새 참여자는 마지막 줄 끝에, 줄이 차면 그 아래 새 줄에 생긴다
  const labTop = 21;
  const rowTop = (r: number) => labTop + r * ROW_PITCH;
  data.authors.forEach((a, i) => {
    const r = Math.floor(i / LABS_PER_ROW);
    const k = i % LABS_PER_ROW;
    const inRow = Math.min(LABS_PER_ROW, nA - r * LABS_PER_ROW);
    const lx0 = cx - rowWidth(inRow) / 2;
    const rect = { x: px(lx0 + k * (LAB_W + LAB_GAP)), y: px(rowTop(r)), w: px(LAB_W), h: px(5) };
    addBuilding({
      kind: "lab",
      id: `lab:${a.id}`,
      rect,
      door: { x: rect.x + rect.w / 2, y: rect.y + rect.h },
      label: labConfig(a.id).name?.trim() || `${a.name} 연구실`,
      color: labColorOf(a),
      author: a,
      posts: data.posts.filter((p) => p.author === a.id),
    });
    paths.push({ x: rect.x + rect.w / 2 - px(1), y: rect.y + rect.h, w: px(2), h: px(1.2) });
  });
  // 줄마다 연구실 앞 가로길 + 양옆에서 광장까지 잇는 세로길
  const rowL = Math.min(cx - labsW / 2 - 2, cx - 8);
  const rowR = Math.max(cx + labsW / 2 + 2, cx + 8);
  for (let r = 0; r < rowCount; r++) paths.push({ x: px(rowL), y: px(rowTop(r) + 6), w: px(rowR - rowL), h: px(1.4) });
  const lastRow = rowTop(rowCount - 1) + 7.4;
  paths.push({ x: px(rowL), y: px(18), w: px(1.6), h: px(lastRow - 18) });
  paths.push({ x: px(rowR - 1.6), y: px(18), w: px(1.6), h: px(lastRow - 18) });

  // 4) 연못 · 표지판 · 울타리
  const pond = { x: px(W - 6), y: px(16), rx: px(3.4), ry: px(2) };
  solids.push({ x: pond.x - pond.rx, y: pond.y - pond.ry * 0.8, w: pond.rx * 2, h: pond.ry * 1.7 });
  const sign = { x: px(5.5), y: px(15.4) };
  solids.push({ x: sign.x - px(1.6), y: sign.y - 6, w: px(3.2), h: 10 });
  const fences: Rect[] = [];
  for (const fx of [3, W - 7]) fences.push({ x: px(fx), y: px(H - 2.2), w: px(4), h: px(0.6) });
  solids.push(...fences);

  // 5) 나무 · 덤불 · 꽃 (건물·길·광장을 피해서)
  const rnd = seeded(11);
  const blockers: Rect[] = [
    ...buildings.map((b) => ({ x: b.rect.x - 30, y: b.rect.y - 50, w: b.rect.w + 60, h: b.rect.h + 110 })),
    ...paths.map((p) => ({ x: p.x - 20, y: p.y - 20, w: p.w + 40, h: p.h + 40 })),
    { x: plaza.x - plaza.rx - 30, y: plaza.y - plaza.ry - 60, w: plaza.rx * 2 + 60, h: plaza.ry * 2 + 90 },
    { x: pond.x - pond.rx - 30, y: pond.y - pond.ry - 30, w: pond.rx * 2 + 60, h: pond.ry * 2 + 60 },
    // 팻말 아래쪽 나무는 키가 커서(약 70) 팻말을 가리니, 아래로 넉넉히 비워 둔다
    { x: sign.x - 70, y: sign.y - 70, w: 140, h: 160 },
    ...fences.map((f) => ({ x: f.x - 10, y: f.y - 30, w: f.w + 20, h: f.h + 40 })),
  ];
  const free = (x: number, y: number) => !blockers.some((b) => inRect(x, y, b));
  const trees: Tree[] = [];
  const addTree = (x: number, y: number) => {
    if (!free(x, y)) return;
    if (trees.some((t) => Math.hypot(t.x - x, t.y - y) < 46)) return;
    const k = rnd();
    trees.push({ x, y, r: 17 + rnd() * 5, kind: k < 0.16 ? "cherry" : k < 0.3 ? "pine" : "round" });
  };
  for (let x = 1; x < W; x += 2.2) {
    addTree(px(x) + rnd() * 10, px(1.2) + rnd() * 8);
    addTree(px(x) + rnd() * 10, px(H - 0.8) - rnd() * 8);
  }
  for (let y = 3; y < H - 1; y += 2.2) {
    addTree(px(1) + rnd() * 10, px(y));
    addTree(px(W - 1) - rnd() * 10, px(y));
  }
  // 왼쪽 "연구의 숲"
  for (let i = 0; i < 18; i++) addTree(px(2 + rnd() * 7), px(9 + rnd() * 12));
  for (let i = 0; i < 10; i++) addTree(px(W - 9 + rnd() * 7), px(5 + rnd() * 6));
  for (const t of trees) solids.push({ x: t.x - 8, y: t.y - 5, w: 16, h: 10 });

  const bushes: Bush[] = [];
  for (const b of buildings) {
    bushes.push({ x: b.rect.x + 14, y: b.rect.y + b.rect.h + 6, flowers: true });
    bushes.push({ x: b.rect.x + b.rect.w - 14, y: b.rect.y + b.rect.h + 6, flowers: true });
  }
  for (let i = 0; i < 14; i++) {
    const x = px(2 + rnd() * (W - 4));
    const y = px(2 + rnd() * (H - 4));
    if (free(x, y)) bushes.push({ x, y, flowers: rnd() > 0.5 });
  }
  for (const b of bushes) solids.push({ x: b.x - 10, y: b.y - 4, w: 20, h: 8 });

  const flowers: { x: number; y: number; color: string }[] = [];
  for (let i = 0; i < W * H * 0.12; i++) {
    const x = px(1 + rnd() * (W - 2));
    const y = px(1 + rnd() * (H - 2));
    if (free(x, y)) flowers.push({ x, y, color: FLOWER_COLORS[Math.floor(rnd() * FLOWER_COLORS.length)] });
  }
  const rocks: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const x = px(2 + rnd() * (W - 4));
    const y = px(2 + rnd() * (H - 4));
    if (free(x, y)) rocks.push({ x, y, r: 6 + rnd() * 6 });
  }

  // 바깥 벽
  solids.push({ x: -T, y: -T, w: px(W + 2), h: T }, { x: -T, y: px(H), w: px(W + 2), h: T });
  solids.push({ x: -T, y: 0, w: T, h: px(H) }, { x: px(W), y: 0, w: T, h: px(H) });

  return {
    w: px(W),
    h: px(H),
    buildings,
    plaza,
    board,
    fountain,
    benches,
    lamps,
    pond,
    sign,
    fences,
    trees,
    bushes,
    flowers,
    rocks,
    paths,
    solids,
    interactables,
    spawn: { x: px(cx + 1.6), y: px(13.4) },
  };
}

export const postsByCategory = (posts: TownPost[]) => {
  const m = new Map<string, TownPost[]>();
  for (const p of posts) {
    if (!m.has(p.category)) m.set(p.category, []);
    m.get(p.category)!.push(p);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
};

export function distToRect(x: number, y: number, r: Rect) {
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
  return Math.hypot(dx, dy);
}
export function inRect(x: number, y: number, r: Rect) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

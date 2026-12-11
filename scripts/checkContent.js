// 커밋 전에 글·프로필·홈 설정을 검사한다.  사용법: pnpm check:content
//
// Astro 스키마(src/content.config.ts)가 잡지 못하는 실수까지 본다:
// 글 주소 규칙과 중복, 없는 참여자, 비슷하지만 다른 분야 이름, 없는 이미지 경로,
// 템플릿을 그대로 둔 흔적, profile.json 의 아바타 값 등.
//
// 오류(✖)가 하나라도 있으면 종료 코드 1. 경고(▲)는 고치는 게 좋지만 빌드는 된다.
// 각 메시지 끝의 "→" 뒤가 고치는 방법이다.
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const ROOT = process.cwd();
const BLOG = "src/content/blog";
const AUTHORS = "src/content/authors";
const PARTICIPANTS = "src/participants";
const PUBLIC = "public";
const HOMEPAGE = "src/content/homepage/-index.md";
const TEMPLATE = `${PARTICIPANTS}/_template/post.md`;

const errors = [];
const warnings = [];
const err = (file, msg) => errors.push(`✖ ${file}: ${msg}`);
const warn = (file, msg) => warnings.push(`▲ ${file}: ${msg}`);
const rel = (p) => path.relative(ROOT, p);
const exists = (p) => fs.existsSync(path.join(ROOT, p));

// 캐릭터 후보: src/avatars/avatars.json (그림은 src/avatars/<id>.png)
const AVATAR_DIR = "src/avatars";
let PRESETS = [];
let BGS = [];
try {
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, AVATAR_DIR, "avatars.json"), "utf8"));
  PRESETS = list.avatars.map((e) => e.id);
  BGS = list.backgrounds.map((b) => b.id);
  for (const e of list.avatars)
    if (e.bg !== undefined && !BGS.includes(e.bg) && !/^#[0-9a-fA-F]{6}$/.test(e.bg))
      err(`${AVATAR_DIR}/avatars.json`, `${e.id} 의 bg "${e.bg}" → ${BGS.join(", ")} 중 하나나 "#rrggbb"`);
} catch (e) {
  err(`${AVATAR_DIR}/avatars.json`, `목록을 읽을 수 없어요: ${e.message} → python3 scripts/avatarSheet.py --all 로 다시 만들기`);
}
{
  const pics = fs
    .readdirSync(path.join(ROOT, AVATAR_DIR))
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
    .map((f) => f.replace(/\.[^.]+$/, ""));
  const stale =
    pics.some((id) => !PRESETS.includes(id)) ||
    PRESETS.some(
      (id) =>
        !pics.includes(id) ||
        !fs.existsSync(path.join(ROOT, "public/avatars/presets", `${id}.png`)) ||
        !fs.existsSync(path.join(ROOT, "public/avatars/sprites", `${id}.png`)),
    );
  if (stale) err(AVATAR_DIR, "캐릭터 그림과 목록·만들어진 그림이 맞지 않아요 → python3 scripts/avatarSheet.py --all");
}
const HEX = /^#[0-9a-fA-F]{6}$/;

// ---------- 참여자 ----------
const authorIds = fs
  .readdirSync(path.join(ROOT, AUTHORS))
  .filter((f) => /\.mdx?$/.test(f) && !f.startsWith("-"))
  .map((f) => f.replace(/\.mdx?$/, ""));

for (const id of authorIds) {
  const file = `${AUTHORS}/${id}.md`;
  let fm;
  try {
    fm = matter(fs.readFileSync(path.join(ROOT, file), "utf8")).data;
  } catch (e) {
    err(file, `앞부분(YAML)을 읽을 수 없어요: ${e.message.split("\n")[0]} → 들여쓰기·따옴표·콜론(:)을 확인`);
    continue;
  }
  if (!fm.title) err(file, "title(이름)이 없어요 → title: 이름");
  // description(한 줄 소개)은 선택: 없으면 Crew·마을에서 그 줄만 안 보인다
  for (const [i, so] of (Array.isArray(fm.social) ? fm.social : []).entries()) {
    if (!so?.link) err(file, `social ${i + 1}번째에 link 가 없어요 → - link: https://... (아이콘은 주소로 자동)`);
    else if (!/^(https?:\/\/|mailto:|\/)|^[^/:\s]+@[^/\s]+\.[a-z]+$/i.test(so.link)) warn(file, `social link "${so.link}" → https:// 로 시작하는 주소나 이메일로`);
  }
  if (fm.email !== undefined && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(String(fm.email)))
    err(file, `email "${fm.email}" → me@example.com 형식으로 (mailto: 없이)`);
  if (fm.social !== undefined && !Array.isArray(fm.social)) err(file, "social 은 목록이에요 → social:\n  - link: https://...");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) err(file, `참여자 id "${id}"는 영문 소문자·숫자·하이픈만 써요 → 파일 이름 변경`);
  if (!exists(`${BLOG}/${id}`)) warn(file, `글 폴더가 없어요 → ${BLOG}/${id}/ 를 만들고 ${TEMPLATE} 를 _template.md 로 복사`);
}

// ---------- profile.json ----------
for (const id of authorIds)
  if (!exists(`${PARTICIPANTS}/${id}/profile.json`))
    warn(`${AUTHORS}/${id}.md`, `${PARTICIPANTS}/${id}/profile.json 이 없어요. 마을 연구실은 생기지만 아바타·등록일(joined)이 기본값이에요 → ${PARTICIPANTS}/_template 폴더를 ${PARTICIPANTS}/${id}/ 로 복사`);
for (const id of fs.readdirSync(path.join(ROOT, PARTICIPANTS))) {
  const dir = `${PARTICIPANTS}/${id}`;
  if (id.startsWith("_") || !fs.statSync(path.join(ROOT, dir)).isDirectory()) continue;
  if (!authorIds.includes(id)) warn(dir, `${AUTHORS}/${id}.md 가 없어서 이 폴더는 쓰이지 않아요 → 참여자 파일을 만들거나 폴더 이름을 id 와 맞추기`);
  const file = `${dir}/profile.json`;
  if (!exists(file)) continue;
  let json;
  try {
    json = JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
  } catch (e) {
    err(file, `JSON 형식 오류: ${e.message} → 쉼표·따옴표·괄호 확인 (마지막 항목 뒤 쉼표 금지, 주석 금지)`);
    continue;
  }
  const a = json.avatar ?? {};
  if (a.preset !== undefined && !PRESETS.includes(a.preset))
    err(file, `avatar.preset "${a.preset}" 은 없는 후보예요 → ${PRESETS.join(", ")} 중 하나`);
  if (a.background !== undefined && !BGS.includes(a.background) && !HEX.test(a.background))
    err(file, `avatar.background "${a.background}" → ${BGS.join(", ")} 중 하나나 "#rrggbb"`);
  // 아바타는 그림 후보(preset)와 배경색(background) 만 고른다. 예전 꾸미기 항목(hair, color, hat …)은 없어졌다
  for (const key of Object.keys(a))
    if (!["preset", "background"].includes(key)) warn(file, `avatar.${key} 는 쓰지 않는 항목이에요 (옷·머리 꾸미기는 없어졌어요) → 지우고 preset·background 만 적기`);
  // 직접 만든 캐릭터 그림: avatar.png 가 있으면 프로필 사진·걷는 그림을 만들어 두었는지
  const own = ["png", "jpg", "jpeg", "webp"].map((e) => `${dir}/avatar.${e}`).find(exists);
  const made = exists(`public/avatars/people/${id}.png`) && exists(`public/avatars/people/${id}-walk.png`);
  if (own && !made)
    err(own, `캐릭터 그림으로 프로필 사진·마을 캐릭터를 아직 안 만들었어요 → python3 scripts/avatarSheet.py --person ${id} 실행 후 public/avatars/people/ 도 같이 커밋`);
  if (!own && made) warn(`public/avatars/people/${id}.png`, `원본 ${dir}/avatar.png 가 없어요 → 원본을 넣거나, 그림 캐릭터를 그만 쓰려면 public/avatars/people/${id}*.png 를 지우기`);
  // joined: 마을 연구실 순서 (등록일 순이라 새 참여자 연구실이 맨 아래 줄 끝에 생긴다)
  if (json.joined === undefined || json.joined === "")
    warn(file, `joined (등록일) 이 비어 있어요. 연구실이 맨 뒤에 놓이긴 하지만 순서가 이름 순으로 섞여요 → "joined": "${new Date().toISOString().slice(0, 10)}" 처럼 처음 등록한 날짜`);
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(json.joined) || Number.isNaN(Date.parse(json.joined)) || new Date(json.joined).toISOString().slice(0, 10) !== json.joined)
    err(file, `joined "${json.joined}" → "YYYY-MM-DD" 형식의 실제 날짜 (예: "2026-12-05")`);
  if (json.lab?.color !== undefined && !HEX.test(json.lab.color)) err(file, `lab.color "${json.lab.color}" → "#rrggbb" 형식`);
}

// ---------- 글 ----------
const walk = (dir) =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((d) => {
    const p = `${dir}/${d.name}`;
    return d.isDirectory() ? walk(p) : /\.mdx?$/.test(d.name) ? [p] : [];
  });
const postFiles = walk(BLOG).filter((p) => {
  const name = path.basename(p);
  return !name.startsWith("_") && !name.startsWith("-");
});

const templateTitle = matter(fs.readFileSync(path.join(ROOT, TEMPLATE), "utf8")).data.title;
const posts = [];
for (const file of postFiles) {
  const raw = fs.readFileSync(path.join(ROOT, file), "utf8");
  let parsed;
  try {
    parsed = matter(raw);
  } catch (e) {
    err(file, `앞부분(YAML)을 읽을 수 없어요: ${e.message.split("\n")[0]} → 값에 : 나 # 이 있으면 큰따옴표로 감싸기, 들여쓰기 확인`);
    continue;
  }
  if (!raw.startsWith("---")) err(file, "파일 맨 첫 줄이 --- 여야 해요 → 앞의 빈 줄·공백 지우기");
  // YAML 은 2026-13-40 같은 없는 날짜를 넘겨서 받아 버리므로 적힌 글자를 직접 본다
  const ymd = /^date:\s*["']?(\d{4})-(\d{2})-(\d{2})/m.exec(parsed.matter ?? "");
  if (ymd) {
    const [y, mo, d] = ymd.slice(1).map(Number);
    const real = new Date(Date.UTC(y, mo - 1, d));
    if (real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) {
      err(file, `date ${ymd[1]}-${ymd[2]}-${ymd[3]} 은 없는 날짜예요 → 월 01~12, 일은 그 달에 있는 날로`);
      parsed.data.date = undefined;
      parsed.data.__badDate = true;
    }
  }
  posts.push({ file, fm: parsed.data, body: parsed.content });
}

// 이미 쓰인 분야 이름 (대소문자·공백만 다른 이름을 찾는다)
const categoryCount = new Map();
for (const p of posts) for (const c of [].concat(p.fm.categories ?? [])) categoryCount.set(c, (categoryCount.get(c) ?? 0) + 1);
const norm = (s) => String(s).toLowerCase().replace(/[\s_-]+/g, "");

const seen = new Map();
for (const { file, fm, body } of posts) {
  const name = path.basename(file).replace(/\.mdx?$/, "");
  const folder = path.basename(path.dirname(file));

  // 글 주소 = 파일 이름
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))
    err(file, `파일 이름 "${name}" → 영문 소문자·숫자·하이픈만 (예: ${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "my-review"}.md)`);
  if (seen.has(name)) err(file, `글 주소 "${name}" 이 ${seen.get(name)} 과 겹쳐요 → 파일 이름 바꾸기`);
  else seen.set(name, file);

  // 필수 항목
  if (typeof fm.title !== "string" || !fm.title.trim()) err(file, "title 이 없어요 → title: \"글 제목\"");
  if (!fm.author) err(file, `author 가 없어요 → author: ${folder}`);
  else if (!authorIds.includes(fm.author)) err(file, `author "${fm.author}" 는 없는 참여자예요 → ${authorIds.join(", ")} 중 하나`);
  else if (fm.author !== folder && authorIds.includes(folder)) warn(file, `${folder} 폴더에 있는데 author 가 ${fm.author} 예요 → 둘 중 하나를 맞추기`);

  if (fm.categories === undefined) err(file, `categories 가 없어요 → categories: ["${[...categoryCount.keys()][0] ?? "Others"}"]`);
  else if (!Array.isArray(fm.categories)) err(file, `categories 는 목록이어야 해요 → categories: ["${fm.categories}"]`);
  else {
    if (fm.categories.length === 0) err(file, "categories 가 비어 있어요 → 분야 하나 적기");
    for (const c of fm.categories) {
      const twin = [...categoryCount.keys()].find((k) => k !== c && norm(k) === norm(c) && categoryCount.get(k) >= categoryCount.get(c));
      if (twin) warn(file, `분야 "${c}" 는 기존 "${twin}" 과 철자만 달라 책장이 따로 생겨요 → "${twin}" 로 맞추기`);
    }
  }
  if (fm.tags !== undefined && !Array.isArray(fm.tags)) err(file, `tags 는 목록이어야 해요 → tags: ["${fm.tags}"]`);

  // 날짜
  if (fm.__badDate) {
    /* 위에서 오류로 알렸다 */
  } else if (fm.date === undefined) warn(file, "date 가 없어요 → 목록 맨 뒤로 가요. date: 2026-12-05T00:00:00+09:00");
  else {
    const d = new Date(fm.date);
    if (Number.isNaN(d.getTime())) err(file, `date "${fm.date}" 를 날짜로 읽을 수 없어요 → 2026-12-05 또는 2026-12-05T00:00:00+09:00`);
    else if (d > new Date()) warn(file, `date 가 미래(${d.toISOString()})라 그 시각이 지나고 다음 배포 때 나타나요 → 지금 올리려면 오늘 날짜로`);
  }

  if (fm.draft === undefined) warn(file, "draft 가 없어요 → draft: false (다 썼을 때) / true (작성 중)");
  else if (typeof fm.draft !== "boolean") err(file, `draft 는 true 나 false 여야 해요 (따옴표 없이) → draft: false`);
  else if (fm.draft) warn(file, "draft: true 라 사이트에 올라가지 않아요 → 다 썼으면 false");

  // 논문 정보
  if (fm.paper !== undefined) {
    // 링크만 적었으면 pnpm paper:fill 이 제목·저자·연도·학회를 채운다 (arXiv·DOI 링크)
    const autoLink = (u) => /arxiv\.org\/(abs|pdf|html)\/|\b10\.\d{4,9}\//.test(String(u ?? ""));
    if (typeof fm.paper === "string" && /^https?:\/\//.test(fm.paper))
      err(file, `paper 에 링크만 적혀 있어요 → pnpm paper:fill (논문 정보를 채워 블록으로 바꿔 줌)`);
    else if (typeof fm.paper !== "object" || !fm.paper) err(file, "paper 는 아래 줄에 들여써서 적어요 → paper:\\n  url: ...");
    else {
      if (!fm.paper.title)
        err(file, fm.paper.url && autoLink(fm.paper.url)
          ? "paper.title 이 없어요 → pnpm paper:fill (링크로 논문 정보를 채움)"
          : "paper.title 이 없어요 → 논문 제목을 적거나 paper 를 통째로 지우기");
      else if (autoLink(fm.paper.url) && (!fm.paper.authors || !fm.paper.year))
        warn(file, `paper 의 ${["authors", "year"].filter((k) => !fm.paper[k]).join(", ")} 가 비어 있어요 → pnpm paper:fill`);
      if (fm.paper.year !== undefined && !/^\d{4}$/.test(String(fm.paper.year))) err(file, `paper.year "${fm.paper.year}" → 네 자리 숫자 (예: 2024)`);
      if (fm.paper.url && !/^https?:\/\//.test(fm.paper.url)) warn(file, `paper.url 이 http 로 시작하지 않아요 → https://...`);
    }
  }

  // 이미지 경로
  const images = [];
  for (const k of ["thumbnail", "image"]) if (fm[k]) images.push(fm[k]);
  for (const m of body.matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)/g)) images.push(m[1]);
  for (const src of images) {
    if (/^https?:\/\//.test(src)) continue;
    if (!src.startsWith("/")) {
      // 글 기준 상대 경로 (권장): ./img/그림.png → src/content/blog/<id>/img/그림.png
      const rel = path.posix.join(path.posix.dirname(file), decodeURI(src));
      if (!exists(rel)) err(file, `이미지 "${src}" 파일이 없어요 → ${rel} 에 넣거나 경로 고치기 (그림은 글 옆 img/ 폴더에, 경로는 ./img/파일이름)`);
      else if (!/^\.\/img\//.test(src)) warn(file, `이미지 "${src}" → 글 옆 img/ 폴더에 두고 ./img/${path.basename(src)} 로 쓰기`);
      continue;
    }
    if (!exists(`${PUBLIC}${decodeURI(src)}`)) err(file, `이미지 "${src}" 파일이 없어요 → public${src} 에 넣거나 경로 고치기`);
  }

  // 본문
  if (/^#\s/m.test(body.replace(/```[\s\S]*?```/g, ""))) warn(file, "본문에 # 한 개짜리 제목이 있어요 → 글 제목과 겹치니 ## 로");
  if (/\]\(\/ml-blog\//.test(body)) warn(file, "링크가 /ml-blog/ 로 시작해요 → 사이트가 루트로 옮겨서 /ml-blog 를 빼기");
  const dollars = (body.replace(/```[\s\S]*?```/g, "").match(/\$\$/g) ?? []).length;
  if (dollars % 2) err(file, "$$ 수식 블록이 닫히지 않았어요 → 여는 $$ 와 닫는 $$ 짝 맞추기");
  if (!body.trim()) err(file, "본문이 비어 있어요");

  // 템플릿 흔적
  if (fm.title === templateTitle && name !== "lora") warn(file, "제목이 템플릿 예시 그대로예요 → 내 글 제목으로");
  if (body.includes("여기부터 본문(Markdown)입니다")) warn(file, "템플릿 안내 주석이 남아 있어요 → <!-- ... --> 블록 지우기");
  if (/한두 문장으로 이 논문이 무엇을 했는지 요약합니다/.test(body)) warn(file, "템플릿 예시 문장이 남아 있어요 → 내 내용으로 바꾸기");
}

// ---------- 홈: 이번 주 논문 ----------
try {
  const w = matter(fs.readFileSync(path.join(ROOT, HOMEPAGE), "utf8")).data.this_week;
  if (w?.presenter && !authorIds.includes(w.presenter)) err(HOMEPAGE, `this_week.presenter "${w.presenter}" 는 없는 참여자예요 → ${authorIds.join(", ")} 중 하나`);
  if (w?.date && Number.isNaN(new Date(w.date).getTime())) err(HOMEPAGE, `this_week.date "${w.date}" → 2026-12-10 형식`);
  if (w?.link && !/^https?:\/\//.test(w.link)) warn(HOMEPAGE, "this_week.link 가 http 로 시작하지 않아요 → https://...");
} catch (e) {
  err(HOMEPAGE, `앞부분(YAML)을 읽을 수 없어요: ${e.message.split("\n")[0]}`);
}

// ---------- 결과 ----------
for (const line of [...errors, ...warnings]) console.log(line);
console.log(`\n글 ${posts.length}편 · 참여자 ${authorIds.length}명 검사 — 오류 ${errors.length}, 경고 ${warnings.length}`);
process.exit(errors.length ? 1 : 0);

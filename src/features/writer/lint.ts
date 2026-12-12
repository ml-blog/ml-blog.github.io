// 올리기 전 형식 검사: 배포 때 도는 scripts/checkContent.js 의 글 규칙 중 화면에서 알 수 있는 것만 미리 본다.
// 오류(error)가 있으면 올리지 않고, 경고(warn)는 보여 준 뒤 한 번 더 누르면 그대로 올린다.
// fix 가 있는 항목은 화면의 "고치기" 단추로 바로 고친다.
export type Fix =
  | { kind: "h1" }
  | { kind: "mlblog" }
  | { kind: "category"; from: string; to: string }
  | { kind: "tag"; from: string; to: string };
export type Issue = { level: "error" | "warn"; msg: string; fix?: Fix };

export type LintInput = {
  title: string;
  categories: string[] | null; // null: 검사 안 함 (Markdown 그대로 고치기에서 앞부분을 못 읽었을 때)
  tags: string[];
  body: string;
  paper: { url: string; title: string; year: string };
  hasImage: (name: string) => boolean; // ./img/<name> 이 저장소나 방금 고른 그림에 있는지
  knownCategories: string[];
  knownTags: string[];
};

// 철자만 다른 이름 비교용 (checkContent.js 의 norm 과 같은 생각)
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9가-힣]+/g, "");
const twinOf = (name: string, known: string[]) => known.find((k) => k !== name && norm(k) === norm(name));
export const withoutCode = (md: string) => md.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");

export function lintPost(p: LintInput): Issue[] {
  const out: Issue[] = [];
  const err = (msg: string, fix?: Fix) => out.push({ level: "error", msg, fix });
  const warn = (msg: string, fix?: Fix) => out.push({ level: "warn", msg, fix });
  const body = withoutCode(p.body);

  if (!p.title.trim()) err("글 제목이 비어 있어요.");
  if (!p.body.trim()) err("본문이 비어 있어요.");
  if (p.categories) {
    if (!p.categories.length) err("분야를 적어 주세요.");
    for (const c of p.categories) {
      const twin = twinOf(c, p.knownCategories);
      if (twin) warn(`분야 "${c}" 는 기존 "${twin}" 하고 철자만 달라 도서관 책장이 따로 생겨요.`, { kind: "category", from: c, to: twin });
    }
  }
  for (const t of p.tags) {
    const twin = twinOf(t, p.knownTags);
    if (twin) warn(`태그 "${t}" 는 기존 "${twin}" 하고 철자만 달라요.`, { kind: "tag", from: t, to: twin });
  }

  // 본문
  if (/^#\s/m.test(body)) warn("본문에 # 한 개짜리 제목이 있어요. 글 제목과 겹치니 ## 로 써요.", { kind: "h1" });
  if (((body.match(/\$\$/g) ?? []).length) % 2) err("$$ 수식 블록이 닫히지 않았어요. 여는 $$ 와 닫는 $$ 짝을 맞춰 주세요.");
  if (/\]\(\/ml-blog\//.test(body)) warn("링크가 /ml-blog/ 로 시작해요. 사이트가 루트로 옮겨서 /ml-blog 를 빼야 해요.", { kind: "mlblog" });
  if (p.body.includes("여기부터 본문(Markdown)입니다")) warn("템플릿 안내 주석(<!-- … -->)이 남아 있어요.");
  if (/한두 문장으로 이 논문이 무엇을 했는지 요약합니다/.test(p.body)) warn("템플릿 예시 문장이 남아 있어요.");
  const missing = new Set<string>();
  for (const m of body.matchAll(/!\[[^\]]*\]\(\s*<?\.\/img\/([^)\s>]+)/g)) {
    const name = decodeURIComponent(m[1]);
    if (!p.hasImage(name)) missing.add(name);
  }
  for (const name of missing) err(`그림 ./img/${name} 파일이 없어요. 그림을 다시 고르거나 경로를 고쳐 주세요.`);

  // 논문 정보
  if (p.paper.url && !p.paper.title) warn("논문 링크는 있는데 논문 제목이 비어 있어요. 정보 채우기를 눌러 보세요.");
  if (p.paper.year && !/^\d{4}$/.test(p.paper.year)) err("논문 연도는 2021 처럼 네 자리 숫자로 적어 주세요.");
  if (p.paper.url && !/^https?:\/\//.test(p.paper.url)) warn("논문 링크가 http 로 시작하지 않아요.");
  return out;
}

// 본문에 고치기 적용 (코드 블록 안은 건드리지 않는다)
export function fixBody(body: string, fix: Fix) {
  const parts = body.split(/(```[\s\S]*?```)/);
  return parts
    .map((part, i) => {
      if (i % 2) return part;
      if (fix.kind === "h1") return part.replace(/^#(\s)/gm, "##$1");
      if (fix.kind === "mlblog") return part.replace(/\]\(\/ml-blog\//g, "](/");
      return part;
    })
    .join("");
}

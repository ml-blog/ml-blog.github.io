// 홈 화면의 "이번 주 함께 읽는 논문": 로그인한 사람은 그 자리에서 바로 고친다.
// src/content/homepage/-index.md 의 this_week 블록만 바꿔 커밋 하나로 저장한다 (1~2분 뒤 홈·마을에 반영).
// 로그인은 src/features/writer/auth.ts (오른쪽 위 내 아바타 메뉴와 같은 로그인)
import { updateRepoFile } from "./github";

export type ThisWeek = { paper: string; link: string; presenter: string; date: string };

const PATH = "src/content/homepage/-index.md";
const q = (s: string) => JSON.stringify(s);

// -index.md 의 this_week 블록만 갈아 끼운다 (나머지 내용·주석은 그대로)
export function replaceThisWeek(md: string, w: ThisWeek) {
  const block = [
    "this_week:",
    `  paper: ${q(w.paper)}`,
    w.link && `  link: ${q(w.link)}`,
    w.presenter && `  presenter: ${q(w.presenter)}`,
    /^\d{4}-\d{2}-\d{2}$/.test(w.date) && `  date: ${w.date}`,
  ]
    .filter((l): l is string => typeof l === "string" && l !== "")
    .join("\n");
  const re = /^this_week:[^\n]*\n(?:[ \t]+[^\n]*\n?)*/m;
  if (re.test(md)) return md.replace(re, block + "\n");
  return md.replace(/\n---\s*\n/, `\n${block}\n---\n`);
}

export async function saveThisWeek(w: ThisWeek) {
  await updateRepoFile(PATH, `update: this week's paper to ${w.paper}`, (cur) => {
    if (cur === null) throw new Error("홈 설정 파일을 찾지 못했어요.");
    return replaceThisWeek(cur, w);
  });
}

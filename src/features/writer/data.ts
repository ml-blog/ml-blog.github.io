// 빌드 때 모아 /write 글쓰기 화면에 넘기는 정보: 저장소, 참여자, 글 목록, 분야
import { getCollection } from "astro:content";
import features from "@/config/features.json";
import { getTownAuthors } from "@/lib/townData";
import type { WriterData } from "./writer";

// features.json 의 writing.enable 이 false 면 undefined (글쓰기 화면을 닫는다)
export async function getWriterData(): Promise<WriterData | undefined> {
  const w = features.writing;
  if (!w?.enable) return undefined;
  // 작성 중(draft) 글은 넣지 않는다: 이 정보는 화면 HTML 에 그대로 실려서 누구나 볼 수 있다.
  // 글 수정 목록의 작성 중 글은 로그인한 뒤 저장소에서 바로 읽어 온다 (writer.ts fillPostList)
  const posts = (await getCollection("blog")).filter((p) => !p.id.startsWith("_") && !p.data.draft);
  const categories = [...new Set(posts.flatMap((p) => p.data.categories ?? []))].sort();
  // 태그 자동 완성 후보: 많이 쓴 순서
  const tagCount = new Map<string, number>();
  for (const t of posts.flatMap((p) => p.data.tags ?? [])) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  const tags = [...tagCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  const authors = (await getTownAuthors()).map((a) => {
    const look = (a.look ?? {}) as Record<string, string>;
    return {
      id: a.id,
      name: a.name,
      description: a.description,
      music: a.music,
      greeting: a.greeting,
      nowReading: a.nowReading,
      preset: look.preset,
      background: look.background,
    };
  });
  return {
    repo: w.repo,
    branch: w.branch,
    authors,
    posts: posts.map((p) => ({ id: p.id, title: p.data.title, author: p.data.author, path: p.filePath ?? `src/content/blog/${p.data.author}/${p.id}.md` })),
    categories,
    tags,
  };
}

// 빌드 때 모아 /write 글쓰기 화면에 넘기는 정보: 저장소, 참여자, 글 목록, 분야
import { getCollection } from "astro:content";
import features from "@/config/features.json";
import { getTownAuthors } from "@/lib/townData";
import type { WriterData } from "./writer";

// features.json 의 writing.enable 이 false 면 undefined (글쓰기 화면을 닫는다)
export async function getWriterData(): Promise<WriterData | undefined> {
  const w = features.writing;
  if (!w?.enable) return undefined;
  // 고치기 목록에는 작성 중(draft) 글도 넣는다
  const posts = (await getCollection("blog")).filter((p) => !p.id.startsWith("_"));
  const categories = [...new Set(posts.flatMap((p) => p.data.categories ?? []))].sort();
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
  };
}

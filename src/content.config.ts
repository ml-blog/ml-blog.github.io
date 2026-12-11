import { glob } from "astro/loaders";
import { BACKGROUNDS, PRESET_IDS } from "./features/town/avatar";
import { defineCollection } from "astro:content";
import { z } from "astro/zod";

const commonFields = {
  title: z.string(),
  description: z.string(),
  meta_title: z.string().optional(),
  // z.coerce.date() handles both Date objects and ISO string dates from frontmatter (Zod 4)
  date: z.coerce.date().optional(),
  image: z.string().optional(),
  draft: z.boolean(),
};

// Post collection schema (Papers)
// 글은 src/content/blog/<참여자 id>/<글>.md 에 두고, 주소는 /blog/<글>/ 로 만든다.
const blogCollection = defineCollection({
  loader: glob({
    // _ 로 시작하는 파일(_template.md 등)은 글로 올리지 않는다
    pattern: ["**/*.{md,mdx}", "!**/_*"],
    base: "src/content/blog",
    generateId: ({ entry }) =>
      entry
        .split("/")
        .pop()!
        .replace(/\.(md|mdx)$/, ""),
  }),
  schema: z.object({
    title: z.string(),
    meta_title: z.string().optional(),
    description: z.string().optional(),
    date: z.coerce.date().optional(),
    // 썸네일: Papers 카드·링크 미리보기에 쓰는 그림 (예: "./img/cover.png"). 비우면 본문의 첫 그림
    thumbnail: z.string().optional(),
    // 예전 이름 (thumbnail 과 같다)
    image: z.string().optional(),
    // 참여자 id (src/content/authors/<id>.md 의 파일명)
    author: z.string().default("admin"),
    // Use factory functions for mutable array defaults (Zod 4 best practice)
    categories: z.array(z.string()).default(() => ["others"]),
    tags: z.array(z.string()).default(() => []),
    // 논문 정보 박스 (선택)
    paper: z
      .object({
        // 링크(url)만 적고 pnpm paper:fill 을 돌리면 title·authors·year·venue 가 채워진다 (arXiv·DOI 링크)
        title: z.string().optional(),
        authors: z.string().optional(),
        year: z.coerce.number().optional(),
        venue: z.string().optional(),
        url: z.string().optional(),
      })
      .optional(),
    draft: z.boolean().optional(),
  }),
});

// Author collection schema
const authorsCollection = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "src/content/authors" }),
  schema: z.object({
    ...commonFields,
    // 한 줄 소개는 선택 (웹 프로필에서도 비워 둘 수 있다)
    description: z.string().optional(),
    // 연락할 이메일 (선택). 프로필 페이지에 주소가 보이고, SNS 아이콘 줄에 ✉ 아이콘이 붙는다
    email: z.email("email 은 me@example.com 형식").optional(),
    social: z
      .array(
        z
          .object({
            name: z.string().optional(),
            icon: z.string().optional(),
            link: z.string().optional(),
          })
          .optional(),
      )
      .optional(),
    // YouTube·Spotify·SoundCloud 주소
    music: z.string().optional(),
    // src/participants/<id>/features/ 중 켤 개인 기능 이름
    features: z.array(z.string()).default(() => []),
    draft: z.boolean().optional(),
  }),
});

// 참여자 프로필 (마을 캐릭터·연구실·인사말)
// 파일: src/participants/<참여자 id>/profile.json — 참여자를 추가할 때 _template/profile.json 을 복사해 쓴다.
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "#rrggbb 형식의 색이어야 해요");
const profilesCollection = defineCollection({
  loader: glob({
    pattern: "*/profile.json",
    base: "src/participants",
    generateId: ({ entry }) => entry.split("/")[0],
  }),
  schema: z.object({
    // 처음 등록한 날 (YYYY-MM-DD). 마을 연구실은 이 순서로 놓여서 새 참여자 연구실이 맨 뒤(아래 줄)에 생긴다
    joined: z
      .union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "joined 는 YYYY-MM-DD 형식")])
      .optional(),
    // 마을에서 건넬 인사말
    greeting: z.string().optional(),
    // 요즘 읽고 있는 논문/책
    now_reading: z.string().optional(),
    // 캐릭터: 그림 후보 하나 + 뒤의 동그란 배경색 (옷·머리 꾸미기는 없다). 후보는 src/avatars/avatars.json
    avatar: z
      .object({
        // 캐릭터 후보 id (README 의 아바타 표). 안 적으면 id 로 정해지는 후보
        preset: z.enum(PRESET_IDS as [string, ...string[]]),
        // 캐릭터 뒤 동그란 배경색: 배경 후보 id (src/avatars/avatars.json 의 backgrounds) 나 "#rrggbb". 안 적으면 후보의 기본 배경
        background: z.union([z.enum(BACKGROUNDS.map((b) => b.id) as [string, ...string[]]), hex]),
      })
      .partial()
      .default(() => ({})),
    // 연구실 건물 색
    lab: z
      .object({ color: hex.describe("연구실 건물 색 (#rrggbb). 아무 색이나 됩니다") })
      .partial()
      .default(() => ({})),
  }),
});

// Homepage collection schema
const homepageCollection = defineCollection({
  loader: glob({ pattern: "**/-*.{md,mdx}", base: "src/content/homepage" }),
  schema: z.object({
    banner: z.object({
      title: z.string(),
      content: z.string(),
      image: z.string().optional(),
      buttons: z
        .array(
          z.object({
            label: z.string(),
            link: z.string(),
            primary: z.boolean().default(false),
          }),
        )
        .default(() => []),
    }),
    // 이번 주 함께 읽는 논문 (paper를 비우면 숨김)
    this_week: z
      .object({
        paper: z.string().optional(),
        link: z.string().optional(),
        presenter: z.string().optional(),
        date: z.coerce.date().optional(),
      })
      .optional(),
    latest_posts: z.coerce.number().default(3),
  }),
});

// Export collections
export const collections = {
  // Pages
  homepage: homepageCollection,
  blog: blogCollection,
  authors: authorsCollection,
  profiles: profilesCollection,
};

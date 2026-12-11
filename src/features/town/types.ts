// /town 페이지가 빌드 때 만들어 넘기는 데이터
export type TownPost = {
  id: string;
  title: string;
  summary: string;
  author: string;
  authorName: string;
  category: string;
  categoryUrl: string;
  date: string; // ISO
  url: string;
};

export type TownAuthor = {
  id: string;
  name: string;
  image?: string;
  description?: string;
  music?: string;
  url: string;
  // src/participants/<id>/profile.json
  greeting?: string;
  nowReading?: string;
  look?: Record<string, string>;
  lab?: { color?: string };
};

export type TownData = {
  posts: TownPost[];
  authors: TownAuthor[];
  thisWeek?: { paper?: string; link?: string; presenter?: string; date?: string };
  likes: Record<string, number>;
  // townUrl: 로그인 서버(auth-worker)의 마을 실시간 방 wss 주소
  realtime: { supabaseUrl?: string; supabaseKey?: string; townUrl?: string };
  // 마을 안 글쓰기: 이 저장소에 바로 커밋한다. authUrl 이 있으면 "GitHub 로 로그인" 버튼을 쓴다
  // 실험실 의견 게시판 (giscus, features.json 의 comments 설정)
  comments?: { repo: string; repoId: string; category: string; categoryId: string; lang: string };
};

export type Rect = { x: number; y: number; w: number; h: number };

// 마을의 건물: 도서관·실험실·참여자 연구실
export type Building = {
  kind: "library" | "exp" | "lab";
  id: string; // "library" | "exp" | "lab:<참여자 id>"
  rect: Rect;
  door: { x: number; y: number };
  label: string;
  color: string;
  author?: TownAuthor;
  posts: TownPost[];
};

// 앉을 수 있는 자리. scope: 참여자 id 면 그 사람 글에서, null 이면 모든 글에서 추천한다.
// z: 앉았을 때 그리는 순서(y), up: 일어나면 설 자리
export type Seat = { x: number; y: number; scope: string | null; z?: number; up?: { x: number; y: number } };

export type Interactable =
  | { kind: "building"; rect: Rect; building: Building }
  | { kind: "board"; rect: Rect }
  | { kind: "shelf"; rect: Rect; post: TownPost } // 벽에 붙은 논문 한 편
  | { kind: "catshelf"; rect: Rect; category: string; url: string; posts: TownPost[] } // 도서관 카테고리 책장
  | { kind: "seat"; rect: Rect; seat: Seat }
  | { kind: "opinion"; rect: Rect }
  | { kind: "memo"; rect: Rect; lab: string } // 연구실 화이트보드 메모
  | { kind: "kiosk"; rect: Rect }
  | { kind: "exit"; rect: Rect };

# 참여자 폴더

참여자마다 `src/participants/<참여자 id>/` 폴더가 하나씩 있습니다. `<참여자 id>`는 `src/content/authors/<id>.md`의 파일 이름과 같아야 합니다.

| 파일 | 하는 일 |
| --- | --- |
| `_template/post.md` | 새 참여자 글 폴더에 넣을 글 템플릿 원본 |
| `profile.json` | Town(마을)에서 보이는 내 캐릭터 색, 연구실 색, 인사말, 요즘 읽는 논문 |
| `lab.ts` | (선택) Town 안 내 연구실 꾸미기: 이름·건물 색, 벽·바닥, 가구, 벽 장식, 직접 그리기 |
| `lab/` | (선택) 연구실에 거는 그림 파일 (액자·포스터·그림 가구) |
| `theme.css` | (선택) 내 Crew 페이지와 내 글에만 적용되는 스타일 |
| `features/` | (선택) 내 페이지에만 켜는 개인 기능 |

이름, 소개, 프로필 사진, 음악 주소, SNS는 `src/content/authors/<id>.md`에 둡니다.

## 논문 리뷰 올리기

글 쓰는 법은 저장소 맨 위 [README](../../README.md)에 있습니다. 내 글 폴더는 `src/content/blog/<참여자 id>/`이고, 그 안의 `_template.md`를 복사해서 씁니다.

## 새 참여자 추가

1. `src/content/authors/<id>.md`를 만듭니다. 기존 파일을 복사하면 됩니다.
2. `_template` 폴더를 `<id>` 이름으로 복사하고 `profile.json`과 `lab.ts`를 고칩니다.
3. 글 폴더 `src/content/blog/<id>/`를 만들고 `_template/post.md`를 `_template.md`로 복사한 뒤 `author:`를 `<id>`로 바꿉니다.

`profile.json`이 없거나 일부 항목이 비어 있어도 괜찮습니다. 빈 항목은 id에서 정해지는 기본 모습으로 채워집니다.

## profile.json 항목

- `greeting`: 마을에서 말을 걸면 하는 인사말
- `joined`: 처음 등록한 날 (`YYYY-MM-DD`). 마을 연구실이 이 순서로 놓여서 새 연구실은 아래쪽 줄 맨 끝에 생깁니다.
- `now_reading`: 요즘 읽는 논문
- `avatar`: 프로필 사진이자 마을 캐릭터. **그림 후보(`preset`)와 배경색(`background`)만** 고릅니다 (옷·머리 꾸미기는 없어요).
  - 이 그림이 그대로 **프로필 사진**이 됩니다 (홈, Crew, 작성자 페이지, 마을 집 카드).
  - `preset`: 그림 캐릭터 후보. 안 적으면 id로 정해지는 후보가 쓰입니다.
    `researcher`(연구원) · `musician`(음악가) · `scholar`(모범생) · `clip`(머리핀) · `hacker`(해커) · `artist`(예술가) · `student`(학생) · `scientist`(과학자) · `traveler`(여행자) · `analyst`(분석가) · `engineer`(엔지니어) · `thinker`(사색가) · `sporty`(활동가) · `explorer`(탐험가) · `reader`(독서가) · `barista`(커피 한 잔).
  - `background`: 캐릭터 뒤 동그란 배경색. 배경 후보 id(`rose` `peach` `cream` `pink` `lavender` `sky` `mint` `gray`)나 `"#rrggbb"`. 안 적으면 후보의 기본 배경 (색 코드는 저장소 `README.md`의 "배경색 고르기").
  - 후보 그림은 `src/avatars/<preset>.png`에 있습니다. 새 후보를 만들려면 저장소 `README.md`의 "새 아바타 만들기"(`src/avatars/avatar-generation-kit/`)를 보세요.
- 직접 만든 캐릭터 그림(선택): `avatar.png`(앞모습 상반신)를 이 폴더에 넣고 `python3 scripts/avatarSheet.py --person <id>`를 실행하면 프로필 사진과 마을 캐릭터가 그 그림이 됩니다. `avatar`보다 먼저 쓰여요.
- `lab.color`: (선택) 내 연구실 건물 색 (`#rrggbb`). 비우면 캐릭터 배경색을 마을에 어울리게 진하게 한 색이에요. `lab.ts` 의 `color` 를 적으면 그쪽이 먼저 쓰여요.

VS Code에서 열면 첫 줄의 `$schema` 덕분에 항목 자동완성과 검사가 됩니다. 이 기능은 `pnpm dev`를 한 번 실행한 뒤부터 동작합니다.

## lab.ts (연구실 꾸미기)

연구실은 **내 폴더 안 파일만으로** 꾸밉니다. `lab.ts` 와 그림 폴더 `lab/` 는 내 연구실에만 적용되고, 다른 사람 연구실이나 마을 코드는 건드리지 않아요.
틀린 항목(없는 가구 종류, 없는 그림, `draw` 오류)은 그 항목만 건너뛰고 마을은 그대로 돌아갑니다. 파일이 없으면 기본 배치가 쓰입니다.

고치면서 보려면 `pnpm dev` 를 켜고 **`http://localhost:4321/town?lab=<내 id>`** 를 여세요. 바로 내 연구실 안에서 시작하고, 저장하면 곧바로 반영됩니다.

```
src/participants/<내 id>/
├── lab.ts          연구실 설정
└── lab/            (선택) 연구실에 쓸 그림: cat.png, photo.jpg …
```

```ts
import type { LabConfig } from "@/features/town/lab";

export default {
  name: "비전 연구실",   // 마을 간판·방 이름판 (비우면 "<내 이름> 연구실")
  color: "#6c8a4f",      // 건물 색 (비우면 캐릭터 배경색에 맞춘 색)
  wall: "#eef3f8",       // 뒷벽 색
  floor: "#e9eaec",      // 바닥 색
  floorStyle: "wood",    // 바닥 무늬: wood · tile · plain
  size: { w: 24, h: 16 },// 방 최소 크기(타일). 화면보다 작으면 화면 크기
  furniture: [
    { type: "table", x: -3, y: 2.8 },
    { type: "sofa", x: 5, y: 3.4, color: "#b85c4b" },
    { type: "rug", x: -4, y: 1.6, w: 8, h: 4, color: "#cfe0f0" },
    { type: "lamp", x: -7, y: 2, color: "#f6c6d4" },
    { type: "image", x: 4, y: 4, w: 1.5, image: "cat.png" },
  ],
  decor: [
    { type: "window", x: -9, y: 0.9 },
    { type: "frame", x: 8, y: 1, image: "photo.jpg" },
    { type: "poster", x: 11, y: 0.8, text: "Attention!" },
    { type: "clock", x: -12, y: 1.2 },
  ],
  draw(ctx, room, t) {
    // 캔버스에 직접 그리기 (선택)
  },
} satisfies LabConfig;
```

모든 항목은 선택입니다. 필요한 것만 적으세요.

### 가구 (`furniture`)

- `type`: `desk` | `whiteboard` | `table` | `bookshelf` | `sofa` | `plant` | `rug` | `lamp` | `image`
- `x`: 방 가운데에서 떨어진 거리. 단위는 타일(32px)이고, 음수면 왼쪽입니다.
- `y`: 바닥 맨 위(벽이 끝나는 곳)에서 아래로 떨어진 거리. 단위는 타일입니다.
- `w`, `h`: `rug`, `image` 만 크기를 정할 수 있습니다. `image` 는 `w` 만 적으면 그림 비율대로 세워집니다.
- `color`: `sofa`, `rug`, `table`(머그컵), `whiteboard`(그래프), `lamp`(갓)의 색입니다. 비우면 연구실 건물 색을 씁니다.
- `image`: `image` 가구에 쓸 그림. 내 `lab/` 폴더의 파일 이름만 적습니다 (`"cat.png"`). 배경이 투명한 PNG 가 잘 어울려요.
- `solid`: `image` 가 부딪히는 물체인지 (기본 `true`). `false` 면 밟고 지나갑니다.
- 가구는 부딪히는 물체가 됩니다. `rug` 만 밟고 지나갈 수 있습니다.
- `whiteboard`에 다가가면 메모를 붙일 수 있습니다. 최근 메모 4장이 화이트보드에 포스트잇으로 보입니다. 메모는 지금 각자의 브라우저에만 저장됩니다.
- `desk`, `table`, `sofa`에 앉으면 내 글 중에서 읽을 논문을 추천합니다.
- 가구가 방 밖으로 나가면 방 안쪽으로 맞춰집니다.

### 벽 장식 (`decor`)

뒷벽에 거는 장식이에요. 부딪히지 않습니다.

- `type`: `window`(창문) | `frame`(액자) | `clock`(지금 시각을 가리키는 시계) | `poster`(포스터)
- `x`: 방 가운데에서 떨어진 거리(타일). `y`: 벽 맨 위에서 아래로(타일).
- `w`, `h`: 크기(타일). 비우면 종류마다 알맞은 크기.
- `image`: `frame`, `poster` 에 넣을 그림 (`lab/` 폴더의 파일 이름). `frame` 은 비우면 풍경화가 들어가요.
- `text`: `poster` 에 쓸 글자 (그림이 없을 때).
- `color`: 액자 틀 · 포스터 바탕 · 시계 테두리 색.
- 논문 게시판과 겹치면 게시판 옆으로 비켜서 걸립니다.

### 직접 그리기 (`draw`)

`draw(ctx, room, t)`는 매 프레임 불립니다. 바닥 위, 사람과 가구 아래에 그려집니다.

- `ctx`: Canvas 2D 컨텍스트
- `room.w`, `room.h`: 방 크기(px)
- `room.wallH`: 뒷벽 높이(px)
- `room.board`: 게시판 위치
- `room.color`: 연구실 색
- `t`: 초 단위 시간 (애니메이션용)

예시는 `kyungheee/lab.ts`(창문·시계·스탠드)와 `mwkwon/lab.ts`(직접 그린 액자)를 보세요.

# ml-blog

함께 읽은 머신러닝 논문을 정리하는 블로그입니다. 픽셀 마을(Town)에서 글을 둘러볼 수도 있어요.

**사이트: https://ml-blog.github.io/**

| 메뉴 | 주소 | 하는 일 |
| --- | --- | --- |
| Home | `/` | 소개, 이번 주에 읽을 논문, 리뷰 기록(잔디), 크루 |
| Crew | `/crew` | 참여자 소개. 각자 페이지(`/crew/<id>`)에 그 사람의 소개·요즘 듣는 음악·리뷰 |
| Papers | `/blog` | 논문 리뷰 목록. 분야(`/categories`)·태그(`/tags`)·사람(`/blog/author/<id>`)별로도 |
| 검색 | `/search` | 제목·분야·태그·본문 검색. 헤더의 돋보기나 `Cmd/Ctrl + K` |
| Town | `/town` | 글을 둘러보는 픽셀 마을 |
| 내 아바타 (오른쪽 위) | `/profile`, `/write`, `/edit`, `/board` | GitHub 로그인 후 프로필, 글쓰기, 글 수정, 내 글 목록, 건의사항 보드 |

글 페이지에는 목차, 리뷰한 논문 정보, 읽기 진행 막대, 좋아요·공유, 댓글, 같은 사람의 이전/다음 글이 있어요. 댓글은 사이트에 로그인해 있으면 그대로 바로 쓰고(답글·내 댓글 지우기), 로그인하지 않았으면 GitHub 계정으로 giscus 창에서 씁니다. 크루의 댓글은 프로필 이름·캐릭터로 보이고, 내 글에 새 댓글이 달리면 오른쪽 위 아바타에 숫자가 떠서 메뉴에서 그 글로 바로 갈 수 있어요.

## 웹에서 쓰기

글쓰기·프로필 등록은 사이트 **오른쪽 위 내 아바타** 메뉴에서 합니다. 파일을 직접 고칠 필요가 없어요.

1. **조직 멤버 되기**: 관리자에게 GitHub `ml-blog` 조직에 초대해 달라고 하고 초대를 수락합니다 (저장소에 쓸 권한이 있어야 해요).
2. **로그인**: 오른쪽 위 "손님" → **GitHub 로 로그인** → GitHub 화면에서 **Authorize**. 토큰을 만들 필요가 없어요.
3. 로그인하면 아바타 메뉴에 내 프로필·글쓰기·글 수정·내 글 목록·건의사항이 생겨요.

| 메뉴 | 하는 일 |
| --- | --- |
| 프로필 등록 / 내 프로필 (`/profile`) | 이름과 프로필 사진(아바타)·배경색. 사진을 누르면 바꿀 수 있어요. 한 줄 소개·마을 인사말·요즘 읽는 논문·음악·자기소개는 선택. 처음 저장하면 Crew와 마을 연구실에 내가 생깁니다 |
| 글쓰기·수정 공통 | 쓰는 내용은 이 브라우저에 임시 저장돼서 다시 열면 **이어 쓰기**를 물어요. 글쓰기의 **임시 저장** 단추(또는 Ctrl/⌘+S)는 사이트에 안 보이는 작성 중 글로 저장해 두고, 다른 기기에서도 글 수정에서 이어 써요 (다 쓰면 "작성 중으로 두기"를 끄고 저장). 그림은 본문에 붙여넣거나(화면 캡처) 끌어다 놓아도 되고, 5MB 가 넘는 큰 그림은 자동으로 줄여요. 서식 단축키(Ctrl/⌘+B·I·K, Ctrl/⌘+S 저장), 태그 자동 완성이 있어요. 올리기 전에 형식 검사(`#` 제목, 닫히지 않은 `$$`, 없는 그림, 분야·태그 철자)를 하고 **고치기**로 바로 고쳐요. 올린 뒤에는 화면 아래 왼쪽에 배포 진행과 결과(글 보기 / 실패 이유)가 떠요 |
| 글쓰기 (`/write`) | 논문 링크(arXiv·DOI·ACL Anthology)를 넣고 **정보 채우기** → 제목·저자·연도, arXiv 논문은 실린 학회까지 자동. OpenReview 처럼 직접 못 읽는 링크는 논문 제목을 적고 누르면 제목으로 찾아요. 글 주소도 논문 제목으로 자동 (예: `/blog/lora`). 그림을 고르면 본문에 들어가고, 썸네일도 고를 수 있어요 (비우면 본문 첫 그림). 본문 칸 오른쪽 위 **미리 보기**로 수식·그림·캡션이 어떻게 보일지 확인해요 |
| 글 수정 (`/edit`) | Papers 처럼 보이는 내 글 카드 중 하나를 고르면 글쓰기처럼 제목·분야·태그·논문 정보·본문 칸으로 나눠 고치고, 그림·썸네일을 바꾸거나 작성 중으로 돌릴 수 있어요. 본문은 글쓰기처럼 **미리 보기**가 돼요. 오른쪽 위 **글 삭제** 로 지울 수도 있어요. 내 글 페이지 아래(좋아요 옆)의 **수정**·**삭제** 로도 바로 들어올 수 있어요 (그 글에만 쓴 그림·댓글·좋아요도 같이 지워지고, 이 브라우저의 목록·마을에서는 배포 전에도 바로 사라져요, 되돌리려면 저장소 기록에서 복구) |
| 내 글 목록 | 내가 쓴 글만 모아 보기 (`/blog/author/<id>`). 프로필을 등록한 뒤에 생겨요 |
| 이번 주 논문 (홈 화면) | 로그인하면 홈의 "이번 주 함께 읽는 논문" 줄에 **수정** 이 생겨 그 자리에서 고칩니다. 마을 광장 게시판에도 반영 |

저장하면 화면 아래에 잠깐 알림이 뜨고, 저장소에 커밋 하나로 올라갑니다. 다른 사람이 같은 때 저장해도 알아서 다시 시도해요. GitHub Actions가 검사·빌드·배포를 해서 **1~2분 뒤** 사이트에 반영됩니다. 반영이 안 되면 저장소의 Actions 탭에서 `✖` 줄을 확인하세요.

### 글 쓸 때 알아 둘 것

| 쓰고 싶은 것 | 쓰는 법 |
| --- | --- |
| 제목 | `## 큰 제목`, `### 작은 제목` (`#` 한 개는 쓰지 않기) |
| 수식 | 문장 안 `$W = W_0 + BA$`, 따로 한 줄 `$$ ... $$` |
| 그림 + 캡션 | `![설명](./img/파일.png "캡션")` · 논문 그림이면 캡션에 출처 (예: `논문 Figure 1 (출처: Feurer et al., 2018)`) |
| 인용 · 코드 | `> 인용문` · ```` ```python ```` … ```` ``` ```` |
| 태그 링크 | 본문에 `#fine-tuning` |

- **분야**는 기존 이름(NLP, Computer Vision, Reinforcement Learning, Model Compression, Bayesian Optimization)과 철자를 똑같이. 새 분야를 적으면 마을 도서관에 책장이 하나 생깁니다.
- **글 주소**는 논문 제목의 짧은 영어 단어 1~2개로 자동으로 정해지고, 겹치면 연도나 숫자가 붙습니다.

### 아바타

프로필 사진과 마을 캐릭터는 같은 그림이고, **후보 하나 + 배경색**을 고릅니다 (내 아바타 → 내 프로필).

<table>
  <tr>
    <td align="center"><img src="public/avatars/round/researcher.png" width="72" height="72" alt="연구원" /><br /><code>researcher</code><br />연구원</td>
    <td align="center"><img src="public/avatars/round/musician.png" width="72" height="72" alt="음악가" /><br /><code>musician</code><br />음악가</td>
    <td align="center"><img src="public/avatars/round/scholar.png" width="72" height="72" alt="모범생" /><br /><code>scholar</code><br />모범생</td>
    <td align="center"><img src="public/avatars/round/clip.png" width="72" height="72" alt="머리핀" /><br /><code>clip</code><br />머리핀</td>
    <td align="center"><img src="public/avatars/round/hacker.png" width="72" height="72" alt="해커" /><br /><code>hacker</code><br />해커</td>
    <td align="center"><img src="public/avatars/round/artist.png" width="72" height="72" alt="예술가" /><br /><code>artist</code><br />예술가</td>
    <td align="center"><img src="public/avatars/round/student.png" width="72" height="72" alt="학생" /><br /><code>student</code><br />학생</td>
    <td align="center"><img src="public/avatars/round/scientist.png" width="72" height="72" alt="과학자" /><br /><code>scientist</code><br />과학자</td>
  </tr>
  <tr>
    <td align="center"><img src="public/avatars/round/traveler.png" width="72" height="72" alt="여행자" /><br /><code>traveler</code><br />여행자</td>
    <td align="center"><img src="public/avatars/round/analyst.png" width="72" height="72" alt="분석가" /><br /><code>analyst</code><br />분석가</td>
    <td align="center"><img src="public/avatars/round/engineer.png" width="72" height="72" alt="엔지니어" /><br /><code>engineer</code><br />엔지니어</td>
    <td align="center"><img src="public/avatars/round/thinker.png" width="72" height="72" alt="사색가" /><br /><code>thinker</code><br />사색가</td>
    <td align="center"><img src="public/avatars/round/sporty.png" width="72" height="72" alt="활동가" /><br /><code>sporty</code><br />활동가</td>
    <td align="center"><img src="public/avatars/round/explorer.png" width="72" height="72" alt="탐험가" /><br /><code>explorer</code><br />탐험가</td>
    <td align="center"><img src="public/avatars/round/reader.png" width="72" height="72" alt="독서가" /><br /><code>reader</code><br />독서가</td>
    <td align="center"><img src="public/avatars/round/barista.png" width="72" height="72" alt="커피 한 잔" /><br /><code>barista</code><br />커피 한 잔</td>
  </tr>
</table>

마음에 드는 후보가 없으면 [아바타 생성 키트](src/avatars/avatar-generation-kit/README.md)로 같은 그림체의 새 후보를 만들 수 있어요 (그림 규칙과 순서는 키트 README).

## Town: 마을

글을 둘러보는 픽셀 마을입니다. 새 글은 새로고침 없이 마을에도 나타납니다.
지금 마을에 와 있는 다른 사람도 실시간으로 보입니다. 오른쪽 위 내 아바타로 로그인하고 오면 내 프로필 이름·캐릭터로 다니고, 다른 사람 연구실 화이트보드에 메모를 남길 수 있어요.

| 하고 싶은 것 | 방법 |
| --- | --- |
| 걷기 | 방향키 / `WASD`, 또는 가고 싶은 곳 클릭 |
| 살펴보기·들어가기 | 가까이 가서 `Enter` (또는 클릭) |
| 나가기 | 방 아래쪽 "나가기" 매트로 가거나 `Esc` |
| 이모티콘 | `1` 👋 · `2` ❤️ · `3` 😂 · `4` 💡 |
| 논문 찾아 순간이동 | 위쪽 검색창에 제목·분야·글쓴이 |
| 손님 캐릭터·배경 고르기 | 이름 옆 동그란 버튼 (이 브라우저에만 저장) |
| 연구실 메모 남기기 | 연구실 화이트보드 앞에서 `Enter`. 로그인한 멤버만, 쓴 사람과 그 연구실 주인이 지울 수 있어요 |

- **📌 광장 게시판**: 이번 주에 읽을 논문.
- **📚 도서관**: 분야마다 책장이 있고, 열람석에 앉으면 읽을 논문을 추천해 줍니다 (`R` 다른 추천, `Esc` 일어나기).
- **🧪 실험실**: 의견 게시판. GitHub 계정으로 남긴 의견은 저장소 Discussions에 저장되어 모두에게 보입니다 (글 아래 댓글도 같아요).
- **🏠 참여자 연구실**: 참여자마다 자동으로 생기고, 뒷벽에 그 사람의 글이 붙습니다. 광장 아래에 등록한 순서대로 **한 줄에 3개씩** 놓이고, 새 참여자의 연구실은 맨 끝(줄이 차면 아래 새 줄)에 생겨요.
- **화이트보드 메모**: 마을에 함께 접속해 있으면 모두에게 보이고 저장돼요. 연결이 안 될 때 남긴 메모는 그 브라우저에만 남아요.

### 내 연구실 꾸미기

연구실은 **내 폴더 안 파일만** 고쳐서 꾸밉니다. 다른 사람 연구실이나 마을 코드는 건드리지 않아요.

| 파일 | 하는 일 |
| --- | --- |
| `src/participants/<id>/lab.ts` | 연구실 이름·건물 색, 벽·바닥 색과 바닥 무늬, 방 크기, 가구(책상·소파·스탠드·화분…), 벽 장식(창문·액자·시계·포스터), 직접 그리기 |
| `src/participants/<id>/lab/` | 액자·포스터·그림 가구에 쓸 그림 파일 (`lab.ts` 에는 파일 이름만) |

`pnpm dev` 를 켜고 `http://localhost:4321/town?lab=<id>` 를 열면 바로 내 연구실 안에서 시작해서, 저장할 때마다 확인할 수 있어요.
항목과 예시는 [src/participants/README.md](src/participants/README.md)와 템플릿 `src/participants/_template/lab.ts` 를 보세요.

## 관리자용

### 내 컴퓨터에서 실행

Node.js 24 이상과 [pnpm](https://pnpm.io/)이 필요합니다.

```bash
pnpm install
```

```bash
pnpm dev
```

| 명령 | 하는 일 |
| --- | --- |
| `pnpm dev` | `http://localhost:4321/`에서 미리 보기 (`/town?lab=<id>` 내 연구실, 주소 뒤 `?loader` 로딩 화면) |
| `pnpm check:content` | 글·프로필 형식 검사 (`→` 뒤가 고치는 방법). 배포 때도 돌아요 |
| `pnpm paper:fill` | 글의 논문 링크로 비어 있는 제목·저자·연도·학회 채우기 |
| `pnpm check` · `pnpm build` | 코드 타입 검사 · 배포용 빌드 |
| `python3 scripts/avatarSheet.py --all` | 아바타 후보 그림을 바꾼 뒤 사이트용 그림 다시 만들기 (`pip install pillow numpy scipy`) |

### 파일로 직접 고치기

웹 글쓰기 화면이 하는 일은 모두 파일 수정이라, git으로 직접 고쳐도 됩니다. 고친 뒤 `pnpm check:content` → commit → `main`에 push.

| 무엇 | 파일 |
| --- | --- |
| 논문 리뷰 | `src/content/blog/<id>/<글 주소>.md` (+ 그림 `img/`). 내 폴더의 `_template.md` 주석을 참고 |
| 참여자 소개 | `src/content/authors/<id>.md` (이름, 소개, `email`, `music`, `social`) |
| 아바타·인사말 | `src/participants/<id>/profile.json` (`avatar: { "preset", "background" }`, `joined`, `greeting`, `now_reading`) |
| 마을 연구실 꾸미기 | `src/participants/<id>/lab.ts` + 그림 `lab/` (위 "내 연구실 꾸미기") |
| 이번 주 논문 | `src/content/homepage/-index.md`의 `this_week` |
| 사이트 설정 | `src/config/` (`features.json`: 댓글 giscus·Write·마을 설정, `menu.json`: 메뉴) |

### 설정 메모

- **댓글·실험실 의견 게시판 (giscus)**: 저장소 Discussions를 켜 두었고, 값은 `features.json`의 `comments`에 있습니다. 처음 한 번 관리자가 [giscus 앱](https://github.com/apps/giscus)을 저장소에 설치해야 댓글 창이 열립니다.
- **로그인한 멤버의 댓글**: GitHub App ml-blog-app 에 Discussions 읽기·쓰기 권한을 켜야 사이트 로그인으로 바로 댓글을 씁니다 ([auth-worker/README.md](auth-worker/README.md) "댓글"). 켜기 전에는 로그인해 있어도 giscus 창이 뜹니다.
- **새 아바타 후보**: [키트 README](src/avatars/avatar-generation-kit/README.md). 쓰는 사람이 있는 후보를 지우면 `pnpm check:content`가 알려 줍니다.
- **내 그림을 아바타로**: 앞모습 상반신 그림을 `src/participants/<id>/avatar.png`로 넣고 `python3 scripts/avatarSheet.py --person <id>` (만들어진 `public/avatars/people/` 그림도 커밋).

### AI 에이전트에게 맡기기

Claude Code, Codex 같은 AI 에이전트에게 "글 올려 줘", "커밋해 줘"라고 하면 [AGENTS.md](AGENTS.md) 규칙대로 형식 오류를 고치고 검사한 뒤 커밋합니다. 글 내용은 바꾸지 않습니다.

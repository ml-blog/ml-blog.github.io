<!-- BEGIN:content-review-rules -->

# 커밋 전 검토: 글·프로필을 올리기 전에 알아서 고치기

이 저장소는 참여자가 Markdown 글과 `profile.json` 을 직접 고쳐서 `main` 에 push 하면 GitHub Pages 로 배포된다.
사용자가 글 작성·프로필 등록·커밋·push 를 부탁하면, **커밋하기 전에 반드시 아래 순서로 검토하고 오류를 고친다.**
내용(문장, 주장, 수식의 의미)은 바꾸지 않는다. 형식 오류만 고치고, 의미가 걸린 결정은 사용자에게 묻는다.

## 어디에 무엇이 있나

| 무엇 | 위치 |
| --- | --- |
| 논문 리뷰 글 | `src/content/blog/<참여자 id>/<글 주소>.md` (파일 이름 = 글 주소 `/blog/<글 주소>/`) |
| 웹 글쓰기 (/write) · 글 수정 (/edit) · 내 프로필 (/profile) · 건의사항 보드 (/board, `src/features/board/`, 메모는 `data/suggestions.json`) · 홈의 이번 주 논문 바로 고치기 (`src/layouts/components/ThisWeek.astro`) | `src/features/writer/` (GitHub 토큰으로 로그인해 글·이미지·이번 주 논문, 프로필을 커밋 하나로 저장) + `src/pages/write.astro`, `src/pages/profile.astro`. 오른쪽 위 내 아바타 메뉴는 `src/layouts/components/UserMenu.astro` (로그인 정보 `src/features/writer/auth.ts`). 글 댓글은 `src/features/comments/` (손님은 giscus, 로그인한 사람은 `members.ts` 가 같은 Discussions 에 바로 씀). GitHub 로그인과 마을 같이 접속·연구실 메모(`auth-worker/town.js`)는 GitHub App + Cloudflare Worker `auth-worker/` (배포 방법 `auth-worker/README.md`, 설정 `features.json` 의 `writing.client_id`·`auth_url`) |
| 논문 정보 자동 채우기 | `pnpm paper:fill` (`scripts/paperFill.js`): `paper.url` 의 arXiv·DOI 로 title·authors·year·venue 채움. 웹 글쓰기의 "정보 채우기"는 `src/features/writer/paper.ts` (ACL Anthology·제목 검색도) |
| 웹 글쓰기 도우미 | `src/features/writer/`: 올리기 전 검사 `lint.ts` (`scripts/checkContent.js` 의 글 규칙과 맞춘다. 규칙을 바꾸면 둘 다), 배포 알림 `deploy.ts`, 그림 줄이기 `images.ts`, 서식 단축키 `mdtools.ts`. 임시 저장·태그 자동 완성은 `writer.ts`. 아바타 메뉴의 새 댓글 수는 `src/features/comments/members.ts` |
| 글 템플릿 | 각 글 폴더의 `_template.md` (원본: `src/participants/_template/post.md`). `_` 로 시작하는 파일은 사이트에 안 올라간다 |
| 참여자 소개 | `src/content/authors/<id>.md` |
| 아바타·연구실·인사말 | `src/participants/<id>/profile.json` |
| 내 연구실 꾸미기 (선택) | `src/participants/<id>/lab.ts` + 그림 `lab/` (형식: `src/features/town/lab.ts`, 미리 보기 `/town?lab=<id>`) |
| 개인 스타일·기능 (선택) | `src/participants/<id>/theme.css` (내 Crew·글에만), `features/<이름>/{feature.ts, Feature.astro}` |
| 캐릭터 후보 그림 | `src/avatars/<id>.png` (배경 투명) + `src/avatars/avatars.json` (backgrounds: 배경색 후보, avatars: 순서·이름·기본 배경 bg) → `public/avatars/presets·sprites·round/` (`scripts/avatarSheet.py --all`) |
| 직접 만든 캐릭터 그림 (선택) | `src/participants/<id>/avatar.png` → `public/avatars/people/` (`scripts/avatarSheet.py --person <id>`) |
| 이번 주 논문 | `src/content/homepage/-index.md` 의 `this_week` |
| 글 이미지 | 글 옆 `src/content/blog/<id>/img/` (본문에서는 `./img/파일.png`). 예전 글은 `public/images/posts/` + `/images/posts/파일.png` 도 그대로 된다 |
| 형식 규칙 | `src/content.config.ts` (스키마), 사용법은 `README.md`, `src/participants/README.md` |
| 디자인 규칙 (글자 크기·행간·색·여백·효과) | `DESIGN.md`. 화면 모양을 바꾸면 이 값을 따르고, 값이 바뀌면 같이 고친다 |

## 검토 순서

사용자가 글·프로필·연구실·코드를 고치고 커밋·push 를 부탁하면, 아래를 **처음부터 끝까지 통과할 때까지** 고치고 다시 돌린다.
사이트가 안 돌아갈 것 같은 문제(빌드 오류, 타입 오류, 없는 파일·이미지, 깨진 문법)는 묻지 않고 고친 뒤 커밋한다.
내용(문장·주장·수식 의미)이나 의도를 알 수 없는 결정만 사용자에게 묻는다.

1. **바뀐 파일 보기**: `git status`, `git diff --stat`. 이번 요청과 상관없이 사용자가 고쳐 둔 파일은 커밋에 넣지 않는다 (애매하면 묻는다).
2. **바뀐 것에 따라 할 일** (해당하는 줄을 모두):

   | 바뀐 것 | 할 일 |
   | --- | --- |
   | 글 `src/content/blog/**` | 템플릿 주석과 비교해 빠진 항목 확인. `paper.url` 이 있고 `title`·`authors`·`year`·`venue` 가 비었으면 `pnpm paper:fill` (아래 3) |
   | 글 이미지 `img/` | 본문 경로(`./img/파일.png`)와 실제 파일 이름이 대소문자까지 같은지 |
   | `profile.json`, `authors/<id>.md` | 아래 "알아서 고쳐도 되는 것" 의 profile 항목. 새 참여자면 세 파일이 다 있는지 |
   | `lab.ts`, `lab/` | 가구·장식 `type` 이 `src/features/town/lab.ts` 의 목록에 있는지, `image:` 파일이 `src/participants/<id>/lab/` 에 있는지. `pnpm check` 로 타입 확인 |
   | `theme.css` | 그 참여자 영역 안에서만 적용된다 (`@scope`). `body`·`html`·`:root` 같은 전역 선택자, `@import` 는 지우거나 `[data-participant]` 안쪽 선택자로 바꾼다 |
   | `features/<이름>/` (개인 기능) | `feature.ts` 와 `Feature.astro` 가 둘 다 있는지, `src/content/authors/<id>.md` 의 `features: [...]` 에 적은 이름과 폴더 이름이 같은지. `pnpm check` |
   | `src/avatars/`, `avatar.png` | 아래 "캐릭터 후보 그림"·"직접 만든 캐릭터 그림" 의 `avatarSheet.py` 실행 |
   | 코드 (`src/**/*.ts(x)`, `.astro`, `.css`, 설정, `scripts/`, `package.json`) | `pnpm check` + `pnpm build`. 화면이 바뀌면 `pnpm dev` 로 그 페이지를 열어 오류·깨짐이 없는지 확인 |

3. **논문 정보 채우기** `pnpm paper:fill` (인터넷 필요)
   - arXiv·DOI 링크면 비어 있는 항목만 채운다. 이미 적힌 값은 바꾸지 않는다. 채운 값을 사용자에게 보여 준다.
   - `paper: "링크"` 한 줄로 적었으면 블록으로 바꿔 채워 준다.
   - 다른 링크(OpenReview 등)이거나 못 찾은 항목은 사용자에게 묻는다. `venue` 는 못 찾아도 비워 둬도 된다.
4. **형식 검사** `pnpm check:content`. 각 줄의 `→` 뒤가 고치는 방법이다.
   - `✖` 오류: 모두 고친다. 다시 실행해 오류 0 을 확인한다.
   - `▲` 경고: 형식 문제(템플릿 흔적, `#` 제목, 분야 철자, 이미지 위치)는 고친다. 미래 날짜, `draft: true` 처럼 의도일 수 있는 것은 사용자에게 확인한다.
5. **빌드** — 무엇이 바뀌었든 커밋 전에 꼭 돌린다. push 하면 GitHub Actions 가 같은 순서(`check:content` → `build`)로 돌려서, 여기서 실패하면 배포도 실패한다.
   - `pnpm check` (astro check): 오류 0. 이번 변경과 상관없는 기존 경고는 그대로 둔다.
   - `pnpm build`: 끝까지 성공. 스키마 오류, 없는 이미지, `$$` 짝, MDX 문법 오류가 여기서 난다. 오류 메시지의 파일을 고치고 다시 돌린다.
   - 고칠 수 없거나 내용을 바꿔야만 고쳐지면 커밋하지 않고 사용자에게 무엇이 왜 막혔는지 알린다.
6. **알리고 커밋**: 자동으로 고친 것을 짧게 정리해 알린 뒤, 아래 "커밋" 규칙대로 커밋한다. push 를 부탁받았으면 push 후 `gh run watch` 로 배포가 성공했는지 확인하고, 실패하면 로그의 `✖`·오류 줄을 보고 같은 방법으로 고쳐 다시 push 한다.

## 알아서 고쳐도 되는 것

- 파일 이름: 영문 소문자·숫자·하이픈으로 (`My_Review.md` → `my-review.md`). 다른 글과 겹치면 뒤에 연도 등을 붙인다.
- 앞부분(YAML):
  - 맨 첫 줄은 `---`. 앞의 빈 줄·BOM 제거.
  - `:` `#` 따옴표가 들어간 값은 큰따옴표로 감싸고, 안의 큰따옴표는 `\"` 로.
  - `categories`, `tags` 는 목록으로 (`categories: NLP` → `categories: ["NLP"]`).
  - 분야 이름은 기존 철자에 맞춘다 (`nlp` → `NLP`). 기존 분야는 `pnpm check:content` 경고나 다른 글에서 확인.
  - `author` 는 글이 있는 폴더 이름(참여자 id)과 같게. 오타면 바로잡는다.
  - `draft` 는 따옴표 없는 `true`/`false`. 없으면 `draft: false` 를 넣는다 (작성 중이라고 했으면 `true`).
  - `date` 가 없으면 오늘 날짜를 `YYYY-MM-DDT00:00:00+09:00` 로 넣는다. 없는 날짜(13월 등)는 사용자에게 묻는다.
  - `paper.year` 는 네 자리 숫자. `paper.title` 이 없으면 링크가 있으면 `pnpm paper:fill`, 링크도 없으면 `paper` 블록을 지우거나 사용자에게 묻는다.
- 본문:
  - `# 제목` (h1) → `## 제목`.
  - 새 글의 이미지는 그 글 폴더의 `img/` 에 두고 `./img/파일.png` 로 쓴다. 파일이 저장소 다른 곳(바탕화면 경로, 글과 같은 폴더 등)에 있으면 `src/content/blog/<id>/img/` 로 옮기고 경로를 고친다.
    파일 이름은 영문 소문자·숫자·하이픈으로 바꾼다 (본문 경로도 같이). 아예 없으면 사용자에게 묻는다.
    이미 `/images/posts/...` 로 잘 쓰고 있는 예전 글은 옮기지 않는다.
  - 짝이 안 맞는 `$$` 는 문맥을 보고 닫는다. 애매하면 묻는다.
  - 템플릿 안내 주석(`<!-- 여기부터 본문... -->`)과 예시 문장이 남아 있으면 지운다.
  - `/ml-blog/` 로 시작하는 내부 링크는 앞의 `/ml-blog` 를 뺀다 (사이트는 루트 `https://ml-blog.github.io/`).
- `profile.json`:
  - JSON 문법 (마지막 쉼표, 주석, 작은따옴표) 수정.
  - `avatar` 는 `preset`·`background` 만 쓴다. 예전 꾸미기 항목(`hair`, `color`, `hat`, `item` …)이 있으면 지우고 알린다 (꾸미기 기능은 없어졌다).
  - 없는 `preset` 값은 가장 비슷한 후보로 고치고 무엇으로 바꿨는지 알린다. `background` 색은 `"#rrggbb"` 나 배경 후보 id.
  - `joined` (등록일 `YYYY-MM-DD`) 가 없거나 비어 있으면 그 참여자를 처음 커밋하는 날짜(보통 오늘)를 넣는다. 이미 있는 날짜는 바꾸지 않는다.
- 캐릭터 후보 그림: `src/avatars/` 의 그림을 넣거나 바꾸거나 지웠으면 `python3 scripts/avatarSheet.py --all` 을 실행하고
  `src/avatars/avatars.json`, `public/avatars/presets/`, `public/avatars/sprites/`, `public/avatars/round/` 를 같이 커밋한다.
  새 후보를 만들 때는 `src/avatars/avatar-generation-kit/README.md` 의 그림 규칙·순서를 따른다 (reference.jpg + prompt.md 로 생성 → `process_avatars.py` 로 다듬기 → `--import`). 키트의 `raw/`·`output/` 은 커밋하지 않는다.
  사용자가 배경이 칠해진 동그란 그림을 주면 `python3 scripts/avatarSheet.py --import <id>=<그림>` 으로 들여온다 (픽셀 격자에 맞춰 또렷하게, 투명 캐릭터 + bg 색). 파일 이름은 영문 소문자·숫자·하이픈으로 바꾼다.
  새 후보는 `avatars.json` 에 `"name": "<id>"`, 첫 배경색으로 들어가니 사용자에게 이름·배경을 물어 고친다. 그림에 배경색이 칠해져 있으면 투명 배경 그림을 달라고 한다. 동물 그림이면 `"animal": true` 를 넣고 다시 실행한다.
  쓰는 사람이 있는 후보를 지우면 그 사람 `preset` 이 오류가 되니 사용자에게 먼저 묻는다.
  `profile.json` 의 `avatar.background` 는 배경 후보 id 나 `"#rrggbb"`. 배경색 후보가 바뀌면 `README.md` "배경색 고르기" 표도 맞춘다.
  후보 목록이 바뀌면 `README.md` 의 후보 표(`<table>`, 한 줄에 8개, 동그란 미리보기 `public/avatars/round/<id>.png`)도 `avatars.json` 순서·이름에 맞춰 고친다.
- 직접 만든 캐릭터 그림 (선택): 참여자가 `src/participants/<id>/avatar.png` (앞모습 상반신, 동그란 그림이나 단색 배경 정사각형) 를 넣었거나 바꿨으면
  `python3 scripts/avatarSheet.py --person <id>` 를 실행한다 (필요하면 `pip install pillow numpy scipy`).
  `public/avatars/people/<id>.png` (프로필 사진) 와 `<id>-walk.png` (마을에서 걷는 캐릭터: 상반신 그림 + 픽셀 다리) 가 만들어지니 같이 커밋한다.
  이 그림이 있으면 `profile.json` 의 `avatar` 보다 먼저 쓰인다. 만든 걷는 그림을 열어 배경이 남지 않았는지 확인하고, 남았으면 사용자에게 알린다.
  그림이 앞모습이 아니거나 사람·동물 상반신이 아니면 사용자에게 묻는다.
- 새 참여자: `src/content/authors/<id>.md`, `src/participants/<id>/` (`_template` 복사), `src/content/blog/<id>/_template.md` (`author:` 를 id 로) 세 가지가 다 있는지 확인한다.
  - 마을(Town) 연구실은 `authors/<id>.md` 만 있으면 자동으로 생긴다. 위치는 광장 아래 연구실 줄로, `profile.json` 의 `joined` 순서대로 한 줄에 3개씩 놓이고 새 참여자는 맨 끝(줄이 차면 아래 새 줄)에 온다. 그래서 새 참여자의 `profile.json` 에 `joined` 를 꼭 넣는다 (위 항목).
  - 연구실 위치를 손으로 정하는 설정은 없다. `src/features/town/world.ts` 를 고쳐서 옮기지 않는다.

## 하지 말 것

- 글의 문장·주장·수식 내용 고치기, 요약 새로 쓰기 (사용자가 부탁한 경우 제외).
- 다른 참여자의 글·프로필 수정.
- `_template.md` 를 글로 바꾸거나 지우기.
- 스키마(`src/content.config.ts`)를 느슨하게 바꿔서 오류를 없애기.
- `pnpm check:content` 오류나 `pnpm check`·`pnpm build` 실패가 남은 채로 커밋·push.

## 커밋

커밋 메시지는 아래 규칙을 따른다. 커밋 전에 메시지를 이 규칙에 맞는지 확인한다.

### 제목 줄

형식: `<type>: <요약>`

- `type` 은 아래 표의 영어 소문자 하나. 뒤에 `:` 와 빈칸 하나.
- 요약은 영어, 명령형 현재 시제, 소문자로 시작, 끝에 마침표 없음. 제목 줄 전체 72자 이내.
- 한 커밋에 여러 변경이 있으면 가장 큰 변경의 type 을 쓰고 요약은 쉼표로 잇는다. type 이 전혀 다른 변경이면 커밋을 나눈다.
  예: `add: search page, mobile typography tweaks`

| type | 언제 | 예 |
| --- | --- | --- |
| `add` | 새 글·참여자·기능·페이지 | `add: LoRA review`, `add: participant jdoe`, `add: reading progress bar` |
| `update` | 기존 글·프로필·연구실·이번 주 논문 내용 수정 | `update: DeepSeek-R1 review`, `update: khroh profile`, `update: this week's paper to Mamba` |
| `fix` | 버그·깨진 것·오타 수정 | `fix: broken images in rgpe review` |
| `tune` | 모양·간격·크기·효과 조정 | `tune: smaller, rounder hashtags` |
| `rename` | 이름·주소·파일 위치 변경 | `rename: About to Crew at /crew` |
| `docs` | README·AGENTS.md·안내 주석 등 문서 | `docs: commit convention in AGENTS.md` |
| `remove` | 기능·파일·후보 삭제, 정리 | `remove: unused avatar presets` |
| `build` | 빌드·배포·의존성·CI 설정 | `build: run Pages on Node 24` |

- 무엇이 바뀌었는지 사용자 눈에 보이는 말로 쓴다 (`tune: components.css` ✗ → `tune: wider side margins on phones` ✓).
- 이 규칙 전의 커밋(접두어 없는 형식)은 고치지 않는다.

### 본문 (선택)

- 제목만으로 이유가 안 보일 때만 빈 줄 하나 뒤에 영어로 짧게 쓴다. 줄마다 `- ` 로 시작해도 된다.
- `Co-Authored-By` 등 AI 작성자 표시 줄은 넣지 않는다.

### 무엇을 묶나

- 글·이미지·프로필 변경과 사이트 코드 변경은 되도록 다른 커밋으로 나눈다.
- 빌드 결과물(`dist/`, `.astro/`, `.json/`)은 커밋하지 않는다. 사용자가 따로 고친 파일(예: 이번 작업과 상관없는 설정 파일)은 묻지 않고 함께 넣지 않는다.

<!-- END:content-review-rules -->

<!-- BEGIN:astro-agent-rules -->

# Astro: ALWAYS read docs before coding

Before any Astro work, connect to the "Astro docs" MCP server configured in `.mcp.json` to find and read the relevant documentation. Your training data is outdated — the docs are the source of truth.

<!-- END:astro-agent-rules -->

<!-- BEGIN:astro-template-guidance-rules -->

# Astro Template Architecture: ALWAYS read template guidance

Before modifying the template structure, styles, pages, or configuration, trigger the `astro-template-guidance` skill to read the relevant architectural documentation. This ensures you follow the project's established conventions instead of inventing your own.

<!-- END:astro-template-guidance-rules -->

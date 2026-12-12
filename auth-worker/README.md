# GitHub 로그인 도우미 (Cloudflare Worker)

사이트의 "GitHub 로 로그인" 은 GitHub App **ml-blog-app** (ml-blog 조직) 를 쓴다.
GitHub 가 돌려준 로그인 코드를 접근 토큰으로 바꾸려면 앱 비밀키가 필요해서, 비밀키를 들고 이 교환만 해 주는 Worker 를 둔다.
Cloudflare Workers 무료 요금제 (하루 10만 요청) 로 충분하다.

## 마을 실시간 방 (`/town`, `town.js`)

같은 Worker 가 마을(/town)의 실시간 방도 맡는다. Durable Object `TownRoom` 하나가 마을 하나다 (무료 요금제의 SQLite 저장소).

- 접속한 사람끼리 위치·캐릭터·이모티콘을 WebSocket 으로 주고받는다. 손님도 보이고 돌아다닐 수 있다.
- 로그인한 사람은 접속할 때 사이트 로그인 토큰을 보내고, 서버가 GitHub 에 물어 **ml-blog 조직 멤버**인지 확인한다. 멤버는 프로필 이름·캐릭터로 보이고, 같은 계정으로 탭을 여러 개 열어도 따로 보인다.
- 연구실 화이트보드 메모는 이 방에 저장된다 (연구실마다 최근 30개, 60자). 멤버만 남길 수 있고, 쓴 사람과 그 연구실 주인만 지울 수 있다.
- 사이트는 `features.json` 의 `writing.auth_url` 에 `/town` 을 붙여 접속한다. 서버에 못 붙으면 예전처럼 같은 브라우저 탭끼리만 보이고 메모는 그 브라우저에만 저장된다.

## 댓글 (글 아래 댓글 창)

로그인한 사람은 giscus 를 따로 로그인하지 않고, 사이트 로그인 토큰으로 GitHub Discussions 에 바로 댓글을 쓴다 (`src/features/comments/members.ts`).
giscus 와 같은 Discussion(제목 = 글 주소, 본문의 `<!-- sha1: … -->`)을 써서 손님이 giscus 로 쓴 댓글과 한곳에 모인다.
이렇게 하려면 GitHub App **ml-blog-app** 에 Discussions 권한이 있어야 한다 (한 번):

1. GitHub → ml-blog 조직 Settings → Developer settings → GitHub Apps → ml-blog-app → **Permissions & events**
2. Repository permissions 의 **Discussions** 를 **Read and write** 로 바꾸고 저장
3. 조직 Settings → GitHub Apps → ml-blog-app 의 **Review request** 에서 새 권한을 승인

권한이 없으면 로그인해 있어도 예전처럼 giscus 창이 뜬다. Worker 는 다시 배포하지 않아도 된다.

## 처음 배포 (한 번)

저장소 맨 위 폴더에서:

```bash
pnpm dlx wrangler login
pnpm dlx wrangler secret put GITHUB_CLIENT_SECRET --config auth-worker/wrangler.toml
pnpm dlx wrangler deploy --config auth-worker/wrangler.toml
```

- `secret put` 에는 GitHub App 페이지의 **Generate a new client secret** 으로 만든 비밀키를 붙여 넣는다. 저장소·채팅에는 적지 않는다.
- `deploy` 가 알려 주는 주소 (`https://ml-blog-auth.<계정>.workers.dev`) 를 `src/config/features.json` 의 `writing.auth_url` 에 넣는다.

## 바꿀 때

- 사이트 주소가 바뀌면 `wrangler.toml` 의 `ALLOWED_ORIGINS` 와 GitHub App 의 Callback URL (`<사이트>/auth`) 을 같이 고치고 다시 `deploy`.
- 비밀키를 새로 만들면 `secret put` 만 다시 한다.

# GitHub 로그인 도우미 (Cloudflare Worker)

사이트의 "GitHub 로 로그인" 은 GitHub App **ml-blog-app** (ml-blog 조직) 를 쓴다.
GitHub 가 돌려준 로그인 코드를 접근 토큰으로 바꾸려면 앱 비밀키가 필요해서, 비밀키를 들고 이 교환만 해 주는 Worker 를 둔다.
Cloudflare Workers 무료 요금제 (하루 10만 요청) 로 충분하다.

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

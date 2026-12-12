// 저장(커밋) 뒤 GitHub Actions 배포가 끝났는지 지켜본다 (.github/workflows/deploy-to-github-pages.yml).
// 공개 저장소라 로그인 없이 Actions 결과를 읽는다 (한 시간에 60번까지라 15초마다, 최대 12분).
// 배포는 한 번에 하나라 그 사이 쌓인 배포는 건너뛰고(cancelled) 가장 새 커밋으로 한 번에 올라간다:
// 그러면 내 커밋 뒤에 생긴 배포를 대신 지켜본다.
export type DeployState = { phase: "waiting" | "running" | "success" | "failure" | "unknown"; text: string; url?: string };

type Run = { id: number; head_sha: string; status: string; conclusion: string | null; html_url: string; created_at: string; jobs_url: string };

// 실패한 단계 → 쉬운 말
const STEP_TEXT: [RegExp, string][] = [
  [/check posts and profiles/i, "글 형식 검사에서 막혔어요"],
  [/build with astro/i, "사이트 빌드에서 막혔어요"],
  [/install dependencies/i, "준비(설치) 단계에서 막혔어요"],
  [/deploy/i, "배포 단계에서 막혔어요"],
];

export function watchDeploy(repo: string, sha: string, onState: (s: DeployState) => void): () => void {
  const actions = `https://github.com/${repo}/actions`;
  const started = Date.now();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let follow: Run | null = null; // 내 배포가 건너뛰어졌을 때 대신 지켜볼 배포

  const get = async (path: string) => {
    const r = await fetch(`https://api.github.com/repos/${repo}${path}`, { cache: "no-store", headers: { Accept: "application/vnd.github+json" } });
    if (!r.ok) throw Object.assign(new Error(`GitHub ${r.status}`), { status: r.status });
    return r.json();
  };
  const failedStep = async (run: Run) => {
    try {
      const j = await get(`/actions/runs/${run.id}/jobs`);
      for (const job of j.jobs ?? []) for (const s of job.steps ?? []) if (s.conclusion === "failure") return String(s.name);
    } catch {
      /* 단계 이름은 몰라도 된다 */
    }
    return "";
  };

  const tick = async () => {
    if (stopped) return;
    try {
      const j = await get(`/actions/runs?branch=main&event=push&per_page=20`);
      const runs: Run[] = j.workflow_runs ?? [];
      const mine = runs.find((r) => r.head_sha === sha);
      let run = follow ? (runs.find((r) => r.id === follow!.id) ?? follow) : mine;
      // 건너뛰어졌으면 그 뒤에 생긴 배포 중 가장 오래된 것(곧 내 커밋을 담고 올라갈 것)을 따라간다
      if (run && run.status === "completed" && run.conclusion === "cancelled") {
        const later = runs.filter((r) => r.created_at > run!.created_at).sort((a, b) => a.created_at.localeCompare(b.created_at));
        if (later.length) {
          follow = later.at(-1)!;
          run = follow;
        }
      }
      if (!run) {
        onState({ phase: "waiting", text: "배포를 시작하는 중…" });
      } else if (run.status !== "completed") {
        onState({
          phase: "running",
          text:
            run.status === "in_progress"
              ? "사이트에 반영하는 중… (검사 → 빌드 → 배포, 보통 1~2분)"
              : run.status === "waiting" || run.status === "pending"
                ? "앞선 배포가 끝나기를 기다리는 중…"
                : "배포를 준비하는 중…",
          url: run.html_url,
        });
      } else if (run.conclusion === "success") {
        onState({ phase: "success", text: "사이트에 반영됐어요", url: run.html_url });
        return;
      } else if (run.conclusion === "failure") {
        const step = await failedStep(run);
        const text = STEP_TEXT.find(([re]) => re.test(step))?.[1] ?? "배포가 실패했어요";
        onState({ phase: "failure", text: `${text}. 저장은 됐고, 고친 뒤 다시 저장하면 다시 배포돼요.`, url: run.html_url });
        return;
      } else if (run.conclusion !== "cancelled") {
        onState({ phase: "unknown", text: "배포 결과를 알 수 없어요", url: run.html_url });
        return;
      }
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 403 || status === 429) {
        onState({ phase: "unknown", text: "배포 상태를 더 확인하지 못했어요 (GitHub 조회 한도)", url: actions });
        return;
      }
    }
    if (Date.now() - started > 12 * 60_000) {
      onState({ phase: "unknown", text: "배포가 오래 걸려요. Actions 에서 확인해 주세요", url: actions });
      return;
    }
    timer = setTimeout(tick, 15_000);
  };
  timer = setTimeout(tick, 4_000);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

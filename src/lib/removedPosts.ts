// 방금 지운 글: 배포가 끝나 사이트가 다시 만들어지기 전(1~2분)에도 이 브라우저에서는 바로 안 보이게 한다.
// 글 수정에서 지우면 markRemoved(id), 모든 화면이 hideRemoved() 로 목록 카드·이전/다음 글 링크를 숨긴다 (UserMenu.astro).
// 20분 지나면 잊는다 (그때쯤엔 배포된 목록에서 이미 빠져 있다).
const KEY = "ml-blog-removed-posts";
const TTL = 20 * 60_000;

const read = (): Record<string, number> => {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>;
    const now = Date.now();
    return Object.fromEntries(Object.entries(all).filter(([, at]) => now - at < TTL));
  } catch {
    return {};
  }
};

export function markRemoved(id: string) {
  localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: Date.now() }));
}

export function removedIds(): Set<string> {
  return new Set(Object.keys(read()));
}

// 글로 가는 링크가 든 카드(목록)는 칸째로, 그 밖의 링크(이전/다음 글 등)는 링크만 숨긴다
export function hideRemoved(root: ParentNode = document) {
  const ids = removedIds();
  if (!ids.size) return;
  for (const id of ids) {
    for (const a of root.querySelectorAll<HTMLAnchorElement>(`a[href="/blog/${id}"], a[href="/blog/${id}/"]`)) {
      const card = a.closest<HTMLElement>(".post-card, [data-w-open]");
      // 목록은 카드를 칸(열) 하나로 감싸 두니, 칸에 카드 하나뿐이면 칸째로
      const cell = card?.parentElement && card.parentElement.children.length === 1 ? card.parentElement : card;
      (cell ?? a).hidden = true;
      (cell ?? a).style.display = "none";
    }
  }
  // 지운 글 화면을 열면 알려 준다
  const here = location.pathname.match(/^\/blog\/([^/]+)\/?$/)?.[1];
  if (here && ids.has(here) && !document.querySelector("[data-removed-note]")) {
    const note = document.createElement("p");
    note.dataset.removedNote = "";
    note.textContent = "지운 글이에요. 곧 사이트에서 사라져요.";
    note.style.cssText = "position:fixed;left:50%;top:5rem;transform:translateX(-50%);z-index:60;padding:.6rem 1rem;border-radius:.5rem;background:#111;color:#fff;font-size:.85rem";
    document.body.append(note);
  }
}

// 본문 칸 서식 단축키 (화면에 단추는 없다). 글자를 넣을 때 execCommand("insertText") 를 써서 되돌리기(Ctrl/Cmd+Z)가 된다.
export type Tool = { id: string; label: string; title: string; key?: string };

export const TOOLS: Tool[] = [
  { id: "h2", label: "제목", title: "제목 (## )" },
  { id: "bold", label: "B", title: "굵게 (Ctrl/Cmd+B)", key: "b" },
  { id: "italic", label: "I", title: "기울임 (Ctrl/Cmd+I)", key: "i" },
  { id: "link", label: "링크", title: "링크 (Ctrl/Cmd+K)", key: "k" },
  { id: "quote", label: "인용", title: "인용 (> )" },
  { id: "list", label: "목록", title: "목록 (- )" },
  { id: "code", label: "</>", title: "코드 (`…`, 여러 줄이면 코드 블록)" },
  { id: "math", label: "$", title: "문장 속 수식 ($…$)" },
  { id: "mathBlock", label: "$$", title: "수식 블록 ($$ … $$)" },
  { id: "figure", label: "캡션", title: "그림 + 캡션" },
];

export const insert = (area: HTMLTextAreaElement, text: string, selectFrom?: number, selectTo?: number) => {
  const start = area.selectionStart;
  area.focus();
  // execCommand 가 안 되는 브라우저는 setRangeText (되돌리기는 안 된다)
  if (!document.execCommand?.("insertText", false, text)) {
    area.setRangeText(text, area.selectionStart, area.selectionEnd, "end");
    area.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (selectFrom !== undefined) area.setSelectionRange(start + selectFrom, start + (selectTo ?? selectFrom));
};

// 고른 글자를 앞뒤로 감싼다. 고른 게 없으면 안내 글자를 넣고 그 부분을 골라 둔다
const wrap = (area: HTMLTextAreaElement, before: string, after: string, hint: string) => {
  const sel = area.value.slice(area.selectionStart, area.selectionEnd);
  const inner = sel || hint;
  insert(area, before + inner + after, before.length, before.length + inner.length);
};

// 고른 줄마다 앞에 붙인다 (이미 붙어 있으면 뗀다)
const prefixLines = (area: HTMLTextAreaElement, prefix: string) => {
  const v = area.value;
  const from = v.lastIndexOf("\n", area.selectionStart - 1) + 1;
  let to = v.indexOf("\n", area.selectionEnd);
  if (to < 0) to = v.length;
  area.setSelectionRange(from, to);
  const lines = v.slice(from, to).split("\n");
  const all = lines.every((l) => l.startsWith(prefix));
  const next = lines.map((l) => (all ? l.slice(prefix.length) : l.replace(/^(#{1,6}\s|>\s|-\s)?/, prefix))).join("\n");
  insert(area, next, 0, next.length);
};

export function applyTool(area: HTMLTextAreaElement, id: string) {
  const sel = area.value.slice(area.selectionStart, area.selectionEnd);
  switch (id) {
    case "h2":
      return prefixLines(area, "## ");
    case "bold":
      return wrap(area, "**", "**", "굵게");
    case "italic":
      return wrap(area, "*", "*", "기울임");
    case "link": {
      const text = sel || "링크 글자";
      return insert(area, `[${text}](https://)`, text.length + 3, text.length + 11);
    }
    case "quote":
      return prefixLines(area, "> ");
    case "list":
      return prefixLines(area, "- ");
    case "code":
      return sel.includes("\n") ? wrap(area, "\n```python\n", "\n```\n", "") : wrap(area, "`", "`", "코드");
    case "math":
      return wrap(area, "$", "$", "x^2");
    case "mathBlock":
      return wrap(area, "\n$$\n", "\n$$\n", "W = W_0 + BA");
    case "figure": {
      const t = `![그림 설명](./img/파일.png "그림 1. 캡션 (출처: 논문 Figure 1)")`;
      return insert(area, `\n\n${t}\n\n`, 2 + 9, 2 + 9 + "./img/파일.png".length);
    }
  }
}

// Ctrl/Cmd + B·I·K 서식, Ctrl/Cmd + S 저장. 처리했으면 true
export function handleShortcut(e: KeyboardEvent, area: HTMLTextAreaElement | null, save: () => void) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
  const k = e.key.toLowerCase();
  if (k === "s") {
    e.preventDefault();
    save();
    return true;
  }
  const tool = area && TOOLS.find((t) => t.key === k);
  if (!tool || !area) return false;
  e.preventDefault();
  applyTool(area, tool.id);
  return true;
}

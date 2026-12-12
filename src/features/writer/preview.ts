// 글쓰기·글 수정의 본문 미리 보기: Markdown 을 사이트 글 화면(.content)과 비슷하게 그린다.
// 사이트 빌드(astro.config.mjs)처럼 수식은 KaTeX($…$, $$…$$), 캡션이 있는 그림은 <figure> 로 감싼다 (rehype-figure 와 같은 모양).
import katex from "katex";
import { Marked, type Tokens } from "marked";

const math = (tex: string, displayMode: boolean) => katex.renderToString(tex.trim(), { displayMode, throwOnError: false });
const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// 그림 주소를 화면에서 보이는 주소로 바꾸는 함수를 받아 Markdown → HTML
export function renderPreview(md: string, resolveImage: (src: string) => string) {
  const marked = new Marked({ gfm: true, breaks: false });
  marked.use({
    extensions: [
      {
        name: "mathBlock",
        level: "block",
        start: (src) => src.match(/\$\$/)?.index,
        tokenizer(src) {
          const m = src.match(/^\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/);
          if (m) return { type: "mathBlock", raw: m[0], text: m[1] };
        },
        renderer: (t) => `${math(t.text, true)}\n`,
      },
      {
        name: "mathInline",
        level: "inline",
        start: (src) => src.match(/\$/)?.index,
        tokenizer(src) {
          const block = src.match(/^\$\$([\s\S]+?)\$\$/);
          if (block) return { type: "mathInline", raw: block[0], text: block[1], display: true };
          const m = src.match(/^\$((?:\\.|[^\\$\n])+?)\$(?!\d)/);
          if (m) return { type: "mathInline", raw: m[0], text: m[1], display: false };
        },
        renderer: (t) => math(t.text, t.display),
      },
    ],
    renderer: {
      image({ href, title, text }) {
        return `<img src="${escAttr(resolveImage(href))}" alt="${escAttr(text)}"${title ? ` title="${escAttr(title)}"` : ""} />`;
      },
      // 한 줄에 그림 하나만 있고 따옴표 캡션이 있으면 <figure> + <figcaption>
      paragraph(token: Tokens.Paragraph) {
        const kids = token.tokens.filter((t) => !(t.type === "text" && !t.raw.trim()));
        const img = kids.length === 1 && kids[0].type === "image" ? (kids[0] as Tokens.Image) : null;
        if (img?.title)
          return `<figure class="content-figure"><img src="${escAttr(resolveImage(img.href))}" alt="${escAttr(img.text)}" /><figcaption>${escAttr(img.title)}</figcaption></figure>\n`;
        return `<p>${this.parser.parseInline(token.tokens)}</p>\n`;
      },
    },
  });
  return marked.parse(md, { async: false }) as string;
}

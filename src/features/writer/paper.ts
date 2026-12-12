// 논문 링크(또는 제목) → 제목·저자·연도·학회. 모두 브라우저에서 바로 부른다 (CORS 를 허용하는 곳만).
//  - arXiv          : DataCite 로 제목·저자·연도 → OpenAlex 에서 같은 제목의 학회판을 찾아 학회(예: ICLR 2022)
//  - DOI            : Crossref
//  - ACL Anthology  : 논문 id 를 DOI(10.18653/v1/<id>) 로 바꿔 Crossref
//  - 그 밖(OpenReview·PMLR·NeurIPS 등) : 페이지를 직접 못 읽어서, 적어 둔 논문 제목으로 OpenAlex 검색
// Semantic Scholar 는 키 없이 자주 막히고, OpenReview·DBLP 는 로봇 확인을 띄워서 쓰지 않는다.
export type PaperInfo = { title: string; authors: string; year: string; venue: string; keywords: string[] };

// 논문 핵심어(OpenAlex keywords) → 글 태그. 사이트에 이미 있는 태그를 먼저 쓰고, 나머지는 영어 소문자-하이픈으로
const TAG_ALIASES: [RegExp, string][] = [
  [/^large language models?$|^llms?$/i, "llm"],
  [/^reinforcement learning$/i, "reinforcement-learning"],
  [/^convolutional neural networks?$|^cnns?$/i, "cnn"],
  [/^gaussian process(es)?$/i, "gaussian-process"],
  [/^transfer learning$/i, "transfer-learning"],
  [/^(parameter-efficient )?fine-?tuning$/i, "fine-tuning"],
  [/^quantization$/i, "quantization"],
  [/^(network |model )?pruning$/i, "pruning"],
];
const tagOf = (kw: string) =>
  kw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
// OpenAlex 가 주는 순서가 논문 중심에 가깝다 (점수 순은 비교 대상 모델 이름이 앞에 온다).
// 한 단어짜리(모델 이름 등)는 논문 제목에 있을 때만 쓴다
export function pickTags(keywords: string[], known: string[], title = "", max = 3) {
  const out: string[] = [];
  const add = (t: string) => t && !out.includes(t) && out.length < max && out.push(t);
  const knownSet = new Set(known);
  const mapped = keywords.map((k) => TAG_ALIASES.find(([re]) => re.test(k.trim()))?.[1] ?? tagOf(k));
  // 1) 사이트에 이미 있는 태그 2) 짧은 핵심어 (세 단어까지, 모델 이름처럼 숫자로 끝나는 것은 빼고)
  for (const t of mapped) if (knownSet.has(t)) add(t);
  const inTitle = (t: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").includes(t);
  for (const t of mapped) if (t.split("-").length <= 3 && !/\d$/.test(t) && (t.includes("-") || inTitle(t))) add(t);
  return out;
}
// OpenAlex 에서 DOI 로 바로 핵심어를 읽는다 (검색이 아니라서 한도에 덜 걸린다). 못 읽으면 빈 목록
async function keywordsByDoi(doi: string): Promise<string[]> {
  try {
    const r = await fetch(`https://api.openalex.org/works/doi:${encodeURIComponent(doi)}?select=keywords`);
    if (!r.ok) return [];
    return ((await r.json()).keywords ?? []).map((k: { display_name: string }) => k.display_name);
  } catch {
    return [];
  }
}

const authorsText = (names: string[]) => {
  const list = names.map((n) => n.trim()).filter(Boolean);
  if (!list.length) return "";
  return list.length <= 2 ? list.join(", ") : `${list[0].split(/\s+/).at(-1)} et al.`;
};
const clean = (s?: string) => (s ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const normTitle = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

// 학회·저널 긴 이름 → 짧은 이름 (사이트 글들이 쓰는 모양: "ICLR 2022")
const VENUES: [RegExp, string][] = [
  [/neural information processing systems|neurips|nips/i, "NeurIPS"],
  [/international conference on learning representations|\biclr\b/i, "ICLR"],
  [/international conference on machine learning|\bicml\b/i, "ICML"],
  [/computer vision and pattern recognition|\bcvpr\b/i, "CVPR"],
  [/international conference on computer vision|\biccv\b/i, "ICCV"],
  [/european conference on computer vision|\beccv\b/i, "ECCV"],
  [/empirical methods in natural language processing|\bemnlp\b/i, "EMNLP"],
  [/north american chapter of the association for computational linguistics|\bnaacl\b/i, "NAACL"],
  [/findings of the association for computational linguistics/i, "Findings of ACL"],
  [/annual meeting of the association for computational linguistics|^acl\b/i, "ACL"],
  [/aaai conference on artificial intelligence|\baaai\b/i, "AAAI"],
  [/international joint conference on artificial intelligence|\bijcai\b/i, "IJCAI"],
  [/artificial intelligence and statistics|\baistats\b/i, "AISTATS"],
  [/uncertainty in artificial intelligence|\buai\b/i, "UAI"],
  [/conference on robot learning|\bcorl\b/i, "CoRL"],
  [/knowledge discovery and data mining|\bkdd\b/i, "KDD"],
  [/transactions on machine learning research|\btmlr\b/i, "TMLR"],
  [/journal of machine learning research|\bjmlr\b/i, "JMLR"],
  [/^nature$/i, "Nature"],
  [/^science$/i, "Science"],
];
export function shortVenue(name: string, year?: string | number) {
  const n = clean(name);
  if (!n || /arxiv|ssrn|biorxiv|medrxiv|research square|zenodo/i.test(n)) return "";
  const hit = VENUES.find(([re]) => re.test(n));
  const short = hit ? hit[1] : n;
  return year && !/\b(19|20)\d{2}\b/.test(short) ? `${short} ${year}` : short;
}

// OpenAlex 에서 제목이 같은 논문을 찾는다. 학회판(arXiv 가 아닌 곳)이 있으면 그쪽을 고른다
type OAWork = {
  title?: string;
  publication_year?: number;
  authorships?: { author?: { display_name?: string } }[];
  keywords?: { display_name: string; score?: number }[];
  primary_location?: { source?: { display_name?: string } | null } | null;
  locations?: { source?: { display_name?: string } | null }[];
};
async function openAlexByTitle(title: string): Promise<{ work: OAWork; venue: string } | null> {
  const want = normTitle(title);
  if (want.length < 8) return null;
  const r = await fetch(
    `https://api.openalex.org/works?search=${encodeURIComponent(title)}&per_page=10&select=title,publication_year,authorships,primary_location,locations,keywords`,
  );
  if (!r.ok) return null;
  const works: OAWork[] = (await r.json()).results ?? [];
  const same = works.filter((w) => normTitle(w.title ?? "") === want);
  if (!same.length) return null;
  const venueOf = (w: OAWork) =>
    [w.primary_location?.source?.display_name, ...(w.locations ?? []).map((l) => l.source?.display_name)]
      .map((v) => shortVenue(v ?? "", w.publication_year))
      .find(Boolean) ?? "";
  const best = same.find((w) => venueOf(w)) ?? same[0];
  return { work: best, venue: venueOf(best) };
}

async function crossref(doi: string): Promise<PaperInfo> {
  const kw = keywordsByDoi(doi);
  const r = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  if (!r.ok) throw new Error("DOI 로 논문을 찾지 못했어요. 직접 적어 주세요.");
  const m = (await r.json()).message;
  const year = String((m.issued ?? m.published)?.["date-parts"]?.[0]?.[0] ?? "");
  return {
    title: clean(m.title?.[0]),
    authors: authorsText((m.author ?? []).map((a: { given?: string; family?: string }) => [a.given, a.family].filter(Boolean).join(" "))),
    year,
    venue: shortVenue(m["container-title"]?.[0] ?? m["short-container-title"]?.[0] ?? "", year),
    keywords: await kw,
  };
}

// url 이 없거나 직접 못 읽는 링크면 title 로 찾는다
export async function lookupPaper(url: string, title = ""): Promise<PaperInfo> {
  url = url.trim();
  const arxiv = /arxiv\.org\/(?:abs|pdf|html)\/([0-9]{4}\.[0-9]{4,5})/i.exec(url)?.[1];
  if (arxiv) {
    const kw = keywordsByDoi(`10.48550/arXiv.${arxiv}`);
    const r = await fetch(`https://api.datacite.org/dois/10.48550/arXiv.${arxiv}`);
    if (!r.ok) throw new Error("arXiv 에서 논문을 찾지 못했어요.");
    const a = (await r.json()).data.attributes;
    const info: PaperInfo = {
      title: clean(a.titles?.[0]?.title),
      authors: authorsText(
        (a.creators ?? []).map((c: { name?: string; givenName?: string; familyName?: string }) => (c.givenName ? `${c.givenName} ${c.familyName}` : (c.name ?? ""))),
      ),
      year: String(a.publicationYear ?? ""),
      venue: "",
      keywords: await kw,
    };
    // 학회에 실린 판이 있으면 학회 이름과 그 해 (못 찾아도 괜찮다)
    const pub = await openAlexByTitle(info.title).catch(() => null);
    if (pub?.venue) {
      info.venue = pub.venue;
      if (pub.work.publication_year) info.year = String(pub.work.publication_year);
    }
    return info;
  }
  // ACL Anthology: aclanthology.org/2020.acl-main.703(.pdf) → DOI 10.18653/v1/2020.acl-main.703
  const acl = /aclanthology\.org\/([A-Za-z0-9.-]+?)(?:\.pdf|\.bib)?\/?(?:[?#]|$)/i.exec(url)?.[1];
  if (acl) return crossref(`10.18653/v1/${acl}`);
  const doi = /(10\.\d{4,9}\/[^\s?#]+)/.exec(decodeURIComponent(url))?.[1];
  if (doi) return crossref(doi);
  // 그 밖: 제목으로
  if (!title.trim())
    throw new Error(
      url
        ? "이 링크는 직접 읽을 수 없어요. 논문 제목을 적고 다시 누르면 제목으로 찾아 채워요."
        : "논문 링크(arXiv·DOI·ACL)나 논문 제목을 먼저 적어 주세요.",
    );
  const hit = await openAlexByTitle(title).catch(() => null);
  if (!hit) throw new Error("같은 제목의 논문을 찾지 못했어요. 제목 철자를 확인하거나 직접 적어 주세요.");
  const w = hit.work;
  return {
    title: clean(w.title),
    authors: authorsText((w.authorships ?? []).map((x) => x.author?.display_name ?? "")),
    year: String(w.publication_year ?? ""),
    venue: hit.venue,
    keywords: (w.keywords ?? []).map((k) => k.display_name),
  };
}

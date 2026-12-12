// 글에 넣을 그림 다듬기: 5MB 가 넘거나 너무 큰 그림은 브라우저에서 줄여(WebP) 올린다.
// 붙여넣은 화면 캡처는 이름이 image.png 라서 날짜로 이름을 붙인다.
export const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_SIDE = 2400; // 긴 변이 이보다 크면 줄인다 (글 화면 폭의 2~3배면 충분)
const KINDS = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"];

export const isImage = (f: File) => KINDS.includes(f.type);

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

// 줄일 필요가 없으면 그대로, 줄일 수 없으면 오류
export async function prepareImage(file: File): Promise<File> {
  if (!isImage(file)) throw new Error(`${file.name} 은(는) 그림 파일이 아니에요 (png·jpg·gif·webp·svg).`);
  // 클립보드에서 온 그림은 이름이 image.png 같은 것이라 겹치지 않게
  if (/^image\.(png|jpe?g|gif|webp)$/i.test(file.name) || !file.name) {
    const ext = (file.type.split("/")[1] ?? "png").replace("jpeg", "jpg");
    file = new File([file], `capture-${stamp()}.${ext}`, { type: file.type });
  }
  // svg·gif 는 줄이면 모양·움직임이 깨져서 크기만 본다
  if (file.type === "image/svg+xml" || file.type === "image/gif") {
    if (file.size > MAX_IMAGE) throw new Error(`${file.name} 은(는) 5MB 보다 커요. 줄여서 다시 골라 주세요.`);
    return file;
  }
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    if (file.size > MAX_IMAGE) throw new Error(`${file.name} 을(를) 읽지 못했어요. 5MB 이하로 줄여 주세요.`);
    return file;
  }
  const side = Math.max(bmp.width, bmp.height);
  if (file.size <= MAX_IMAGE && side <= MAX_SIDE) {
    bmp.close();
    return file;
  }
  const base = file.name.replace(/\.[^.]+$/, "");
  for (const [limit, quality] of [
    [MAX_SIDE, 0.86],
    [MAX_SIDE, 0.75],
    [1800, 0.75],
    [1400, 0.7],
  ] as const) {
    const scale = Math.min(1, limit / side);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/webp", quality));
    if (blob && blob.type === "image/webp" && blob.size <= MAX_IMAGE) {
      bmp.close();
      return new File([blob], `${base}.webp`, { type: "image/webp" });
    }
  }
  bmp.close();
  throw new Error(`${file.name} 을(를) 5MB 아래로 줄이지 못했어요. 직접 줄여서 다시 골라 주세요.`);
}

import type { FeatureMeta } from "../types";
export default {
  name: "post-owner",
  slots: ["post-bottom"],
  order: 30, // 좋아요(10)·링크(20) 오른쪽
  description: "내 글이면 글 아래에 수정·삭제 (로그인한 글쓴이에게만 보인다)",
} satisfies FeatureMeta;

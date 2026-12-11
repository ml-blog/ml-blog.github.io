import type { FeatureMeta } from "@/features/types";
// 개인 기능 예시: 내가 쓴 리뷰를 분야별로 센다
export default {
  name: "reading-stats",
  slots: ["profile"],
  order: 20,
} satisfies FeatureMeta;

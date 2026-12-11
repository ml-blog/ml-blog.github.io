// kyungheee 연구실 꾸미기 — 자세한 설명은 src/participants/README.md
// 고치면서 보려면 pnpm dev 후 http://localhost:4321/town?lab=kyungheee
import type { LabConfig } from "@/features/town/lab";

export default {
  wall: "#eef3f8",
  floor: "#d9c4a6",
  // x: 방 가운데에서 떨어진 거리(타일, 음수 = 왼쪽) · y: 바닥 맨 위에서 아래로(타일)
  furniture: [
    { type: "rug", x: -4.4, y: 1.6, w: 8.8, h: 4, color: "#cfe0f0" },
    { type: "table", x: -3, y: 2.8 },
    { type: "desk", x: -10, y: 2.8 },
    { type: "bookshelf", x: 7, y: 0.8 },
    { type: "whiteboard", x: 10.6, y: 2.8 },
    { type: "plant", x: -12, y: 0.8 },
    { type: "lamp", x: -6.4, y: 2.2, color: "#f6c6d4" },
  ],
  // 벽 장식 — x: 방 가운데에서(타일) · y: 벽 맨 위에서 아래로(타일)
  decor: [
    { type: "window", x: -9, y: 0.9 },
    { type: "clock", x: 9, y: 1.2 },
  ],
} satisfies LabConfig;

// /src/types/layout.ts
export type LayoutMode = "vertical" | "grid";

export type LayoutOptions = {
  /** 초기 모드: 'vertical' = 세로 1열, 'grid' = 다단 그리드 */
  mode?: LayoutMode;          // default: "vertical"
  /** grid 모드일 때 열 수 */
  columns?: number;           // default: 2
  /** 아이템 간 간격(px) */
  gapPx?: number;             // default: 12 (DEFAULT_PAGE_GAP와 일치)
  /** 그리드 정렬 */
  align?: "start" | "center" | "end"; // default: "center"
};

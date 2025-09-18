// /src/utils/layout.ts
import { LayoutOptions } from "../types/layout";
import { DEFAULT_PAGE_GAP } from "../constants/page";

const STYLE_ID = "pagination-layout-style";

const ensureStyle = () => {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
/* 레이아웃 그리드 컨테이너 */
.ProseMirror.pagination-layout-grid{
  display: grid;
  grid-auto-flow: row;
  grid-auto-rows: max-content;
  grid-template-columns: repeat(var(--pagination-cols, 2), max-content);
  gap: var(--pagination-gap, 12px) var(--pagination-gap, 12px);
  justify-content: var(--pagination-justify, center);
}
/* 그리드 모드에선 Page 노드의 여백(특히 위쪽)을 제거해야 겹치지 않음 */
.ProseMirror.pagination-layout-grid [data-page]{
  margin: 0 !important;
}

/* 기본(세로 1열) */
.ProseMirror.pagination-layout-vertical{
  display: block;
}
`;
  document.head.appendChild(style);
};

const setVars = (root: HTMLElement, opts: Required<LayoutOptions>) => {
  root.style.setProperty("--pagination-gap", `${opts.gapPx}px`);
  root.style.setProperty("--pagination-cols", String(opts.columns));
  const justify =
    opts.align === "start" ? "start" : opts.align === "end" ? "end" : "center";
  root.style.setProperty("--pagination-justify", justify);
};

export const applyVerticalLayout = (root: HTMLElement) => {
  ensureStyle();
  root.classList.remove("pagination-layout-grid");
  root.classList.add("pagination-layout-vertical");
  // vertical은 문서 자체 margin-top(=pageGap)을 그대로 사용
};

export const applyGridLayout = (root: HTMLElement, opts?: Partial<LayoutOptions>) => {
  ensureStyle();
  const effective: Required<LayoutOptions> = {
    mode: "grid",
    columns: opts?.columns ?? 2,
    gapPx: opts?.gapPx ?? DEFAULT_PAGE_GAP,
    align: opts?.align ?? "center",
  };
  setVars(root, effective);
  root.classList.remove("pagination-layout-vertical");
  root.classList.add("pagination-layout-grid");
};

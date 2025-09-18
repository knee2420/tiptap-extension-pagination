import { Extension } from "@tiptap/core";
import { DEFAULT_PAPER_SIZE } from "./constants/paperSize";
import { DEFAULT_PAPER_COLOUR } from "./constants/paperColours";
import { DEFAULT_PAGE_MARGIN_CONFIG } from "./constants/pageMargins";
import { DEFAULT_PAPER_ORIENTATION } from "./constants/paperOrientation";
import { PAGE_NODE_ATTR_KEYS } from "./constants/page";
import { PAGINATION_EXTENSION_NAME } from "./constants/pagination";
import { DEFAULT_PAGE_BORDER_CONFIG } from "./constants/pageBorders";
import { DEFAULT_PAGE_AMENDMENT_CONFIG } from "./constants/pageAmendment";
import { BODY_NODE_ATTR_KEYS } from "./constants/body";
import { PaperOrientation, PaperSize } from "./types/paper";
import { PageAmendmentOptions } from "./types/pageAmendment";
import { BorderConfig, MultiSide, MarginConfig } from "./types/page";
// import KeymapPlugin from "./Plugins/Keymap";
import KeymapPlugin, { BodyOnlySelectionClampPlugin } from "./Plugins/Keymap";
import PaginationPlugin from "./Plugins/Pagination";
import { ClipboardSanitizerPlugin } from "./Plugins/ClipboardSanitizer";
import { isPageNode } from "./utils/nodes/page/page";
import { getPageNodePosByPageNum } from "./utils/nodes/page/pageNumber";
import { isValidPaperSize, pageNodeHasPageSize, setPageNodePosPaperSize, setPagePaperSize } from "./utils/nodes/page/attributes/paperSize";
import { getDefaultPaperColour, setPageNodePosPaperColour } from "./utils/nodes/page/attributes/paperColour";
import { setBodyNodesAttribute, setPageNodesAttribute } from "./utils/nodes/page/attributes/setPageAttributes";
import { setPageNodePosPaperOrientation } from "./utils/nodes/page/attributes/paperOrientation";
import { isMarginValid, isValidPageMargins, setBodyNodePosPageMargins, updateBodyMargin } from "./utils/nodes/body/attributes/pageMargins";
import { isBorderValid, isValidPageBorders, setPageNodePosPageBorders, updatePageBorder } from "./utils/nodes/page/attributes/pageBorders";
import { setDocumentSideConfig, setDocumentSideValue, setPageSideConfig, setPageSideValue } from "./utils/setSideConfig";
import { LayoutOptions } from "./types/layout";
import { EditorView } from "@tiptap/pm/view";
import { buildPageView } from "./utils/buildPageView";
import { applyGridLayout, applyVerticalLayout } from "./utils/layout";
// import { constructChildOnlyClipboardPlugin } from "./utils/clipboard";
// import { isBodyNode } from "./utils/nodes/body/body";
// import { isHeaderFooterNode } from "./utils/nodes/headerFooter/headerFooter";

export interface PaginationOptions {
  defaultPaperSize: PaperSize;
  defaultPaperColour: string;
  useDeviceThemeForPaperColour: boolean;
  defaultPaperOrientation: PaperOrientation;
  defaultMarginConfig: MarginConfig;
  defaultPageBorders: BorderConfig;
  pageAmendmentOptions: PageAmendmentOptions;

  layout?: LayoutOptions;
}

const DEFAULT_LAYOUT_OPTIONS: Required<LayoutOptions> = {
  mode: "vertical",
  columns: 2,
  gapPx: 12, // 12px
  align: "center",
};

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    page: {
      setDocumentPaperSize: (paperSize: PaperSize) => ReturnType;
      setDocumentDefaultPaperSize: () => ReturnType;
      setPagePaperSize: (pageNum: number, paperSize: PaperSize) => ReturnType;
      checkPaperSizes: () => ReturnType;
      setDocumentPaperColour: (paperColour: string) => ReturnType;
      setDocumentDefaultPaperColour: () => ReturnType;
      setPagePaperColour: (pageNum: number, paperColour: string) => ReturnType;
      setDocumentPaperOrientation: (paperOrientation: PaperOrientation) => ReturnType;
      setDocumentDefaultPaperOrientation: () => ReturnType;
      setPagePaperOrientation: (pageNum: number, paperOrientation: PaperOrientation) => ReturnType;
      setDocumentPageMargins: (pageMargins: MarginConfig) => ReturnType;
      setDocumentDefaultPageMargins: () => ReturnType;
      setPagePageMargins: (pageNum: number, pageMargins: MarginConfig) => ReturnType;
      setDocumentPageMargin: (margin: MultiSide, value: number) => ReturnType;
      setPagePageMargin: (pageNum: number, margin: MultiSide, value: number) => ReturnType;
      setDocumentPageBorders: (pageBorders: BorderConfig) => ReturnType;
      setDocumentDefaultPageBorders: () => ReturnType;
      setPageBorders: (pageNum: number, pageBorders: BorderConfig) => ReturnType;
      setDocumentPageBorder: (border: MultiSide, value: number) => ReturnType;
      setPagePageBorder: (pageNum: number, border: MultiSide, value: number) => ReturnType;
      rebuildPagination: () => ReturnType;
    };
  }
}

const PaginationExtension = Extension.create<PaginationOptions>({
  name: PAGINATION_EXTENSION_NAME,

  addOptions() {
    return {
      defaultPaperSize: DEFAULT_PAPER_SIZE,
      defaultPaperColour: DEFAULT_PAPER_COLOUR,
      useDeviceThemeForPaperColour: false,
      defaultPaperOrientation: DEFAULT_PAPER_ORIENTATION,
      defaultMarginConfig: DEFAULT_PAGE_MARGIN_CONFIG,
      defaultPageBorders: DEFAULT_PAGE_BORDER_CONFIG,
      pageAmendmentOptions: DEFAULT_PAGE_AMENDMENT_CONFIG,

      layout: DEFAULT_LAYOUT_OPTIONS,

    };
  },

  onCreate() {
    this.editor.commands.checkPaperSizes();

    const root = this.editor.view?.dom as HTMLElement | undefined;
    const layout = { ...DEFAULT_LAYOUT_OPTIONS, ...(this.options.layout ?? {}) };
    if (root) {
        if (layout.mode === "grid") applyGridLayout(root, layout);
        else applyVerticalLayout(root);
    }
  },

  addProseMirrorPlugins() {
    const { editor, options } = this;
    // const plugins = [KeymapPlugin, PaginationPlugin({ editor, options })];

    // // ✅ 단일, 통합 클립보드 플러그인 (마지막에 추가되어야 함)
    // const isWrapperNode = (node: any) =>
    //   isPageNode(node) || isBodyNode(node) || isHeaderFooterNode(node);

    // plugins.push(
    //   constructChildOnlyClipboardPlugin(
    //     "paginationClipboardPlugin", // 고유 키
    //     this.editor.schema,
    //     isWrapperNode
    //   )
    // );

    const plugins = [
      KeymapPlugin,
      BodyOnlySelectionClampPlugin,
      ClipboardSanitizerPlugin,
      PaginationPlugin({ editor, options }),
    ];

    return plugins;
  },

  addCommands() {
    return {
      // ── 기존 커맨드들 그대로 ─────────────────────────────────────────────
      setDocumentPaperSize:
        (paperSize: PaperSize) =>
        ({ tr, dispatch }) => {
          if (!dispatch) return false;

          if (!isValidPaperSize(paperSize)) {
            console.warn(`Invalid paper size: ${paperSize}`);
            return false;
          }

          setPageNodesAttribute(tr, PAGE_NODE_ATTR_KEYS.paperSize, paperSize);

          dispatch(tr);
          return true;
        },

      setDocumentDefaultPaperSize:
        () =>
        ({ commands }) =>
          commands.setDocumentPaperSize(this.options.defaultPaperSize),

      setPagePaperSize:
        (pageNum: number, paperSize: PaperSize) =>
        ({ tr, dispatch }) => {
          const { doc } = tr;

          const pageNodePos = getPageNodePosByPageNum(doc, pageNum);
          if (!pageNodePos) {
            return false;
          }

          const { pos: pagePos, node: pageNode } = pageNodePos;

          return setPageNodePosPaperSize(tr, dispatch, pagePos, pageNode, paperSize);
        },

      checkPaperSizes:
        () =>
        ({ tr, dispatch }) => {
          const { doc } = tr;
          const paperSizeUpdates: boolean[] = [];
          doc.forEach((node, pos) => {
            if (isPageNode(node)) {
              if (!pageNodeHasPageSize(node)) {
                paperSizeUpdates.push(setPagePaperSize(tr, dispatch, pos, this.options.defaultPaperSize));
              }
            }
          });

          return paperSizeUpdates.some((update) => update);
        },

      setDocumentPaperColour:
        (paperColour: string) =>
        ({ tr, dispatch }) => {
          if (!dispatch) return false;

          setPageNodesAttribute(tr, PAGE_NODE_ATTR_KEYS.paperColour, paperColour);

          dispatch(tr);
          return true;
        },

      setDocumentDefaultPaperColour:
        () =>
        ({ editor, commands }) => {
          const defaultPaperColour = getDefaultPaperColour(editor);
          return commands.setDocumentPaperColour(defaultPaperColour);
        },

      setPagePaperColour:
        (pageNum: number, paperColour: string) =>
        ({ tr, dispatch }) => {
          const { doc } = tr;

          const pageNodePos = getPageNodePosByPageNum(doc, pageNum);
          if (!pageNodePos) {
            return false;
          }

          const { pos: pagePos, node: pageNode } = pageNodePos;

          return setPageNodePosPaperColour(tr, dispatch, pagePos, pageNode, paperColour);
        },

      setDocumentPaperOrientation:
        (paperOrientation: PaperOrientation) =>
        ({ tr, dispatch }) => {
          if (!dispatch) return false;

          setPageNodesAttribute(tr, PAGE_NODE_ATTR_KEYS.paperOrientation, paperOrientation);

          dispatch(tr);
          return true;
        },

      setDocumentDefaultPaperOrientation:
        () =>
        ({ commands }) =>
          commands.setDocumentPaperOrientation(this.options.defaultPaperOrientation),

      setPagePaperOrientation:
        (pageNum: number, paperOrientation: PaperOrientation) =>
        ({ tr, dispatch }) => {
          const { doc } = tr;

          const pageNodePos = getPageNodePosByPageNum(doc, pageNum);
          if (!pageNodePos) {
            return false;
          }

          const { pos: pagePos, node: pageNode } = pageNodePos;

          return setPageNodePosPaperOrientation(tr, dispatch, pagePos, pageNode, paperOrientation);
        },

      setDocumentPageMargins: setDocumentSideConfig(BODY_NODE_ATTR_KEYS.pageMargins, isValidPageMargins, setBodyNodesAttribute),

      setDocumentDefaultPageMargins:
        () =>
        ({ commands }) =>
          commands.setDocumentPageMargins(this.options.defaultMarginConfig),

      setPagePageMargins: setPageSideConfig(getPageNodePosByPageNum, setBodyNodePosPageMargins),

      setDocumentPageMargin:
        (margin: MultiSide, value: number) =>
        ({ tr, dispatch, commands }) =>
          setDocumentSideValue(commands.setDocumentPageMargins, isMarginValid, updateBodyMargin)(margin, value)({
            tr,
            dispatch,
          }),

      setPagePageMargin:
        (pageNum: number, margin: MultiSide, value: number) =>
        ({ tr, dispatch, commands }) =>
          setPageSideValue(commands.setPagePageMargins, isMarginValid, updateBodyMargin)(pageNum, margin, value)({
            tr,
            dispatch,
          }),

      setDocumentPageBorders: setDocumentSideConfig(PAGE_NODE_ATTR_KEYS.pageBorders, isValidPageBorders, setPageNodesAttribute),

      setDocumentDefaultPageBorders:
        () =>
        ({ commands }) =>
          commands.setDocumentPageBorders(this.options.defaultPageBorders),

      setPageBorders: setPageSideConfig(getPageNodePosByPageNum, setPageNodePosPageBorders),

      setDocumentPageBorder:
        (border: MultiSide, value: number) =>
        ({ tr, dispatch, commands }) =>
          setDocumentSideValue(commands.setDocumentPageBorders, isBorderValid, updatePageBorder)(border, value)({
            tr,
            dispatch,
          }),

      setPagePageBorder:
        (pageNum: number, border: MultiSide, value: number) =>
        ({ tr, dispatch, commands }) =>
          setPageSideValue(commands.setPageBorders, isBorderValid, updatePageBorder)(pageNum, border, value)({
            tr,
            dispatch,
          }),

        setLayoutVertical: () => ({ editor }) => {
            const root = editor.view?.dom as HTMLElement | undefined;
            if (!root) return false;
            applyVerticalLayout(root);
            return true;
        },
        setLayoutGrid:
            (opts?: Partial<LayoutOptions>) =>
            ({ editor }) => {
            const root = editor.view?.dom as HTMLElement | undefined;
            if (!root) return false;
            applyGridLayout(root, { ...(this.options.layout ?? {}), ...(opts ?? {}) });
            return true;
            },
        setLayoutGridColumns:
            (columns: number) =>
            ({ editor }) => {
            const root = editor.view?.dom as HTMLElement | undefined;
            if (!root) return false;
            applyGridLayout(root, { ...(this.options.layout ?? {}), columns });
            return true;
            },
        setLayoutGap:
            (gapPx: number) =>
            ({ editor }) => {
            const root = editor.view?.dom as HTMLElement | undefined;
            if (!root) return false;
            applyGridLayout(root, { ...(this.options.layout ?? {}), gapPx });
            return true;
            },
        setLayoutAlign:
            (align: "start" | "center" | "end") =>
            ({ editor }) => {
            const root = editor.view?.dom as HTMLElement | undefined;
            if (!root) return false;
            applyGridLayout(root, { ...(this.options.layout ?? {}), align });
            return true;
            },
        rebuildPagination:
            () =>
            ({ editor }) => {
              const view = editor.view as EditorView | undefined;
              if (!view) return false;
              // 현재 this.options (configure로 들어온 옵션) 기준으로 동기 리빌드
              buildPageView(editor, view, this.options);
              return true;
            },
    };
  },
});

export default PaginationExtension;

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    layout: {
      /** 세로 1열 모드 */
      setLayoutVertical: () => ReturnType;
      /** 그리드 모드 + 옵션 일부 덮어쓰기 */
      setLayoutGrid: (opts?: Partial<LayoutOptions>) => ReturnType;
      /** 그리드 열 개수만 변경 */
      setLayoutGridColumns: (columns: number) => ReturnType;
      /** gap(px)만 변경 */
      setLayoutGap: (gapPx: number) => ReturnType;
      /** 정렬(start|center|end)만 변경 */
      setLayoutAlign: (align: "start" | "center" | "end") => ReturnType;
    };
  }
}
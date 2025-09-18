/**
 * @file /src/Plugins/Keymap.ts
 * @name Keymap
 * @description Custom plugin for handling keymaps for page navigation,
 *              plus "Body-only selection" guards (Mod-a override + clamp).
 */

import { keymap } from "@tiptap/pm/keymap";
import {
  getResolvedPosition,
  isHighlighting,
  moveToNearestTextSelection,
  moveToNextTextBlock,
  moveToPreviousTextBlock,
  moveToThisTextBlock,
  setSelection,
  setSelectionAtPos,
  setSelectionToEndOfParagraph,
  setSelectionToParagraph,
  setSelectionToStartOfParagraph,
} from "../utils/selection";

import {
  getFirstParagraphInNextPageBodyAfterPos,
  getLastParagraphInPreviousPageBodyBeforePos,
  getOffsetForDistanceInLine,
  getParagraphLineInfo,
  getParagraphNodeAndPosition,
  isAtStartOrEndOfParagraph,
  isParagraphNode,
  isPosAtFirstLineOfParagraph,
  isPosAtLastLineOfParagraph,
  isPositionWithinParagraph,
} from "../utils/nodes/paragraph";
import { isNodeEmpty } from "@tiptap/core";
import { appendAndReplaceNode, deleteNode } from "../utils/nodes/node";
import { isPageNode } from "../utils/nodes/page/page";
import { isPosAtStartOfDocumentBody } from "../utils/nodes/body/bodyCondition";
import { getPageNodeAndPosition } from "../utils/nodes/page/pagePosition";
import { isTextNode } from "../utils/nodes/text";
import {
  isPosAtEndOfBody,
  isPosAtFirstChildOfBody,
  isPosAtLastChildOfBody,
  isPosAtStartOfBody,
} from "../utils/nodes/body/bodyCondition";
import {
  isPosAtEndOfPageAmendment,
  isPosAtFirstChildOfPageAmendment,
  isPosAtLastChildOfPageAmendment,
  isPosAtStartOfPageAmendment,
} from "../utils/nodes/headerFooter/headerFooterCondition";

// ▼ 추가: Body-only selection 지원 유틸/플러그인
import { Plugin, TextSelection, Selection, EditorState } from "@tiptap/pm/state";
import { Node as PMNode } from "@tiptap/pm/model";
import { isHeaderFooterNode } from "../utils/nodes/headerFooter/headerFooter";

/** 문서 내 모든 body의 컨텐츠(from~to) 전역 경계 */
function getAllBodyBounds(doc: PMNode): { from: number; to: number } | null {
  let minFrom: number | null = null;
  let maxTo: number | null = null;

  doc.descendants((node, pos) => {
    if (node.type.name === "body") {
      const from = pos + 1; // body.content 시작
      const to = pos + node.content.size; // body.content 끝(닫힘 전)
      minFrom = minFrom == null ? from : Math.min(minFrom, from);
      maxTo = maxTo == null ? to : Math.max(maxTo, to);
      return false; // body 내부는 더 내려갈 필요 없음
    }
    return true;
  });

  return minFrom != null && maxTo != null ? { from: minFrom, to: maxTo } : null;
}

/** 특정 page 노드 안에서 첫 번째 body의 컨텐츠 범위를 찾아줌 */
function getFirstBodyBoundsWithin(node: PMNode, nodePos: number): { from: number; to: number } | null {
  let result: { from: number; to: number } | null = null;
  node.forEach((child, offset) => {
    if (!result && child.type.name === "body") {
      const from = nodePos + 1 + offset + 1;
      const to = nodePos + 1 + offset + child.content.size;
      result = { from, to };
    }
  });
  return result;
}

/** 현재 선택을 Body 경계로 클램프 */
function clampSelToBodies(state: EditorState): TextSelection | null {
  const bounds = getAllBodyBounds(state.doc);
  if (!bounds) return null;

  const cur = state.selection;
  const clampedFrom = Math.max(bounds.from, Math.min(cur.from, bounds.to));
  const clampedTo = Math.max(bounds.from, Math.min(cur.to, bounds.to));

  if (clampedFrom === cur.from && clampedTo === cur.to) return null;
  return TextSelection.create(state.doc, clampedFrom, clampedTo);
}

/** Body 밖으로 새어 나가는 선택을 항상 되돌리는 클램프 플러그인 */
export const BodyOnlySelectionClampPlugin = new Plugin({
  props: {
    // Page/HeaderFooter를 직접 클릭해 NodeSelection이 걸리려 할 때 차단하고 Body로 유도
    handleClickOn(view, pos, node, nodePos, _event, direct) {
      if (!(direct && (isPageNode(node) || isHeaderFooterNode(node)))) return false;

      const bodyBounds =
        isPageNode(node) ? getFirstBodyBoundsWithin(node, nodePos) : null;

      const safeFrom =
        bodyBounds?.from ?? Math.min(pos + 1, view.state.doc.content.size - 1);
      const $near = view.state.doc.resolve(safeFrom);
      const sel = Selection.near($near, 1);
      view.dispatch(view.state.tr.setSelection(sel));
      return true; // NodeSelection 방지
    },
    // 트리플클릭 등 블록 전체 선택이 래퍼에 걸리지 않게 방지
    handleTripleClickOn(_view, _pos, node, _nodePos, _event, direct) {
      if (direct && (isPageNode(node) || isHeaderFooterNode(node))) return true;
      return false;
    },
  },
  appendTransaction(transactions, _oldState, newState) {
    // 선택이 바뀐 트랜잭션이 없으면 패스
    if (!transactions.some((tr) => tr.selectionSet)) return null;

    // Body 경계로 클램프
    const clamped = clampSelToBodies(newState);
    if (!clamped) return null;

    const tr = newState.tr.setSelection(clamped);
    tr.scrollIntoView();
    return tr;
  },
});

// ▲ Body-only selection 지원 끝

const KeymapPlugin = keymap({
  // ▼ 추가: Ctrl+A → Body 전역만 선택
  "Mod-a": (state, dispatch) => {
    const bounds = getAllBodyBounds(state.doc);
    if (!bounds) return false;
    if (dispatch) {
      dispatch(state.tr.setSelection(TextSelection.create(state.doc, bounds.from, bounds.to)));
    }
    return true;
  },

  ArrowLeft: (state, dispatch) => {
    if (!dispatch) {
      console.warn("No dispatch function provided");
      return false;
    }

    if (isHighlighting(state)) {
      return false;
    }

    const { doc, tr } = state;
    const $pos = getResolvedPosition(state);

    if (isPosAtStartOfPageAmendment(doc, $pos)) {
      // Handle to prevent cursor moving out of the page amendment
      return true;
    }

    if (!isPosAtStartOfBody(doc, $pos)) {
      return false;
    }

    console.log("At start of page body");

    const thisPos = $pos.pos;
    const expectedTextNodePos = thisPos - 1;
    const thisTextNode = doc.nodeAt(expectedTextNodePos);
    if (!thisTextNode) {
      console.warn("No node found at position", expectedTextNodePos);
      return false;
    }

    const { pos: paragraphPos, node: paragraphNode } = getParagraphNodeAndPosition(doc, $pos);
    if (!paragraphNode) {
      console.warn("No current paragraph node found");
      return false;
    }

    if (!isParagraphNode(thisTextNode) && !isTextNode(thisTextNode)) {
      console.warn("Unexpected node type found at position", expectedTextNodePos);
      return false;
    }

    const { pos: previousParagraphPos, node: previousParagraphNode } =
      getLastParagraphInPreviousPageBodyBeforePos(doc, paragraphPos);
    if (!previousParagraphNode) {
      // Handle to prevent cursor moving to header
      return true;
    }

    setSelectionToEndOfParagraph(tr, previousParagraphPos, previousParagraphNode);

    dispatch(tr);
    return true;
  },

  ArrowRight: (state, dispatch) => {
    if (!dispatch) {
      console.warn("No dispatch function provided");
      return false;
    }

    if (isHighlighting(state)) {
      return false;
    }

    const { doc, tr } = state;
    const $pos = getResolvedPosition(state);

    if (isPosAtEndOfPageAmendment(doc, $pos)) {
      // Handle to prevent cursor moving out of the page amendment
      return true;
    }

    if (!isPosAtEndOfBody(doc, $pos)) {
      return false;
    }

    console.log("At end of page body");

    const thisPos = $pos.pos;
    const expectedTextNodePos = thisPos - 1;
    const thisTextNode = doc.nodeAt(expectedTextNodePos);
    if (!thisTextNode) {
      console.warn("No node found at position", expectedTextNodePos);
      return false;
    }

    const { pos: paragraphPos, node: paragraphNode } = getParagraphNodeAndPosition(doc, $pos);
    if (!paragraphNode) {
      console.warn("No current paragraph node found");
      return false;
    }

    if (!isParagraphNode(thisTextNode) && !isTextNode(thisTextNode)) {
      console.warn("Unexpected node type found at position", expectedTextNodePos);
      return false;
    }

    const { pos: nextParagraphPos, node: nextParagraphNode } =
      getFirstParagraphInNextPageBodyAfterPos(doc, paragraphPos);
    if (!nextParagraphNode) {
      // Handle to prevent cursor moving to footer
      return true;
    }

    const newSelection = moveToThisTextBlock(tr, nextParagraphPos);
    setSelection(tr, newSelection);

    dispatch(tr);
    return true;
  },

  ArrowUp: (state, dispatch, view) => {
    if (!dispatch) {
      console.warn("No dispatch function provided");
      return false;
    }

    if (!view) {
      console.warn("No view provided");
      return false;
    }

    if (isHighlighting(state)) {
      return false;
    }

    const { doc, tr } = state;
    const $pos = getResolvedPosition(state);

    if (isPosAtFirstChildOfPageAmendment(doc, $pos)) {
      // Handle to prevent cursor moving out of the page amendment
      return true;
    }

    if (!isPosAtFirstChildOfBody(doc, $pos)) {
      return false;
    }

    console.log("In first child of page body");

    const thisPos = $pos.pos;
    const { isAtFirstLine, offsetDistance } = isPosAtFirstLineOfParagraph(view, $pos);

    if (!isAtFirstLine) {
      return false;
    }

    const expectedTextNodePos = thisPos - 1;
    const thisTextNode = doc.nodeAt(expectedTextNodePos);
    if (!thisTextNode) {
      console.warn("No node found at position", expectedTextNodePos);
      return false;
    }

    const { pos: paragraphPos, node: paragraphNode } = getParagraphNodeAndPosition(doc, $pos);
    if (!paragraphNode) {
      console.warn("No current paragraph node found");
      return false;
    }

    if (!isParagraphNode(thisTextNode) && !isTextNode(thisTextNode)) {
      console.warn("Unexpected node type found at position", expectedTextNodePos);
      return false;
    }

    const { pos: previousParagraphPos, node: previousParagraphNode } =
      getLastParagraphInPreviousPageBodyBeforePos(doc, paragraphPos);
    if (!previousParagraphNode) {
      if (!isPosAtStartOfBody(doc, $pos)) {
        // Move to the start of the current paragraph
        setSelectionToStartOfParagraph(tr, paragraphPos, paragraphNode);
        dispatch(tr);
      } else {
        // Handle to prevent cursor moving to header
      }

      return true;
    }

    const { lineCount: prevParLineCount } = getParagraphLineInfo(view, previousParagraphPos);
    const prevParagraphLastLineNum = prevParLineCount - 1;
    const cursorOffset =
      getOffsetForDistanceInLine(view, previousParagraphPos, prevParagraphLastLineNum, offsetDistance) + 1;

    setSelectionToParagraph(tr, previousParagraphPos, previousParagraphNode, cursorOffset);

    dispatch(tr);
    return true;
  },

  ArrowDown: (state, dispatch, view) => {
    if (!dispatch) {
      console.warn("No dispatch function provided");
      return false;
    }

    if (!view) {
      console.warn("No view provided");
      return false;
    }

    if (isHighlighting(state)) {
      return false;
    }

    const { doc, tr } = state;
    const $pos = getResolvedPosition(state);

    if (isPosAtLastChildOfPageAmendment(doc, $pos)) {
      // Handle to prevent cursor moving out of the page amendment
      return true;
    }

    if (!isPosAtLastChildOfBody(doc, $pos)) {
      return false;
    }

    console.log("In last child of page body");

    const thisPos = $pos.pos;
    const { isAtLastLine, offsetDistance } = isPosAtLastLineOfParagraph(view, $pos);
    if (!isAtLastLine) {
      return false;
    }

    const expectedTextNodePos = thisPos - 1;
    const thisTextNode = doc.nodeAt(expectedTextNodePos);
    if (!thisTextNode) {
      console.warn("No node found at position", expectedTextNodePos);
      return false;
    }

    const { pos: paragraphPos, node: paragraphNode } = getParagraphNodeAndPosition(doc, $pos);
    if (!paragraphNode) {
      console.warn("No current paragraph node found");
      return false;
    }

    if (!isParagraphNode(thisTextNode) && !isTextNode(thisTextNode)) {
      console.warn("Unexpected node type found at position", expectedTextNodePos);
      return false;
    }

    const { pos: nextParagraphPos, node: nextParagraphNode } =
      getFirstParagraphInNextPageBodyAfterPos(doc, paragraphPos);
    if (!nextParagraphNode) {
      if (!isPosAtEndOfBody(doc, $pos)) {
        // Move to the end of the current paragraph
        setSelectionToEndOfParagraph(tr, paragraphPos, paragraphNode);
        dispatch(tr);
      } else {
        // Handle to prevent cursor moving to footer
      }

      return true;
    }

    const cursorOffset = getOffsetForDistanceInLine(view, nextParagraphPos, 0, offsetDistance) + 1;
    const newSelection = moveToThisTextBlock(tr, nextParagraphPos, undefined, cursorOffset);
    setSelection(tr, newSelection);

    dispatch(tr);
    return true;
  },

  Enter: (state, dispatch, view) => {
    if (!dispatch) {
      console.warn("No dispatch function provided");
      return false;
    }

    // 1) 조합 중이면 엔터 처리 금지 (IME 중복 방지)
    if (view?.composing) {
      return false;
    }

    if (isHighlighting(state)) {
      return false;
    }

    const { doc, tr, schema, selection } = state;
    const { from } = selection;
    const $pos = getResolvedPosition(state);

    if (!isPositionWithinParagraph($pos)) {
      // 문단 외부에서는 관여하지 않음
      return false;
    }

    const { pos: paragraphPos, node: paragraphNode } = getParagraphNodeAndPosition(doc, $pos);
    if (!paragraphNode) {
      console.warn("No current paragraph node found");
      return false;
    }

    // 2) 직후 형제가 "빈 문단"이면 새로 만들지 말고 이동만
    const afterPos = paragraphPos + paragraphNode.nodeSize; // 다음 블록의 시작
    const nextNode = doc.nodeAt(afterPos);
    const nextIsEmptyParagraph = !!nextNode && isParagraphNode(nextNode) && isNodeEmpty(nextNode);

    if (nextIsEmptyParagraph) {
      const sel = moveToThisTextBlock(tr, afterPos);
      setSelection(tr, sel);
      dispatch(tr);
      return true;
    }

    const newParagraph = schema.nodes.paragraph.create();

    if (isNodeEmpty(paragraphNode)) {
      tr.insert(from, newParagraph);
    } else {
      if (isAtStartOrEndOfParagraph(doc, $pos)) {
        tr.replaceSelectionWith(newParagraph);
      } else {
        // 문단 중간 split
        const remainingContent = paragraphNode.content.cut($pos.parentOffset);
        const newContentParagraph = schema.nodes.paragraph.create({}, remainingContent);
        tr.replaceWith($pos.pos, $pos.pos + remainingContent.size, newContentParagraph);
      }
    }

    // 새 문단으로 커서 이동
    const newSelection = moveToNextTextBlock(tr, from);
    setSelection(tr, newSelection);
    dispatch(tr);
    return true;
  },

  Backspace: (state, dispatch) => {
    if (!dispatch) {
      console.warn("No dispatch function provided");
      return false;
    }

    if (isHighlighting(state)) {
      return false;
    }

    const { doc, tr, schema } = state;
    const $pos = getResolvedPosition(state);

    if (isPosAtStartOfPageAmendment(doc, $pos)) {
      // Handle to prevent cursor moving out of the page amendment
      return true;
    }

    if (!isPositionWithinParagraph($pos)) {
      return false;
    }

    const thisPos = $pos.pos;

    if (isPosAtEndOfBody(doc, $pos)) {
      const { pos: paragraphPos, node: paragraphNode } = getParagraphNodeAndPosition(doc, $pos);
      if (!paragraphNode) {
        console.warn("No current paragraph node found");
        return false;
      }

      if (isNodeEmpty(paragraphNode)) {
        deleteNode(tr, paragraphPos, paragraphNode);
        const selection = moveToPreviousTextBlock(tr, paragraphPos);
        setSelection(tr, selection);
      } else {
        const newContent = paragraphNode.content.cut(0, paragraphNode.content.size - 1);
        const newParagraph = schema.nodes.paragraph.create({}, newContent);
        tr.replaceWith(paragraphPos, paragraphPos + paragraphNode.nodeSize, newParagraph);
        setSelectionAtPos(tr, thisPos - 1);
      }
    } else if (isPosAtStartOfDocumentBody(doc, $pos, true)) {
      return true;
    } else if (!isPosAtStartOfBody(doc, $pos)) {
      return false;
    } else {
      const { node: thisPageNode, pos: thisPagePos } = getPageNodeAndPosition(doc, $pos);
      if (!thisPageNode) {
        console.warn("No current page node found");
        return false;
      }

      if (!isPosAtStartOfBody(doc, thisPos)) {
        return false;
      }

      const prevPageChild = doc.childBefore(thisPagePos);
      const prevPageNode = prevPageChild.node;

      if (!prevPageNode) {
        console.log("No previous page node found");
        return false;
      }

      if (!isPageNode(prevPageNode)) {
        console.warn("Previous node is not a page node");
        return false;
      }

      const { pos: paragraphPos, node: paragraphNode } = getParagraphNodeAndPosition(doc, $pos);
      if (!paragraphNode) {
        console.warn("No current paragraph node found");
        return false;
      }

      const { pos: previousParagraphPos, node: previousParagraphNode } =
        getLastParagraphInPreviousPageBodyBeforePos(doc, paragraphPos);
      if (!previousParagraphNode) {
        return true;
      }

      if (!isNodeEmpty(previousParagraphNode) || !isNodeEmpty(paragraphNode)) {
        deleteNode(tr, paragraphPos, paragraphNode);
      }

      appendAndReplaceNode(tr, previousParagraphPos, previousParagraphNode, paragraphNode);

      setSelectionToEndOfParagraph(tr, previousParagraphPos, previousParagraphNode);
    }

    dispatch(tr);
    return true;
  },

  Delete: (state, dispatch) => {
    if (!dispatch) {
      console.warn("No dispatch function provided");
      return false;
    }

    if (isHighlighting(state)) {
      return false;
    }

    const { doc, tr } = state;
    const $pos = getResolvedPosition(state);

    if (isPosAtEndOfPageAmendment(doc, $pos)) {
      // Handle to prevent cursor moving out of the page amendment
      return true;
    }

    if (!isPositionWithinParagraph($pos)) {
      console.warn("Not inside a paragraph node");
      return false;
    }

    if (!isPosAtEndOfBody(doc, $pos)) {
      return false;
    }

    const thisPos = $pos.pos;
    const expectedTextNodePos = thisPos - 1;
    const thisTextNode = doc.nodeAt(expectedTextNodePos);
    if (!thisTextNode) {
      console.warn("No node found at position", expectedTextNodePos);
      return false;
    }

    const { pos: paragraphPos, node: paragraphNode } = getParagraphNodeAndPosition(doc, $pos);
    if (!paragraphNode) {
      console.warn("No current paragraph node found");
      return false;
    }

    if (!isParagraphNode(thisTextNode) && !isTextNode(thisTextNode)) {
      console.warn("Unexpected node type found at position", expectedTextNodePos);
      return false;
    }

    const { pos: nextParagraphPos, node: nextParagraphNode } =
      getFirstParagraphInNextPageBodyAfterPos(doc, paragraphPos);
    if (!nextParagraphNode) {
      return true;
    }

    const thisNodeEmpty = isNodeEmpty(paragraphNode);
    const nextNodeEmpty = isNodeEmpty(nextParagraphNode);
    if (!nextNodeEmpty) {
      deleteNode(tr, nextParagraphPos, nextParagraphNode);
    }

    appendAndReplaceNode(tr, paragraphPos, paragraphNode, nextParagraphNode);

    if (thisNodeEmpty) {
      const $newPos = tr.doc.resolve(thisPos);
      if (nextNodeEmpty) {
        moveToNextTextBlock(tr, $newPos);
      } else {
        moveToNearestTextSelection(tr, $newPos);
      }
    } else {
      setSelectionAtPos(tr, thisPos);
    }

    dispatch(tr);
    return true;
  },
});

export default KeymapPlugin;

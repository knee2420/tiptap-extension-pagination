/**
 * @file /src/components/TipTap/utils/selection.ts
 * @name Selection
 * @description Utility functions for working with selections in the editor.
 */

import { Node as PMNode, ResolvedPos } from "@tiptap/pm/model";
import { EditorState, Selection, TextSelection, Transaction } from "@tiptap/pm/state";
import { Sign } from "../types/direction";
import { Nullable } from "../types/record";
import { isNodeEmpty } from "./nodes/node";
import { inRange } from "./math";

/**
 * Debug flag: true로 하면 자세한 콘솔 로그가 찍힙니다.
 * 필요 없으면 false로 바꾸세요.
 */
const DEBUG = false;

/**
 * Check if the editor is currently highlighting text.
 *
 * @param state - The current editor state.
 * @returns True if text is currently highlighted, false otherwise.
 */
export const isHighlighting = (state: EditorState): boolean => {
    const { from, to } = state.selection;
    return from !== to;
};

/**
 * Get the resolved position in the document.
 *
 * @param state - The current editor state.
 * @returns The resolved position in the document.
 */
export const getResolvedPosition = (state: EditorState): ResolvedPos => {
    const { from } = state.selection;
    const $pos = state.doc.resolve(from);
    if (DEBUG) console.log("[selection] getResolvedPosition ->", { from, docSize: state.doc.content.size });
    return $pos;
};

/**
 * Set the selection at the specified anchor and head positions. If head is not provided,
 * it will be set to the anchor position.
 *
 * @param tr - The current transaction.
 * @param anchor - The anchor position.
 * @param head - The head position.
 * @returns The updated transaction.
 */
export const setSelectionAtPos = (tr: Transaction, anchor: number, head?: number): Transaction => {
    if (DEBUG) {
        console.log("[selection] setSelectionAtPos called", {
            anchor,
            head,
            docSize: tr.doc.content.size,
            docChildCount: tr.doc.childCount,
        });
    }

    const selection = TextSelection.create(tr.doc, anchor, head ?? anchor);
    setSelection(tr, selection);
    return tr;
};

const isPlainRangeObject = (v: any): v is { from: number; to?: number } => {
  return (
    v != null &&
    typeof v === "object" &&
    typeof v.from === "number" &&
    // Selection 클래스는 $anchor/$head 같은 프로퍼티를 가지므로, 존재하면 Selection으로 간주
    !("$anchor" in v) &&
    !("$head" in v)
  );
};

/**
 * Set the selection to the specified selection object.
 *
 * @param tr - The current transaction.
 * @param selection - The selection object.
 * @returns The updated transaction.
 */
export const setSelection = (tr: Transaction, selection: Selection | number | { from: number; to?: number }) => {
  let from: number, to: number;
  const doc = tr.doc;

  if (typeof selection === "number") {
    from = to = selection;
  } else if (isPlainRangeObject(selection)) {
    from = selection.from;
    to = selection.to ?? selection.from;
  } else {
    // 여기로 오면 selection은 ProseMirror의 Selection 인스턴스여야 함
    if (DEBUG) {
      // 안전하게 타입 단언하여 로깅
      const sel = selection as Selection;
      try {
        console.log("[selection] setSelection (Selection) ->", {
          anchor: (sel as any).$anchor?.pos ?? sel.anchor ?? sel.from,
          head: (sel as any).$head?.pos ?? sel.head ?? sel.to,
          docSize: doc.content.size,
        });
      } catch (e) {
        // 로깅 중 에러는 무시
      }
    }
    tr.setSelection(selection as Selection);
    return tr;
  }

  
  // clamp helper: ensure in safe range 0..doc.content.size
  const clamp = (v: number) => Math.max(0, Math.min(v, Math.max(0, doc.content.size)));

  if (DEBUG) {
    console.log("[selection] setSelection (raw numbers) ->", { from, to, docSize: doc.content.size, childCount: doc.childCount });
  }

  from = clamp(from);
  to = clamp(to);

  if (DEBUG) {
    console.log("[selection] setSelection (clamped) ->", { from, to });
  }

  // single caret: use near() to pick nearest valid selection
  if (to === from) {
    try {
      const $res = doc.resolve(from);
      const nearSel = Selection.near($res, 1);
      tr.setSelection(nearSel);
      if (DEBUG) console.log("[selection] setSelection -> single caret, using Selection.near", { resolvedPos: $res.pos });
    } catch (err) {
      console.warn("[selection] setSelection -> Selection.near failed, fallback to TextSelection.create", err);
      tr.setSelection(TextSelection.create(doc, from));
    }
  } else {
    const $anchor = doc.resolve(from);
    const $head = doc.resolve(to);

    if (DEBUG) {
      console.log("[selection] attempting TextSelection.between", {
        anchorResolve: $anchor.pos,
        headResolve: $head.pos,
        anchorParent: $anchor.parent?.type?.name,
        headParent: $head.parent?.type?.name,
      });
    }

    // TextSelection.between은 텍스트블록 간 selection을 생성할 수 있고, 실패 시 null 반환
    const textSel =
        TextSelection.between($anchor, $head, 1) ??
        TextSelection.create(doc, from, to); // fallback

    if (!textSel) {
      if (DEBUG) {
        console.warn("[selection] TextSelection.between/create returned null - falling back to Selection.near");
      }
      tr.setSelection(Selection.near($head, 1));
    } else {
      tr.setSelection(textSel);
      if (DEBUG) {
        console.log("[selection] setSelection -> text selection set", { from: tr.selection.from, to: tr.selection.to });
      }
    }
  }

  if (DEBUG) {
    console.log(`[selection] Final selection set -> ${tr.selection.from} - ${tr.selection.to}`);
  }
};

/**
 * Set the selection at the start of the document.
 *
 * @param tr - The current transaction.
 * @returns The updated transaction.
 */
export const setSelectionAtStartOfDocument = (tr: Transaction): Transaction => {
    return setSelectionAtPos(tr, 0);
};

/**
 * Set the selection at the end of the document.
 *
 * @param tr - The current transaction.
 * @returns The updated transaction.
 */
export const setSelectionAtEndOfDocument = (tr: Transaction): Transaction => {
    return setSelectionAtPos(tr, tr.doc.content.size);
};

/**
 * Set the selection to the start of the paragraph.
 *
 * @param tr - The current transaction.
 * @param paragraphPos - The position of the paragraph in the document.
 * @param paragraphNode - The paragraph node.
 * @returns {void}
 */
export const setSelectionToStartOfParagraph = (tr: Transaction, paragraphPos: number, paragraphNode: PMNode): void => {
    if (isNodeEmpty(paragraphNode)) {
        const selection = moveToThisTextBlock(tr, paragraphPos, 1);
        setSelection(tr, selection);
    } else {
        const paragraphStartPos = tr.doc.resolve(paragraphPos + 1);
        moveToNearestTextSelection(tr, paragraphStartPos, 1);
    }
};

/**
 * Set the selection to the paragraph with an optional offset.
 *
 * @param tr - The current transaction.
 * @param paragraphPos - The position of the paragraph in the document.
 * @param paragraphNode - The paragraph node.
 * @param offsetInNode - The offset in the paragraph node. Default is 0.
 * @returns {void}
 */
export const setSelectionToParagraph = (tr: Transaction, paragraphPos: number, paragraphNode: PMNode, offsetInNode: number = 0): void => {
    if (isNodeEmpty(paragraphNode)) {
        // Node will not have a text selection so move to the start of the paragraph
        setSelectionToStartOfParagraph(tr, paragraphPos, paragraphNode);
    } else {
        if (!inRange(offsetInNode, 0, paragraphNode.nodeSize - 1)) {
            console.warn("Cannot set selection: Invalid offset in node. Node is of size", paragraphNode.nodeSize);
            return;
        }

        const paragraphPosWithOffset = paragraphPos + offsetInNode;
        const $pos = tr.doc.resolve(paragraphPosWithOffset);
        moveToNearestTextSelection(tr, $pos, 1);
    }
};

/**
 * Set the selection to the end of the paragraph.
 *
 * @param tr - The current transaction.
 * @param paragraphPos - The position of the paragraph in the document.
 * @param paragraphNode - The paragraph node.
 * @returns {void}
 */
export const setSelectionToEndOfParagraph = (tr: Transaction, paragraphPos: number, paragraphNode: PMNode): void => {
    if (isNodeEmpty(paragraphNode)) {
        // Node will not have a text selection so move to the start=end of the paragraph
        setSelectionToStartOfParagraph(tr, paragraphPos, paragraphNode);
    } else {
        const paragraphEndPos = tr.doc.resolve(paragraphPos + paragraphNode.nodeSize - 1);
        moveToNearestTextSelection(tr, paragraphEndPos, -1);
    }
};

/**
 * Move the cursor to the previous text block.
 *
 * @param tr - The current transaction.
 * @param $pos - The resolved position in the document.
 * @returns {Selection} The new selection.
 */
export const moveToPreviousTextBlock = (tr: Transaction, $pos: ResolvedPos | number): Selection => {
    if (typeof $pos === "number") {
        return moveToPreviousTextBlock(tr, tr.doc.resolve($pos));
    }

    const prevPos = $pos.pos - 1;
    const prevResPos = tr.doc.resolve(prevPos);
    const searchDirection = -1;
    const selection = Selection.near(prevResPos, searchDirection);

    if (DEBUG) {
      console.log("[selection] moveToPreviousTextBlock", { requestedPos: $pos.pos, prevPos, resolvedPrevPos: prevResPos.pos });
    }

    return selection;
};

/**
 * Caps the offset in the node to the length of the node.
 *
 * @param tr - The current transaction.
 * @param $pos - The resolved position in the document.
 * @param offsetInNode - The offset in the node.
 * @returns {number} The capped offset in the node.
 */
const capOffsetInNode = (tr: Transaction, $pos: ResolvedPos, offsetInNode: number): number => {
    const doc = tr.doc;
    const docSize = doc.content.size;

    if (DEBUG) {
        console.log("[selection] capOffsetInNode called", {
            requestedPos: $pos?.pos,
            offsetInNode,
            docSize,
            childCount: doc.childCount,
        });
    }

    // clamp pos into legal range
    const clampPos = (p: number) => Math.max(0, Math.min(p, Math.max(0, docSize)));
    const pos = clampPos($pos.pos);

    // Try direct nodeAt
    let node = doc.nodeAt(pos);
    if (node) {
        const capped = Math.min(Math.max(0, offsetInNode), Math.max(0, node.nodeSize - 1));
        if (DEBUG) console.log("[selection] capOffsetInNode -> using nodeAt", { pos, nodeType: node.type.name, nodeSize: node.nodeSize, capped });
        return capped;
    }

    // Resolve and inspect parent / before / after
    const $resolved = doc.resolve(pos);
    const parentNode = $resolved.node();
    if (parentNode) {
        const capped = Math.min(Math.max(0, offsetInNode), Math.max(0, parentNode.nodeSize - 1));
        if (DEBUG) console.log("[selection] capOffsetInNode -> using $resolved.node()", { pos, parentType: parentNode.type.name, parentSize: parentNode.nodeSize, capped });
        return capped;
    }

    if ($resolved.nodeBefore) {
        const capped = Math.min(Math.max(0, offsetInNode), Math.max(0, $resolved.nodeBefore.nodeSize - 1));
        if (DEBUG) console.log("[selection] capOffsetInNode -> using nodeBefore", { pos, nodeBeforeType: $resolved.nodeBefore.type.name, nodeBeforeSize: $resolved.nodeBefore.nodeSize, capped });
        return capped;
    }

    if ($resolved.nodeAfter) {
        const capped = Math.min(Math.max(0, offsetInNode), Math.max(0, $resolved.nodeAfter.nodeSize - 1));
        if (DEBUG) console.log("[selection] capOffsetInNode -> using nodeAfter", { pos, nodeAfterType: $resolved.nodeAfter.type.name, nodeAfterSize: $resolved.nodeAfter.nodeSize, capped });
        return capped;
    }

    // 최후의 수단: 0으로 안전하게 고정
    console.warn(`[selection] Unable to resolve node at or around position ${$pos.pos}. Document size: ${docSize}. Returning offset 0.`);
    return 0;
};

/**
 * Move the cursor to the current text block.
 *
 * @param tr - The current transaction.
 * @param $pos - The resolved position in the document.
 * @param bias - The search direction. Default is 1 (forward).
 * @param offsetInNode - The offset in the node. Default is 0. Will cap at the length of the node.
 * @returns {Selection} The new selection.
 */
export const moveToThisTextBlock = (tr: Transaction, $pos: ResolvedPos | number, bias: Sign = 1, offsetInNode: number = 0): Selection => {
    if (typeof $pos === "number") {
        $pos = tr.doc.resolve($pos);
    }

    const adjustedOffset = capOffsetInNode(tr, $pos, offsetInNode);
    const offsetPos = $pos.pos + adjustedOffset;
    const $offsetPos = tr.doc.resolve(offsetPos);
    const selection = Selection.near($offsetPos, bias);

    if (DEBUG) {
      console.log("[selection] moveToThisTextBlock", { originalPos: $pos.pos, adjustedOffset, offsetPos, resolvedOffsetPos: $offsetPos.pos });
    }

    return selection;
};

/**
 * Move the cursor to the next text block.
 *
 * @param tr - The current transaction.
 * @param $pos - The resolved position in the document.
 * @returns {Selection} The new selection.
 */
export const moveToNextTextBlock = (tr: Transaction, $pos: ResolvedPos | number): Selection => {
    if (typeof $pos === "number") {
        return moveToNextTextBlock(tr, tr.doc.resolve($pos));
    }

    const nextPos = $pos.pos + 1;
    const nextResPos = tr.doc.resolve(nextPos);
    const searchDirection = 1;
    const selection = Selection.near(nextResPos, searchDirection);

    if (DEBUG) {
      console.log("[selection] moveToNextTextBlock", { requestedPos: $pos.pos, nextPos, resolvedNextPos: nextResPos.pos });
    }

    return selection;
};

/**
 * Move the cursor to the nearest text selection.
 *
 * @param tr - The current transaction.
 * @param $pos - The resolved position in the document.
 * @param bias - The search direction.
 * @returns {void} The new selection.
 */
export const moveToNearestTextSelection = (tr: Transaction, $pos: ResolvedPos, bias: Sign = 1): void => {
    if (DEBUG) {
      console.log("[selection] moveToNearestTextSelection -> trying nearest text selection", { pos: $pos.pos, bias });
    }
    const textSelection = getNearestTextSelection($pos, bias);
    if (!textSelection) {
      console.warn("[selection] moveToNearestTextSelection -> getNearestTextSelection returned null; falling back to Selection.near", { pos: $pos.pos });
      tr.setSelection(Selection.near($pos, bias));
      return;
    }
    setSelection(tr, textSelection);
};

/**
 * Get the nearest text selection to the given position.
 *
 * @param $pos - The resolved position in the document.
 * @param bias - The search direction.
 * @returns {Selection} The nearest text selection.
 */
export const getNearestTextSelection = ($pos: ResolvedPos, bias: Sign = 1): Selection => {
    if (DEBUG) {
      console.log("[selection] getNearestTextSelection", { pos: $pos.pos, bias });
    }
    return TextSelection.near($pos, bias);
};

/**
 * Move the cursor to the nearest valid cursor position.
 *
 * @param tr - The current transaction.
 * @param $pos - The resolved position in the document.
 * @returns {Selection} The new selection.
 */
export const moveToNearestValidCursorPosition = ($pos: ResolvedPos): Nullable<Selection> => {
    if (DEBUG) {
      try {
        console.log("[selection] moveToNearestValidCursorPosition", { pos: $pos.pos, parentType: $pos.parent?.type?.name });
      } catch (e) {
        // ignore
      }
    }
    const selection = Selection.findFrom($pos, 1, true) || Selection.findFrom($pos, -1, true);
    if (!selection && DEBUG) {
      console.warn("[selection] moveToNearestValidCursorPosition -> could not find a valid selection around pos", { pos: $pos.pos });
    }
    return selection;
};

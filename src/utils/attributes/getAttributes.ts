/**
 * @file /src/utils/attributes/getAttributes.ts
 * @name GetAttributes
 * @description Utility functions for getting node attributes.
 */

import { Attrs, Node as PMNode } from "@tiptap/pm/model";
import { wrapJSONParse } from "../object";

/**
 * Check if the node has the specified attribute.
 *
 * @param node - The node to check.
 * @param attr - The attribute to check for.
 * @returns {boolean} True if the node has the specified attribute, false otherwise.
 */
export const nodeHasAttribute = (node: PMNode, attr: string): boolean => {
    const { attrs } = node;
    return attr in attrs && attrs[attr] !== undefined && attrs[attr] !== null;
};

const PAGE_ATTR = "data-page";
const BODY_ATTR = "data-page-body";

/**
 * DOM→노드 파싱 시, 불필요/금지 중첩을 거부하기 위한 getAttrs
 *
 * @param nodeTagAttribute - 이 parseRule이 매칭하는 속성명 (예: "data-page" or "data-page-body")
 * @param preventNestedNodes - true면 중첩 방지 규칙 활성화
 */
export const parseHTMLNodeGetAttrs =
  (nodeTagAttribute: string, preventNestedNodes: boolean) =>
  (node: HTMLElement): Attrs | false | null => {
    const parent = node.parentElement ?? null;

    if (preventNestedNodes && parent) {
      // 1) 동일 속성 중첩 방지: page<-page, body<-body
      if (parent.hasAttribute(nodeTagAttribute)) {
        return false;
      }

      // 2) 교차 중첩 방지: page가 body 내부로 들어오는 것 금지
      if (nodeTagAttribute === PAGE_ATTR) {
        // parent부터 위로 body가 보이면 "body 내부의 page" → 거부
        const bodyAncestor = parent.closest?.(`[${BODY_ATTR}]`);
        if (bodyAncestor) return false;
      }

      // 3) body<-body는 이미 1)에서 거부됨.
      //    body<-page 구조는 정상 구조이므로 "허용" (여기서 막지 말 것!)
    }

    // 정상: attr 수집 그대로 유지
    const attrs = Array.from(node.attributes);
    return attrs.reduce((acc, attribute) => {
      const { name, value } = attribute;
      if (name in acc) return acc;
      return { ...acc, [name]: wrapJSONParse(value) };
    }, {} as Attrs);
  };

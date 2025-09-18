// /src/Plugins/ClipboardSanitizer.ts
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Slice, Fragment, Node as PMNode } from "@tiptap/pm/model";

// 네 프로젝트의 래퍼 노드명에 맞춰 조정
// const isWrapper = (n: PMNode) => {
//   const name = n.type.name;
//   return name === "page" || name === "body" || name === "headerFooter";
// };

// headerFooter는 통째 드롭, page/body는 "자식으로 평탄화"
function flattenFragment(frag: Fragment): Fragment {
  const out: PMNode[] = [];
  frag.forEach((node) => {
    const name = node.type.name;

    if (name === "headerFooter") {
      // 완전 제거
      return;
    }
    if (name === "page" || name === "body") {
      const inner = flattenFragment(node.content);
      inner.forEach(n => out.push(n));
      return;
    }
    // 일반 노드: 자식도 재귀 평탄화한 뒤 shape 유지
    const flattened = node.copy(flattenFragment(node.content));
    out.push(flattened);
  });
  return Fragment.fromArray(out);
}

function sanitize(slice: Slice): Slice {
  const content = flattenFragment(slice.content);
  // openStart/openEnd는 원값 유지: 경계 텍스트 보존
  return new Slice(content, slice.openStart, slice.openEnd);
}

export const ClipboardSanitizerPlugin = new Plugin({
  key: new PluginKey("clipboard-sanitizer"),
  props: {
    // 복사 직전: 에디터 내부→클립보드
    transformCopied: (slice) => sanitize(slice),
    // 붙여넣기 직전: 클립보드→에디터 내부
    transformPasted: (slice) => sanitize(slice),
  },
});

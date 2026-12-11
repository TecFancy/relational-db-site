/**
 * remark-citations —— 把正文里的 [CIT-1-01] 这类引用标记渲染成可点击的上标锚点。
 *
 * 原文末尾的参考资料是原始 HTML：
 *   <details id="references"><ol>
 *     <li id="ref-cit-1-01" data-citation-id="CIT-1-01"><span data-ref-number="1">…</span></li>
 *   </ol></details>
 * 插件先扫描 htm 节点收集 CIT 编号 → 参考条目编号的映射，再把文本节点里的
 * [CIT-x-xx] 替换成 <sup><a href="#ref-cit-x-xx">[n]</a></sup>。
 *
 * 约定：
 * - 纯静态，不依赖客户端 JS；
 * - 找不到对应参考条目的标记原样保留（不报错、不吞字）；
 * - 编号取参考条目的 data-ref-number，和文末列表显示一致。
 */
import { visit } from 'unist-util-visit';

const MARKER_RE = /\[CIT-([0-9]+-[0-9]+)\]/g;
const REFERENCE_RE = /data-citation-id="CIT-([0-9]+-[0-9]+)"[\s\S]*?data-ref-number="([0-9]+)"/g;

/** 从原始 HTML 参考资料块里收集 CIT 编号 → 参考编号。 */
function collectReferences(tree) {
  const numbers = new Map();
  visit(tree, 'html', (node) => {
    for (const match of node.value.matchAll(REFERENCE_RE)) {
      numbers.set(match[1], Number(match[2]));
    }
  });
  return numbers;
}

function citeHtml(id, number) {
  return (
    `<sup class="cite">` +
    `<a href="#ref-cit-${id}" title="参考资料 ${number}" aria-label="参考资料 ${number}">[${number}]</a>` +
    `</sup>`
  );
}

export function remarkCitations() {
  return (tree) => {
    const numbers = collectReferences(tree);
    if (numbers.size === 0) return;

    visit(tree, 'text', (node, index, parent) => {
      if (!parent || typeof index !== 'number') return;
      if (typeof node.value !== 'string' || !node.value.includes('[CIT-')) return;

      let matched = false;
      const children = [];
      let cursor = 0;
      for (const match of node.value.matchAll(MARKER_RE)) {
        const id = match[1];
        const number = numbers.get(id);
        // 不匹配的标记原样保留：不认识的 CIT 编号留在正文里。
        if (number === undefined) continue;
        matched = true;
        if (match.index > cursor) {
          children.push({ type: 'text', value: node.value.slice(cursor, match.index) });
        }
        children.push({ type: 'html', value: citeHtml(id, number) });
        cursor = match.index + match[0].length;
      }
      if (!matched) return;
      if (cursor < node.value.length) {
        children.push({ type: 'text', value: node.value.slice(cursor) });
      }
      parent.children.splice(index, 1, ...children);
      // 跳过刚插入的节点，避免 visit 再次进入它们。
      return index + children.length;
    });
  };
}

/**
 * rehype-table-scroll —— 给正文里的表格套一层横向滚动容器。
 *
 * Starlight 默认把 <table> 自身设成 display:block; overflow:auto，窄屏上列会被
 * 挤成一字一行。这里在构建时把表格包进 .table-scroll，让表格保持正常 table 布局，
 * 由外层容器在窄屏负责横向滚动：既不撑破页面，也不会把列压扁。
 */
import { visit } from 'unist-util-visit';

export function rehypeTableScroll() {
  return (tree) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'table' || !parent || typeof index !== 'number') return;
      if (parent.type === 'element' && parent.tagName === 'div') {
        const classes = parent.properties?.className;
        if (Array.isArray(classes) && classes.includes('table-scroll')) return;
      }
      parent.children[index] = {
        type: 'element',
        tagName: 'div',
        properties: { className: ['table-scroll'] },
        children: [node],
      };
      return index + 1;
    });
  };
}

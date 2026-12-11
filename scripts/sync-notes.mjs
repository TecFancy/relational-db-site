#!/usr/bin/env node
/**
 * sync-notes.mjs —— 把 notes/relational-db 下的原始导出稿转换成站内页面。
 *
 * 原则：**只做格式转换，不改字**。
 *   - 只允许的转换：frontmatter、去掉原文重复的 H1 与「文件头引用块」、
 *     LaTeX 分隔符 \(...\) / \[...\] 换成 remark-math 认的 $...$ / $$...$$、
 *     表格里的 <c001@example.com> 转义成 &lt;...&gt;（显示效果不变）、
 *     SQL 代码块加 showLineNumbers 标记。
 *   - 正文的任何一行如果发生了上述之外的改动，脚本直接报错退出。
 *   - 上下篇合并时按原文顺序拼接，不去段落、不改句子。
 *
 * 用法：
 *   npm run sync:notes                     # 默认读取 ../../../../../notes/relational-db
 *   npm run sync:notes -- /path/to/notes   # 显式指定原文目录
 *   NOTES_DIR=/path/to/notes npm run sync:notes
 *
 * 生成结果会提交进仓库，GitHub Actions 构建时不需要工作空间里的 notes/ 目录。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const outDir = path.join(repoRoot, 'src/content/docs');

/** 默认原文目录：本仓库在 .worktrees/<task>/<repo> 里，向上五层是工作空间根。 */
const DEFAULT_NOTES_CANDIDATES = [
  path.resolve(repoRoot, '../../../../../notes/relational-db'),
  path.resolve(repoRoot, '../../../../notes/relational-db'),
  path.resolve(repoRoot, '../../../notes/relational-db'),
];

function resolveNotesDir() {
  const arg = process.argv[2];
  if (arg) return path.resolve(arg);
  if (process.env.NOTES_DIR) return path.resolve(process.env.NOTES_DIR);
  for (const candidate of DEFAULT_NOTES_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    '找不到原文目录。请用 `npm run sync:notes -- <notes 目录>` 或 NOTES_DIR 环境变量指定。',
  );
}

const NOTES_DIR = resolveNotesDir();

const SOURCE = {
  model: '2026-11-30-关系模型与键-讲解与练习.md',
  ordersUpper: '2026-12-11-简化电商订单场景的关系数据库设计练习-上.md',
  ordersLower: '2026-12-11-简化电商订单场景的关系数据库设计练习-下.md',
  normalizationUpper: '2026-12-11-订单宽表规范化-从依赖诊断到分解验收-上.md',
  normalizationLower: '2026-12-11-订单宽表规范化-从依赖诊断到分解验收-下.md',
  nullUpper: '2026-12-11-SQL中NULL与三值逻辑-上.md',
  nullLower: '2026-12-11-SQL中NULL与三值逻辑-下.md',
  queriesUpper: '2026-12-11-集合式SQL思维-上.md',
  queriesLower: '2026-12-11-集合式SQL思维-下.md',
  transfersUpper: '2026-12-11-可靠转账-事务并发与幂等-上.md',
  transfersMiddle: '2026-12-11-可靠转账-事务并发与幂等-中.md',
  transfersLower: '2026-12-11-可靠转账-事务并发与幂等-下.md',
  learningMap: '2026-11-30-数据库通用理论学习地图.html',
};

const PAGES = [
  {
    output: 'model.md',
    title: '关系模型、键与完整性入门',
    description:
      '从表、行、列讲起，辨析超键、候选键、主键与外键，说明实体完整性与参照完整性，末尾附两道客户—订单练习。',
    // 单篇页面：保留作者写的来源引用块，只去掉重复的两行 H1。
    sources: [{ file: SOURCE.model, keepHeaderQuote: true }],
    expectedH2: 7,
  },
  {
    output: 'orders.md',
    title: '简化电商订单场景的关系数据库设计练习',
    description:
      '以简化的电商订单场景为练习，从业务事实推导实体、关系基数、表结构、主外键与约束，最后给出参考方案与 SQL 验证。上下两篇合并为一页。',
    // 上下篇合并：两篇的文件头 H1 与来源引用块都属于重复包装，去掉。
    sources: [
      { file: SOURCE.ordersUpper, keepHeaderQuote: false },
      { file: SOURCE.ordersLower, keepHeaderQuote: false },
    ],
    expectedH2: 7, // 上篇 5 节 + 下篇 2 节
  },
  {
    output: 'normalization.md',
    title: '订单宽表规范化：从依赖诊断到分解验收',
    description:
      '用一张订单宽表讲规范化：识别函数依赖与设计异常，沿 1NF→2NF→3NF→BCNF 分解，再用无损连接与依赖保持验收。上下两篇合并为一页。',
    sources: [
      { file: SOURCE.normalizationUpper, keepHeaderQuote: false },
      { file: SOURCE.normalizationLower, keepHeaderQuote: false },
    ],
    expectedH2: 6, // 上篇 4 节 + 下篇 2 节
  },
  {
    output: 'null.md',
    title: 'SQL 中 NULL 与三值逻辑：规则、查询语义与结果推导',
    description:
      '从具体查询结果讲 NULL 与三值逻辑：UNKNOWN 怎么传播、过滤与空值函数、聚合与子查询里的 NULL，最后用结果预测练习逐行推导。上篇只给题目，下篇才给答案。',
    sources: [
      { file: SOURCE.nullUpper, keepHeaderQuote: false },
      { file: SOURCE.nullLower, keepHeaderQuote: false },
    ],
    expectedH2: 8, // 上篇 6 节（含「第一部分：只给题目」）+ 下篇 2 节
  },
  {
    output: 'queries.md',
    title: '集合式 SQL 思维：客户—订单—订单明细递进统计训练',
    description:
      '用客户—订单—订单明细的递进统计训练集合式 SQL 思维：结果集与粒度、连接方向与行数膨胀、分组去重，以及 WHERE 与 HAVING 的过滤顺序。上下两篇合并为一页。',
    sources: [
      { file: SOURCE.queriesUpper, keepHeaderQuote: false },
      { file: SOURCE.queriesLower, keepHeaderQuote: false },
    ],
    expectedH2: 7, // 上篇 4 节 + 下篇 3 节
  },
  {
    output: 'transfers.md',
    title: '面向应用开发的可靠转账：事务、并发与幂等实践',
    description:
      '从转账案例建立事务基线，复现并发异常并分层防护；死锁治理与退避重试；幂等设计与可靠转账集成；最后用渐进实验做可靠性验收。三篇合并为一页。',
    sources: [
      { file: SOURCE.transfersUpper, keepHeaderQuote: false },
      { file: SOURCE.transfersMiddle, keepHeaderQuote: false },
      { file: SOURCE.transfersLower, keepHeaderQuote: false },
    ],
    expectedH2: 7, // 上篇 3 节 + 中篇 2 节 + 下篇 2 节
  },
];

const GENERATED_NOTICE =
  '<!-- 本页由 scripts/sync-notes.mjs 从 notes/relational-db 的原文生成：只做格式转换，不改原文用词。请勿直接手改本文件。 -->';

const CITATION_RE = /\[CIT-([0-9]+-[0-9]+)\]/g;
const EMAIL_ANGLE_RE = /<([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})>/g;

/** 把来源文件拆成「正文行」：去掉重复的 H1 与紧跟其后的文件头引用块。 */
function stripFileHeader(fileName, content, keepHeaderQuote) {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const removed = [];
  let i = 0;

  const skipBlank = () => {
    while (i < lines.length && lines[i].trim() === '') i += 1;
  };
  const takeH1 = () => {
    skipBlank();
    if (i < lines.length && /^#\s+/.test(lines[i])) {
      removed.push({ kind: 'h1', line: lines[i], lineNo: i + 1 });
      i += 1;
      return true;
    }
    return false;
  };

  // 1) 文件开头的大标题（合并页里带「（上：第 1–5 节）」这类后缀）。
  takeH1();

  // 2) 紧跟的来源 / 上下篇引用块。单篇页面保留，合并页去掉重复的包装。
  skipBlank();
  let keptQuote = [];
  if (i < lines.length && lines[i].startsWith('>')) {
    const quoteStart = i;
    while (i < lines.length && lines[i].startsWith('>')) i += 1;
    const quoteLines = lines.slice(quoteStart, i);
    if (keepHeaderQuote) {
      keptQuote = quoteLines;
    } else {
      for (let j = quoteStart; j < i; j += 1) {
        removed.push({ kind: 'header-quote', line: lines[j], lineNo: j + 1 });
      }
    }
  }

  // 3) 引用块之后可能还有一个重复的大标题（原文文件里存在两个 H1）。
  takeH1();
  skipBlank();

  const body = [...keptQuote];
  if (keptQuote.length > 0) body.push('');
  body.push(...lines.slice(i));
  return { lines: body, removed, sourceName: fileName };
}

/** 逐行做允许范围内的格式转换，并保证「没有其他改动」。 */
function normalizeLines(lines, sourceName) {
  const out = [];
  let inFence = false;
  let fenceLang = '';
  let changed = 0;

  for (const original of lines) {
    const fenceMatch = original.match(/^\s*```+\s*([A-Za-z0-9_-]*)/);
    if (fenceMatch) {
      if (!inFence) {
        inFence = true;
        fenceLang = (fenceMatch[1] || '').toLowerCase();
        if (fenceLang === 'sql') {
          // 允许的转换：SQL 代码块加行号标记（Starlight/Expressive Code 自带行号与复制按钮）。
          out.push(original.replace(/^(\s*```+\s*sql)\s*$/, '$1 showLineNumbers'));
          changed += 1;
          continue;
        }
      } else {
        inFence = false;
        fenceLang = '';
      }
      out.push(original);
      continue;
    }
    if (inFence) {
      out.push(original);
      continue;
    }

    const normalized = original
      .split(/(`[^`]*`)/)
      .map((segment) => {
        if (segment.startsWith('`') && segment.endsWith('`') && segment.length >= 2) return segment;
        return segment
          // remark-math 只认 $...$ / $$...$$，这里只替换 LaTeX 分隔符，公式内容一字不动。
          .replace(/\\\[/g, () => '$$')
          .replace(/\\\]/g, () => '$$')
          .replace(/\\\(/g, '$')
          .replace(/\\\)/g, '$')
          // 表格里 <c001@example.com> 会被 Markdown 当成 HTML，这里转义但显示不变。
          .replace(EMAIL_ANGLE_RE, '&lt;$1&gt;');
      })
      .join('');

    if (normalized !== original) {
      const allowed =
        /\\[()[\]]/.test(original) || EMAIL_ANGLE_RE.test(original) || /```\s*sql/.test(original);
      if (!allowed) {
        throw new Error(
          `${sourceName}: 出现未授权的改动，脚本拒绝继续：\n  原文: ${original}\n  结果: ${normalized}`,
        );
      }
      changed += 1;
    }
    out.push(normalized);
  }

  if (inFence) throw new Error(`${sourceName}: 代码块没有闭合`);
  return { lines: out, changed };
}

function collectH2(lines) {
  return lines.filter((line) => /^##\s+/.test(line));
}

function citationIds(lines) {
  const ids = new Set();
  for (const line of lines) {
    for (const m of line.matchAll(CITATION_RE)) ids.add(m[1]);
  }
  return ids;
}

function referenceIds(lines) {
  const ids = new Set();
  for (const line of lines) {
    for (const m of line.matchAll(/data-citation-id="CIT-([0-9]+-[0-9]+)"/g)) ids.add(m[1]);
  }
  return ids;
}

function yamlString(value) {
  return JSON.stringify(value);
}

async function buildPage(page) {
  const chunks = [];
  const allRemoved = [];
  const stats = [];

  for (const source of page.sources) {
    const filePath = path.join(NOTES_DIR, source.file);
    const raw = await readFile(filePath, 'utf8');
    const { lines, removed } = stripFileHeader(source.file, raw, source.keepHeaderQuote);
    const h1Removed = removed.filter((r) => r.kind === 'h1');
    if (h1Removed.length < 1 || h1Removed.length > 2) {
      throw new Error(`${source.file}: 文件头 H1 数量异常（${h1Removed.length}）`);
    }
    const normalized = normalizeLines(lines, source.file);
    allRemoved.push(...removed.filter((r) => r.kind !== 'kept-quote'));
    stats.push({ file: source.file, changed: normalized.changed });
    // 去掉首尾多余空行，合并处只留一个空行。
    const trimmed = [...normalized.lines];
    while (trimmed.length && trimmed[0].trim() === '') trimmed.shift();
    while (trimmed.length && trimmed[trimmed.length - 1].trim() === '') trimmed.pop();
    chunks.push(trimmed.join('\n'));
  }

  const body = chunks.join('\n\n');
  const bodyLines = body.split('\n');

  // 质量门：H2 数量、引用标记都能在参考资料里找到条目。
  const h2 = collectH2(bodyLines);
  if (h2.length !== page.expectedH2) {
    throw new Error(
      `${page.output}: H2 数量为 ${h2.length}，预期 ${page.expectedH2}：\n${h2.join('\n')}`,
    );
  }
  const refs = referenceIds(bodyLines);
  const missing = [...citationIds(bodyLines)].filter((id) => !refs.has(id));
  if (missing.length > 0) {
    throw new Error(`${page.output}: 引用标记找不到对应参考资料：${missing.join(', ')}`);
  }

  const frontmatter = [
    '---',
    `title: ${yamlString(page.title)}`,
    `description: ${yamlString(page.description)}`,
    'tableOfContents:',
    '  minHeadingLevel: 2',
    '  maxHeadingLevel: 3',
    '---',
    '',
    GENERATED_NOTICE,
    '',
    '',
  ].join('\n');

  const output = `${frontmatter}${body}\n`;
  const outPath = path.join(outDir, page.output);
  await mkdir(outDir, { recursive: true });
  // 内容没有变化时不要重写文件，避免无意义的 git diff。
  let previous = '';
  try {
    previous = await readFile(outPath, 'utf8');
  } catch {
    /* 文件还不存在 */
  }
  if (previous !== output) await writeFile(outPath, output, 'utf8');

  console.log(
    `[sync-notes] ${page.output} ← ${stats
      .map((s) => `${s.file}（格式转换 ${s.changed} 行）`)
      .join(' + ')}；H2 ${h2.length} 个，引用 ${citationIds(bodyLines).size} 个`,
  );
  if (allRemoved.length > 0) {
    console.log(
      `[sync-notes]   去掉的文件头：${[
        ...new Set(
          allRemoved.map((r) =>
            r.kind === 'h1' ? `H1「${r.line.replace(/^#\s+/, '')}」` : '来源引用块',
          ),
        ),
      ].join('、')}`,
    );
  }
}

async function copyLearningMap() {
  const from = path.join(NOTES_DIR, SOURCE.learningMap);
  const to = path.join(repoRoot, 'public/learning-map.html');
  const content = await readFile(from, 'utf8');
  let previous = '';
  try {
    previous = await readFile(to, 'utf8');
  } catch {
    /* 首次生成 */
  }
  if (previous !== content) await writeFile(to, content, 'utf8');
  console.log(`[sync-notes] public/learning-map.html ← ${SOURCE.learningMap}（原文件原样复制）`);
}

async function main() {
  console.log(`[sync-notes] 原文目录：${NOTES_DIR}`);
  for (const page of PAGES) await buildPage(page);
  await copyLearningMap();
  console.log('[sync-notes] 完成。只做了格式转换，原文用词未改。');
}

main().catch((error) => {
  console.error(`[sync-notes] 失败：${error.message}`);
  process.exitCode = 1;
});

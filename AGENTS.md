# AGENTS.md — relational-db-site

本仓库是关系数据库学习站（Astro 7 + Starlight 静态站，线上 <https://db.hi-ruofei.com>）。规则优先于工作空间根目录的通用说明。

## 硬性规则

1. **内容不许手改。** 六篇正文（`src/content/docs/model.md`、`orders.md`、`normalization.md`、`null.md`、`queries.md`、`transfers.md`）由 `scripts/sync-notes.mjs` 从工作空间 `notes/relational-db/` 生成，只做格式转换、不改字。要改内容先改 notes 原文，再 `npm run sync:notes`。生成页头部的注释、frontmatter、合并后的章节编号都是脚本产物，不手改。
2. **构建不许联网。** 不引入 Google Fonts、CDN、远程 OG 图、统计脚本或任何构建期 fetch。字体用系统 CJK 栈，KaTeX/字体随 npm 包打包。新增依赖前先确认 `unshare -rn npm run build` 能过。
3. **不碰 `.github/`。** 部署（GitHub Actions → rsync → 服务器 Caddy）由部署侧维护，本仓库只负责站点代码与 `dist/` 产物。
4. **提交前跑 `npm run verify`**（`astro check` + 构建 + 链接/锚点/引用/外部资源检查）。构建产物 `dist/`、`.astro/`、`node_modules/` 不进 git。
5. **截图、临时文件放工作空间 `data/tmp/`**，不要提交进仓库；本地截图目录约定是 `data/tmp/relational-db-site-shots/`。
6. **中文文案**用中文标点，命令、路径、代码用反引号。引用标记写成 `CIT-1-01` 这种形式（加方括号的写法只在讲「标记长什么样」的 code 示例里出现）。

## 文件地图与改动位置

| 想改什么 | 改哪里 |
| --- | --- |
| 正文字句 / 段落 | 先改 `notes/relational-db/` 原文，再 `npm run sync:notes` |
| 首页文案、入口卡片、学习路径 | `src/content/docs/index.md` |
| 关于页（来源、引用约定、许可） | `src/content/docs/about.md` |
| 学习地图页 | `src/content/docs/map.md`；地图本体是 `public/learning-map.html`（原文原样复制，不手改） |
| 侧栏顺序、站点标题、描述、代码块配置 | `astro.config.mjs` |
| 中文排版、表格、公式、代码块、首页卡片样式 | `src/styles/site.css` |
| 引用标记渲染规则 | `src/plugins/remark-citations.mjs` |
| 表格横向滚动容器 | `src/plugins/rehype-table-scroll.mjs` |
| 原文到页面的转换规则 | `scripts/sync-notes.mjs` |
| 质量门 | `scripts/check-links.mjs` |

## 信息架构（侧栏顺序固定）

`/` 首页 → `/model/` 01 关系模型与键 → `/orders/` 02 电商订单设计（上下篇合并） → `/normalization/` 03 订单宽表规范化（上下篇合并） → `/null/` 04 NULL 与三值逻辑（上下篇合并） → `/queries/` 05 集合式 SQL 思维（上下篇合并） → `/transfers/` 06 可靠转账与事务（三篇合并） → `/map/` 学习地图 → `/about/` 关于本站。

## 两个关键机制

- **引用标记**：正文里的 `[CIT-1-01]` 由 `src/plugins/remark-citations.mjs` 在构建时转成 `<sup><a href="#ref-cit-1-01">[1]</a></sup>`，编号取原文参考资料里的 `data-ref-number`；找不到条目的标记原样保留。纯静态、不依赖 JS。
- **Mermaid**：`astro-mermaid` 把 ` ```mermaid ` 代码块转成 `<pre class="mermaid">`，浏览器端用本地打包的 mermaid 渲染；无 JS 时保留原始代码块。Mermaid 集成必须注册在 Starlight **之前**。

## 常用命令

```bash
npm run dev          # 本地开发
npm run build        # 构建 dist/
npm run preview      # 预览 dist/
npm run sync:notes   # 从 notes 原文重新生成正文
npm run verify       # 提交前的完整质量门
```

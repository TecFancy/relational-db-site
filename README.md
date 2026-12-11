# relational-db-site

关系数据库通用理论学习站。线上地址：<https://db.hi-ruofei.com>。

三篇正文来自作者 2026-11-30 / 2026-12-11 的 DeepTutor `deep_research` 会话（模型 Kimi K3.1 Pro），导出后**原文一字未改**：本站只做排版、把上下两篇按原顺序合并、把 `[CIT-x-xx]` 引用标记渲染成可点击上标。内容来源、拆分与许可说明见站内 `/about/`。

## 技术栈

- **Astro 7.5 + @astrojs/starlight 0.43**，TypeScript 配置，zh-CN；首页用 Starlight splash 模板，其余为文档页。
- **Markdown 处理器**：显式使用 `@astrojs/markdown-remark` 的 `unified()`（Astro 7 默认的 Sätteri 不跑 remark/rehype 插件），挂 `remark-math` + `rehype-katex` 渲染 LaTeX，挂自写的 `remark-citations` 渲染引用标记。
- **Mermaid**：`astro-mermaid` 集成，mermaid 由本地依赖打包、浏览器端渲染；关闭 JS 时 `<pre class="mermaid">` 保留原始代码块作为降级。
- **代码块**：Starlight 自带 Expressive Code（Shiki 高亮 + 复制按钮）；SQL 代码块的行号用 CSS 计数器补在 Expressive Code 的 gutter 网格位里。
- **零外网依赖**：正文用系统 CJK 字体栈，KaTeX 字体随包打进 `_astro/`，没有 Google Fonts、CDN、远程 OG 图或统计脚本。`unshare -rn npm run build`（断网命名空间）可以通过，构建不访问外网。

## 目录结构

```
astro.config.mjs          站点 / 侧栏 / Markdown 处理器 / Mermaid 集成
src/content.config.ts     内容集合（Starlight docs loader）
src/content/docs/         页面
  index.md                首页（splash）
  model.md                01 关系模型与键（sync 生成）
  orders.md               02 电商订单设计（上下篇合并，sync 生成）
  normalization.md        03 订单宽表规范化（上下篇合并，sync 生成）
  map.md                  学习地图（整页 iframe 嵌入 /learning-map.html）
  about.md                来源、引用约定、拆分说明、许可
src/plugins/              remark 引用插件、rehype 表格滚动容器
src/styles/               阅读体验（系统字体/长文/表格/公式/代码）
src/assets/               logo、首页 hero 图（本地 SVG）
public/learning-map.html  学习地图单文件 HTML（从原文原样复制）
scripts/sync-notes.mjs    从 notes/ 原文生成页面（只做格式转换）
scripts/check-links.mjs   构建产物质量门（链接 / 锚点 / 引用 / 外部子资源）
```

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm install` | 安装依赖 |
| `npm run dev` | 本地开发服务器 |
| `npm run build` | 构建静态站到 `dist/`（不联网） |
| `npm run preview` | 预览 `dist/` |
| `npm run check` | `astro check`（TypeScript / Astro 诊断） |
| `npm run sync:notes` | 从笔记原文重新生成三篇正文与学习地图 |
| `npm run verify` | 质量门：`astro check` → 构建 → 站内链接 / 锚点 / 引用 / 外部资源检查 |

## 内容同步（最重要的约定）

正文原文不在本仓库，而在工作空间的 `notes/relational-db/`：

- `2026-11-30-关系模型与键-讲解与练习.md`
- `2026-12-11-简化电商订单场景的关系数据库设计练习-上.md` / `-下.md`（同一份报告）
- `2026-12-11-订单宽表规范化-从依赖诊断到分解验收-上.md` / `-下.md`（同一份报告）
- `2026-11-30-数据库通用理论学习地图.html`

改内容的正确顺序是：**先改 notes 原文 → `npm run sync:notes` → 看 git diff → 提交**。不要直接手改 `src/content/docs/{model,orders,normalization}.md`，它们头部有「由脚本生成」的注释。

`scripts/sync-notes.mjs` 只做这些格式转换：

1. 加 frontmatter（标题、描述、目录层级）；
2. 去掉每篇开头重复的 H1；上下篇合并时去掉重复的文件头引用块（来源 / 上篇 / 下篇链接）；
3. `\(...\)` / `\[...\]` 换成 remark-math 认的 `$...$` / `$$...$$`，公式内容不动；
4. SQL 代码块加 `showLineNumbers` 标记；
5. 表格里的 `<c001@example.com>` 转成 HTML 实体（显示不变，避免被当成 HTML 标签）。

脚本逐行校验：除了上述五类，任何一行被改动都会直接报错退出；同时校验 H2 数量（model 7、orders 5+2、normalization 4+2）和每个引用标记都能在参考资料里找到条目。

原文目录优先级：命令行参数 > `NOTES_DIR` 环境变量 > 从仓库位置向上找 `notes/relational-db`。单独 clone 本仓库时默认路径不存在，需要显式传参：

```bash
npm run sync:notes -- /path/to/notes/relational-db
NOTES_DIR=/path/to/notes/relational-db npm run sync:notes
```

生成结果已提交进仓库，所以 GitHub Actions 只 clone 本仓库也能构建，不依赖工作空间里的笔记目录。

## 部署

纯静态站，`dist/` 可以直接放到任意静态托管：

1. push 到 `main`；
2. GitHub Actions 构建并校验，然后 rsync `dist/` 到服务器 `/opt/docker/relational-db-site/dist`；
3. Caddy 把 `https://db.hi-ruofei.com` 指到该目录。

部署工作流放在 `.github/`，由部署侧维护；需要配置的 secrets 名称是 `DEPLOY_SSH_KEY`、`DEPLOY_HOST`、`DEPLOY_USER`。站点代码本身不依赖部署方式，`npm run build` 出的 `dist/` 即可。

## 已知限制

- 01 页来源引用块里那句「原文保留 `[CIT-x-xx]` 引用标记」是说明标记写法的代码示例，不是真实引用，所以构建产物里会以 `<code>[CIT-x-xx]</code>` 形式存在；除此之外页面源码里没有未渲染的 `[CIT-...]`（`npm run verify` 会检查）。
- Mermaid 图在浏览器端渲染；关闭 JS 时看到的是原始 mermaid 代码块（可读但不成图）。
- 原始导出稿没有图片；本站也不引入任何远程图片。
- Expressive Code 这一版没有行号开关，SQL 行号是纯 CSS 计数器实现的（复制按钮仍由 Expressive Code 提供）。

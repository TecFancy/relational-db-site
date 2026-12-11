import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import { unified } from '@astrojs/markdown-remark';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { remarkCitations } from './src/plugins/remark-citations.mjs';
import { rehypeTableScroll } from './src/plugins/rehype-table-scroll.mjs';

// 构建期零外网依赖：
// - 字体只用系统 CJK 栈，不引 Google Fonts；
// - 数学公式用本地安装的 KaTeX（字体随包打进 _astro/）；
// - Mermaid 用本地安装的 mermaid 在浏览器端渲染，不拉 CDN；
// - 没有远程 OG 图或任何 fetch 型集成。
export default defineConfig({
  site: 'https://db.hi-ruofei.com',
  trailingSlash: 'ignore',
  markdown: {
    // 显式使用 unified 处理器，remark/rehype 插件链才生效（Astro 7 默认的 Sätteri 不跑这些插件）。
    processor: unified({
      remarkPlugins: [remarkMath, [remarkCitations, {}]],
      rehypePlugins: [
        rehypeTableScroll,
        [
          rehypeKatex,
          {
            throwOnError: false,
            strict: 'ignore',
            output: 'html',
          },
        ],
      ],
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark' },
    },
  },
  integrations: [
    // astro-mermaid 必须在 starlight 之前注册。
    mermaid({
      theme: 'neutral',
      autoTheme: true,
      enableLog: false,
      mermaidConfig: {
        // 中文字体跟随页面，避免图里回退成奇怪的西文字体。
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
      },
    }),
    starlight({
      title: '关系数据库通用理论',
      description:
        '关系模型与键、电商订单建模、订单宽表规范化、NULL 与三值逻辑、集合式 SQL 思维、可靠转账六份 DeepTutor 学习资料的静态站；原文一字未改，只做排版。',
      defaultLocale: 'root',
      locales: {
        root: { label: '简体中文', lang: 'zh-CN' },
      },
      favicon: '/favicon.svg',
      logo: {
        src: './src/assets/logo.svg',
        alt: '关系数据库通用理论',
      },
      customCss: ['./src/styles/katex.css', './src/styles/site.css'],
      components: {
        // 首页页面标题与站点标题相同，默认 Head 会输出「标题 | 标题」；用覆盖组件去重。
        Head: './src/components/Head.astro',
      },
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/TecFancy/relational-db-site',
        },
      ],
      sidebar: [
        { label: '首页', link: '/' },
        { label: '01 关系模型与键', link: '/model/' },
        { label: '02 电商订单设计', link: '/orders/' },
        { label: '03 订单宽表规范化', link: '/normalization/' },
        { label: '04 NULL 与三值逻辑', link: '/null/' },
        { label: '05 集合式 SQL 思维', link: '/queries/' },
        { label: '06 可靠转账与事务', link: '/transfers/' },
        { label: '学习地图', link: '/map/' },
        { label: '关于本站', link: '/about/' },
      ],
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
      expressiveCode: {
        defaultProps: {
          // 代码块统一带行号；复制按钮由 Expressive Code 自带。
          showLineNumbers: true,
        },
      },
      credits: false,
      lastUpdated: false,
      pagefind: true,
      head: [
        { tag: 'meta', attrs: { name: 'theme-color', content: '#0f172a' } },
      ],
    }),
  ],
});

#!/usr/bin/env node
/**
 * check-links.mjs —— 构建产物质量门（`npm run verify` 的最后一步）。
 *
 * 检查内容：
 * 1. 站内链接与图片/脚本等资源都能在 dist/ 里找到对应文件；
 * 2. 站内锚点（#xxx）在目标页面里存在对应 id（引用上标 → 参考资料条目靠这条兜底）；
 * 3. 引用标记全部渲染成上标，页面里没有裸露的 [CIT-xx-xx]（说明性 code 示例除外）；
 * 4. 没有远程字体 / CDN / 远程脚本等外部子资源（构建与访问都零外网依赖）；
 * 5. 六个主路由与学习地图文件都在。
 */
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(scriptDir, '../dist');
const SITE = 'https://db.hi-ruofei.com';

const errors = [];
const warnings = [];
let checkedLinks = 0;
let checkedAnchors = 0;
let externalAnchors = 0;

async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}

function decodeEntities(value) {
  return value
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'");
}

function isExternal(url) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url);
}

function anchorIds(html) {
  const ids = new Set();
  for (const match of html.matchAll(/\sid="([^"]+)"/g)) ids.add(decodeEntities(match[1]));
  return ids;
}

/** 把 dist 内的 URL 路径解析成实际文件；找不到返回 null。 */
async function resolveTarget(pagePath, urlPath) {
  const clean = urlPath.split('?')[0];
  let decoded;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    errors.push(`${pagePath}: 链接路径无法解码：${urlPath}`);
    return null;
  }
  let target;
  if (decoded.startsWith('/')) target = path.join(DIST, decoded);
  else target = path.resolve(path.dirname(pagePath), decoded);

  if (!target.startsWith(DIST)) {
    errors.push(`${pagePath}: 链接逃出了 dist：${urlPath}`);
    return null;
  }

  const candidates = [];
  if (decoded === '' || decoded.endsWith('/')) candidates.push(path.join(target, 'index.html'));
  else {
    candidates.push(target);
    candidates.push(`${target}/index.html`);
    candidates.push(`${target}.html`);
  }

  for (const candidate of candidates) {
    try {
      const info = await stat(candidate);
      if (info.isFile()) return candidate;
    } catch {
      /* 继续试下一个候选 */
    }
  }
  return null;
}

function collectLinks(html) {
  const links = [];
  for (const match of html.matchAll(/<a\b[^>]*\shref="([^"]*)"/gi)) links.push(match[1]);
  return links;
}

function collectSubresources(html) {
  const found = [];
  const patterns = [
    /<script\b[^>]*\ssrc="([^"]*)"/gi,
    /<link\b[^>]*\srel="(?:stylesheet|icon|shortcut icon|apple-touch-icon|preload|modulepreload|manifest)"[^>]*\shref="([^"]*)"/gi,
    /<link\b[^>]*\shref="([^"]*)"[^>]*\srel="(?:stylesheet|icon|shortcut icon|apple-touch-icon|preload|modulepreload|manifest)"/gi,
    /<img\b[^>]*\ssrc="([^"]*)"/gi,
    /<iframe\b[^>]*\ssrc="([^"]*)"/gi,
    /<source\b[^>]*\ssrc="([^"]*)"/gi,
    /<video\b[^>]*\ssrc="([^"]*)"/gi,
  ];
  for (const re of patterns) {
    for (const match of html.matchAll(re)) found.push(decodeEntities(match[1]));
  }
  return found;
}

/**
 * 检查页面源码里是否还有没渲染的引用标记。
 *
 * 唯一的例外是原文文件头引用块里那句「原文保留 `[CIT-x-xx]` 引用标记」——它是
 * 说明「标记长什么样」的代码示例（x-xx 不是真实编号，也没有可跳转的参考条目），
 * 位于 <code> 里，不是裸露标记。除此之外任何 [CIT-...] 都算失败。
 */
function checkCitations(pagePath, html) {
  const codeExamples = [
    ...html.matchAll(/<code\b[^>]*>((?:(?!<\/code>)[\s\S])*\[CIT-[^\]]*\](?:(?!<\/code>)[\s\S])*)<\/code>/g),
  ].length;
  const withoutCode = html.replace(/<code\b[\s\S]*?<\/code>/g, '<code></code>');
  const markers = [...withoutCode.matchAll(/\[CIT-[^\]]*\]/g)];
  if (markers.length > 0) {
    errors.push(
      `${pagePath}: 有 ${markers.length} 处未渲染的引用标记：${markers
        .slice(0, 5)
        .map((m) => m[0])
        .join(', ')}`,
    );
  }
  if (codeExamples > 0) {
    warnings.push(`${pagePath}: ${codeExamples} 处 [CIT-x-xx] 是 code 内的标记写法示例（非真实引用）`);
  }

  const ids = anchorIds(html);
  let cites = 0;
  for (const match of html.matchAll(/<a\b[^>]*\shref="#(ref-cit-[0-9-]+)"/g)) {
    cites += 1;
    if (!ids.has(match[1])) {
      errors.push(`${pagePath}: 引用上标指向不存在的参考资料 #${match[1]}`);
    }
  }
  return cites;
}

async function main() {
  const files = await walk(DIST);
  const htmlFiles = files.filter((file) => file.endsWith('.html'));
  const cssFiles = files.filter((file) => file.endsWith('.css'));
  const idCache = new Map();

  // 主路由必须存在。
  for (const route of [
    'index.html',
    'model/index.html',
    'orders/index.html',
    'normalization/index.html',
    'map/index.html',
    'about/index.html',
    'learning-map.html',
    '404.html',
  ]) {
    if (!files.includes(path.join(DIST, route))) errors.push(`缺少构建产物：/${route}`);
  }

  for (const file of htmlFiles) {
    const rel = `/${path.relative(DIST, file).split(path.sep).join('/')}`;
    const html = await readFile(file, 'utf8');

    for (const raw of collectLinks(html)) {
      const href = decodeEntities(raw).trim();
      if (!href || href.startsWith('#')) {
        if (href.startsWith('#')) {
          const id = decodeURIComponent(href.slice(1));
          if (id && !anchorIds(html).has(id)) errors.push(`${rel}: 页内锚点不存在 ${href}`);
          checkedAnchors += 1;
        }
        continue;
      }
      if (/^(mailto:|tel:|javascript:|data:)/i.test(href)) continue;
      if (isExternal(href)) {
        if (/^https?:\/\//i.test(href) && !href.startsWith(SITE)) externalAnchors += 1;
        continue;
      }

      checkedLinks += 1;
      const [urlPath, fragment] = href.split('#');
      const target = await resolveTarget(file, urlPath);
      if (!target) {
        errors.push(`${rel}: 站内链接 404 → ${href}`);
        continue;
      }
      if (fragment) {
        checkedAnchors += 1;
        if (!target.endsWith('.html')) {
          errors.push(`${rel}: 锚点指向非 HTML 文件 ${href}`);
          continue;
        }
        let ids = idCache.get(target);
        if (!ids) {
          ids = anchorIds(await readFile(target, 'utf8'));
          idCache.set(target, ids);
        }
        const id = decodeURIComponent(fragment);
        if (!ids.has(id)) errors.push(`${rel}: 锚点 ${href} 在目标页里不存在`);
      }
    }

    for (const raw of collectSubresources(html)) {
      const url = raw.trim();
      if (!url || url.startsWith('data:')) continue;
      if (isExternal(url)) {
        errors.push(`${rel}: 发现外部子资源（构建/访问会依赖外网）→ ${url}`);
        continue;
      }
      if (url.startsWith('#')) continue;
      checkedLinks += 1;
      if (!(await resolveTarget(file, url))) errors.push(`${rel}: 本地资源缺失 → ${url}`);
    }

    const cites = checkCitations(rel, html);
    if (cites > 0) warnings.push(`${rel}: ${cites} 个引用上标已渲染`);
  }

  // CSS 里不能有远程字体 / @import；本地 url() 资源（KaTeX 字体等）必须真的存在。
  for (const file of cssFiles) {
    const css = await readFile(file, 'utf8');
    const rel = `/${path.relative(DIST, file).split(path.sep).join('/')}`;
    for (const match of css.matchAll(/url\((['"]?)(https?:\/\/[^)'"]+)\1\)/g)) {
      errors.push(`${rel}: CSS 引用远程资源 → ${match[2]}`);
    }
    for (const match of css.matchAll(/@import\s+(?:url\()?['"]?(https?:\/\/[^'")]+)/g)) {
      errors.push(`${rel}: CSS @import 远程资源 → ${match[1]}`);
    }
    for (const match of css.matchAll(/url\((['"]?)(\/[^)'"]+?)\1\)/g)) {
      const asset = decodeURIComponent(match[2].split('#')[0].split('?')[0]);
      try {
        const info = await stat(path.join(DIST, asset));
        if (!info.isFile()) throw new Error('not a file');
      } catch {
        errors.push(`${rel}: CSS 引用的本地资源不存在 → ${asset}`);
      }
    }
  }

  console.log(
    `[check-links] 检查 ${htmlFiles.length} 个 HTML、${cssFiles.length} 个 CSS；` +
      `站内链接 ${checkedLinks} 个、锚点 ${checkedAnchors} 个、外链 ${externalAnchors} 个。`,
  );
  for (const warning of warnings) console.log(`  · ${warning}`);
  if (errors.length > 0) {
    console.error(`\n[check-links] 发现 ${errors.length} 个问题：`);
    for (const error of errors) console.error(`  ✗ ${error}`);
    process.exitCode = 1;
  } else {
    console.log('[check-links] 通过：站内链接与锚点全部可达，没有裸露引用标记，没有外部子资源。');
  }
}

main().catch((error) => {
  console.error(`[check-links] 运行失败：${error.stack || error.message}`);
  process.exitCode = 1;
});

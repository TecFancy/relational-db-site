---
title: 关系数据库通用理论
description: 关系模型与键、电商订单建模、订单宽表规范化、NULL 与三值逻辑、集合式 SQL 思维、可靠转账六份学习资料的静态站：原文一字未改，只重新排版。
template: splash
hero:
  title: 关系数据库通用理论
  tagline: 把「表、键与完整性 → 订单建模 → 范式规范化 → NULL 语义 → 集合式查询 → 事务并发」串成一条能自学的路径。六篇资料来自 DeepTutor 的 deep_research 会话，原文一字未改，只做了排版与引用标记渲染。
  image:
    file: ../../assets/hero.svg
    alt: 客户、订单、订单明细与商品之间的表关系示意
  actions:
    - text: 从 01 关系模型开始
      link: /model/
      icon: right-arrow
      variant: primary
    - text: 先看学习地图
      link: /map/
      icon: laptop
      variant: minimal
---

<p class="lead">这是一份可离线、可慢慢读的关系数据库进阶资料：先补关系模型与键，再练订单建模与范式分解，然后用三篇专题把 NULL 语义、集合式查询和事务并发补齐。六篇正文都是 DeepTutor 会话的原始导出稿，站点只负责排版、合并拆分篇和把引用标记变成可点击的上标。</p>

<div class="entry-grid">
  <a class="entry-card" href="/model/">
    <span class="entry-index">01 · 概念</span>
    <h3>关系模型与键</h3>
    <p>表、行、列与关系实例；超键、候选键、主键怎么选；外键与一对多；实体完整性和参照完整性。末尾两道客户—订单练习，答案没有提前公布。</p>
    <span class="entry-more">从概念开始 →</span>
  </a>
  <a class="entry-card" href="/orders/">
    <span class="entry-index">02 · 设计</span>
    <h3>电商订单设计</h3>
    <p>以简化的电商订单为练习，从业务事实推导实体与基数，落到表结构、主外键和约束，最后给出参考方案与 SQL 验证。上下两篇已合并成一页。</p>
    <span class="entry-more">进入建模练习 →</span>
  </a>
  <a class="entry-card" href="/normalization/">
    <span class="entry-index">03 · 规范化</span>
    <h3>订单宽表规范化</h3>
    <p>用一张订单宽表识别函数依赖与插入/更新/删除异常，沿 1NF→2NF→3NF→BCNF 拆表，再用无损连接与依赖保持验收结果。</p>
    <span class="entry-more">看依赖诊断 →</span>
  </a>
  <a class="entry-card" href="/null/">
    <span class="entry-index">04 · SQL 语义</span>
    <h3>NULL 与三值逻辑</h3>
    <p>从具体查询结果看 <code>NULL = NULL</code> 为什么不是 TRUE、UNKNOWN 怎么传播；过滤、聚合、子查询里的空值处理，以及只给题目的结果预测练习。</p>
    <span class="entry-more">看空值语义 →</span>
  </a>
  <a class="entry-card" href="/queries/">
    <span class="entry-index">05 · 查询</span>
    <h3>集合式 SQL 思维</h3>
    <p>客户—订单—订单明细的递进统计：结果集与粒度、连接方向与行数膨胀、分组去重，以及 WHERE 与 HAVING 的过滤顺序。</p>
    <span class="entry-more">练递进统计 →</span>
  </a>
  <a class="entry-card" href="/transfers/">
    <span class="entry-index">06 · 事务</span>
    <h3>可靠转账与事务</h3>
    <p>从转账案例建立事务基线，复现并发异常并分层防护；死锁与退避重试、幂等设计与可靠转账集成，最后做可靠性验收。</p>
    <span class="entry-more">进事务专题 →</span>
  </a>
</div>

## 从哪开始

<ol class="start-path">
  <li><strong>先读 01 关系模型与键</strong>把「一行是什么、凭什么区分两行、表之间怎么引用」想清楚；读到第六节先自己答那两道练习，再往下看。</li>
  <li><strong>再读 02 电商订单设计</strong>跟着原文的引导顺序，自己先判断基数与主键，再对照参考方案；重点是「为什么这样拆」，不是背四张表。</li>
  <li><strong>接着读 03 订单宽表规范化</strong>先自己从样例里找重复和异常，再看 1NF→3NF 的分解与验收；第五节有四道「先判断、再看解析」的练习。</li>
  <li><strong>然后用 04 NULL 与三值逻辑补语义</strong>先自己想查询结果，再翻下篇的逐行推导；重点看 NOT IN 遇到 NULL、聚合忽略 NULL 这几处。</li>
  <li><strong>用 05 集合式 SQL 思维练查询</strong>跟着客户—订单—订单明细的递进统计自己写 SQL，重点体会连接方向怎么让结果行数膨胀。</li>
  <li><strong>最后读 06 可靠转账</strong>按「事务基线 → 并发异常 → 死锁重试 → 幂等」的顺序，边读边在数据库里跑它给的实验。</li>
  <li><strong>随时打开学习地图</strong>五个核心模块按顺序展开、可自评进度，末尾有一条进阶路线（应用开发 / 性能优化 / 运维保障），适合用来决定下一步学什么。</li>
</ol>

## 这套资料怎么来的

<p class="fidelity-note"><strong>来源与保真声明：</strong>正文来自作者 2026-11-30 与 2026-12-11 的 DeepTutor <code>deep_research</code> 会话（模型 Kimi K3.1 Pro），导出的 Markdown 原文一字未改：不删段落、不改句子、不改标题含义。站点只做四类格式转换——加页面元信息、把拆分篇按原文顺序拼成一页、按原文作者写的来源块去重、把 <code>CIT-1-01</code> 这类引用标记渲染成可点击上标。2026-12-11 的五份报告原文在 64,897 到 91,043 字节之间，超过工作空间单文件 50KB 上限，当时按章节拆成两到三篇；站内已重新合并。每页末尾的「参考资料」保留原样，点击正文上标可跳到对应条目。详见 <a href="/about/">关于本站</a>。</p>

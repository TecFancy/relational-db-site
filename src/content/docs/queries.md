---
title: "集合式 SQL 思维：客户—订单—订单明细递进统计训练"
description: "用客户—订单—订单明细的递进统计训练集合式 SQL 思维：结果集与粒度、连接方向与行数膨胀、分组去重，以及 WHERE 与 HAVING 的过滤顺序。上下两篇合并为一页。"
tableOfContents:
  minHeadingLevel: 2
  maxHeadingLevel: 3
---

<!-- 本页由 scripts/sync-notes.mjs 从 notes/relational-db 的原文生成：只做格式转换，不改原文用词。请勿直接手改本文件。 -->

## 1. 引言

许多 SQL 统计错误并不是因为不会使用 `JOIN`、`GROUP BY` 或聚合函数，而是因为写查询之前没有明确两个前提：**最终结果中的一行代表什么，以及每个数字应当在哪个范围内计算**。同样一句“统计客户的订单数和金额”，可能指每个客户一行，也可能指每个订单一行；可能要求保留没有订单的客户，也可能只统计已有订单的客户；金额还可能因订单明细的一对多连接被重复累计。若这些口径没有先被说清，语法正确的查询也可能得到业务上错误的结果。集合式 SQL 思维的关键，正是把问题从“下一条记录该怎样处理”转换为“需要构造什么集合、以什么粒度输出、依据什么条件聚合”。

“客户—订单—订单明细”是训练这种思维的理想主线：一个客户可以有多张订单，一张订单可以有多条明细，天然包含一对多关系、空集、重复计数和不同统计层级。以逐行处理思路看，开发者容易先想到遍历客户、查找订单、再循环明细并累加；而集合式思路则要求把保留对象、连接关系、过滤范围和分组键作为整体来设计。本报告的中心判断是：**可靠统计不是聚合函数的简单组合，而是结果集、粒度与计算时点的共同约束**。因此，连接方向决定哪些主体会被保留，连接条件决定集合如何匹配，分组键决定指标归属，`WHERE` 与 `HAVING` 则分别约束进入分组的数据和分组后的结果。

围绕这一判断，报告将重点辨析几组容易混淆的概念。`INNER JOIN` 与 `LEFT JOIN` 的差别不只是“能否查出数据”，还关系到无订单客户是否出现在结果中，以及订单数、金额和空值应如何解释；一对多连接带来的行数膨胀，也不一定意味着连接写错，它可能只是明细粒度被展开，但若直接对订单级字段求和，就会形成重复统计。与此同时，`COUNT(*)`、`COUNT(列)` 与 `COUNT(DISTINCT ...)` 分别回答“有多少行”“有多少非空值”和“有多少不同取值”，不能互相替代。尤其在左连接后，未匹配侧产生的 `NULL` 既可能代表“没有对应实体”，也可能只是某列没有值，必须结合统计对象判断其含义。

过滤顺序则进一步决定指标口径。“先筛订单再汇总”是在限定参与计算的订单集合，例如只让满足条件的订单进入客户汇总；“先汇总再筛客户”则先形成完整的客户级指标，再依据订单数、总金额等聚合结果筛选客户。前者通常对应分组前的 `WHERE`，后者通常对应分组后的 `HAVING`。二者看似都能减少最终显示的数据，却改变了不同的对象：一个改变统计基数，一个改变输出成员。报告不会把这一区别停留在语法顺序上，而会通过结果核验展示条件放置位置如何影响客户是否保留、指标如何变化，以及何时需要把聚合放入子查询或公共表表达式后再处理。

全文将沿“结果集与粒度—连接与行数—聚合与空值—过滤时点—综合核验”的路线递进展开，主要覆盖以下维度：

- 先定义目标结果集及每行粒度，再选择表、连接和分组键；
- 用无订单客户、重复统计和去重计数案例检验连接与聚合口径；
- 对照“先筛订单再汇总”与“先汇总再筛客户”，明确 `WHERE` 和 `HAVING` 的边界；
- 以需求分析、示例 SQL、结果核验、易错点和练习形成可复用的训练闭环。

案例默认采用通用标准 SQL，并以小规模、可手工推演的客户—订单—订单明细数据核验结果；涉及不同数据库在空值比较、日期处理或查询写法上的差异时，将以语义和统计口径为主，而不依赖特定方言。最终要沉淀的不是若干固定查询模板，而是一条可检查的解题路径：**先确定结果集与粒度，再设计连接，明确过滤发生的阶段，最后选择分组与聚合方式，并用行数、空集和重复值场景反向验证。**

## 2. 结果集与粒度先行

集合式 SQL 的第一项工作，不是决定“先循环客户还是先循环订单”，而是把目标结果集定义清楚：**一行代表什么业务对象，哪些对象必须保留，以及连接后同一对象会出现几次**。在本章的“客户—订单—订单明细”数据中，同样使用三张表，可以分别得到客户粒度、订单粒度、明细粒度，甚至“客户×订单×明细”的物理行粒度；它们的行数、金额合计和去重规则并不相同。若不先确定粒度，后续即使连接条件、聚合函数各自没有语法错误，也可能得到口径错误的结果。

本章采用如下小数据集。`customers.customer_id`、`orders.order_id`、`order_details.line_id` 分别是主键；`orders.customer_id` 与 `order_details.order_id` 是可空外键。`order_amount` 是**订单头金额**，不能理解为每条明细的金额。

| customers |  |  |
|---|---|---|
| customer_id | customer_name | region |
| C01 | 安娜 | 华东 |
| C02 | 博文 | 华北 |
| C03 | 陈晨 | NULL |
| C04 | 丁宁 | 华南 |

| orders |  |  |  |
|---|---|---|---:|
| order_id | customer_id | order_date | order_amount |
| O01 | C01 | 2025-01-05 | 100 |
| O02 | C01 | 2025-01-08 | 200 |
| O03 | C03 | 2025-01-09 | 300 |
| O04 | NULL | 2025-01-10 | 400 |

| order_details |  |  |  |
|---|---|---|---:|
| line_id | order_id | product_id | quantity |
| D01 | O01 | P01 | 2 |
| D02 | O01 | P02 | 1 |
| D03 | O01 | P02 | 1 |
| D04 | O02 | P01 | 3 |
| D05 | O03 | P03 | 2 |
| D06 | NULL | P01 | 1 |

这组数据刻意同时包含无订单客户 C02、C04，未分配客户的订单 O04，以及未分配订单的明细 D06。C01 有两笔订单，O01 又有三条明细，可连续观察一对多连接造成的重复。D02、D03 除主键外业务字段相同，用来提醒：**连接不会自动去重**；它们究竟是合法拆行还是脏数据，需要另行依据业务规则判断，不能仅凭字段相同就删除。

### 2.1 从逐行处理到结果集声明

若采用逐行思路，“列出客户及其订单，并保留无订单客户”可能写成以下伪代码：

```text
for 每位客户 c:
    found = false
    for 每笔订单 o:
        若 o.customer_id = c.customer_id:
            输出(c, o)
            found = true
    若 found = false:
        输出(c, NULL)
```

这里的 `found` 分支实际上是在手工模拟外连接；若目标改为订单明细，还要再嵌套一层明细循环。集合式写法则直接声明所需整组行：

```sql showLineNumbers
SELECT c.customer_id, c.customer_name, o.order_id, o.order_amount
FROM customers AS c
LEFT JOIN orders AS o
    ON o.customer_id = c.customer_id;
```

两种思路可用于核对结果，但应区分**逻辑结果集**与**物理执行算法**：声明集合关系，并不意味着数据库内部绝不会采用嵌套循环，也不能据此笼统保证 SQL 一定比逐行程序快。SQL Server 相关讨论将集合式查询与游标式逐行处理相对照，并把集合式处理描述为数据库更擅长的工作方式；这可作为思维转换的背景，而不是脱离数据量、索引和执行计划的性能定律。[CIT-1-02]

PostgreSQL 教程对连接的定义也强调按表达式配对不同表中的行。其示例中，`weather` 与 `cities` 内连接只返回匹配的 San Francisco 两行，Hayward 因右表无匹配而被忽略；改成左外连接后，Hayward 被保留，右表城市列以 NULL 填充。教程还建议显式列出输出列，避免 `SELECT *` 拼接出重复的城市名列。[CIT-1-01]

### 2.2 保留总体与连接方向：同三张表可以得到不同答案

连接方向首先回答“谁不能因为无匹配而消失”。在本数据集中，客户到订单的内连接得到 3 行：C01 对应 O01、O02，C03 对应 O03；以客户为左表做左连接得到 5 行，额外保留 C02、C04。若反过来以订单为左表连接客户，则得到 4 行，并保留客户字段为 NULL 的 O04。[CIT-1-03]

| 查询目标 | 合适的保留总体 | 本例连接结果 | 业务含义 |
|---|---|---:|---|
| 只分析已匹配的客户订单 | 双方匹配记录 | 客户—订单 `INNER JOIN`：3 行 | C02、C04 与 O04 均不进入结果 |
| 全部客户的订单覆盖情况 | 全部客户 | 客户 `LEFT JOIN` 订单：5 行 | C02、C04 各保留一行 |
| 全部订单的客户归属 | 全部订单 | 订单 `LEFT JOIN` 客户：4 行 | O04 保留，客户列为 NULL |
| 全部客户及其订单明细 | 全部客户 | 三表连续左连接：7 行 | 匹配明细 5 行，加 C02、C04 各 1 行 |

三表内连接则只得到 5 行：O01 的 D01、D02、D03，O02 的 D04，以及 O03 的 D05。O04 因未分配客户而消失，D06 因未分配订单也不进入该结果。[CIT-1-03] 因此，“用了三表连接”并不是充分的需求描述；还必须说明保留总体，否则无订单客户、孤儿订单和孤儿明细会在不知不觉中被排除。

查找无订单客户时，以下两种写法在本例均返回 C02 博文、C04 丁宁两位客户：[CIT-1-03]

```sql showLineNumbers
-- 写法一：保留全部客户，再识别未匹配的订单侧
SELECT c.customer_id, c.customer_name
FROM customers AS c
LEFT JOIN orders AS o
    ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL;

-- 写法二：直接声明“不存在匹配订单”
SELECT c.customer_id, c.customer_name
FROM customers AS c
WHERE NOT EXISTS (
    SELECT 1
    FROM orders AS o
    WHERE o.customer_id = c.customer_id
);
```

这里使用 `o.order_id IS NULL` 是因为 `order_id` 为订单主键，匹配成功时不会为 NULL；若随意选择一个可空的非键列，就可能把“已匹配但该列为空”误判为无订单。普通等值比较也不能代替空值判断：PostgreSQL 文档指出，任一输入为 NULL 时，`=`、`<>` 等普通比较返回 NULL（unknown），所以不应写 `expression = NULL`，而应使用 `IS NULL` 或 `IS NOT NULL`。[CIT-1-04]

### 2.3 一对多连接：结果行数不等于业务实体数

“保留所有客户”并不推出“每位客户恰好一行”。左连接保证的是左表每行至少输出一次；若右表有多条匹配，左表该行会重复出现。PostgreSQL 教程对外连接的说明与本例观察一致：未匹配侧以 NULL 补列，而一对多匹配则展开为多行。[CIT-1-01][CIT-1-03]

以订单到明细的左连接为例，本例得到 6 行：O01 展开为 D01、D02、D03，O02 对应 D04，O03 对应 D05，O04 因无匹配明细保留一个 NULL 明细行。[CIT-1-03]

```sql showLineNumbers
SELECT o.order_id, o.order_amount, d.line_id, d.product_id, d.quantity
FROM orders AS o
LEFT JOIN order_details AS d
    ON d.order_id = o.order_id;
```

此时结果粒度已经从“订单”变为“订单—明细组合”。O01 的订单头金额 100 会在三行中重复，O02 的 200 仍只出现一次，O03 的 300 出现一次，O04 的 400 也保留一次。若直接对连接结果的 `order_amount` 求和，就会得到 $100\times3+200+300+400=1200$，而订单表原始金额合计实际为 1000，其中已分配客户的 O01、O02、O03 合计为 600。[CIT-1-03] 这 200 的差额并非新增销售额，而是 O01 的订单头金额被重复计算两次。

同样的风险也出现在客户粒度。三表左连接中，C01 因两笔订单、共四条匹配明细而出现 4 行，C03 出现 1 行，C02 与 C04 各因无匹配保留 1 行。若把 `COUNT(*)` 当成订单数，C01 会被计成 4，而实际只有 2 笔订单；若把连接行上的订单金额直接相加，也会把 O01 的 100 重复三次。由此可见，**行数膨胀本身不是错误**：若目标就是明细清单，5 条已匹配明细行完全正确；错误发生在把明细粒度的物理行，直接解释为客户数、订单数或订单头金额。

### 2.4 先声明统计口径，再写聚合

在编写 `COUNT`、`SUM` 之前，应把需求改写成可核验的句子。例如：

- “有多少位客户”是在数客户实体，应以客户表或去重后的客户键为基础。
- “每位客户有多少笔订单”是在每个客户分组内数不同订单，而不是数连接后的明细行。
- “订单总金额是多少”是在汇总订单头，每笔订单只能贡献一次。
- “每个订单有多少条明细”才以订单—明细结果为输入，并按订单分组。

若必须在三表连接结果上统计每位客户的订单数，可使用去重计数，并显式处理无订单客户：

```sql showLineNumbers
SELECT
    c.customer_id,
    c.customer_name,
    COUNT(DISTINCT o.order_id) AS order_count
FROM customers AS c
LEFT JOIN orders AS o
    ON o.customer_id = c.customer_id
LEFT JOIN order_details AS d
    ON d.order_id = o.order_id
GROUP BY c.customer_id, c.customer_name
ORDER BY c.customer_id;
```

本例预期为：安娜 2、博文 0、陈晨 1、丁宁 0。这里 `COUNT(DISTINCT o.order_id)` 修正的是订单实体被明细展开后的重复，并不表示它可以普遍修复所有错误连接；若连接条件本身错误，去重可能掩盖问题，而不是恢复正确口径。金额也不宜通过 `SUM(DISTINCT o.order_amount)` 去重，因为两笔不同订单完全可能金额相同。更稳妥的做法是先保持订单粒度，再汇总：

```sql showLineNumbers
SELECT COALESCE(SUM(o.order_amount), 0) AS assigned_order_amount
FROM customers AS c
JOIN orders AS o
    ON o.customer_id = c.customer_id;
```

该查询不连接明细表，订单头不会展开，本例结果为 600。若需求是“全部订单金额”，则不应从客户内连接出发，因为 O04 会被排除；直接汇总订单表才得到 1000。[CIT-1-03] 这两个数字都正确，但回答的是不同问题。

### 2.5 可执行的解题框架与结果核验

面对后续递进统计，可固定采用以下顺序：

1. **写结果行定义**：例如“每位客户一行”“每笔订单一行”或“每条订单明细一行”，并列出目标主键。
2. **写保留总体**：明确是否包含无订单客户、无明细订单、未分配客户的订单及未分配订单的明细。
3. **选择连接方向与条件**：用外键等值条件连接，检查可空键；需要保留未匹配行时使用外连接，而不是事后补造记录。
4. **预测基数变化**：在每一对多连接前问“右侧最多可能匹配几行”，预测哪些左表实体会重复。
5. **最后确定过滤、分组和聚合**：分组键必须与结果行定义一致；聚合输入必须与被统计实体处于相容粒度。
6. **用边界行核验**：至少检查 C01 的多订单多明细、C02/C04 的无订单、O04 的空客户以及 D06 的空订单。

本章最关键的反例是：同一个“三表左连接”既能支撑明细清单，也能通过去重计数回答客户订单数，却不能不加处理地承担订单头金额汇总。连接 SQL 的文本相似，并不代表统计口径相同。先确定结果集与粒度，再连接、过滤、分组和聚合，才能把“语句能运行”推进到“结果可解释、合计可核对”。

## 3. 连接方向、无订单客户与行数膨胀

连接的本质，是按给定条件把两张表的行配成一个新的结果集，而不是“把右表字段补到左表”这么简单。写连接查询前，应先明确三个口径：**结果中的一行代表客户、订单还是明细；必须保留哪一侧的全部行；一个键在另一侧可能匹配几行**。PostgreSQL 教程将连接描述为同时访问多个表、并按表达式配对行；其示例中，`weather.city = cities.name` 的内连接只输出 San Francisco 的两行，没有匹配城市的 Hayward 被排除。[CIT-1-01]

本章沿用前述 4 位客户、4 笔订单、6 条明细的数据。这里最容易混淆的不是 `INNER` 与 `LEFT` 的关键字，而是**保留总体**与**结果粒度**：前者决定哪些实体会消失，后者决定一个实体会出现多少行。

### 3.1 内连接只保留匹配行，连接条件决定配对范围

若需求是“查看已有订单及其客户”，结果粒度是一行一笔已匹配订单，可写：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       o.order_id,
       o.order_date,
       o.order_amount
FROM customers AS c
INNER JOIN orders AS o
       ON o.customer_id = c.customer_id
ORDER BY o.order_id;
```

结果只有 3 行：`C01—O01`、`C01—O02`、`C03—O03`。C02、C04 没有订单，因而不出现；O04 的 `customer_id` 为 NULL，也没有匹配客户。这里的“3 行”不是客户数，而是**匹配后的客户—订单组合数**；C01 出现两次完全正确，因为当前一行代表一笔订单，而不是一位客户。[CIT-1-03]

`ON o.customer_id = c.customer_id` 是配对规则，不应被省略或随意替换。旧式写法 `FROM customers c, orders o WHERE o.customer_id = c.customer_id` 在双方匹配时可得到相同的内连接结果，但显式 `JOIN ... ON ...` 能把“如何配对”与“还要筛掉哪些行”分开表达，也更不容易在增加表时漏写连接条件。PostgreSQL 教程同样指出，旧式逗号连接与显式 `JOIN/ON` 在其示例中结果相同。[CIT-1-01]

还应避免两个常见误读：

- **列名相同不等于应该连接。** 应连接客户键与客户外键，而不是名称、日期等碰巧相同的值。
- **连接不会自动按业务实体去重。** D02、D03 除 `line_id` 外业务字段相同，仍是两条明细；连接和 `SELECT` 不会因为其他列相同就合并它们。

另外，`SELECT *` 会把两侧列都拼接出来，可能同时出现两个含义相近的键列或名称列。教学与业务查询都应显式列出输出字段，既让结果粒度可检查，也避免把右表的 NULL 键误当成左表主键。PostgreSQL 的连接教程也特别建议不要依赖 `SELECT *` 的整行拼接。[CIT-1-01]

### 3.2 LEFT JOIN 的方向：保留左表，而不是“多显示一些数据”

若需求改为“列出所有客户，有订单则显示订单，没有订单也要保留客户”，保留总体就变成全部客户：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       o.order_id,
       o.order_amount
FROM customers AS c
LEFT JOIN orders AS o
       ON o.customer_id = c.customer_id
ORDER BY c.customer_id, o.order_id;
```

结果为 5 行：内连接的 3 行，加上 C02、C04 各一行；后两行的 `order_id`、`order_amount` 等右表列为 NULL。左外连接保证左表每一行至少输出一次，右表没有匹配行时用 NULL 填充右表列。PostgreSQL 教程中的同类示例也由 2 行内连接结果增至 3 行左连接结果，并为未匹配的 Hayward 保留一行、将城市侧列填为 NULL。[CIT-1-01]

因此，`LEFT JOIN` 的方向必须结合业务问题理解：

| 写法与保留总体 | 本数据的结果 | 能直接回答的问题 | 不能直接推断的结论 |
|---|---:|---|---|
| `customers LEFT JOIN orders` | 5 行 | 每位客户有哪些订单；哪些客户没有订单 | 不能据此保留未分配客户的 O04 |
| `orders LEFT JOIN customers` | 4 行 | 每笔订单属于哪位客户；哪些订单没有客户 | 不能据此保留无订单客户 C02、C04 |
| `customers INNER JOIN orders` | 3 行 | 已匹配的客户—订单组合 | 未出现不代表客户或订单在基表中不存在 |

反向“订单—客户”左连接的 4 行中，O01、O02 属于安娜，O03 属于陈晨，O04 因客户字段为 NULL 而保留一笔订单行，客户侧列为 NULL。[CIT-1-03] 可见，**交换左右表会改变保留总体，不是单纯改变列的显示顺序**。若既要保留所有客户又要保留所有订单，则属于另一种结果集定义，不能用任意一个方向的 `LEFT JOIN` 代替。

连接条件中的 NULL 也解释了 O04 为何不能通过普通等值条件匹配到客户：普通比较运算符在任一输入为 NULL 时返回 NULL（unknown），而不是 true 或 false，所以不要把 `= NULL` 当作空值判断；判断空值应使用 `IS NULL` 或 `IS NOT NULL`。[CIT-1-04]

### 3.3 无订单客户：用右表键判空，或用 NOT EXISTS 表达存在性

在上述客户左连接之后，筛选无订单客户可写为：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name
FROM customers AS c
LEFT JOIN orders AS o
       ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL
ORDER BY c.customer_id;
```

结果为 C02 博文、C04 丁宁，共 2 位。[CIT-1-03] 这里判空的是 `o.order_id`，而不是 `o.customer_id`：前者是订单主键，匹配成功时应有值；后者在本例中本来就是可空外键，用它判空会把“匹配规则是否成立”与“业务字段是否为空”混在一起。若某笔订单确实匹配到客户，其 `order_id` 不会因为是外连接而变成 NULL。

同样的需求也可以直接写成存在性判断：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name
FROM customers AS c
WHERE NOT EXISTS (
    SELECT 1
    FROM orders AS o
    WHERE o.customer_id = c.customer_id
)
ORDER BY c.customer_id;
```

两种写法在本数据上都返回 C02、C04。[CIT-1-03] 它们的表达重点不同：`LEFT JOIN ... IS NULL` 先构造“所有客户及其订单”的结果，再留下没有匹配订单的行；`NOT EXISTS` 直接声明“不存在满足条件的订单”。当最终只需要每位无订单客户一行时，后者不会先把有多笔订单的客户展开，再考虑如何收回客户粒度。

一个高风险错误是把右表过滤条件放错位置。例如：

```sql showLineNumbers
-- 保留所有客户，只连接 2025-01-08 及以后的订单
SELECT c.customer_id, c.customer_name, o.order_id
FROM customers AS c
LEFT JOIN orders AS o
       ON o.customer_id = c.customer_id
      AND o.order_date >= DATE '2025-01-08';
```

`ON` 中的日期条件限制的是“哪些订单可以参与匹配”，无合格订单的客户仍以 NULL 行保留。若把同一条件移到 `WHERE`，它会进一步过滤连接后的结果，并排除 `o.order_date` 为 NULL 的无订单客户行，使查询不再保留所有客户。两者没有绝对优劣，关键是它们回答的是不同问题。

### 3.4 一对多连接会展开行，展开本身不是重复数据

把订单明细接入后，行数变化最能检验是否真正理解了粒度：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       o.order_id,
       d.line_id,
       d.product_id,
       d.quantity
FROM customers AS c
INNER JOIN orders AS o
       ON o.customer_id = c.customer_id
INNER JOIN order_details AS d
       ON d.order_id = o.order_id
ORDER BY o.order_id, d.line_id;
```

三表内连接得到 5 行：O01 展开为 D01、D02、D03 三行，O02 展开为 D04 一行，O03 展开为 D05 一行。O04 没有客户，D06 没有订单，均不进入该内连接结果。[CIT-1-03]

若改成从客户出发的连续左连接：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       o.order_id,
       d.line_id
FROM customers AS c
LEFT JOIN orders AS o
       ON o.customer_id = c.customer_id
LEFT JOIN order_details AS d
       ON d.order_id = o.order_id
ORDER BY c.customer_id, o.order_id, d.line_id;
```

则得到 7 行：上述 5 条明细组合，加上 C02、C04 各一条空订单、空明细行。[CIT-1-03] 这里并没有把 4 位客户“变成 7 位客户”，而是把结果粒度改成了**客户—订单—明细组合**。C01 的 4 行对应两笔订单下的四条明细，C03 的 1 行对应一笔订单下的一条明细；这正是原始核验元组中 C01 的 `(4,4,2,500)` 与 C03 的 `(1,1,1,300)` 所展示的前两项：连接行数与明细行数分别为 4、4 和 1、1，而订单数分别为 2 和 1。[CIT-1-03]

订单—明细左连接则保留全部 4 笔订单，得到 6 行：O01 三行、O02 一行、O03 一行、O04 一行且明细侧为 NULL。D06 因 `order_id` 为 NULL，不会凭普通等值条件挂到 O04 上。[CIT-1-03]

```mermaid
flowchart LR
    C["客户：4 行"] -->|"INNER：仅匹配订单"| CO["客户—订单：3 行"]
    C -->|"LEFT：保留全部客户"| CLO["客户—订单：5 行"]
    CO -->|"再 INNER 明细：一行一明细"| COD["三表组合：5 行"]
    CLO -->|"再 LEFT 明细：保留无订单客户"| CLD["三表组合：7 行"]
```

### 3.5 行数膨胀如何演变成重复统计

“膨胀”指同一上层实体因匹配多条下层记录而重复出现；它不一定意味着基表有脏数据，却会让不合适的聚合口径产生错误。订单头金额 `order_amount` 存在订单表上，接入明细后，O01 的 100 会在三行中各出现一次，O02 的 200 出现一次，O03 的 300 出现一次。若直接对三表内连接结果求和：

```sql showLineNumbers
-- 错误口径：把订单头金额按明细行重复累加
SELECT c.customer_id,
       SUM(o.order_amount) AS repeated_order_amount
FROM customers AS c
JOIN orders AS o
  ON o.customer_id = c.customer_id
JOIN order_details AS d
  ON d.order_id = o.order_id
GROUP BY c.customer_id;
```

C01 会得到 `100 + 100 + 100 + 200 = 500`，C03 得到 300；但按订单头汇总，C01 实际应为 `100 + 200 = 300`。核验元组中 C01 的末项 500、C03 的末项 300，正对应这种按客户观察时的金额差异。[CIT-1-03]

同样，若目标是订单数，`COUNT(o.order_id)` 在三表明细粒度上会把 O01 计三次，应对非空订单键使用 `COUNT(DISTINCT o.order_id)`；若目标是明细数，则 `COUNT(d.line_id)` 才是与行粒度一致的口径。订单表本身的全部金额合计为 1000，已分配客户的订单金额合计为 600；这两个数字可作为汇总是否被连接放大的独立校验锚点。[CIT-1-03]

更稳妥的做法是**先在原生粒度聚合，再连接到需要展示的实体**。例如先按客户汇总订单头金额：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       COALESCE(s.order_cnt, 0) AS order_cnt,
       COALESCE(s.order_amount, 0) AS order_amount
FROM customers AS c
LEFT JOIN (
    SELECT o.customer_id,
           COUNT(*) AS order_cnt,
           SUM(o.order_amount) AS order_amount
    FROM orders AS o
    GROUP BY o.customer_id
) AS s
  ON s.customer_id = c.customer_id
ORDER BY c.customer_id;
```

子查询一行对应一个非 NULL 的 `customer_id`，再连接客户时不会把订单金额按明细复制。O04 的客户键为 NULL，不会归入任何已存在客户；它是否应进入“全部订单金额”，要由保留总体另行决定，不能默默算到某位客户名下。

### 3.6 结果核验与易错点

核验连接查询时，不应只看 SQL 能否执行，而应按下面的顺序检查结果集：

1. **先看基表行数与键。** 本例客户 4、订单 4、明细 6；确认哪些键可空、哪些键唯一。
2. **再看保留总体。** 客户内连接订单为 3 行，客户左连接订单为 5 行，订单左连接客户为 4 行；每个数字都对应一种业务口径。[CIT-1-03]
3. **再看展开倍数。** O01 有三条明细，所以订单头字段出现三次；C02、C04 的 NULL 行是外连接保留行，不是真实订单或明细。
4. **最后核对聚合。** 明细行数、非空订单键计数、不同订单数、订单头金额分别回答不同问题，不能共用一个 `COUNT(*)` 或 `SUM` 代替。

最常见的失误包括：把 `LEFT JOIN` 理解成固定的“主表”概念而不检查表的书写方向；用 `= NULL` 判断无匹配；在客户粒度需求中直接对明细展开结果 `COUNT(*)`；把订单头金额在明细行上求和；以及看到重复的客户名、订单号就加 `DISTINCT`。最后一种做法可能暂时隐藏重复行，却无法修复错误的金额累加，也可能把 D02、D03 这类合法独立明细误合并。正确顺序仍是：**先定义结果行和保留总体，再选择连接方向与条件，最后按该粒度选择聚合口径。**

**练习。** 分别写出“所有订单及其客户，包括无客户订单”“所有客户及其明细数，无订单客户显示 0”“只统计有明细的订单金额”三个查询，并在执行前预测结果行数。重点说明：每个查询的一行代表什么、O04 与 D06 是否应保留、订单金额应在哪个粒度求和。

## 4. 分组粒度、去重计数与 NULL

分组统计最容易出错的地方，不是不会写 `GROUP BY`，而是没有区分**输入行粒度**、**输出分组粒度**和**指标口径**。在“客户—订单—订单明细”连接结果中，一行通常代表“某订单的一条明细”，而不是一个客户或一笔订单。`GROUP BY customer_id` 只决定最终每个客户输出一行，并不会把连接过程中重复出现的订单自动恢复成“一笔订单一行”。因此，`COUNT(*)` 统计的是连接后的行数，`SUM(o.order_amount)` 累加的也是订单金额在各行中的重复出现值。

更稳妥的解题顺序是：先明确一行代表客户、订单还是订单明细，再判断指标应直接计数、按键去重，还是先把数据预聚合到合适粒度。聚合表达式本身也是对查询选中的一组行求值；除另有说明外，内建聚合通常忽略 NULL 输入，而 `count(*)`、`count(列)` 和 `count(DISTINCT 列)` 分别对应不同的统计对象。[CIT-2-01]

### 4.1 先固定粒度：客户分组不等于订单去重

以下数据集用于本节核验。它与前面的连接案例一致：C01 安娜有 O01、O02 两笔订单，金额分别为 100、200；C03 陈晨有 O03，金额 300；C02 博文和 C04 丁宁没有订单；O04 金额 400，但 `customer_id` 为 NULL。O01 有 D01、D02、D03 三条明细，O02 有 D04，O03 有 D05，D06 的 `order_id` 为 NULL。[CIT-1-03]

假设需求是“保留所有客户，统计每位客户的订单数、订单金额和明细行数”。如果把三张表直接左连接，再按客户分组：

```sql showLineNumbers
SELECT
    c.customer_id,
    c.customer_name,
    COUNT(*) AS joined_rows,
    COUNT(o.order_id) AS wrong_order_count,
    SUM(o.order_amount) AS wrong_consumption
FROM customers AS c
LEFT JOIN orders AS o
    ON o.customer_id = c.customer_id
LEFT JOIN order_details AS d
    ON d.order_id = o.order_id
GROUP BY c.customer_id, c.customer_name;
```

对 C01 而言，连接输入共有四行：O01 因三条明细出现三次，O02 因一条明细出现一次。因此 `COUNT(*)` 和 `COUNT(o.order_id)` 都是 4，`SUM(o.order_amount)` 则把 100 加了三次、200 加了一次，得到 500；正确业务结果应是 2 笔订单、300 元。C03 只有一笔订单和一条明细，所以错误查询暂时得到 1 行、1 单、300 元，看起来“没有问题”，但这只是基数为 1 时恰好没有暴露重复。[CIT-1-03]

无订单客户又展示了另一种情况。左连接会为 C02、C04 各保留一行，其订单和明细列均为 NULL，所以 `COUNT(*)` 为 1，而 `COUNT(o.order_id)` 为 0。这里的 1 表示“连接结果中有一行”，并不表示“客户有一笔订单”。左外连接保证左表每行至少输出一次，右表没有匹配时用 NULL 填充右表列，这正是两种计数产生差异的来源。[CIT-1-01]

| 统计写法 | 在客户—订单—明细连接行上的实际含义 | 能否直接作为客户订单数 |
|---|---|---|
| `COUNT(*)` | 每个客户的连接结果行数；无订单客户也为 1 | 否 |
| `COUNT(o.order_id)` | 非 NULL 订单编号出现的次数；订单会随明细重复 | 通常否 |
| `COUNT(DISTINCT o.order_id)` | 不同非 NULL 订单编号的个数 | 可以，前提是订单键确实唯一 |
| `SUM(o.order_amount)` | 订单头金额在连接行中的累计值 | 通常否 |
| `SUM(d.quantity)` | 明细数量之和，不受订单头金额重复口径影响 | 是明细指标，不是订单指标 |

这组对照也说明，不能仅凭某个客户的结果正确就认定 SQL 正确。只有一条明细的订单、没有重复金额的订单，都可能掩盖粒度错误；核验时应专门选择“一单多明细”“多单同金额”和“无匹配行”三类样本。

### 4.2 `COUNT(*)`、`COUNT(列)` 与 `COUNT(DISTINCT)` 的口径

三者的差别可以概括为：**数行、数非 NULL 值、数不同的非 NULL 值**。PostgreSQL 文档对聚合表达式的定义与此一致：`count(*)` 返回全部输入行数，`count(f1)` 返回 `f1` 非 NULL 的行数，`count(DISTINCT f1)` 返回不同非 NULL 值的个数；普通 `ALL` 是默认形式，`DISTINCT` 按表达式的不同值进行聚合。[CIT-2-01]

在本节数据上，可以分别观察三种典型用途。

**第一，订单数应去重，明细行数不应去重。** 在明细连接行上，若只统计订单数，可以使用：

```sql showLineNumbers
SELECT
    c.customer_id,
    c.customer_name,
    COUNT(DISTINCT o.order_id) AS order_count,
    COUNT(d.line_id) AS detail_line_count
FROM customers AS c
LEFT JOIN orders AS o
    ON o.customer_id = c.customer_id
LEFT JOIN order_details AS d
    ON d.order_id = o.order_id
GROUP BY c.customer_id, c.customer_name;
```

C01 的结果为 2 笔订单、4 条明细，C03 为 1 笔订单、1 条明细，C02 和 C04 均为 0、0。这里 `COUNT(d.line_id)` 使用非 NULL 的明细主键，而不是 `COUNT(*)`，否则无订单客户保留的一行会被误计为一条明细。

D02、D03 虽然 `order_id`、`product_id` 和 `quantity` 相同，但 `line_id` 分别为 D02、D03，所以它们是两条输入记录。连接和计数不会因为业务字段相同就自动合并它们；若业务认定这是重复数据，需要另行制定去重规则，不能指望 `GROUP BY customer_id` 顺带处理。[CIT-1-03]

**第二，`DISTINCT` 去重的是值，不一定是业务实体。** `COUNT(DISTINCT o.order_id)` 之所以适合订单数，是因为 `order_id` 唯一标识订单。若改成 `COUNT(DISTINCT o.order_amount)`，统计的是“不同金额有几个”，不是“有几笔订单”。同理，下面这种修正常常是错误方向：

```sql showLineNumbers
SUM(DISTINCT o.order_amount)
```

它既不能消除订单随明细产生的重复，又会把不同订单的相同金额合并。独立核验示例中，阿岚的订单 101、102 金额都为 100，每单各有两条明细；直接汇总得到 4 单、400 元，`COUNT(DISTINCT order_id)` 可把订单数修为 2，而 `SUM(DISTINCT total_amount)` 只得到 100，正确消费额仍应为 200。小梅的订单 103 金额 50，小陆无订单；小陆的左连接保留行使 `COUNT(*)` 为 1，但订单计数为 0、金额求和为 NULL。[CIT-2-03]

**第三，NULL 会影响分母和平均值。** 在订单表自身的 NULL 对照中，`COUNT(*)=3`、`COUNT(customer_id)=3`、`COUNT(DISTINCT customer_id)=2`、`COUNT(DISTINCT total_amount)=2`，体现了 `COUNT(列)` 忽略 NULL，而 `DISTINCT` 在非 NULL 值上去重。[CIT-2-03] 因而计算“每单平均金额”时，`SUM(order_amount) / COUNT(*)` 与 `SUM(order_amount) / COUNT(order_id)` 在订单键可空或外连接保留空行时可能采用不同分母。报表中应明确分母是连接行、非空订单记录，还是去重后的订单实体，而不是只写“平均订单数”。

### 4.3 NULL 不只是“不计数”：空集、补零与比较陷阱

聚合中的 NULL 至少要区分三种语义：

- **列值为 NULL**：例如外连接无匹配客户的 `o.order_id`，`COUNT(o.order_id)` 不统计它。
- **整组没有任何输入行**：例如对空订单表直接求和，不能把结果想当然地当作 0；是否补零应由报表口径决定。
- **未知或不可比较**：普通等值比较遇 NULL 不会按通常的 true/false 处理，不能靠 `= NULL` 找出空值。

PostgreSQL 当前文档明确指出，普通比较运算符在任一输入为 NULL 时返回 NULL，即 unknown，而非 true 或 false；例如 `7 = NULL` 和 `7 <> NULL` 均为 NULL。因此判断空值应使用 `IS NULL` 或 `IS NOT NULL`，而不是 `expression = NULL`。[CIT-1-04]

对无订单客户，`COUNT(o.order_id)` 自然得到 0，但 `SUM(o.order_amount)` 可能得到 NULL。若报表要求“没有订单就显示 0”，可以在最终输出层显式补零：

```sql showLineNumbers
COALESCE(SUM(o.order_amount), 0) AS consumption
```

这里的 `COALESCE` 只是把“无金额可汇总”的展示结果转换成 0，并不证明该客户发生过金额为 0 的订单。若业务需要区分“无订单”“订单金额未知”和“订单金额确为 0”，就不应一律补零，而应同时保留订单数或状态字段。

同理，`COUNT(DISTINCT customer_id)` 不会把 NULL 当成一个匿名客户。O04 的 `customer_id` 为 NULL，因此它仍是一笔订单，却不会进入任何已知客户的分组。若需求是“全部订单金额”，不能简单把各客户分组的金额相加后就认为覆盖了订单表；本数据订单总金额为 1000，已分配客户的订单金额合计只有 600，差额正是 O04 的 400。[CIT-1-03] 对这类未分配记录，应单独设置“未分配客户”类别，或在质量检查中报告其数量和金额。

### 4.4 重复统计的稳妥修正：先预聚合，再连接

`COUNT(DISTINCT)` 只修正计数，不会修复金额膨胀；`SUM(DISTINCT)` 又会误合同值订单。需要同时统计订单头指标和明细指标时，更稳妥的办法是**先把明细预聚合成一行一订单，再连接订单和客户**。这样订单头金额只出现一次，明细汇总也不会丢失。

```sql showLineNumbers
WITH detail_per_order AS (
    SELECT
        d.order_id,
        COUNT(*) AS detail_line_count,
        SUM(d.quantity) AS detail_quantity
    FROM order_details AS d
    WHERE d.order_id IS NOT NULL
    GROUP BY d.order_id
)
SELECT
    c.customer_id,
    c.customer_name,
    COUNT(o.order_id) AS order_count,
    COALESCE(SUM(o.order_amount), 0) AS consumption,
    COALESCE(SUM(dp.detail_line_count), 0) AS detail_line_count,
    COALESCE(SUM(dp.detail_quantity), 0) AS detail_quantity
FROM customers AS c
LEFT JOIN orders AS o
    ON o.customer_id = c.customer_id
LEFT JOIN detail_per_order AS dp
    ON dp.order_id = o.order_id
GROUP BY c.customer_id, c.customer_name;
```

这段查询的关键不是 CTE 语法本身，而是 CTE 输出的粒度：`detail_per_order` 每个 `order_id` 至多一行。随后 `orders` 与它的连接不再增加订单行数，所以 `COUNT(o.order_id)` 可以直接统计订单数，`SUM(o.order_amount)` 也不会因明细而重复。独立示例采用同样的“先按订单汇总明细、再按客户汇总”的方案后，阿岚得到 2 单、消费额 200、明细合计 200，小梅得到 1 单、50/50，小陆得到 0 单并通过 `COALESCE` 显示 0/0。[CIT-2-03]

本数据的预期核心核验值如下：

| 客户 | 订单数 | 订单金额 | 明细行数 | 明细数量 |
|---|---:|---:|---:|---:|
| C01 安娜 | 2 | 300 | 4 | 7 |
| C03 陈晨 | 1 | 300 | 1 | 2 |
| C02 博文 | 0 | 0 | 0 | 0 |
| C04 丁宁 | 0 | 0 | 0 | 0 |

其中 C01 的明细数量为 D01 的 2、D02 的 1、D03 的 1、D04 的 3，合计 7。D06 因 `order_id` 为 NULL，不属于任何已连接订单；预聚合查询中的 `WHERE d.order_id IS NOT NULL` 明确把它排除在订单明细归属统计之外。如果需求改为“所有明细记录，包括未分配明细”，则应另做全量明细统计，不能要求这张按客户归属的报表自动覆盖它。

如果只需要订单数和订单金额，甚至不必连接明细表：

```sql showLineNumbers
SELECT
    c.customer_id,
    c.customer_name,
    COUNT(o.order_id) AS order_count,
    COALESCE(SUM(o.order_amount), 0) AS consumption
FROM customers AS c
LEFT JOIN orders AS o
    ON o.customer_id = c.customer_id
GROUP BY c.customer_id, c.customer_name;
```

这体现了一个实用原则：**不要为了让查询看起来完整而连接不需要的表**。每增加一层一对多连接，都要重新证明它不会改变既有指标的粒度。

### 4.5 结果核验与易错点清单

聚合结果应通过“手工推一行、反查一组、核对总量”来验证，而不是只看 SQL 能否执行。PostgreSQL 教程也区分了 `WHERE` 与 `HAVING`：`WHERE` 在分组聚合前筛选输入行，`HAVING` 在分组和聚合后筛选组；聚合函数不能放在决定聚合输入行的 `WHERE` 中。[CIT-2-02] 因而本节的去重和预聚合主要解决“输入行是否正确”，不能指望事后加一个 `HAVING` 就消除已经发生的重复累计。

建议按以下顺序检查：

1. **抽一个膨胀组**：对 C01 单独列出 `customer_id、order_id、line_id、order_amount`，确认 O01 出现三次、O02 出现一次，再解释每个聚合值如何产生。
2. **抽一个空匹配组**：对 C02 检查 `COUNT(*)=1`、`COUNT(o.order_id)=0`，确认没有把左连接保留行当成订单。
3. **抽同值不同实体**：用两笔金额相同的订单检验 `SUM(DISTINCT order_amount)`，证明它会把不同订单合并。
4. **核对未归属记录**：分别检查 O04 和 D06，说明它们是否应进入当前报表，避免客户分组合计被误当作全表合计。
5. **核对指标定义**：明确“明细行数”使用 `COUNT(d.line_id)`，“订单数”使用订单键，“订单金额”在一行一订单的粒度上求和。

最常见的错误可以归纳为四类：把 `GROUP BY customer_id` 当成自动去重；把 `COUNT(*)` 当成订单数；把 `SUM(DISTINCT 金额)` 当成重复统计的通用修复；把 NULL 一律补成 0 而丢失“无记录”和“金额未知”的区别。对应的修正不是背某一条 SQL，而是始终回答三个问题：**当前一行是什么、这个键是否唯一标识被统计实体、NULL 在该指标中代表什么。**

**练习**：以本数据为基础，新增一笔属于 C01、金额也是 100 的订单 O05，并给它两条明细；再新增一位无订单客户 C05。分别写出“客户订单数与订单金额”“客户订单数与明细数量”两个查询，并回答：为什么前者不需要连接明细？为什么后者不能只靠 `COUNT(DISTINCT)` 同时修好两个指标？最后比较 `COUNT(*)`、`COUNT(o.order_id)`、`COUNT(DISTINCT o.order_id)` 在 C01 和 C05 上的结果，并说明 O04、D06 是否被各项统计覆盖。

## 5. WHERE 与 HAVING 的过滤顺序

**判断标准不是“条件写在哪个子句更顺眼”，而是“这个条件应当作用于哪些行”。** `WHERE` 在分组、聚合之前筛选输入行，决定哪些数据有资格进入统计；`HAVING` 在分组和聚合之后筛选结果，决定哪些分组值得保留。PostgreSQL 官方教程用同一例子明确了这条边界：`WHERE temp_lo = max(temp_lo)` 无效，因为此时 `max(temp_lo)` 尚未形成；`HAVING max(temp_lo) < 40` 则合法，因为它筛选的是已经按城市聚合的结果。[CIT-2-02]

因此，“先筛订单再汇总”和“先汇总再筛客户”不是两种可随意互换的写法，而是两个不同问题：

- **先筛订单再汇总**：回答“符合某些订单条件的业务事实，汇总到客户后是多少”。被排除的订单既不影响订单数，也不影响金额、平均值等聚合结果。
- **先汇总再筛客户**：回答“客户整体达到某个统计标准后，保留哪些客户及其整体指标”。筛选依据是完整分组形成的聚合值，不能提前用 `WHERE` 代替。

### 5.1 执行阶段：过滤对象从输入行变为分组结果

可以把查询逻辑理解为一条逐步改变数据形态的流水线：

```mermaid
flowchart LR
    A["客户、订单、订单明细"] --> B["连接：确定输入行及其粒度"]
    B --> C["WHERE：筛选参与统计的输入行"]
    C --> D["GROUP BY：按客户等键形成分组"]
    D --> E["聚合：COUNT、SUM、AVG 等"]
    E --> F["HAVING：筛选分组结果"]
    F --> G["SELECT：输出客户级指标"]
```

这里最容易混淆的是**输出粒度**与**过滤时机**。即使最终都输出“一行一个客户”，`WHERE o.status = 'PAID'` 仍是在订单输入行上工作；`HAVING COUNT(o.order_id) >= 2` 则是在客户分组上工作。前者会缩小每个客户的统计总体，后者只决定整个客户分组是否出现。

聚合表达式也有明确的位置限制：它只能出现在 `SELECT` 结果列表或 `HAVING` 中，不能用于在聚合结果形成前逻辑求值的 `WHERE`。此外，若只需要在聚合内部保留部分输入行，PostgreSQL 等数据库还支持 `aggregate(...) FILTER (WHERE ...)`；它适合条件统计，但不应被误认为与 `HAVING` 等价。[CIT-2-01]

| 对照维度 | `WHERE`：分组前过滤 | `HAVING`：分组后过滤 |
|---|---|---|
| 作用对象 | 连接后、分组前的输入行 | 分组并完成聚合后的结果 |
| 典型问题 | 哪些订单参与统计 | 哪些客户达到统计门槛 |
| 常见条件 | 订单状态、日期、金额、明细类别 | 订单数、消费总额、平均订单金额 |
| 对指标的影响 | 同时改变分子、分母和统计总体 | 通常不改变已保留分组的指标值 |
| 能否引用聚合结果 | 不能，如 `WHERE SUM(...) > 100` 不成立 | 可以，如 `HAVING SUM(...) > 100` |
| 空分组处理 | 可能使某些客户没有任何输入行 | 可进一步排除聚合后不达标的客户 |

### 5.2 案例一：先筛订单再汇总——只统计已支付订单

需求是：**统计每位客户的已支付订单数和已支付消费额，并保留没有已支付订单的客户。** 这里“已支付”是订单进入统计的资格，因此应放在分组前处理。

沿用本章数据集：阿岚有订单 101、102，金额均为 100；小梅有订单 103，金额 50；小陆没有订单。[CIT-2-03] 为使过滤案例可精确核验，补充设定 101、103 为 `PAID`，102 为 `CANCELLED`。若只统计订单头指标，不必连接订单明细：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       COUNT(o.order_id) AS paid_order_count,
       COALESCE(SUM(o.total_amount), 0) AS paid_consumption
FROM customers c
LEFT JOIN orders o
       ON o.customer_id = c.customer_id
      AND o.status = 'PAID'
GROUP BY c.customer_id, c.customer_name;
```

预期结果为：阿岚 1 单、100 元，小梅 1 单、50 元，小陆 0 单、0 元。这里把状态条件放在 `LEFT JOIN` 的 `ON` 中，是为了只筛选右表订单的匹配资格，同时保留左表客户。若改写成下面的形式，语义就会变化：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       COUNT(o.order_id) AS paid_order_count,
       COALESCE(SUM(o.total_amount), 0) AS paid_consumption
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
WHERE o.status = 'PAID'
GROUP BY c.customer_id, c.customer_name;
```

小陆在左连接后本有一行，其 `o.status` 为 `NULL`；`NULL = 'PAID'` 的结果不是 `TRUE`，该行会被 `WHERE` 排除。因此，这个版本不再满足“保留没有已支付订单的客户”。同理，阿岚的已取消订单不会进入统计，而不是先被汇总后再从客户结果中扣除。

如果业务需求改为“只输出至少有一笔已支付订单的客户”，那么内连接加 `WHERE` 更直接：

```sql showLineNumbers
SELECT o.customer_id,
       COUNT(*) AS paid_order_count,
       SUM(o.total_amount) AS paid_consumption
FROM orders o
WHERE o.status = 'PAID'
GROUP BY o.customer_id;
```

此时结果只含阿岚和小梅，小陆不出现是正确行为。**是否保留空客户，是结果集定义的一部分，不是 `WHERE` 或 `HAVING` 自动决定的。**

### 5.3 案例二：先汇总再筛客户——找出高价值客户

需求改为：**按每位客户的全部订单统计消费总额，只保留消费总额不少于 150 元的客户。** 这里的门槛是客户级聚合结果，必须先形成完整分组，再用 `HAVING` 筛选：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       COUNT(o.order_id) AS order_count,
       COALESCE(SUM(o.total_amount), 0) AS consumption
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.customer_id
GROUP BY c.customer_id, c.customer_name
HAVING COALESCE(SUM(o.total_amount), 0) >= 150;
```

在阿岚两单各 100 元、小梅一单 50 元、小陆无订单的设定下，结果只有阿岚：2 单、200 元。[CIT-2-03] 小梅和小陆都完成了分组与聚合，只是因为客户级总额不足 150 元而被 `HAVING` 排除。

不能把它改成：

```sql showLineNumbers
-- 错误：把客户级门槛误当成订单级门槛
WHERE o.total_amount >= 150
```

这会先删除所有金额小于 150 的订单，再汇总剩余订单。按上述数据，阿岚的两笔 100 元订单都会被删除，最终无法得到“阿岚总消费 200 元，达到高价值门槛”的结论。更一般地，设客户有订单金额 $a_1,\ldots,a_n$，两种条件分别为：

$$
\text{正确：}\quad \sum_{i=1}^{n} a_i \ge 150
\qquad\text{与}\qquad
\text{错误：}\quad \sum_{i:\,a_i\ge150} a_i \ge 150
$$

二者只有在特定数据分布下才可能碰巧一致。许多小额订单可以累计达到客户门槛，却不满足任何单笔订单门槛；一笔大额订单配合其他订单时，两种写法的订单数和消费额也可能不同。

同理，若需求是“至少两笔订单的客户”，条件应是 `HAVING COUNT(o.order_id) >= 2`，而不是 `WHERE` 中对某笔订单做判断。官方教程的城市示例也体现了同一逻辑：`GROUP BY city` 后，`HAVING max(temp_lo) < 40` 只保留 Hayward；若先用 `WHERE` 删除部分天气行，则连各城市的最大值本身都可能被改变。[CIT-2-02]

### 5.4 组合使用：先限定统计窗口，再按客户指标筛选

实际需求经常同时需要两个子句。例如：**只统计 2024 年已支付订单，并找出该口径下至少有两单且消费不少于 150 元的客户。**

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       COUNT(o.order_id) AS paid_order_count,
       COALESCE(SUM(o.total_amount), 0) AS paid_consumption
FROM customers c
LEFT JOIN orders o
       ON o.customer_id = c.customer_id
      AND o.status = 'PAID'
      AND o.order_date >= DATE '2024-01-01'
      AND o.order_date <  DATE '2025-01-01'
GROUP BY c.customer_id, c.customer_name
HAVING COUNT(o.order_id) >= 2
   AND COALESCE(SUM(o.total_amount), 0) >= 150;
```

这条查询中，两类条件不可交换：

1. 状态与日期定义“哪些订单进入 2024 年已支付订单统计”。
2. 客户分组定义“一行一个客户”的输出粒度。
3. `HAVING` 中的订单数与总额定义“哪些客户达到门槛”。

若把日期或状态移到 `HAVING`，它们就不再是简单的输入行过滤，尤其可能破坏左连接保留客户的意图；若把订单数或消费总额移到 `WHERE`，则聚合值尚不存在，条件无法表达。若只希望输出达标的**聚合结果行**，还可以在子查询中先完成客户汇总，再于外层使用普通 `WHERE`：

```sql showLineNumbers
WITH customer_summary AS (
    SELECT o.customer_id,
           COUNT(*) AS order_count,
           SUM(o.total_amount) AS consumption
    FROM orders o
    WHERE o.status = 'PAID'
    GROUP BY o.customer_id
)
SELECT customer_id, order_count, consumption
FROM customer_summary
WHERE order_count >= 2
  AND consumption >= 150;
```

外层 `WHERE` 并没有违反“`WHERE` 不能使用聚合”的规则：它筛选的是子查询已经物化逻辑结果的普通列，而不是在当前查询层级重新计算 `COUNT` 或 `SUM`。这与官方教程建议用独立子查询取得 `max(temp_lo)`、再比较外层行的思路一致。[CIT-2-02]

### 5.5 与明细连接、NULL 和条件聚合的交叉风险

过滤顺序正确，并不自动保证统计口径正确。若把未预聚合的 `order_items` 接入上述客户汇总，订单会随明细行重复；此时 `HAVING COUNT(o.order_id) >= 2` 可能把“一张订单有两条明细”的阿岚误判为“两单客户”，`SUM(o.total_amount)` 也会膨胀。已有核验中，阿岚两笔订单各两条明细，在明细连接行上被算成 4 单、400 元，而正确值是 2 单、200 元。[CIT-2-03]

因此，需要订单头与明细指标同时出现时，应先把明细预聚合为一行一订单，再连接订单和客户；不能指望 `HAVING` 消除连接造成的重复。`COUNT(DISTINCT o.order_id)` 虽能修正订单数，却不能修正金额，更不能用 `SUM(DISTINCT o.total_amount)` 代替：两笔同为 100 元的订单会被错误地只累计一次。[CIT-2-03]

NULL 也会影响结果核验。左连接保留的无订单客户行使 `COUNT(*)` 可能为 1，但 `COUNT(o.order_id)` 为 0，因为 `COUNT(列)` 忽略 NULL；无匹配金额行的 `SUM` 则为 NULL，需要按展示口径使用 `COALESCE` 补 0。[CIT-2-03] 所以客户门槛若写成 `HAVING SUM(o.total_amount) >= 150`，小陆的 NULL 不会被视为 0，也不会通过条件；这与补 0 后仍不满足 150 元门槛在本例中结果相同，但语义并不普遍等价，尤其在 `>= 0`、`= 0` 或排序场景中必须明确区分“未知”与“零”。

还有一种常见需求是“既统计全部订单，又统计已支付订单”。此时不必把已支付条件写成全局 `WHERE`，否则全部订单口径会被破坏。支持 `FILTER` 的数据库可写为：

```sql showLineNumbers
SELECT o.customer_id,
       COUNT(*) AS all_order_count,
       COUNT(*) FILTER (WHERE o.status = 'PAID') AS paid_order_count,
       SUM(o.total_amount) AS all_consumption,
       SUM(o.total_amount) FILTER (WHERE o.status = 'PAID') AS paid_consumption
FROM orders o
GROUP BY o.customer_id;
```

`FILTER` 只让条件为真的输入行进入对应聚合，官方示例中同一批 10 行数据的 `count(*)` 为 10，而 `count(*) FILTER (WHERE i < 5)` 为 4。[CIT-2-01] 通用标准 SQL 的替代写法通常是 `CASE`，例如 `SUM(CASE WHEN o.status = 'PAID' THEN 1 ELSE 0 END)`；金额条件汇总则可用 `SUM(CASE WHEN o.status = 'PAID' THEN o.total_amount ELSE 0 END)`。这与 `HAVING` 仍属不同层次：前者计算一个分组内的多个指标，后者决定整个分组是否输出。

### 5.6 结果核验、易错点与练习

核验过滤顺序时，不要只看查询能否运行，应构造一个能区分语法的反例客户：让他拥有多笔小额订单，并混入一笔已取消或窗口外订单。然后依次检查三张中间结果：过滤后的订单清单、未加 `HAVING` 的客户汇总、最终客户清单。若阿岚的已支付订单清单只有 101，客户汇总应为 1 单、100 元；若统计全部订单，则应为 2 单、200 元。两种结果差异必须能由过滤条件解释，而不能由明细重复解释。

常见错误可归纳为：

- 把 `HAVING SUM(amount) >= 150` 错写成 `WHERE amount >= 150`，将客户门槛降为订单门槛。
- 在 `LEFT JOIN` 后把右表状态条件放进 `WHERE`，意外排除无匹配客户。
- 用 `HAVING` 代替本可在输入行完成的普通过滤，却没有意识到两者服务的业务问题不同。
- 在明细膨胀后的行上写客户级 `HAVING`，让订单数、消费额门槛被重复行放大。
- 用 `COUNT(*)` 判断左连接客户的订单数，或用 `SUM` 的 NULL 直接等同零。
- 为同时统计全部与部分订单而全局 `WHERE` 过滤，丢失“全部订单”这一基准口径。

**练习一：** 统计每位客户 2024 年的订单数与消费额，分别输出“所有客户”和“仅有 2024 年订单的客户”两个版本，说明连接方式及条件位置为何不同。

**练习二：** 找出全部订单中至少两单、且消费总额不少于 150 元的客户；再加入“只统计已支付订单”的要求，比较两个结果，指出哪些条件属于 `WHERE` 或连接条件，哪些必须属于 `HAVING`。

**练习三：** 构造一位有两笔同额订单、每笔两条明细的客户，验证 `COUNT(DISTINCT order_id)`、`SUM(DISTINCT total_amount)` 与明细预聚合三种方案，解释为什么只有后一种口径能同时稳定支持订单数和金额门槛。

最终可固化为一句解题顺序：**先定义结果集与粒度，再用 `WHERE` 或连接条件决定输入行，用 `GROUP BY` 和聚合形成客户指标，最后用 `HAVING` 筛选分组；任何一步提前或延后，都必须能说明它改变了哪一部分统计总体。**

## 6. 递进案例核验与通用解题框架

本节把前面的连接、聚合与空值规则串成一条可重复执行的解题路径：**先确定结果集与粒度，再选择连接和过滤位置，最后分组聚合，并用已知小数据集核验行数与金额**。训练的重点不是记住若干 SQL 模板，而是能在写查询前回答三个问题：输出的一行代表客户、订单还是明细；哪些实体即使没有匹配记录也必须保留；每个指标应当在哪种输入粒度上计算。集合式查询是在声明一整组目标行，而不是规定“先循环客户、再循环订单”的处理步骤；逻辑结果集与数据库实际采用的嵌套循环等物理算法应分开理解，也不能据此笼统断言集合查询在任何场景都快于逐行程序。[CIT-1-05]

### 6.1 用固定数据集建立可核验的预期

后续案例统一使用 `customers=4`、`orders=4`、`order_details=6` 的小数据集。C01 安娜有 O01、O02 两笔订单，C03 陈晨有 O03，C02 博文和 C04 丁宁没有订单；O04 的 `customer_id` 为 NULL。O01 有 D01、D02、D03 三条明细，O02 有 D04，O03 有 D05，D06 的 `order_id` 为 NULL。订单头金额依次为 100、200、300、400，因此全部订单金额是 1000，已分配给客户的订单金额是 600。[CIT-1-03]

这组数据刻意同时放入连续一对多、无匹配客户、未分配订单、未分配明细和业务字段重复的明细行。它使“结果看起来差不多”的错误查询暴露出来：例如，客户—订单内连接只有 3 行，左连接则有 5 行；三表内连接为 5 行，三表左连接为 7 行；订单—明细左连接为 6 行，其中 O04 保留一行空明细，D06 则因未匹配订单而不出现在该结果中。[CIT-1-03] 这些数字不是需要死记的答案，而是查询后的**结构断言**：如果实际行数不同，应先检查连接方向、连接键和数据是否变化，再讨论聚合结果。

| 目标结果集 | 预期保留内容 | 本数据集核验 |
|---|---|---:|
| 客户—订单 `INNER JOIN` | 仅双方匹配的客户订单组合 | 3 行 |
| 客户—订单 `LEFT JOIN` | 全部客户，无订单客户保留空订单列 | 5 行 |
| 订单—客户 `LEFT JOIN` | 全部订单，包括未分配客户的 O04 | 4 行 |
| 三表 `INNER JOIN` | 仅匹配到客户、订单和明细的组合 | 5 行 |
| 客户起点的三表 `LEFT JOIN` | 全部客户及其可匹配订单、明细 | 7 行 |
| 订单—明细 `LEFT JOIN` | 全部订单，包括无明细的 O04 | 6 行 |

PostgreSQL 教程中的天气—城市示例体现了同一规则：内连接会忽略右表无匹配的 Hayward，而左外连接保留 Hayward，并用 NULL 填充城市侧字段；教程也建议显式列出输出列，避免 `SELECT *` 拼接出重复列名。[CIT-1-01] 因而，“以客户为主表”不是固定习惯，而是由保留总体决定的：要统计所有客户，就从客户侧保留；要审计所有订单，包括 O04，就必须从订单侧保留，或采用能同时保留两侧未匹配行的设计。

### 6.2 案例一：无订单客户——先定保留总体，再写反连接条件

**需求分析。** 输出粒度是一行一个无订单客户，保留总体是全部客户，而不是订单。若使用 `INNER JOIN`，C02、C04 在连接阶段就会消失，之后任何 `WHERE` 都无法把它们恢复。可写成左连接后检查订单键为空：

```sql showLineNumbers
SELECT c.customer_id, c.customer_name
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL;
```

也可直接表达“不存在匹配订单”：

```sql showLineNumbers
SELECT c.customer_id, c.customer_name
FROM customers AS c
WHERE NOT EXISTS (
    SELECT 1
    FROM orders AS o
    WHERE o.customer_id = c.customer_id
);
```

**结果核验。** 两种写法在本数据集中都应返回 C02 博文、C04 丁宁，共 2 行。[CIT-1-03] 核验时不仅要看客户名单，还应先确认左连接中间结果为 5 行，再确认过滤后剩 2 行；这样能把“连接方向错误”和“空值判断错误”分开定位。

**易错点。** 不应写 `o.order_id = NULL`。普通比较运算符在任一输入为 NULL 时返回 NULL，而不是 true 或 false，因此应使用 `IS NULL` 或 `IS NOT NULL`；`IS DISTINCT FROM` 则用于把 NULL 当作可比较值的另一类语义。[CIT-1-04] 此外，检查空值应选订单侧不会为空的键，如 `o.order_id`，不要选本身允许为空的 `o.customer_id`，否则可能混淆“没有匹配订单”和“匹配到客户字段为空的订单”。

**练习。** 分别改写为“没有任何明细的订单”和“既无订单、又属于华南地区的客户”。前者应思考为何从订单出发能保留 O04，而后者应判断地区条件放在 `ON` 还是 `WHERE`，并解释它对客户保留总体的影响。

### 6.3 案例二：一对多膨胀——分组不会自动恢复业务实体

**需求分析。** 若目标是一行一个客户，并统计订单数与订单头消费额，就不能把三表连接后的明细行直接当作订单输入。`GROUP BY customer_id` 只规定输出按客户分组，不会消除同一订单因多条明细而重复的事实。另一组核验数据已经量化了这一错误：阿岚的订单 101、102 各有 100 元订单头金额和两条明细，在明细连接行上直接汇总会得到 4 单、400 元，而正确值是 2 单、200 元；小梅为 1 单、50 元，小陆无订单。[CIT-2-03]

在本节主数据集上，先观察明细粒度的连接：

```sql showLineNumbers
SELECT c.customer_id, c.customer_name,
       o.order_id, d.line_id, o.order_amount
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
LEFT JOIN order_details AS d
  ON d.order_id = o.order_id;
```

C01 会因 O01 的三条明细和 O02 的一条明细出现 4 行，O01 的 100 元也出现三次；C03 出现 1 行，C02、C04 各保留 1 行空订单和空明细。这正是三表左连接共 7 行的来源。[CIT-1-03]

**错误与修正。** `COUNT(DISTINCT o.order_id)` 可以修正订单数，却不能顺便修正订单金额；更不能改成 `SUM(DISTINCT o.order_amount)`。阿岚的两笔订单金额都为 100 时，后者只计算一次，得到 100 而非 200，因为去重作用于金额值，而不是订单实体。[CIT-2-03] 稳妥方案是先把明细预聚合为一行一订单，再连接订单头并按客户汇总：

```sql showLineNumbers
WITH detail_per_order AS (
    SELECT od.order_id,
           COUNT(*) AS detail_line_count,
           SUM(od.quantity) AS detail_quantity
    FROM order_details AS od
    GROUP BY od.order_id
)
SELECT c.customer_id,
       c.customer_name,
       COUNT(o.order_id) AS order_count,
       COALESCE(SUM(o.order_amount), 0) AS consumption,
       COALESCE(SUM(dp.detail_quantity), 0) AS detail_quantity
FROM customers AS c
LEFT JOIN orders AS o
  ON o.customer_id = c.customer_id
LEFT JOIN detail_per_order AS dp
  ON dp.order_id = o.order_id
GROUP BY c.customer_id, c.customer_name;
```

**结果核验。** C01 应为 2 单、订单头消费 300、明细数量 7；C03 应为 1 单、300、明细数量 2；C02、C04 均为 0 单、0、0。四笔订单中 O04 不属于任何客户，所以客户口径的订单头金额合计为 600，而不是全部订单的 1000。[CIT-1-03] 这里 `SUM(o.order_amount)` 的输入已经是一行一订单；`detail_per_order` 也是一行一订单，二者连接不会再次放大订单头金额。若还需要明细金额，应像已核验的 `line_per_order` 方案一样先按订单求和，再比较订单头金额与明细金额是否一致；该方案中阿岚的两种金额均为 200，小梅均为 50，小陆补零后均为 0。[CIT-2-03]

**易错点与练习。** 不要为消除重复而给整个连接结果笼统加 `DISTINCT`：D02、D03 主键不同，连接本来就不会自动去重，而且它们究竟是合法拆行还是脏数据需要业务判断。练习是分别计算“每客户订单数”“每客户明细行数”“每订单明细行数”，先写出三个结果集各自的一行含义，再决定哪些指标可以同查询完成，哪些应先分层汇总。

### 6.4 案例三：`COUNT`、`COUNT(DISTINCT)` 与 NULL——指标必须绑定输入行

**需求分析。** “订单数”“非空客户字段数”“不同客户数”不是同一个指标。PostgreSQL 文档明确区分：`count(*)` 返回全部输入行数，`count(列)` 返回该列非 NULL 的行数，`count(DISTINCT 列)` 返回不同非 NULL 值的个数；除另有说明外，内建聚合通常忽略 NULL 输入。[CIT-2-01] 因此，左连接产生的占位行既可能被 `COUNT(*)` 计入，又可能被 `COUNT(o.order_id)` 正确排除。

| 表达式 | 实际统计对象 | 典型用途或风险 |
|---|---|---|
| `COUNT(*)` | 当前查询选中的全部行，包括左连接空匹配行 | 数连接行可靠，数订单可能多算 |
| `COUNT(o.order_id)` | 订单键非 NULL 的行 | 一行一订单时可数订单；明细膨胀时仍重复 |
| `COUNT(DISTINCT o.order_id)` | 不同非 NULL 订单键 | 可在明细行上修订单数，但不修金额 |
| `SUM(o.order_amount)` | 非 NULL 订单金额的逐行求和 | 输入重复时金额同步膨胀 |
| `COALESCE(SUM(...), 0)` | 将无输入或非空输入不足产生的 NULL 展示为 0 | 是展示口径，不改变连接和聚合逻辑 |

**结果核验。** 在另一组三行订单对照数据中，`COUNT(*)=3`、`COUNT(customer_id)=3`、`COUNT(DISTINCT customer_id)=2`、`COUNT(DISTINCT total_amount)=2`，同时说明列计数忽略 NULL、不同值计数也会按值去重。[CIT-2-03] 在无订单客户的左连接结果中，小陆的保留行使 `COUNT(*)` 为 1，而 `COUNT(o.order_id)` 为 0，消费额 `SUM` 为 NULL。[CIT-2-03] 因此，看到“无订单客户有 1 行”并不矛盾：那一行是客户—空订单组合，不是一笔订单。

**易错点与练习。** `COUNT(DISTINCT ...)` 不是通用的“去重修复按钮”，尤其不能代替预聚合。练习要求在同一左连接结果上同时写出 `COUNT(*)`、`COUNT(o.order_id)`、`COUNT(DISTINCT o.order_id)` 和 `SUM(o.order_amount)`，逐列解释为什么可以不同，并指出哪一列才符合当前需求。

### 6.5 案例四：先筛订单再汇总，还是先汇总再筛客户

**需求分析。** `WHERE` 决定哪些输入行进入连接后的分组与聚合，`HAVING` 则在分组聚合形成后筛选组。PostgreSQL 教程用天气数据说明：`WHERE` 不能包含聚合函数，聚合后的城市筛选应使用 `HAVING`；教程也以独立子查询替代了无效的 `WHERE temp_lo = max(temp_lo)` 写法。[CIT-2-02] 聚合表达式只能出现在 SELECT 结果列表或 HAVING 中，不能用于在聚合结果形成前逻辑求值的 WHERE。[CIT-2-01]

假设只要 2025-01-08 及以后的已分配客户订单，再统计每个客户的订单数与消费额，并保留消费额至少 300 的客户：

```sql showLineNumbers
SELECT c.customer_id,
       c.customer_name,
       COUNT(o.order_id) AS order_count,
       SUM(o.order_amount) AS consumption
FROM customers AS c
JOIN orders AS o
  ON o.customer_id = c.customer_id
WHERE o.order_date >= DATE '2025-01-08'
GROUP BY c.customer_id, c.customer_name
HAVING SUM(o.order_amount) >= 300;
```

**结果核验。** 日期过滤先排除 O01，剩余已分配订单为 O02（C01，200）和 O03（C03，300）；O04 虽满足日期，却因客户为 NULL 而不匹配客户内连接。分组后 C01 为 1 单、200，C03 为 1 单、300；`HAVING` 再排除 C01，最终只返回 C03。这个例子同时说明：**“先筛订单”改变参与统计的事实，“先汇总再筛客户”改变保留下来的组**，二者不能互换。

若需求改为“保留所有客户，但只汇总指定日期后的订单”，就不能简单把日期条件放进 LEFT JOIN 后的 `WHERE`，因为它会把无匹配订单的客户行也过滤掉。可将订单条件写入订单侧的 `ON`，或先在一行一订单的子查询中过滤再左连接；两种设计都应重新核验无订单客户是否保留。

**易错点与练习。** `HAVING COUNT(o.order_id) > 0` 与在连接前要求订单存在可能得到相似名单，但逻辑阶段和适用需求不同，不应靠结果碰巧一致判断等价。练习分别实现“2025-01-08 后消费至少 300 的客户”和“历史消费至少 300 的客户，仅展示其 2025-01-08 后的订单金额”，明确前者过滤订单、后者过滤客户组，必要时拆成两个层次，避免一个 WHERE 同时承担两种口径。

### 6.6 通用流程：把业务问题编译成可验证的集合查询

实际解题可按以下顺序推进，顺序的价值在于每一步都能独立检查，而不是等到最终金额异常才盲目尝试 `DISTINCT`：

1. **写结果契约**：明确一行代表什么、需要哪些列、是否必须一行一实体，以及空组应显示 0、NULL 还是不出现。
2. **确定保留总体**：所有客户、所有订单、所有明细，还是仅匹配记录；据此选择连接起点和方向。
3. **画出基数链**：确认每个连接键一侧是否唯一，预测客户—订单—明细展开后的行数，识别订单头字段会在哪里重复。
4. **安排过滤阶段**：行级条件放 WHERE，组级条件放 HAVING；外连接中还要检查 WHERE 是否意外消除了空匹配行。
5. **让指标匹配粒度**：明细指标在明细层算，订单头指标在一行一订单上算；需要跨层指标时先预聚合，再按稳定键连接。
6. **执行结果断言**：核对基表行数、中间连接行数、关键客户或订单的明细展开、总金额和 NULL 行为，再检查最终名单。

```mermaid
flowchart TD
    A[业务问题] --> B[定义输出粒度与保留总体]
    B --> C[选择连接方向并检查连接键]
    C --> D{是否跨订单头与明细粒度}
    D -- 是 --> E[先按订单预聚合明细]
    D -- 否 --> F[保留当前事实粒度]
    E --> G[按阶段放置 WHERE 与 HAVING]
    F --> G
    G --> H[分组并选择 COUNT / SUM / DISTINCT 口径]
    H --> I[核验行数、代表实体、金额与 NULL]
    I --> J{结果是否符合结构断言}
    J -- 否 --> C
    J -- 是 --> K[形成最终查询与业务口径说明]
```

最后应保留一张简洁的核验表，而不是只保存最终 SQL。至少记录：输入表行数、每个连接后的预期行数、一个多订单客户、一个多明细订单、一个无匹配实体、一个 NULL 外键，以及一个可独立计算的总金额。对本数据集，客户口径订单头金额 600 与全部订单金额 1000 的差异可由 O04 的 400 解释；无订单客户应为 C02、C04；明细展开不能把订单数或订单头金额当作天然可信。[CIT-1-03] 这种“结构—代表值—总量”三重核验，比只检查查询能否运行更能发现集合粒度错误。

本节结论也有边界：固定小数据能验证逻辑口径，却不能证明大数据性能、并发行为或所有数据库方言完全一致；`FILTER`、聚合内 `ORDER BY` 等能力还存在产品扩展差异。[CIT-2-01] 因而通用标准 SQL 训练应把核心结果语义与具体优化分开，在迁移到实际平台后重新检查空值、日期、聚合和连接执行行为。

## 7. 结论

本报告的核心结论是：集合式 SQL 思维首先是一种“定义结果集”的思维，其次才是编写连接、过滤和聚合语句的技巧。面对客户—订单—订单明细这类一对多、多对多结构，最重要的判断不是先写 `JOIN` 或 `GROUP BY`，而是先明确结果集中一行代表什么、统计对象是谁、统计范围是什么，以及每个指标应在哪个粒度上计算。只要“客户”“订单”“订单明细”三个层次被混用，即使 SQL 能执行，也可能得到行数膨胀、金额重复、客户漏计或过滤口径错误的结果。因此，“先确定结果集与粒度，再连接、过滤、分组和聚合”不是便于记忆的步骤清单，而是控制统计正确性的基本约束。

各章节之间形成了相互支撑的因果链。连接方向决定统计对象能否被完整保留：以无订单客户为统计对象时，应让客户表成为保留侧，并通过左连接和订单键为 `NULL` 等条件识别缺失订单；连接条件则决定记录如何匹配，条件遗漏或错误会直接改变结果集。行数膨胀进一步说明，保留客户与正确汇总并不是同一个问题：客户连接到订单、再连接到订单明细后，一个客户或一笔订单可能对应多行，订单金额、客户数量等指标不能因“已经分组”就自动视为可靠。由此，分组粒度、去重计数与 `NULL` 处理成为下一道约束：`COUNT(*)`、`COUNT(列)` 和 `COUNT(DISTINCT ...)` 回答的是不同问题，左连接产生的补 `NULL` 行也不等于真实业务记录。指标必须与其语义和粒度对应，而不能只凭函数名称或结果是否非空来判断。

`WHERE` 与 `HAVING` 的区别，则应放在这条因果链中理解，而不宜仅记成“分组前”和“分组后”的语法规则。若需求是先筛选符合条件的订单，再统计这些订单的客户贡献，过滤应尽可能在进入订单汇总前完成；若需求是先得到每个客户的完整汇总，再筛选高价值或达到阈值的客户，则应对分组后的聚合结果使用 `HAVING`，或通过子查询、公共表表达式先汇总再过滤。二者可能产生不同客户集合和不同指标口径，不能相互替换。与此同时，“过滤写在哪里”还受空值、外连接以及指标定义影响：把订单侧条件随意放到外连接的 `WHERE` 中，可能改变保留无订单客户的意图；把明细层条件用于订单层指标，也可能把“包含某类明细的订单”误算成“只包含该类明细的订单”。因此，过滤顺序必须服务于需求口径，而不是机械追求某一种写法。

递进案例的核验表明，可靠 SQL 应同时通过结构检查和业务检查。结构上，要检查连接前后的行数、每个分组键是否唯一对应预期实体、汇总是否发生在正确层次，以及去重是否掩盖了本应修复的重复连接；业务上，要用无订单客户、单订单客户、多明细订单、零金额或空值记录等边界样例验证结果，并用订单数、明细数、金额合计等可独立复算的控制总量进行对账。与逐行处理思路相比，集合式方法的优势不在于把循环简单改写成一条长 SQL，而在于让数据库围绕明确集合完成匹配、分组和聚合，减少逐客户、逐订单重复访问及中间状态不一致的风险。不过，集合式写法并不天然保证性能或正确性，执行计划、索引、数据量、重复键来源及数据库对空值和 distinct 聚合的具体实现，仍需在目标环境中验证。

据此，实际训练和业务实施可采用以下决策标准：先写出“一行代表什么”和指标公式，再选择主表与连接方向；跨层汇总时优先在各自粒度预聚合，避免把订单金额直接放到明细扩展后的结果中重复求和；需要保留未匹配实体时，专门检查外连接条件与 `NULL` 语义；完成后再用边界数据和独立总量核验。对去重计数、空值比较、日期边界和金额精度等容易受口径或方言影响的部分，应明确业务定义并在所用数据库上测试。后续可进一步研究多事实表并行汇总、窗口函数与分组聚合的分工、不同执行计划下的性能差异，以及缓慢变化客户维度和订单取消、退款等状态对历史统计的影响。就本报告的小数据集训练范围而言，上述框架足以可靠解释典型错误并形成可复用方法；但其性能结论和更复杂业务口径，不能仅凭示例结果外推，仍需以真实数据分布、约束设计和目标数据库实测为准。

<details id="references" open>
<summary>参考资料</summary>
<ol>
<li id="ref-cit-1-02" data-citation-id="CIT-1-02"><span data-ref-number="1">Web Search: site:learn.microsoft.com SQL relational set based operations joins row by row processing<br><a href="https://learn.microsoft.com/ar-sa/archive/msdn-technet-forums/f1338d43-5b99-4be8-b8e3-2bba2b4b309b#1">I need help understanding the difference between cursors and set based querying</a><br><a href="https://learn.microsoft.com/zh-cn/SQL/relational-databases/query-processing-architecture-guide?view=sql-server-linux-2017#forced-parameterization#1">查询处理体系结构指南 - SQL Server - 跳至主要内容 跳到 Ask Learn 聊天体验</a><br><a href="https://learn.microsoft.com/zh-CN/sql/relational-databases/query-processing-architecture-guide?view=sql-server-ver16#1">查询处理体系结构指南 - SQL Server - 跳转至主内容</a><br><a href="https://learn.microsoft.com/ro-ro/training/modules/cleanse-transform-load-data-into-unity-catalog/6-transform-data-join-union-intersect-except#1">Transformă datele cu joint-uri și operatori de set - Training</a><br><a href="https://learn.microsoft.com/ja-jp/training/modules/cleanse-transform-load-data-into-unity-catalog/6-transform-data-join-union-intersect-except?pivots=video#1">結合演算子と Set 演算子を使用してデータを変換する - Training</a></span></li>
<li id="ref-cit-1-01" data-citation-id="CIT-1-01"><span data-ref-number="2">Web Search: site:postgresql.org/docs current tutorial join inner left outer join unmatched rows NULL one to many<br><a href="https://www.postgresql.org/docs/14/tutorial-join.html">2.6. Joins Between Tables</a><br><a href="https://www.postgresql.org/docs/19/tutorial-join.html">2.6. Joins Between Tables</a><br><a href="https://www.postgresql.org/docs/13/tutorial-join.html">Documentation → PostgreSQL 13</a><br><a href="https://www.postgresql.org/docs/14/queries-table-expressions.html">Documentation → PostgreSQL 14</a></span></li>
<li id="ref-cit-1-03" data-citation-id="CIT-1-03"><span data-ref-number="3">Code Execution: </span></li>
<li id="ref-cit-1-04" data-citation-id="CIT-1-04"><span data-ref-number="4">Web Search: site:postgresql.org/docs/current functions comparison null IS NULL NOT IN null empty result<br><a href="https://www.postgresql.org/docs/current/functions-comparison.html">9.2. Comparison Functions and Operators</a><br><a href="https://www.postgresql.org/docs/current/functions-comparisons.html">9.26. Row and Array Comparisons</a><br><a href="https://www.postgresql.org/docs/current/functions-subquery.html">9.25. Subquery Expressions</a><br><a href="https://www.postgresql.org/docs/current/functions-aggregate.html">9.22. Aggregate Functions</a></span></li>
<li id="ref-cit-2-01" data-citation-id="CIT-2-01"><span data-ref-number="5">Web Search: PostgreSQL official documentation aggregate functions COUNT COUNT DISTINCT NULL GROUP BY<br><a href="https://git.postgresql.org/cgit/pgrpms.git/plain/rpm/redhat/10/postgresql/master/postgresql-10-A4.pdf?id=871084e20ac1568b46f14d2943e7fea5d05b8c1f#12#483#12">An aggregate expression represents the application of an aggregate function across the rows selected by a query</a><br><a href="https://git.postgresql.org/cgit/pgrpms.git/plain/rpm/redhat/master/postgresql-12/master/postgresql-12-A4.pdf?id=4ff0a9d9e514f025f932b5965920936a66b9aab2#12#362#12">4.2.7. Aggregate Expressions</a><br><a href="https://raw.githubusercontent.com/damusix/skills/refs/heads/main/postgres/references/12-aggregates-grouping.md#1">Aggregates and Grouping - Aggregates and Grouping</a><br><a href="https://git.postgresql.org/cgit/pgweb-static.git/plain/documentation/pdf/9.2/postgresql-9.2-A4.pdf?id=d4cc9c01ec906a8d0cdc6a77a05d00bbb4a03577#20#381#20">This notation behaves differently depending on context; see Section 8.16.5 for details</a><br><a href="http://docs.postgresql.fr/14/pg14.pdf#16#519#16">Une expression d&#x27;agrégat représente l&#x27;application d&#x27;une fonction d&#x27;agrégat à travers les lignes sélectionnées par une requête</a></span></li>
<li id="ref-cit-2-03" data-citation-id="CIT-2-03"><span data-ref-number="6">Code Execution: </span></li>
<li id="ref-cit-2-02" data-citation-id="CIT-2-02"><span data-ref-number="7">Web Search: PostgreSQL official tutorial joins aggregate GROUP BY count sum null rows<br><a href="http://docs.postgresql.fr/16/pg16.pdf#9#538#9">- Il n&#x27;y a pas de lignes pour la ville de Hayward dans le résultat</a><br><a href="https://www.postgresql.org/files/documentation/pdf/9.3/postgresql-9.3-US.pdf#17#18#17">Observe two things about the result set:</a><br><a href="https://www.postgresql.org/files/documentation/pdf/19/postgresql-19-US.pdf#7#444#7">city temp_lo temp_hi prcp date Hayward 37 54&lt;/...</a><br><a href="https://anoncvs.postgresql.org/cvsweb.cgi/pgsql/doc/src/sgml/sql.sgml.diff?r1=1.5;r2=1.23;f=h;ln=1;f=u#4">--- pgsql/doc/src/sgml/sql - +          		&lt;/term&gt;</a><br><a href="https://raw.githubusercontent.com/leic-pt/resumos-leic/7159265aed57761c9ccb947ac5040f5aee4c5eac/content/bd/0006-advanced-sql.md#1">title: SQL Avançado</a></span></li>
<li id="ref-cit-1-05" data-citation-id="CIT-1-05"><span data-ref-number="8">Web Search: site:docs.oracle.com SQL set based language row by row processing joins<br><a href="https://docs.oracle.com/en/database/oracle/oracle-database/19/cncpt/sql.html">SQL | Oracle Help Center</a><br><a href="https://docs.oracle.com/en/database/oracle/oracle-database/21/cncpt/sql.html">SQL | Oracle Help Center</a><br><a href="https://docs.oracle.com/cd/G10810_01/pt860pbr4/eng/pt/tape/UsingSetProcessing-07720a.html">Using Set Processing</a><br><a href="https://docs.oracle.com/en/database/oracle/oracle-database/26/cncpt/sql.html">SQL | Oracle Help Center</a><br><a href="https://docs.oracle.com/en/database/oracle/oracle-database/19/adfns/rwp.html">Designing Applications for Oracle Real-World Performance</a></span></li>
</ol>
</details>

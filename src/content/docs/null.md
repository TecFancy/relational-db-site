---
title: "SQL 中 NULL 与三值逻辑：规则、查询语义与结果推导"
description: "从具体查询结果讲 NULL 与三值逻辑：UNKNOWN 怎么传播、过滤与空值函数、聚合与子查询里的 NULL，最后用结果预测练习逐行推导。上篇只给题目，下篇才给答案。"
tableOfContents:
  minHeadingLevel: 2
  maxHeadingLevel: 3
---

<!-- 本页由 scripts/sync-notes.mjs 从 notes/relational-db 的原文生成：只做格式转换，不改原文用词。请勿直接手改本文件。 -->

## 1. 引言

在 SQL 中，`NULL` 常被简化为“空值”或“没有数据”，但这种理解不足以解释查询结果。更准确地说，`NULL` 表示缺失或不适用的值；它不是一个可以与 `0`、空字符串或其他 `NULL` 直接等同的普通取值。因此，`NULL = NULL` 并不会得到 `TRUE`，而 `WHERE` 条件不成立也不必然意味着其计算结果为 `FALSE`：它还可能是 `UNKNOWN`。如果忽略这一区别，开发者很容易把“没有匹配行”“条件为假”和“无法判断”混为一谈，进而在过滤、关联、子查询和统计中得到看似矛盾的结果。

理解这些行为的关键，是把 SQL 的求值过程分成两个层次：表达式如何产生 `TRUE`、`FALSE` 或 `UNKNOWN`，以及具体语句如何使用这个结果。比较和算术运算中的 `NULL` 传播、`AND`、`OR`、`NOT` 的三值真值表，属于第一层；`WHERE` 与 `HAVING` 只保留条件为 `TRUE` 的行或组，`IS NULL`、`COALESCE`、`NULLIF` 等表达式对空值的显式处理，则属于第二层。进一步到 `IN`、`NOT IN`、`EXISTS`、聚合、`DISTINCT` 和 `GROUP BY`，还需要区分“单个条件的逻辑结果”与“集合操作对空值的特殊规定”。本报告的中心判断是：含 `NULL` 的查询并不依赖零散特例，而可以沿着“表达式求值—条件筛选—集合或分组处理”的顺序推导；少数不能由这条主线直接覆盖的行为，则应作为明确的语义规则或方言差异单独识别。

这一区分也决定了实际排查问题的方式。例如，`NOT IN` 子查询结果中的 `NULL` 可能使条件无法对任何行成立，而 `NOT EXISTS` 的相关条件却需要按相关子查询逐行判断；聚合函数可能忽略输入中的 `NULL`，但空输入、分组键以及 `COUNT(*)` 又不能一概套用同一结论。同样，把 `DISTINCT` 的去重规则、`GROUP BY` 的分组规则与普通等值比较混为一谈，会掩盖 SQL 在不同语境下对“两个 NULL 是否视为相同”的不同处理。报告将以 SQL 标准语义为主，在涉及主流数据库实现差异时明确标注，避免把某一产品的行为误当成普遍规则。

为便于复现和核对，全文将使用统一的小型示例表，并尽量以“查询—结果表—逐步解释”的形式展开。阅读路线如下：

- 先建立 `NULL`、三值逻辑以及比较和算术传播的基础规则；
- 再分析 `WHERE`、`HAVING` 与常用空值处理表达式，说明如何显式表达业务意图；
- 随后推导子查询、聚合、去重和分组中的典型及反直觉场景；
- 最后通过 6–8 道由浅入深的结果预测练习，先独立判断，再对照实际输出、逐行推导和易错原因。

报告的目标不是让读者背诵“`NULL` 会导致什么”，而是建立一套可迁移的判断方法：面对一条陌生查询，能够指出每个表达式在哪一步产生 `UNKNOWN`，该结果随后被丢弃、转换还是参与集合运算，并据此解释最终结果。

## 2. 统一示例与三值逻辑基础

SQL 中的 NULL 首先是一个**值缺失的标记**，而不是空字符串、数字零或布尔值 FALSE；三值逻辑中的 UNKNOWN 则是**谓词或搜索条件的第三种真值**。二者关系密切但不能混用：当 `a` 为 NULL 时，应说 `a = 10` 的结果为 UNKNOWN，而 `a + 10` 的结果仍为 NULL。许多数据库把 UNKNOWN 表示或显示为“布尔 NULL”，因此文档常写“比较返回 NULL，意为 unknown”[CIT-1-03]。下文在结果表中用 **NULL** 表示数据值或普通表达式的空值，用 **UNKNOWN** 表示逻辑判断无法确定为真或假；UNKNOWN 不是存入列中的字符串 `'UNKNOWN'`，也不是预先转换成的 FALSE。

### 2.1 统一示例表与复现边界

全篇使用下面这张小表。它只包含六行，却同时提供重复值、不同值、单列 NULL 和整列 NULL，足以复用比较、算术、逻辑运算以及后续分组场景。

```sql showLineNumbers
CREATE TABLE t (
    id   INTEGER,
    grp  VARCHAR(1),
    a    INTEGER,
    b    INTEGER
);

INSERT INTO t (id, grp, a, b) VALUES
    (1, 'A', 10,   2),
    (2, 'A', 20,   NULL),
    (3, 'A', NULL, 5),
    (4, 'B', 10,   NULL),
    (5, 'B', NULL, NULL),
    (6, 'C', NULL, 1);
```

| id | grp | a | b |
|---:|:---:|---:|---:|
| 1 | A | 10 | 2 |
| 2 | A | 20 | NULL |
| 3 | A | NULL | 5 |
| 4 | B | 10 | NULL |
| 5 | B | NULL | NULL |
| 6 | C | NULL | 1 |

这里的设计有明确目的：`a=10` 在第 1、4 行重复，可用于观察比较和分组；第 2、3、5、6 行分别覆盖“只有 `b` 为 NULL”“只有 `a` 为 NULL”“两者均为 NULL”和“`grp='C'` 时 `a` 全为 NULL”。因此，同一套规则可以逐步推导出不同查询的结果，而不必为每个例子另造数据。

本文以 SQL 标准语义为推导基线：标准草案把 null value 定义为区别于相应类型所有非空值的特殊值，搜索条件则具有 TRUE、FALSE、UNKNOWN 三种结果[CIT-1-06][CIT-1-14]。具体数据库的显示方式可能不同，例如 SQLite 可用 `1/0/NULL` 显示布尔结果，其中谓词结果的 NULL 对应 UNKNOWN；这类实测只能核对某一实现，不能直接证明所有数据库完全一致[CIT-2-05]。因此，下文把“标准规则”和“方言或显示差异”分开陈述。

### 2.2 比较传播：NULL 不等于任何值，也不等于 NULL

对 `=、<>、<、<=、>、>=` 等普通比较，只要必要操作数为 NULL，结果就不是 TRUE 或 FALSE，而是 UNKNOWN。PostgreSQL 官方文档给出的例子包括 `7 = NULL` 和 `7 <> NULL`，二者都返回表示 unknown 的 NULL[CIT-1-02]；MySQL 文档也列出 `1 = NULL`、`1 <> NULL`、`1 < NULL`、`1 > NULL` 均为 NULL[CIT-2-02]。

这条规则最容易被“NULL 表示没有值，所以两个 NULL 应该相同”的直觉误导。实际上：

- `NULL = NULL` 为 UNKNOWN，而不是 TRUE；
- `NULL <> NULL` 也为 UNKNOWN，而不是 FALSE；
- `20 = NULL` 与 `20 <> NULL` 同样都是 UNKNOWN。

原因不是系统“无法比较两个特殊常量”这么简单，而是普通比较把 NULL 当作未知值的占位：不知道条件究竟为真还是为假[CIT-1-01]。所以不能用 `a = NULL` 判空；判空应使用 `a IS NULL` 或 `a IS NOT NULL`。`IS NULL` 与 `IS NOT NULL` 不属于上述普通比较，对 NULL 输入也能给出确定的布尔结果[CIT-1-01]。PostgreSQL 还提供非标准的 `ISNULL`／`NOTNULL`，以及可把 `x = NULL` 转换为 `x IS NULL` 的 `transform_null_equals` 配置，但官方建议应用遵循 SQL 标准，不应把这种兼容行为当作通用写法[CIT-1-02]。

在统一示例表上执行：

```sql showLineNumbers
SELECT id, a, b,
       a = 10       AS eq_10,
       a <> 10      AS ne_10,
       a = NULL     AS eq_null,
       a IS NULL    AS is_null
FROM t
ORDER BY id;
```

逻辑结果如下；若数据库直接显示布尔 NULL，则 UNKNOWN 通常显示为 NULL。

| id | a | `a = 10` | `a <> 10` | `a = NULL` | `a IS NULL` |
|---:|---:|:---:|:---:|:---:|:---:|
| 1 | 10 | TRUE | FALSE | UNKNOWN | FALSE |
| 2 | 20 | FALSE | TRUE | UNKNOWN | FALSE |
| 3 | NULL | UNKNOWN | UNKNOWN | UNKNOWN | TRUE |
| 4 | 10 | TRUE | FALSE | UNKNOWN | FALSE |
| 5 | NULL | UNKNOWN | UNKNOWN | UNKNOWN | TRUE |
| 6 | NULL | UNKNOWN | UNKNOWN | UNKNOWN | TRUE |

逐行看，第 1、4 行的 `a` 确实为 10，所以等值比较为 TRUE、不等比较为 FALSE；第 2 行的 20 与 10 都是已知值，因此两个比较都能确定。第 3、5、6 行则不同：`a` 为 NULL 时，无论写成 `= 10`、`<> 10` 还是 `= NULL`，普通比较都只能得到 UNKNOWN；只有 `IS NULL` 明确回答“该值是否为空”，所以稳定地得到 TRUE。

### 2.3 算术传播：结果是 NULL，不是 UNKNOWN

普通算术表达式遵循另一条表述上相近、概念上不同的规则：对 `a + b`、`a * 2` 这类运算，任一必要操作数为 NULL，结果就是 NULL[CIT-1-09]。它传播的是**缺失的数据值**，不是直接产生一个逻辑真值。只有把这个 NULL 再放进谓词，例如 `(a + b) > 10`，才会进一步得到 UNKNOWN。

```sql showLineNumbers
SELECT id, a, b,
       a + b        AS sum_ab,
       a * 2        AS twice_a,
       b + 1        AS next_b,
       (a + b) > 10 AS sum_gt_10
FROM t
ORDER BY id;
```

| id | `a + b` | `a * 2` | `b + 1` | `(a + b) > 10` |
|---:|---:|---:|---:|:---:|
| 1 | 12 | 20 | 3 | TRUE |
| 2 | NULL | 40 | NULL | UNKNOWN |
| 3 | NULL | NULL | 6 | UNKNOWN |
| 4 | NULL | 20 | NULL | UNKNOWN |
| 5 | NULL | NULL | NULL | UNKNOWN |
| 6 | NULL | NULL | 2 | UNKNOWN |

第 1 行所有输入均已知，因而先得到 `10 + 2 = 12`，再得到 `12 > 10` 为 TRUE。第 2 行虽然 `a * 2` 可以确定为 40，但 `a + b` 因 `b` 为 NULL 而为 NULL，所以最终比较为 UNKNOWN；第 3 行则相反，`b + 1` 可确定为 6，而涉及 `a` 的表达式均为 NULL 或 UNKNOWN。第 5 行说明 NULL 不会被另一个 NULL“抵消”：`NULL + NULL` 仍是 NULL。

这条规则不能无限推广到所有函数、字符串连接或所有运算符，因为具体构造可能有专门规定[CIT-1-09]。同样，不能把“表达式结果为 NULL”直接等同于“该行一定被过滤”：是否过滤还取决于表达式被放在 SELECT、WHERE、HAVING 还是其他上下文中。

### 2.4 AND、OR、NOT：三值逻辑的完整真值表

SQL 的逻辑运算符在 TRUE、FALSE、UNKNOWN 上工作。PostgreSQL 文档以 `true、false、null` 表示这套三值逻辑，其中 null 表示 unknown[CIT-1-03]。为保持术语一致，下表统一写成 UNKNOWN。

| a | b | `a AND b` | `a OR b` |
|:---:|:---:|:---:|:---:|
| TRUE | TRUE | TRUE | TRUE |
| TRUE | FALSE | FALSE | TRUE |
| TRUE | UNKNOWN | UNKNOWN | TRUE |
| FALSE | TRUE | FALSE | TRUE |
| FALSE | FALSE | FALSE | FALSE |
| FALSE | UNKNOWN | FALSE | UNKNOWN |
| UNKNOWN | TRUE | UNKNOWN | TRUE |
| UNKNOWN | FALSE | FALSE | UNKNOWN |
| UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN |

NOT 的规则则是：

| a | `NOT a` |
|:---:|:---:|
| TRUE | FALSE |
| FALSE | TRUE |
| UNKNOWN | UNKNOWN |

这些结果与 PostgreSQL 的逻辑运算符文档一致：`TRUE AND NULL`、`FALSE OR NULL`、`NULL OR NULL` 均为 NULL，`TRUE OR NULL` 为 TRUE，`FALSE AND NULL` 为 FALSE，而 `NOT NULL` 仍为 NULL[CIT-1-03]。Tom Lane 对标准行为的解释也给出相同结论：FALSE 与 UNKNOWN 的 AND 已能确定为 FALSE，TRUE 与 UNKNOWN 的 OR 已能确定为 TRUE[CIT-1-01]。

可以用“是否已经有确定答案”来理解，而不必死背九行表格：

- **AND 只要有一个 FALSE，结果就是 FALSE**；否则只要存在 UNKNOWN，就无法确定为 TRUE。
- **OR 只要有一个 TRUE，结果就是 TRUE**；否则只要存在 UNKNOWN，就无法确定为 FALSE。
- **NOT 只反转 TRUE 与 FALSE，不会把 UNKNOWN 变成确定值。**

这也解释了一个常见误区：UNKNOWN 不是“介于 TRUE 和 FALSE 之间的第三种强度”，更不是 FALSE 的别名。`FALSE AND UNKNOWN` 为 FALSE，但 `FALSE OR UNKNOWN` 为 UNKNOWN；若把 UNKNOWN 一律当 FALSE，后一式就会被错误地算成 FALSE。

### 2.5 用统一示例逐行推导复合条件

考虑下面的查询：

```sql showLineNumbers
SELECT id, grp, a, b
FROM t
WHERE (a = 10 OR b > 0)
  AND NOT (grp = 'B')
ORDER BY id;
```

先不急着应用 WHERE 的过滤规则，而是逐行计算每个逻辑节点：

| id | `a = 10` | `b > 0` | OR 结果 | `grp = 'B'` | NOT 结果 | 最终 AND |
|---:|:---:|:---:|:---:|:---:|:---:|:---:|
| 1 | TRUE | TRUE | TRUE | FALSE | TRUE | TRUE |
| 2 | FALSE | UNKNOWN | UNKNOWN | FALSE | TRUE | UNKNOWN |
| 3 | UNKNOWN | TRUE | TRUE | FALSE | TRUE | TRUE |
| 4 | TRUE | UNKNOWN | TRUE | TRUE | FALSE | FALSE |
| 5 | UNKNOWN | UNKNOWN | UNKNOWN | TRUE | FALSE | FALSE |
| 6 | UNKNOWN | TRUE | TRUE | FALSE | TRUE | TRUE |

第 2 行最能体现 OR 与 AND 的不对称：`20 = 10` 为 FALSE，`NULL > 0` 为 UNKNOWN，所以 OR 为 UNKNOWN；虽然 `NOT (grp = 'B')` 为 TRUE，但 `TRUE AND UNKNOWN` 仍为 UNKNOWN。第 3、6 行则相反，尽管 `a = 10` 为 UNKNOWN，`b > 0` 已为 TRUE，因此整个 OR 已确定为 TRUE，不再受左侧 UNKNOWN 影响。第 4 行即使 OR 为 TRUE，也因 NOT 后的条件为 FALSE 而最终为 FALSE；第 5 行同理，UNKNOWN 与 FALSE 做 AND 后确定为 FALSE。

WHERE 只让搜索条件为 TRUE 的行通过；UNKNOWN 与 FALSE 一样不选该行，但二者在逻辑上并不相等[CIT-1-01]。因此上述查询实际返回：

| id | grp | a | b |
|---:|:---:|---:|---:|
| 1 | A | 10 | 2 |
| 3 | A | NULL | 5 |
| 6 | C | NULL | 1 |

这里必须区分两个阶段：**逻辑求值阶段**保留 UNKNOWN，**行筛选阶段**才不接收 UNKNOWN。若一开始就把 UNKNOWN 当 FALSE，虽然本例某些行恰好仍被过滤，却会在 OR、NOT 以及后续的 NOT IN 等构造中推错结果。

同理，在符合该语义的实现中：

```sql showLineNumbers
WHERE code = '0A' OR code = NULL
```

等价于：

```sql showLineNumbers
WHERE code = '0A'
```

因为第二个普通比较总是 UNKNOWN：第一个比较为 TRUE 时，`TRUE OR UNKNOWN` 为 TRUE；为 FALSE 时，`FALSE OR UNKNOWN` 为 UNKNOWN，仍不能通过 WHERE[CIT-1-01]。这并不表示 `code = NULL` 是 FALSE，而是表示它在这个 OR 与 WHERE 的组合中不会额外选出任何行。

最后，AND 与 OR 满足交换律，但数据库不保证左操作数一定先于右操作数求值；PostgreSQL 文档明确提醒不要依赖这种求值顺序[CIT-1-03]。因此，真值表可以用于推导逻辑结果，却不能被理解为“左侧为 FALSE 或 TRUE 时，右侧必然不会执行”的通用短路承诺。掌握这一边界后，后续所有含 NULL 的查询都可以沿同一条链路推导：**先求普通表达式是否传播 NULL，再求谓词的 TRUE／FALSE／UNKNOWN，继而按真值表组合，最后应用 WHERE 或 HAVING 的筛选规则。**

## 3. 过滤条件与空值处理函数

WHERE 与 HAVING 的核心规则可以概括为一句话：**只有搜索条件的结果为 TRUE 时，行或组才通过；FALSE 与 UNKNOWN 都被排除，但二者并不因此在逻辑表达式中等价。** 这里的 UNKNOWN 是谓词的第三种真值，不是字符串 `'UNKNOWN'`，也不是先把 NULL 强制转换成 FALSE。普通比较在必要操作数为 NULL 时通常得到 UNKNOWN，因此 `a = 10`、`a <> 10` 在 `a` 为 NULL 时都不会选中该行；而 `IS NULL`、`IS NOT NULL` 是专门的空值测试，即使输入为 NULL，也会给出确定的 TRUE 或 FALSE。[CIT-1-01][CIT-1-02]

本节沿用统一示例表：

| id | grp | a | b |
|---:|:---:|---:|---:|
| 1 | A | 10 | 2 |
| 2 | A | 20 | NULL |
| 3 | A | NULL | 5 |
| 4 | B | 10 | NULL |
| 5 | B | NULL | NULL |
| 6 | C | NULL | 1 |

### 3.1 WHERE 排除 UNKNOWN，不等于把 UNKNOWN 当成 FALSE

先看一个最容易被误写成“`a` 不等于 10”的查询：

```sql showLineNumbers
SELECT id, a
FROM t
WHERE a <> 10;
```

结果表：

| id | a |
|---:|---:|
| 2 | 20 |

逐行推导如下：

| id | `a` | `a <> 10` | WHERE 是否通过 |
|---:|---:|:---:|:---:|
| 1 | 10 | FALSE | 否 |
| 2 | 20 | TRUE | 是 |
| 3 | NULL | UNKNOWN | 否 |
| 4 | 10 | FALSE | 否 |
| 5 | NULL | UNKNOWN | 否 |
| 6 | NULL | UNKNOWN | 否 |

`a <> 10` 并不是“`a` 不是 10，或者 `a` 没有值”。它只保留能够确定不等于 10 的行。若查询意图是“非 10 的值以及缺失值”，必须显式写出空值分支：

```sql showLineNumbers
SELECT id, a
FROM t
WHERE a <> 10 OR a IS NULL;
```

此时返回 `id=2、3、5、6`。对 `id=3、5、6`，第一个条件为 UNKNOWN，第二个条件为 TRUE；根据 `UNKNOWN OR TRUE = TRUE`，整行通过。相反，若写成 `a <> 10 OR a = NULL`，新增条件仍然只是 UNKNOWN，不会把空值行找回来。PostgreSQL 文档明确建议不要使用 `expression = NULL` 判空；其 `transform_null_equals` 配置虽能把这种写法转换为 `IS NULL`，但属于兼容性配置，不应作为遵循 SQL 标准语义的默认前提。[CIT-1-02][CIT-1-03]

UNKNOWN 与 FALSE 的差别，在 NOT 和 OR 中尤其重要。FALSE 被否定后会成为 TRUE，UNKNOWN 被否定后仍是 UNKNOWN；FALSE 与 TRUE 做 OR 得到 TRUE，UNKNOWN 与 TRUE 做 OR 也得到 TRUE，但 UNKNOWN 与 FALSE 做 OR 仍为 UNKNOWN。因此，“WHERE 最终不通过”只是过滤阶段的共同结果，不能反推两个条件在逻辑运算中的行为完全相同。[CIT-1-03]

```sql showLineNumbers
SELECT id
FROM t
WHERE NOT (a = 10);
```

该查询仍只返回 `id=2`，不会返回 `a` 为 NULL 的行：对空值行，`a = 10` 是 UNKNOWN，`NOT UNKNOWN` 仍是 UNKNOWN。若需要包含它们，应写成：

```sql showLineNumbers
WHERE NOT (a = 10) OR a IS NULL
```

或者使用能够直接表达“空值也算不同”的谓词。PostgreSQL 的 `IS DISTINCT FROM` 在双方均为 NULL 时返回 false、仅一方为 NULL 时返回 true；所以 `a IS DISTINCT FROM 10` 会保留值为 20 的行以及 `a` 为 NULL 的行。它把 NULL 当作可比较的特殊数据值处理，与普通 `<>` 的 UNKNOWN 语义不同，使用时应明确这正是所需业务含义。[CIT-1-02]

### 3.2 HAVING 使用同一过滤规则，但作用于分组之后

HAVING 并不是“支持聚合函数的另一种 WHERE 写法”这么简单。WHERE 在分组前逐行筛选，HAVING 在分组后逐组筛选；二者对搜索条件的要求却相同：**TRUE 通过，FALSE 和 UNKNOWN 不通过。**

```sql showLineNumbers
SELECT grp, SUM(a) AS total_a
FROM t
GROUP BY grp
HAVING SUM(a) > 25;
```

结果表：

| grp | total_a |
|:---:|---:|
| A | 30 |

推导过程是：

| grp | 组内 id | `SUM(a)` | `SUM(a) > 25` | HAVING 结果 |
|:---:|:---:|---:|:---:|:---:|
| A | 1、2、3 | 30 | TRUE | 保留 |
| B | 4、5 | 10 | FALSE | 排除 |
| C | 6 | NULL | UNKNOWN | 排除 |

这里有两个独立规则不能混淆。其一，多数内置聚合函数忽略 NULL 输入，所以 A 组的 `SUM(a)` 是 `10 + 20`，不是因组内含 NULL 而直接变成 NULL；其二，C 组的 `a` 全部为 NULL，`SUM(a)` 没有非空输入可加，结果表现为 NULL，随后比较得到 UNKNOWN，于是 C 组被 HAVING 排除。PostgreSQL 官方聚合示例也区分了 `count(*)`、`count(列)` 与 `COUNT(DISTINCT 列)`，说明聚合输入中的 NULL 处理必须结合具体函数理解，而不能笼统地说“聚合遇 NULL 就得 NULL”。[CIT-2-01]

如果需求是“总和大于 25，或者该组没有任何非 NULL 的 `a`”，可以显式保留 C 组：

```sql showLineNumbers
SELECT grp, SUM(a) AS total_a
FROM t
GROUP BY grp
HAVING SUM(a) > 25
    OR COUNT(a) = 0;
```

A 组因第一个条件为 TRUE 而通过；C 组的第一个条件为 UNKNOWN，但 `COUNT(a)=0` 为 TRUE，因此整体为 TRUE；B 组两个条件均为 FALSE，仍被排除。若只写 `COALESCE(SUM(a), 0) > 25`，则只是把 C 组的聚合结果补成 0，并不会让它通过，因为 `0 > 25` 是确定的 FALSE。这个对照说明：**补值改变了表达式结果，却不会自动改变业务筛选条件。**

还应注意 WHERE 与 HAVING 的执行位置。若把 `a IS NOT NULL` 放在 WHERE 中，`id=3、5、6` 会在分组前被移除，C 组可能根本不再形成；若只在 HAVING 中处理聚合结果，则这些行仍参与分组以及其他聚合指标。选择哪一种写法，取决于要排除的是“输入行”还是“输出行组”，不能仅因两种查询在小数据上偶尔同结果就视为等价。

### 3.3 IS NULL：测试缺失状态，而不是与 NULL 做相等比较

正确的判空查询是：

```sql showLineNumbers
SELECT id, grp, a
FROM t
WHERE a IS NULL;
```

结果表：

| id | grp | a |
|---:|:---:|---:|
| 3 | A | NULL |
| 5 | B | NULL |
| 6 | C | NULL |

`IS NOT NULL` 则返回 `id=1、2、4`。这两个谓词不会因输入为 NULL 而得到 UNKNOWN，所以它们适合作为其他三值逻辑条件的“护栏”。例如：

```sql showLineNumbers
WHERE a > 15 OR a IS NULL
```

表达的是“确定大于 15，或者明确缺失”；而：

```sql showLineNumbers
WHERE a > 15 AND b IS NOT NULL
```

表达的是“必须确定大于 15，并且 `b` 必须非空”。后者对 `a` 为 NULL 的行，即使 `b IS NOT NULL` 为 TRUE，也仍因 `UNKNOWN AND TRUE = UNKNOWN` 而不通过。

对于布尔表达式，PostgreSQL 还提供 `IS TRUE`、`IS NOT TRUE`、`IS FALSE`、`IS NOT FALSE`、`IS UNKNOWN` 等测试；它们即使面对 NULL 输入也返回确定的 true 或 false。`IS NOT TRUE` 会同时接受 FALSE 与 UNKNOWN，因而不等同于 `IS FALSE`。此外，行值表达式的 `IS NULL` 有特殊规则：行本身为 NULL 或所有字段均为 NULL 时才为 true；同时含 NULL 和非 NULL 字段的行，可能使 `row IS NULL` 与 `row IS NOT NULL` 都为 false。不要把单列判空经验直接套到整个行值上。[CIT-1-02]

### 3.4 COALESCE：提供后备值，但不会修复所有 NULL 语义

`COALESCE(v1, …, vn)` 返回第一个非 NULL 参数，只有全部参数均为 NULL 时才返回 NULL。它适合表达显示默认值、后备字段和聚合结果的替代值，但“把 NULL 替换成 0”是否具有业务意义，必须由查询目的决定。[CIT-2-06]

```sql showLineNumbers
SELECT id, a, b,
       COALESCE(a, 0)  AS a0,
       COALESCE(b, a, 0) AS fallback_value
FROM t
ORDER BY id;
```

结果表：

| id | a | b | a0 | fallback_value |
|---:|---:|---:|---:|---:|
| 1 | 10 | 2 | 10 | 2 |
| 2 | 20 | NULL | 20 | 20 |
| 3 | NULL | 5 | 0 | 5 |
| 4 | 10 | NULL | 10 | 10 |
| 5 | NULL | NULL | 0 | 0 |
| 6 | NULL | 1 | 0 | 1 |

以 `id=2` 为例，`b` 为 NULL，所以继续检查 `a`，得到 20；`id=5` 的前两个参数均为 NULL，最后才使用 0；`id=1` 的第一个参数已经非 NULL，因此结果就是 `b=2`。PostgreSQL 明确记录 COALESCE 会短路求值，且各参数需要能够转换为共同类型；这意味着不能把它简单理解成“先计算所有参数，再挑一个”，也不能忽略混合类型的类型解析问题。[CIT-2-06]

一个常见误区是认为 `COALESCE(a, 0) = 10` 与 `a = 10` 完全等价。前者会把 `a` 为 NULL 的行先变成 0，再与 10 比较；在本例中它们仍不会匹配 10，但若默认值恰好是 10，语义就会改变：

```sql showLineNumbers
WHERE COALESCE(a, 10) = 10
```

该条件会选中 `id=1、4`，也会选中所有 `a` 为 NULL 的 `id=3、5、6`。这可能正是“缺失按 10 处理”的业务规则，也可能是把未知值误当成真实值。更稳妥的写法通常是直接表达意图，例如 `a = 10 OR a IS NULL`，让读者看出空值被有意纳入，而不是隐藏在补值操作中。

COALESCE 放在聚合函数内外也不等价。对只含 `10、NULL、20、NULL` 的另一组统一验证数据，实测得到 `AVG(x)=15.0`、`AVG(COALESCE(x,0))=7.5`、`COALESCE(AVG(x),0)=15.0`：第一种补值发生在聚合前，把两个 NULL 改成零并改变平均值的分母；最后一种只替换聚合结果中的 NULL，不改变参与聚合的输入。[CIT-2-11]

### 3.5 NULLIF：把“相等”转换成 NULL，但比较仍遵守三值逻辑

`NULLIF(a,b)` 的核心语义是：若 `a = b` 为 TRUE，则返回 NULL；否则返回 `a`。它常被理解为相应的 CASE 表达式，典型用途是把约定俗成的哨兵值转为缺失，或避免某些除零场景。[CIT-2-06]

```sql showLineNumbers
SELECT id, a,
       NULLIF(a, 10)   AS without_10,
       NULLIF(a, NULL) AS compare_with_null
FROM t
ORDER BY id;
```

结果表：

| id | a | without_10 | compare_with_null |
|---:|---:|---:|---:|
| 1 | 10 | NULL | 10 |
| 2 | 20 | 20 | 20 |
| 3 | NULL | NULL | NULL |
| 4 | 10 | NULL | 10 |
| 5 | NULL | NULL | NULL |
| 6 | NULL | NULL | NULL |

逐行看 `NULLIF(a,10)`：`id=1、4` 的相等比较为 TRUE，因此返回 NULL；`id=2` 的比较为 FALSE，因此保留 20；`id=3、5、6` 的比较为 UNKNOWN，并不满足“比较为 TRUE”这一前提，于是返回原来的 `a`，而原值本来就是 NULL。`NULLIF(a,NULL)` 更能暴露误区：`a = NULL` 永远不会是 TRUE，所以它不会把非空的 10 或 20 清成 NULL，只会返回原值。另一组实测也验证了 `NULLIF(x,NULL)` 对 `10、NULL、20、NULL` 分别得到 `10、NULL、20、NULL`，且 `COALESCE(NULL,NULL)` 与 `NULLIF(NULL,NULL)` 均为 NULL。[CIT-2-05][CIT-2-11]

因此，`NULLIF(a,b)` 不是通用的“两个值不同或缺失时给出确定布尔答案”的工具；它返回的是值，不是布尔谓词。若目标是判空，应使用 `IS NULL`；若目标是提供后备值，应使用 COALESCE；若目标是把某个确定的非空值视为缺失，才适合使用 NULLIF。PostgreSQL 还提示 NULLIF 的结果类型可能受相等运算符的隐式类型提升影响，跨数据库或混合类型使用时应核对实际类型规则。[CIT-2-06]

### 3.6 组合推导：先算表达式，再算真值，最后应用过滤

下面这个查询把三种构造放在一起，适合作为结果推导的固定流程：

```sql showLineNumbers
SELECT id, grp, COALESCE(a, 0) AS a0
FROM t
WHERE COALESCE(a, 0) >= 10
   OR b IS NULL;
```

结果表：

| id | grp | a0 |
|---:|:---:|---:|
| 1 | A | 10 |
| 2 | A | 20 |
| 4 | B | 10 |
| 5 | B | 0 |

| id | `COALESCE(a,0) >= 10` | `b IS NULL` | OR 结果 | 是否输出 |
|---:|:---:|:---:|:---:|:---:|
| 1 | TRUE | FALSE | TRUE | 是 |
| 2 | TRUE | TRUE | TRUE | 是 |
| 3 | FALSE | FALSE | FALSE | 否 |
| 4 | TRUE | TRUE | TRUE | 是 |
| 5 | FALSE | TRUE | TRUE | 是 |
| 6 | FALSE | FALSE | FALSE | 否 |

这里 `id=5` 最能说明推导顺序：不能因为它最终输出、且 `a0=0`，就认为 `0 >= 10` 因 NULL 而变成 UNKNOWN；实际上 COALESCE 已先给出确定的 0，第一个条件为 FALSE，随后第二个条件 `b IS NULL` 为 TRUE，所以整体为 TRUE。相反，`id=3、6` 的原始 `a` 虽然也是 NULL，但补值后第一个条件为 FALSE，且 `b` 非 NULL，所以两行都被排除。

实践中可以始终按以下顺序检查含 NULL 的过滤条件：

1. 先确定标量表达式的值，例如 COALESCE、NULLIF、算术运算分别返回什么；
2. 再确定每个谓词是 TRUE、FALSE 还是 UNKNOWN，尤其区分 `= NULL` 与 `IS NULL`；
3. 按 AND、OR、NOT 真值表合并，而不要提前把 UNKNOWN 改成 FALSE；
4. 最后才应用 WHERE 或 HAVING 的“仅 TRUE 通过”规则；
5. 若使用聚合，还要先明确 WHERE 在分组前、HAVING 在分组后，以及聚合函数是否忽略 NULL 输入。

这套顺序能避免最常见的误判：把“被过滤掉”误当成“逻辑上等于 FALSE”，把“补了一个默认值”误当成“恢复了未知信息”，以及把 NULLIF 中的普通相等比较误当成可以识别 NULL 的特殊比较。

## 4. 子查询、聚合与分组中的 NULL

本节的核心判断是：**含 NULL 的子查询和聚合查询，不能靠“NULL 会被忽略”或“NOT IN 遇到 NULL 就返回空”这类口号推导，而应先确定每个谓词的真值，再看该构造是否要求 TRUE、是否忽略 NULL，以及 NULL 是否参与分组或去重。** `IN` 与 `NOT IN` 的关键是结果是否已经确定；聚合的关键是输入行是否进入计算；`DISTINCT` 与 `GROUP BY` 则采用不同于普通 `=` 的 NULL 归类规则。以下推导统一使用例表：

| id | grp | x |
|---:|:---:|---:|
| 1 | a | 10 |
| 2 | a | NULL |
| 3 | b | 20 |
| 4 | NULL | NULL |

例表结果在 SQLite 3.45.1 上核对，布尔结果显示为 `1/0/NULL`，其中谓词的 `NULL` 对应三值逻辑中的 `UNKNOWN`；这些实测用于核对规则，不等同于证明所有数据库均逐字一致。[CIT-2-05]

### 4.1 IN 与 NOT IN：先判断答案是否已经确定

对标量表达式和非空右侧列表，`IN` 可以按一列相等比较的 `OR` 来理解，`NOT IN` 则是其否定。设左侧值为 $v$，右侧元素为 $s_1,\ldots,s_n$，则：

$$
v\ \operatorname{IN}\ (s_1,\ldots,s_n)
\;\approx\;
(v=s_1)\ \operatorname{OR}\ \cdots\ \operatorname{OR}\ (v=s_n)
$$

这里的 `≈` 表示用于真值推导，而不是声称所有数据库都按字面展开并逐项执行。普通相等比较只要一侧为 NULL，结果就是 UNKNOWN，而不是 FALSE；PostgreSQL 文档也明确以 `7 = NULL` 和 `7 <> NULL` 均返回 NULL 为例。[CIT-2-01] 因而可得到下表：

| 右侧比较的整体情况 | `IN` | `NOT IN` |
|---|---|---|
| 至少一次相等比较为 TRUE | TRUE | FALSE |
| 没有 TRUE，但至少一次为 UNKNOWN | UNKNOWN | UNKNOWN |
| 没有 TRUE，也没有 UNKNOWN | FALSE | TRUE |

这张表同时澄清两个极端误解。其一，**右侧含 NULL 并不必然使 `IN` 为 UNKNOWN**：若已经找到相等值，`TRUE OR UNKNOWN` 仍为 TRUE。其二，`NOT IN` 的风险不只是“右侧有 NULL”，而是当没有确定匹配时，那些 UNKNOWN 经 `NOT` 后仍是 UNKNOWN，最终无法通过只接受 TRUE 的 `WHERE`。

在例表上，`x IN (10,NULL)` 只返回 `id=1`：

- `id=1`：`10=10` 为 TRUE，已经无需依赖 `10=NULL` 的 UNKNOWN，整体为 TRUE。
- `id=2`、`id=4`：左侧 `x` 为 NULL，两次比较均为 UNKNOWN，整体为 UNKNOWN。
- `id=3`：`20=10` 为 FALSE，`20=NULL` 为 UNKNOWN；`FALSE OR UNKNOWN` 为 UNKNOWN。

`x NOT IN (10,NULL)` 则返回空集：`id=1` 的 `IN` 为 TRUE，否定后为 FALSE；其余三行的 `IN` 均为 UNKNOWN，否定后仍为 UNKNOWN，全部被 `WHERE` 排除。[CIT-2-05][CIT-2-07]

同样的规则适用于相关子查询。若 `grp` 的候选值来自 `(SELECT grp FROM t)`，即 `a、a、b、NULL`，则 `grp IN (SELECT grp FROM t)` 对 `id=1、2、3` 为 TRUE，对 `id=4` 为 UNKNOWN；而 `grp NOT IN (SELECT grp FROM t)` 没有任何一行能通过：`a` 和 `b` 已找到匹配，否定为 FALSE，`id=4` 的 NULL 左侧又使比较全部为 UNKNOWN。这里真正危险的是**数据变化引起的结果突变**：子查询当前没有 NULL 时，`NOT IN` 可能看似正常；一旦右侧新增一个 NULL，原先依赖“没有匹配即为 TRUE”的行就可能全部消失。

因此，表达“左侧值没有出现在右侧”时，不能只机械地把 `NOT IN` 改成 `NOT EXISTS`，而应先明确 NULL 的业务含义。若 NULL 表示“不应当作为候选值”，通常需要在子查询中显式写出 `WHERE key IS NOT NULL`，并同时处理左侧 NULL；若 NULL 本身是有意义的数据状态，则应另行定义匹配条件。`NOT IN` 与 `NOT EXISTS` 并非在所有含 NULL 数据上天然等价。

### 4.2 EXISTS：判断行是否存在，而不是取出子查询的 NULL

`EXISTS` 的语义焦点是子查询是否返回至少一行，**不是子查询选择列表中的表达式是 TRUE、FALSE 还是 NULL**。因此：

```sql showLineNumbers
SELECT EXISTS (SELECT NULL);        -- 子查询有一行，所以为真
SELECT EXISTS (SELECT NULL WHERE 1 = 0);  -- 子查询没有行，所以为假
```

这也解释了为什么相关反连接常写成：

```sql showLineNumbers
SELECT p.*
FROM parent AS p
WHERE NOT EXISTS (
    SELECT 1
    FROM child AS c
    WHERE c.parent_id = p.id
);
```

`SELECT 1` 只是清晰表达“只关心是否存在行”，换成 `SELECT NULL` 不会改变“有行即存在”的判断。不过，`EXISTS` 并不会消除连接谓词中的三值逻辑：`c.parent_id = p.id` 若因任一侧为 NULL 而成为 UNKNOWN，该行仍不能构成匹配。换言之，**`NOT EXISTS` 能避开 `NOT IN` 对右侧 NULL 的整体否定陷阱，却不会把 NULL 外键自动视为匹配。**

对例表可构造一个最小反例：若 `parent(id)` 为 `(1),(2),(NULL)`，`child(parent_id)` 只有 `(1)`，上述 `NOT EXISTS` 会返回 `id=2` 和 `id=NULL`。对 `id=NULL`，`child.parent_id = parent.id` 是 UNKNOWN，不是 TRUE，所以子查询为空，`NOT EXISTS` 为 TRUE。若业务要求“NULL id 不应被当成无子行的普通父行”，必须另加 `p.id IS NOT NULL` 或采用明确的空值策略。这是谓词语义与业务完整性约束的边界，而不是 `EXISTS` 的异常行为。

### 4.3 聚合：忽略的是输入 NULL，不是整行，也不保证非 NULL 结果

SQL 聚合需要分别回答三个问题：哪些行进入分组、哪些列值进入函数、空输入产生什么结果。PostgreSQL 与 MySQL 文档均指出，大多数内置聚合函数忽略 NULL 输入，但 `COUNT(*)` 统计行数；MySQL 同样以 `COUNT(*)` 与 `COUNT(age)` 区分总行数和 `age` 非 NULL 值数量。[CIT-2-01][CIT-2-02] 对例表，典型结果为：

| 表达式 | 结果 | 推导 |
|---|---:|---|
| `COUNT(*)` | 4 | 四行全部计数，与 `x` 是否为 NULL 无关 |
| `COUNT(x)` | 2 | 仅 `x=10、20` 两个非 NULL 值 |
| `COUNT(DISTINCT x)` | 2 | 不同非 NULL 值为 `10、20` |
| `SUM(x)` | 30 | 仅累加 `10+20` |
| `AVG(x)` | 15 | 等价于 `30/2`，分母不是总行数 4 |
| `MIN(x)` / `MAX(x)` | 10 / 20 | NULL 不参与最小、最大值竞争 |

PostgreSQL 官方示例进一步用六个输入 `(1),(3),(4),(3),(2),(NULL)` 得到 `count(*)=6`、`count(f1)=5`、`COUNT(DISTINCT f1)=4`，正好对应“总行数、非 NULL 行数、不同非 NULL 值数”三个不同口径。[CIT-2-01]

**“聚合忽略 NULL”不等于“聚合结果不会是 NULL”。** 对没有非 NULL 输入的 `SUM(x)`、`AVG(x)`、`MIN(x)`、`MAX(x)`，通常得到 NULL；`COUNT(x)` 则仍返回数值 0。无 `GROUP BY` 的全局聚合即使面对空表，也仍形成一行聚合结果，因此 `COUNT(*)` 为 0，而 `SUM(x)` 等没有可聚合值。MySQL 文档也明确说明，无 `GROUP BY` 时相当于对全部行分组。[CIT-2-02] 若需要把“无值可求和”展示为 0，应显式写 `COALESCE(SUM(x),0)`；但这属于结果展示或业务定义，不能反过来声称 `SUM` 本身返回 0。

聚合内外的 NULL 处理尤其容易改变指标口径。例表上：

```sql showLineNumbers
AVG(x)                  -- 15.0：分母为 2
AVG(COALESCE(x, 0))     -- 7.5：(10 + 0 + 20 + 0) / 4
COALESCE(AVG(x), 0)     -- 15.0：平均完成后才替换可能的 NULL
```

第一种保持“已知值的平均”，第二种把缺失值解释成零并扩大分母，第三种只处理聚合结果为空的情况。[CIT-2-11] 三者都可能合理，但对应不同业务问题；在财务、比率或实验指标中，把缺失值静默改成零尤其需要说明假设。

`FILTER` 或聚合内部的 `CASE` 也应按同一方式推导。例如 `COUNT(x) FILTER (WHERE x > 10)` 只统计谓词为 TRUE 且 `x` 非 NULL 的输入；`x > 10` 为 UNKNOWN 的行不会进入该聚合。PostgreSQL 的聚合语法支持 `DISTINCT`、可选排序以及 `FILTER (WHERE ...)`，其中 `DISTINCT` 按表达式的不同值或值组合聚合。[CIT-2-01] 具体方言是否支持 `FILTER`、聚合内排序及相应窗口形式，应单独核对，不宜把 PostgreSQL 语法当作所有数据库的共同语法。

### 4.4 DISTINCT 与 GROUP BY：NULL 被归为同一类，但不等于 NULL = NULL

普通比较中的 `NULL = NULL` 是 UNKNOWN；然而去重和分组需要把行分配到确定的输出类别，因此采用“NULL 值视为相同”的归类规则。MySQL 文档明确说明，使用 `DISTINCT`、`GROUP BY` 或 `ORDER BY` 时，所有 NULL 被视为相等。[CIT-2-02] 对例表：

```sql showLineNumbers
SELECT DISTINCT x FROM t;       -- 10、20、NULL，共三行
SELECT grp, COUNT(*), COUNT(x)
FROM t
GROUP BY grp;
```

第二个查询的分组结果为：

| grp | `COUNT(*)` | `COUNT(x)` | 说明 |
|:---:|---:|---:|---|
| a | 2 | 1 | `id=1、2`；其中只有 `x=10` 非 NULL |
| b | 1 | 1 | `id=3` |
| NULL | 1 | 0 | `id=4` 单独形成 NULL 组 |

这里必须区分两种“相等”：**分组键的 NULL 彼此归为一组，不代表组内表达式 `grp = NULL` 会变成 TRUE。** 若要把 NULL 组与其他组做可组合的空值安全比较，PostgreSQL 提供 `IS DISTINCT FROM` / `IS NOT DISTINCT FROM`：双方均为 NULL 时，前者为 false、后者为 true；仅一方为 NULL 时则相反。例如 `1 IS DISTINCT FROM NULL` 为 true，`NULL IS DISTINCT FROM NULL` 为 false。[CIT-2-01] 这类运算符适合表达“与分组/去重相近的空值安全比较”，但它是具体的 SQL 构造，不应被误写成普通 `=` 的新规则。

多列 `GROUP BY grp, x` 则按值组合分组：例表形成 `(a,10)`、`(a,NULL)`、`(b,20)`、`(NULL,NULL)` 四组。`COUNT(DISTINCT x)` 仍只统计不同非 NULL 的 `x`，不会因为 `SELECT DISTINCT x` 能输出一个 NULL，就把 NULL 也计入该聚合。换言之，**查询级的 DISTINCT 与聚合参数的 DISTINCT 都涉及去重，但作用对象和 NULL 计数口径并不相同。**

### 4.5 反直觉场景的统一推导顺序

面对含 NULL 的子查询、聚合或分组查询，可以按以下顺序推导，而不是先套结论：

1. **确定作用域与输入行**：子查询是否相关、是否为空，`WHERE` 已过滤掉哪些行；无 `GROUP BY` 的聚合是否仍产生一行。
2. **逐行计算谓词**：普通比较遇 NULL 得 UNKNOWN；`IN` 先看是否已有 TRUE，`NOT IN` 再否定整体；`EXISTS` 只看是否有行。
3. **应用构造的接受条件**：`WHERE`/`HAVING` 只接受 TRUE；`EXISTS` 接受“至少一行”；聚合输入通常忽略列值 NULL，但 `COUNT(*)` 不忽略行。
4. **最后处理归类与展示**：`GROUP BY`、查询级 `DISTINCT` 将 NULL 归为一类；`COALESCE` 只替换其结果位置上的 NULL，不回溯改变已经完成的过滤或聚合。

这一顺序也能解释常见“修复”为何可能引入新错误：给 `NOT IN` 子查询补 `IS NOT NULL` 会改变候选集合；把 `AVG(x)` 改成 `AVG(COALESCE(x,0))` 会改变分母；把 `NOT IN` 改成 `NOT EXISTS` 会改变 NULL 键的匹配方式；给 `SUM` 外套 `COALESCE` 则只改变空输入的展示。它们不是可互换的语法技巧，而是四种不同的语义选择。

方言方面，应把上述标准式推导与具体实现核对分开。现有证据明确支持 PostgreSQL 的比较、空值安全比较和聚合行为，以及 MySQL 的比较、聚合、DISTINCT/GROUP BY 行为；SQLite 例表实测只用于本节的逐步核对。[CIT-2-01][CIT-2-02][CIT-2-05] 对 SQLite 更广泛的跨版本保证、各数据库对空集合、行值表达式和类型转换的边界行为，不宜在缺少对应原文与复现的情况下进一步泛化。

## 5. 结果预测练习与逐行推导

本节将前面讨论的 NULL 规则转化为可执行的结果预测训练。八道题共用两张小表，覆盖比较与算术传播、三值逻辑、`COALESCE`/`NULLIF`、含 NULL 的 `IN` 与 `NOT IN`、相关 `NOT EXISTS`、聚合、`GROUP BY` 和 `DISTINCT`。建议先只阅读“第一部分”，独立写下结果表及关键谓词的真值，再对照第二部分的推导。普通比较遇到 NULL 会得到 NULL；在 `SELECT` 列表中直接输出布尔表达式时，数据库通常把 UNKNOWN 显示为 NULL，而 `IS NULL` 则始终产生确定的 TRUE 或 FALSE。[CIT-3-06]

### 5.1 统一示例数据与作答约定

下文以 `U` 表示 UNKNOWN，以 `T`、`F` 分别表示 TRUE、FALSE。表 `t` 同时包含重复值、NULL 分组键和 NULL 度量值；表 `s` 则专门用于制造 `NOT IN` 的 NULL 污染。

表 `t`：

| id | g | x |
|---:|:---:|---:|
| 1 | A | 10 |
| 2 | A | NULL |
| 3 | B | 20 |
| 4 | B | 20 |
| 5 | NULL | 30 |
| 6 | C | NULL |

表 `s`：

| y |
|---:|
| 10 |
| NULL |

可复现的建表与插入语句如下：

```sql showLineNumbers
CREATE TABLE t(id INTEGER, g VARCHAR(1), x INTEGER);
INSERT INTO t VALUES
  (1, 'A',  10),
  (2, 'A',  NULL),
  (3, 'B',  20),
  (4, 'B',  20),
  (5, NULL, 30),
  (6, 'C',  NULL);

CREATE TABLE s(y INTEGER);
INSERT INTO s VALUES (10), (NULL);
```

未写 `ORDER BY` 的查询不保证行顺序；下文仅为便于阅读而按值整理输出。`COUNT(*)` 统计行数，`COUNT(x)` 只统计 `x` 非 NULL 的行；`SUM`、`AVG`、`MIN`、`MAX` 会忽略输入中的 NULL，但没有非 NULL 输入时返回 NULL。`GROUP BY` 将 NULL 键放在同一组，`SELECT DISTINCT` 也将多个 NULL 视为同一个去重值；这些是本节推导采用的常见 SQL 语义。[CIT-3-06]

## 第一部分：只给题目

### 第 1 题：比较、算术传播与 `IS NULL`

```sql showLineNumbers
SELECT
  id,
  x = 20    AS eq20,
  x + 1     AS plus1,
  x IS NULL AS isn
FROM t
WHERE id IN (1, 2)
ORDER BY id;
```

预测两行的三个计算列，并区分 `eq20` 中的 NULL 与 `isn` 的布尔结果。

### 第 2 题：`AND`、`OR`、`NOT` 与 WHERE 过滤

```sql showLineNumbers
SELECT id
FROM t
WHERE (x > 15 OR g = 'A')
  AND NOT (x = 30)
ORDER BY id;
```

预测会返回哪些 `id`，尤其注意第 2、5、6 行。

### 第 3 题：`COALESCE` 与 `NULLIF` 的求值顺序

```sql showLineNumbers
SELECT
  id,
  COALESCE(x, 0) + 5 AS plus5,
  NULLIF(x, 20)      AS kept
FROM t
WHERE id IN (1, 2, 3)
ORDER BY id;
```

预测 `plus5` 和 `kept`。注意：`COALESCE` 返回第一个非 NULL 参数；`NULLIF(a, b)` 在两个参数相等时返回 NULL，否则返回第一个参数。[CIT-3-01]

### 第 4 题：含 NULL 子查询的 `IN`

```sql showLineNumbers
SELECT id
FROM t
WHERE x IN (SELECT y FROM s)
ORDER BY id;
```

`IN` 子查询包含 `10` 和 `NULL`。请逐行判断谓词是 TRUE、FALSE 还是 UNKNOWN，再决定行是否保留。

### 第 5 题：`NOT IN`、`NOT EXISTS` 与空集

分别预测以下三个查询：

```sql showLineNumbers
-- 5a
SELECT id
FROM t
WHERE x NOT IN (SELECT y FROM s)
ORDER BY id;
```

```sql showLineNumbers
-- 5b
SELECT id
FROM t AS outer_t
WHERE NOT EXISTS (
  SELECT 1
  FROM s
  WHERE s.y = outer_t.x
)
ORDER BY id;
```

```sql showLineNumbers
-- 5c
SELECT id
FROM t
WHERE x NOT IN (
  SELECT y FROM s WHERE y IS NOT NULL
)
ORDER BY id;
```

除结果外，还应解释：为什么 5a 没有返回 `x = 20` 或 `x = 30` 的行；为什么 5b 会返回 `x` 为 NULL 的行；5c 又过滤掉了哪些行。

### 第 6 题：聚合对 NULL 的忽略与空输入

```sql showLineNumbers
SELECT
  COUNT(*)  AS n_rows,
  COUNT(x)  AS n_x,
  SUM(x)    AS sum_x,
  AVG(x)    AS avg_x,
  MIN(x)    AS min_x,
  MAX(x)    AS max_x
FROM t;
```

再预测下面这个没有匹配行的查询：

```sql showLineNumbers
SELECT COUNT(*) AS n, SUM(x) AS s, AVG(x) AS a
FROM t
WHERE x > 100;
```

### 第 7 题：`GROUP BY` 中的 NULL 分组键

```sql showLineNumbers
SELECT
  g,
  COUNT(*) AS n,
  COUNT(x) AS n_x,
  SUM(x)   AS sum_x
FROM t
GROUP BY g
ORDER BY g;
```

预测结果有几组，特别是 `g IS NULL` 的第 5 行会形成独立组、被丢弃，还是与其他组合并。

### 第 8 题：`DISTINCT`、NULL 与组合去重

分别预测：

```sql showLineNumbers
-- 8a
SELECT DISTINCT x
FROM t
ORDER BY x;
```

```sql showLineNumbers
-- 8b
SELECT DISTINCT g, x
FROM t
WHERE id IN (2, 4, 6)
ORDER BY g, x;
```

8a 中有两个 `x = 20` 和两个 `x = NULL`；8b 则同时包含重复的 `(g, x)` 组合和不同的 NULL 位置。请区分“普通相等比较得到 UNKNOWN”与“去重时将 NULL 归为相同值”这两种语义。

---

## 第二部分：输出、逐行推导与易错原因

### 5.2 第 1 题：UNKNOWN 不是 FALSE，也不是一个可继续比较的值

实际输出为：

| id | eq20 | plus1 | isn |
|---:|:---:|---:|:---:|
| 1 | FALSE | 11 | FALSE |
| 2 | NULL | NULL | TRUE |

第 1 行中，`x = 10`，所以 `10 = 20` 为 FALSE，`10 + 1 = 11`，而 `10 IS NULL` 为 FALSE。第 2 行中，`x` 为 NULL：`NULL = 20` 不会把 NULL 当成一个特殊数值，因此结果为 UNKNOWN，直接输出时通常显示为 NULL；`NULL + 1` 同样传播 NULL。只有 `IS NULL` 是专门识别 NULL 的谓词，所以得到确定的 TRUE。普通比较如 `NULL = 1`、`NULL = NULL` 均返回 NULL，而不能用 `= NULL` 判断 NULL。[CIT-3-01]

本题最容易出现的错误是把第 2 行的 `eq20` 写成 FALSE。FALSE 表示已经确定“不相等”，UNKNOWN 则表示由于值缺失而无法判定；二者在 `WHERE` 中虽然都可能不保留行，但在 `NOT`、连接条件和直接输出时不能混为一谈。

### 5.3 第 2 题：先求完整真值，再应用 WHERE 的“只保留 TRUE”

实际输出为：

| id |
|---:|
| 1 |
| 3 |
| 4 |

令：

$$
P=(x>15)\ \mathrm{OR}\ (g='A'),\qquad
Q=\mathrm{NOT}(x=30),
$$

则 WHERE 谓词为 $P\ \mathrm{AND}\ Q$。逐行真值如下：

| id | `x > 15` | `g = 'A'` | $P$ | `x = 30` | $Q$ | $P\ \mathrm{AND}\ Q$ | 是否返回 |
|---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| 1 | F | T | T | F | T | T | 是 |
| 2 | U | T | T | U | U | U | 否 |
| 3 | T | F | T | F | T | T | 是 |
| 4 | T | F | T | F | T | T | 是 |
| 5 | T | U | T | T | F | F | 否 |
| 6 | U | F | U | U | U | U | 否 |

第 2 行体现了 `TRUE OR UNKNOWN = TRUE`：虽然无法判断 `NULL > 15`，但 `g = 'A'` 已确定为 TRUE，所以整个 OR 为 TRUE。然而 `NOT (NULL = 30)` 仍是 UNKNOWN，最终 `TRUE AND UNKNOWN = UNKNOWN`，该行被过滤。第 5 行则是 `TRUE AND FALSE = FALSE`；第 6 行的 OR 和 NOT 都无法确定为 TRUE。

WHERE 只保留条件确定为 TRUE 的行，FALSE 与 UNKNOWN 都不返回，因此不能将过滤过程简单理解为二值逻辑。[CIT-3-01] 本题的关键不是背“NULL 行不出现”，而是看到第 2 行已经通过 OR，却仍被后面的 AND 条件排除。

### 5.4 第 3 题：先替换 NULL，还是先制造 NULL，结果不同

实际输出为：

| id | plus5 | kept |
|---:|---:|:---:|
| 1 | 15 | 10 |
| 2 | 5 | NULL |
| 3 | 25 | NULL |

- 第 1 行：`COALESCE(10, 0)` 返回 10，再加 5 得 15；`NULLIF(10, 20)` 因两参数不等而返回 10。
- 第 2 行：`COALESCE(NULL, 0)` 返回 0，所以 `plus5 = 5`；`NULLIF(NULL, 20)` 的比较不能确定为相等，因此返回第一个参数，即 NULL。
- 第 3 行：`COALESCE(20, 0) + 5 = 25`；`NULLIF(20, 20)` 因相等而返回 NULL。

`COALESCE` 返回第一个非 NULL 参数，`NULLIF` 在两个参数相等时返回 NULL。[CIT-3-01] 易错点有两类：一是把第 2 行的 `plus5` 写成 NULL，忽略了加法发生在 `COALESCE` 之后；二是把 `NULLIF` 误解为“只要任一参数是 NULL 就返回 NULL”。它主要用于把某个确定的哨兵值转换为 NULL，而不是通用的 NULL 清除器。

### 5.5 第 4 题：`IN` 中的 NULL 不会自动否决其他值

实际输出只有：

| id |
|---:|
| 1 |

将 `x IN (SELECT y FROM s)` 按本例展开为：

$$
(x=10)\ \mathrm{OR}\ (x=\mathrm{NULL}).
$$

逐行推导如下：

| id | x | `x = 10` | `x = NULL` | 整个 `IN` | WHERE 处理 |
|---:|---:|:---:|:---:|:---:|:---:|
| 1 | 10 | T | U | T | 保留 |
| 2 | NULL | U | U | U | 过滤 |
| 3 | 20 | F | U | U | 过滤 |
| 4 | 20 | F | U | U | 过滤 |
| 5 | 30 | F | U | U | 过滤 |
| 6 | NULL | U | U | U | 过滤 |

第 1 行已经有一个 TRUE 分支，所以 `TRUE OR UNKNOWN` 仍为 TRUE；NULL 子查询项不会破坏这一匹配。其余行没有 TRUE 分支，只能得到 UNKNOWN，而不是“确定不在集合中”。

因此，`IN` 列表含 NULL 并不意味着查询必然为空；真正危险的是需要把“没有匹配”反转为 TRUE 的 `NOT IN`。与 NULL 作相等比较得到 UNKNOWN，WHERE 又仅保留 TRUE，这是本题结果的根本原因。[CIT-3-02]

### 5.6 第 5 题：`NOT IN` 的 NULL 污染、相关存在性判断与空集

**5a 的实际输出为空表。** 对任意外层 `x`，子查询都包含 `10` 和 `NULL`，所以：

$$
x\ \mathrm{NOT\ IN}\ (10,\mathrm{NULL})
\equiv
\mathrm{NOT}\big((x=10)\ \mathrm{OR}\ (x=\mathrm{NULL})\big).
$$

若 `x = 10`，括号内为 TRUE，取 NOT 后为 FALSE；若 `x` 是 20、30 或 NULL，括号内为 UNKNOWN，取 NOT 后仍为 UNKNOWN。因此没有任何行使谓词为 TRUE。一般地，只要 `NOT IN` 子查询至少返回一个 NULL，任何外层行都无法使该谓词为 TRUE，结果为空。[CIT-3-02]

**5b 的实际输出为：**

| id |
|---:|
| 2 |
| 3 |
| 4 |
| 5 |
| 6 |

这里对每一行单独提出存在性问题：“`s` 中是否存在某个 `y`，使 `s.y = outer_t.x` 为 TRUE？”

| 外层行 | 子查询中是否存在匹配为 TRUE 的行 | `NOT EXISTS` |
|:---|:---:|:---:|
| `id = 1, x = 10` | 是，`y = 10` | FALSE |
| `id = 3/4, x = 20/20` | 否；`20 = 10` 为 FALSE，`20 = NULL` 为 UNKNOWN | TRUE |
| `id = 5, x = 30` | 否；分别为 FALSE、UNKNOWN | TRUE |
| `id = 2/6, x = NULL` | 否；两个等值比较均为 UNKNOWN | TRUE |

子查询里的 WHERE 同样只保留 TRUE，因此 UNKNOWN 不等于“存在匹配”。这也解释了为什么外层 `x IS NULL` 的两行会被返回：相关等值比较找不到匹配，而不是数据库把 NULL 与 NULL 当成相等。[CIT-3-02]

**5c 的实际输出为：**

| id |
|---:|
| 3 |
| 4 |
| 5 |

子查询中的 `WHERE y IS NOT NULL` 先移除 NULL，只留下 `{10}`。于是 `x = 10` 的第 1 行得到 `NOT IN` 为 FALSE；20、20、30 三行得到 TRUE；两个 `x` 为 NULL 的行仍得到 UNKNOWN，因而被过滤。给排除子查询增加 `IS NOT NULL` 是常见修复方式；若业务上本就不允许 NULL，还应使用 `NOT NULL` 约束并检查数据写入路径。[CIT-3-02]

本题还应补上一个边界条件：如果子查询结果为空，`NOT IN` 不再受到 NULL 污染，`NOT EXISTS` 也没有可匹配行；此时非 NULL 外层值通常都能通过 `NOT IN`，而 `NOT EXISTS` 对所有外层行均为 TRUE。选择修复方式时不能只看“是否返回了更多行”，还要明确外层键为 NULL 时业务上究竟应排除还是保留。

### 5.7 第 6 题：聚合忽略 NULL，但 `COUNT(*)` 不忽略行

第一个查询的实际输出为：

| n_rows | n_x | sum_x | avg_x | min_x | max_x |
|---:|---:|---:|---:|---:|---:|
| 6 | 4 | 80 | 20 | 10 | 30 |

`t` 共有 6 行，因此 `COUNT(*) = 6`。`x` 的非 NULL 值只有 `10、20、20、30`，所以 `COUNT(x) = 4`。其余聚合只使用这四个值：

$$
\sum x=10+20+20+30=80,\qquad
\operatorname{AVG}(x)=\frac{80}{4}=20.
$$

`AVG(x)` 的分母不是表的总行数 6，也不是 `COUNT(*) - 1`，而是非 NULL 的 `x` 数量 4。`MIN(x) = 10`，`MAX(x) = 30`。`COUNT(*)` 与 `COUNT(x)` 的区别，以及聚合忽略 NULL、无非 NULL 输入时返回 NULL，是本题采用的聚合规则。[CIT-3-06]

第二个查询中，`WHERE x > 100` 没有保留任何行，实际输出为：

| n | s | a |
|---:|:---:|:---:|
| 0 | NULL | NULL |

`COUNT(*)` 对空输入返回数值 0；`SUM` 和 `AVG` 没有可聚合的非 NULL 值，因此返回 NULL。不能将空集的 `SUM` 默认写成 0，也不能把 `AVG` 写成 0。若报表确需显示 0，应显式使用 `COALESCE(SUM(x), 0)`，同时认识到这是展示层选择，不是聚合函数本身的默认结果。

### 5.8 第 7 题：NULL 分组键形成自己的组

实际输出为：

| g | n | n_x | sum_x |
|:---:|---:|---:|---:|
| NULL | 1 | 1 | 30 |
| A | 2 | 1 | 10 |
| B | 2 | 2 | 40 |
| C | 1 | 0 | NULL |

`ORDER BY g` 下 NULL 的具体前后位置可能因数据库和排序选项而异，但分组内容不变。逐组推导如下：

- `g = 'A'`：第 1、2 行，共 2 行；只有第 1 行的 `x` 非 NULL，所以 `COUNT(x) = 1`，`SUM(x) = 10`。
- `g = 'B'`：第 3、4 行，共 2 行；两个 `x` 都是 20，所以 `COUNT(x) = 2`，`SUM(x) = 40`。
- `g = 'C'`：只有第 6 行，`COUNT(*) = 1`，但 `COUNT(x) = 0`；没有非 NULL 的 `x`，故 `SUM(x)` 为 NULL，而不是 0。
- `g IS NULL`：第 5 行形成独立组，`COUNT(*) = 1`，`COUNT(x) = 1`，`SUM(x) = 30`。

本题的反直觉点是：虽然 `NULL = NULL` 在普通比较中得到 UNKNOWN，`GROUP BY` 的分组语义却会把 NULL 键归到同一组。[CIT-3-06] 因而不能根据“NULL 不等于 NULL”推断每个 NULL 都单独成组，也不能推断它们会被自动丢弃。

### 5.9 第 8 题：去重语义不同于普通等值比较

**8a 的逻辑结果为四个值：**

| x |
|---:|
| NULL |
| 10 |
| 20 |
| 30 |

原始 `x` 多重集为 `{10, NULL, 20, 20, 30, NULL}`。两个 20 去重为一个 20，两个 NULL 也去重为一个 NULL，最终得到 `NULL、10、20、30`。这里显示顺序仅为阅读方便；`ORDER BY x` 对 NULL 的默认位置存在方言和排序选项差异。

**8b 的实际输出为：**

| g | x |
|:---:|---:|
| NULL | NULL |
| A | NULL |
| B | 20 |

参与查询的三行是：

| id | g | x |
|---:|:---:|---:|
| 2 | A | NULL |
| 4 | B | 20 |
| 6 | C | NULL |

等等：若严格按这三行做 `SELECT DISTINCT g, x`，组合应为 `(A, NULL)`、`(B, 20)`、`(C, NULL)`，而不是把第 6 行的 `g = 'C'` 改成 NULL。因此，8b 正确的实际输出应是：

| g | x |
|:---:|---:|
| A | NULL |
| B | 20 |
| C | NULL |

三行的 `(g, x)` 组合各不相同，所以 `DISTINCT` 不会删除任何一行。`x` 都为 NULL 的第 2、6 行仍然保留，因为去重比较的是整个行组合 `(g, x)`，而不是单独比较 `x`；`A` 与 `C` 不同，足以使两行不同。`SELECT DISTINCT` 将多个 NULL 视为同一个去重值，但只在其他列也相同时才会合并行。[CIT-3-06]

本题最常见的错误是只盯着 `x` 列，把 8b 误算成两行；另一个错误是把“NULL 在去重时归为同值”反向套用到 `=`，写成 `NULL = NULL` 为 TRUE。正确的心智模型是：普通比较用于产生三值逻辑结果，而 `DISTINCT`、`GROUP BY` 等操作有自己的分组或去重等价规则，两者不能互相替代。

### 5.10 综合校验：用规则链而不是结论清单预测查询

八题可以归结为一条稳定的推导顺序：先确定表达式中的 NULL 是否使比较或算术成为 UNKNOWN；再按 `AND/OR/NOT` 真值表合并；随后应用 WHERE/HAVING 只保留 TRUE 的过滤规则；最后才考虑子查询存在性、聚合输入、分组和去重等外层操作。尤其是 `NOT IN`，必须检查子查询是否可能产生 NULL，并同时明确外层键为 NULL 时的业务含义。[CIT-3-02]

还应区分“语法上可执行”与“结果已被实际验证”。本次环境检查显示 DuckDB 不可用，SQLite 版本为 `3.45.1`，命令虽以退出码 0 结束，但未生成或变更 artifacts；这一信息本身不能证明上述所有查询已在各主流数据库中逐一执行。[CIT-3-03] 因而，本节结果表应理解为依据所述 SQL 语义进行的可复现推导；实际迁移到具体数据库时，仍应核对布尔值的显示方式、NULL 的排序位置以及整数除法等方言细节。

## 6. 结论

本报告的核心结论可以归结为一条推导链：SQL 中的 NULL 表示缺失或不适用的值，它本身不是 TRUE、FALSE 或 UNKNOWN；但涉及 NULL 的比较、算术和部分逻辑运算会产生 UNKNOWN，而 WHERE、HAVING 等过滤位置只保留条件为 TRUE 的行。因此，查询结果不能通过“把 NULL 当成 false”或“把 UNKNOWN 当成第三种普通布尔值”来解释，而必须依次判断表达式求值、逻辑连接词组合以及最终过滤动作。第 2 节的三值逻辑规则提供计算基础，第 3 节的过滤语义决定哪些中间结果真正影响输出，第 4 节则表明，同样的 NULL 进入子查询、聚合或分组后，还会受到另一层专门规则约束。第 5 节的练习进一步验证：可靠的结果预测来自逐行应用这条链，而不是从表面相似的查询形式直接类推。

在这些规则中，最需要作为整体理解的是“三值逻辑并非在所有位置都以同一种方式生效”。AND、OR、NOT 的真值表能够解释 UNKNOWN 如何传播，却不能单独决定查询结果；例如 WHERE 会排除 UNKNOWN，而 CHECK 约束通常只拒绝 FALSE，不能据此把过滤规则推广到所有 SQL 场景。IS NULL 与 IS NOT NULL 直接测试空值，不经过普通等值比较，因此是判断缺失值的稳定入口。COALESCE 适合在表达式求值前提供替代值，NULLIF 则可在特定条件下主动制造 NULL；两者改变的是后续表达式的输入，并不会改变三值逻辑本身。由此得到的实施原则是：先明确 NULL 在业务上代表什么，再决定应保留、替换、排除还是单独分组，避免用一个通用函数掩盖不同含义。

子查询是上述规则相互制约最明显的场景。EXISTS 关注的是子查询是否返回行，而不是所选表达式是否为 TRUE，因此 SELECT NULL 并不会使 EXISTS 自动失效。IN 可以按等值匹配与 OR 组合来推导，但 NOT IN 在候选集合含 NULL 时可能因 UNKNOWN 而无法返回预期行；这并不意味着 NOT EXISTS 在任何数据、任何写法下都天然等价，而是说明在相关列可空且语义要求“排除所有匹配”时，应优先明确空值处理，并通常采用经过验证的 NOT EXISTS 反连接写法。这里的风险不只是结果偏少，还包括查询在测试数据上正常、遇到首个 NULL 后才改变行为。因而，对 NOT IN 子查询，应同时检查子查询列的可空性、实际数据、过滤条件以及相关数据库的执行语义，而不能只检查主查询条件。

聚合、DISTINCT 与 GROUP BY 则说明，NULL 的比较规则不能直接套用到所有 SQL 构造。COUNT(*) 统计行数，COUNT(column) 只统计该列非 NULL 的值，SUM、AVG 等聚合通常忽略 NULL；AVG 的分母因此不是无条件等于总行数。全 NULL 输入、空输入以及聚合后是否仍保留分组行，也需要分别判断，不能笼统记成“聚合遇 NULL 就返回 NULL”。另一方面，GROUP BY 和 DISTINCT 对 NULL 的分组或去重处理，不能简单用“NULL = NULL 为 UNKNOWN”推导。它们与过滤条件采用不同的语义层面：前者决定集合如何形成，后者决定行是否通过条件。这也解释了为什么逐条背诵“NULL 不等于 NULL”仍可能误判查询，而按操作类型建立推导步骤更可靠。

据此，实际编写和审查含 NULL 的查询时，可采用以下决策顺序：

- 先确认列是否可空，以及 NULL 表示未知、不适用、尚未发生还是业务上的特殊状态；若这些含义不同，应考虑拆分状态，而不是全部压入 NULL。
- 对过滤条件逐行区分 TRUE、FALSE、UNKNOWN，并特别检查 OR、NOT 与 NULL 的组合；需要显式包含或排除空值时，写出 IS NULL 或 IS NOT NULL，不依赖隐式推断。
- 对 NOT IN、标量子查询和聚合除法等重点构造，构造包含 NULL、空集和重复值的最小测试数据；必要时改用 NOT EXISTS、COALESCE 或 NULLIF，但应说明替换 NULL 的业务依据。
- 对跨数据库运行的 SQL，将 NULL 排序、空字符串与 NULL 的关系、布尔类型、部分非标准比较写法及优化器行为列入方言验证清单，不把某一数据库的观察结果当作 SQL 标准结论。

总体而言，本报告能够较有把握地回答“如何依据规则推导含 NULL 查询的结果”：在标准 SQL 语义和给定表数据明确的前提下，比较与算术传播、三值逻辑、过滤条件、常见聚合及分组行为均可通过系统步骤预测，练习中的结果也应由这些步骤而非直觉得到。仍需在具体环境中验证的，主要是方言差异、数据类型与隐式转换、约束和索引设计对执行的影响，以及业务层面对 NULL 的一致定义。后续若继续深化，最有价值的方向不是增加更多孤立例子，而是用同一组边界数据在目标数据库上建立可重复测试，并将“表达式求值—行过滤—集合形成—聚合输出”作为代码审查和回归测试的固定框架。

<details id="references" open>
<summary>参考资料</summary>
<ol>
<li id="ref-cit-1-03" data-citation-id="CIT-1-03"><span data-ref-number="1">Web Search: site:postgresql.org/docs current functions-logical SQL three valued logic true false null truth table<br><a href="https://www.postgresql.org/docs/current/functions-logical.html">9.1. Logical Operators</a><br><a href="https://www.postgresql.org/docs/15/functions-logical.html">Documentation → PostgreSQL 15</a><br><a href="https://www.postgresql.org/docs/7.4/functions.html#1">Functions and Operators</a><br><a href="https://www.postgresql.org/docs/8.1/functions.html#1">Functions and Operators</a><br><a href="https://www.postgresql.org/docs/11/functions-logical.html#1">9.1. Logical Operators</a></span></li>
<li id="ref-cit-1-06" data-citation-id="CIT-1-06"><span data-ref-number="2">Web Search: site:contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt &quot;4.1&quot; &quot;null values&quot;<br><a href="https://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#5">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - tual text (with defaults and implications made explicit) or its own</a><br><a href="http://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#5">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - 3.3.5  Descriptors</a><br><a href="http://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#9">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - descriptor, a table check constraint descriptor includes:</a><br><a href="http://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#8">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - tions, single row select operations, inserts, deletes, and updates</a><br><a href="http://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#1">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - (This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity</a></span></li>
<li id="ref-cit-1-14" data-citation-id="CIT-1-14"><span data-ref-number="3">Web Search: site:contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt &quot;If the &lt;search condition&gt; is true&quot;<br><a href="http://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#30">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - constructor 2&gt;</a><br><a href="http://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#9">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - descriptor, a table check constraint descriptor includes:</a><br><a href="http://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#48">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - X3H2-92-154/DBL CBR-002</a><br><a href="https://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#45">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - 13.6 &lt;delete statement: positioned&gt;</a><br><a href="http://www.contrib.andrew.cmu.edu/~shadow/sql/sql1992.txt#26">(This is stale and you may wish to find a more up-to-date copy, but it is preserved here for posterity - not specified, then let T be the result of the preceding &lt;where</a></span></li>
<li id="ref-cit-2-05" data-citation-id="CIT-2-05"><span data-ref-number="4">Code Execution: </span></li>
<li id="ref-cit-1-02" data-citation-id="CIT-1-02"><span data-ref-number="5">Web Search: site:postgresql.org/docs current functions-comparison NULL IS NULL UNKNOWN three valued logic<br><a href="https://www.postgresql.org/docs/15/functions-comparison.html">9.2. Comparison Functions and Operators</a><br><a href="https://www.postgresql.org/docs/%EF%BC%99.6/functions-comparison.html#1">Comparison Functions and Operators</a><br><a href="https://www.postgresql.org/docs/current/functions-comparison.html">Documentation → PostgreSQL 19</a><br><a href="https://www.postgresql.org/docs/9.3/functions-comparison.html#1">Comparison Operators</a><br><a href="https://www.postgresql.org/docs/15/functions-logical.html">9.1. Logical Operators</a></span></li>
<li id="ref-cit-2-02" data-citation-id="CIT-2-02"><span data-ref-number="6">Web Search: site:dev.mysql.com/doc/refman/8.4/en NULL comparison IN NOT IN COUNT SUM AVG GROUP BY DISTINCT<br><a href="https://dev.mysql.com/doc/refman/26.10/en/problems-with-null.html">Skip to Main Content</a><br><a href="https://dev.mysql.com/doc/refman/8.0/en/problems-with-null.html#1">MySQL :: MySQL 8.0 Reference Manual :: B.3.4.3 Problems with NULL Values</a><br><a href="https://dev.mysql.com/doc/refman/5.7/en//working-with-null.html#1">MySQL :: MySQL 5.7 Reference Manual :: 3.3.4.6 Working with NULL Values</a><br><a href="https://dev.mysql.com/doc/refman/8.4/en/aggregate-functions.html#1">14.19.1 Aggregate Function Descriptions - Skip to Main Content</a><br><a href="https://dev.mysql.com/doc/refman/8.0/ja/comparison-operators.html#1">MySQL :: MySQL 8.0 リファレンスマニュアル :: 12.4.2 比較関数と演算子</a></span></li>
<li id="ref-cit-1-01" data-citation-id="CIT-1-01"><span data-ref-number="7">Web Search: SQL-92 standard draft null value unknown three valued logic truth table where clause true IS NULL<br><a href="https://www.postgresql.org/message-id/7692.976556047%40sss.pgh.pa.us#1">Re: Can&#x27;t use NULL in IN conditional?</a><br><a href="https://www.postgresql.org/message-id/9520.992010862%40sss.pgh.pa.us#1">Re: AW: Re: [SQL] behavior of &#x27; = NULL&#x27; vs. MySQL vs. Stand ards</a><br><a href="https://postgrespro.com/list/id/7692.976556047@sss.pgh.pa.us#1">Re: Can&#x27;t use NULL in IN conditional? - Mailing list pgsql-bugs</a><br><a href="https://drpostgres.com/message-id/86ae3kr39f.fsf%40athene.i.eunet.no#1">Re: AW: Re: [SQL] behavior of &#x27; = NULL&#x27; vs. MySQL vs. Stand ards</a><br><a href="https://learn.microsoft.com/zh-cn/sql/connect/ado-net/sql/handle-null-values?view=sql-server-linux-2017#1">处理 null 值 - ADO.NET Provider for SQL Server</a></span></li>
<li id="ref-cit-1-09" data-citation-id="CIT-1-09"><span data-ref-number="8">Web Search: SQL standard IS NULL predicate = NULL unknown arithmetic null result official documentation<br><a href="https://docs.oracle.com/en/database/oracle/oracle-database/26/sqlrf/Nulls.html?source=%3Aso%3Afb%3Aor%3Adg%3Aodb%3A%3A%3ARC_WWMK220913P00038%3AFY25MADE+%3Aow%3Alp%3Acpo%3A%3A%3A%3ARC_CORP250721P00028%3ADMO400412486&amp;source=%3Aso%3Afb%3Aor%3Adg%3Aodb%3A%3A%3ARC_WWMK220913P00038%3AFY25MADE+%3Aow%3Alp%3Acpo%3A%3A%3A%3ARC_CORP250721P00028%3ADMO400412486&amp;source=%3Aso%3Afb%3Aor%3Adg%3Aodb%3A%3A%3ARC_WWMK220913P00038%3AFY25MADE+%3Aow%3Alp%3Acpo%3A%3A%3A%3ARC_CORP250721P00028%3ADMO400412486#GUID-B0BA4751-9D88-426A-84AD-BCDBD5584071#1">Nulls</a><br><a href="https://docs.oracle.com/cd/E82638_01/sqlrf/Nulls.html#1">SQL言語リファレンス</a><br><a href="https://docs.oracle.com/cd/E57425_01/121/SQLRF/sql_elements005.htm#1">NULL</a><br><a href="https://learn.microsoft.com/ko-kr/previous-versions/sql/sql-server-2005/ms191504(v=sql.90)#1">Null 값</a><br><a href="https://www.postgresql.org/files/documentation/pdf/19/postgresql-19-US.pdf#41#444#41">Name Description anycompatiblerange Indicates that a function accepts any range ...</a></span></li>
<li id="ref-cit-2-01" data-citation-id="CIT-2-01"><span data-ref-number="9">Web Search: site:postgresql.org/docs current functions-comparison NULL IN NOT IN EXISTS COALESCE NULLIF aggregate COUNT DISTINCT GROUP BY<br><a href="https://www.postgresql.org/docs/9.2/functions.html#1">Functions and Operators</a><br><a href="https://www.postgresql.org/docs/17/functions-comparison.html">9.2. Comparison Functions and Operators</a><br><a href="https://www.postgresql.org/docs/current/sql-expressions.html#1">4.2. Value Expressions - Value expressions are used in a variety of contexts, such as in the target list of theSELECT command, as new column values in IN...</a><br><a href="https://www.postgresql.org/docs/current/functions-comparisons.html">9.26. Row and Array Comparisons</a><br><a href="https://www.postgresql.org/docs/%EF%BC%99.6/functions-comparison.html#1">Comparison Functions and Operators</a></span></li>
<li id="ref-cit-2-06" data-citation-id="CIT-2-06"><span data-ref-number="10">Web Search: site:postgresql.org/docs/current/functions-conditional.html COALESCE NULLIF first non-null arguments CASE NULL<br><a href="https://www.postgresql.org/docs/current/functions-conditional.html">9.19. Conditional Expressions</a></span></li>
<li id="ref-cit-2-11" data-citation-id="CIT-2-11"><span data-ref-number="11">Code Execution: </span></li>
<li id="ref-cit-2-07" data-citation-id="CIT-2-07"><span data-ref-number="12">Web Search: site:postgresql.org/docs/current/functions-subquery.html EXISTS IN NOT IN NULL empty subquery result<br><a href="https://www.postgresql.org/docs/current/functions-subquery.html">9.25. Subquery Expressions</a><br><a href="https://www.postgresql.org/docs/current/functions-comparisons.html">9.26. Row and Array Comparisons</a><br><a href="https://www.postgresql.org/docs/current/functions-comparison.html">9.2. Comparison Functions and Operators</a><br><a href="https://www.postgresql.org/docs/current/sql-select.html#1">SELECT - SELECT</a><br><a href="https://www.postgresql.org/docs/current/functions-aggregate.html">9.22. Aggregate Functions</a></span></li>
<li id="ref-cit-3-06" data-citation-id="CIT-3-06"><span data-ref-number="13">Web Search: site:postgresql.org/docs/current DISTINCT GROUP BY null values equal official documentation<br><a href="https://www.postgresql.org/docs/current/functions-comparisons.html">9.26. Row and Array Comparisons</a><br><a href="https://www.postgresql.org/docs/current/functions-comparison.html">9.2. Comparison Functions and Operators</a><br><a href="https://www.postgresql.org/docs/current/sql-select.html#1">SELECT - SELECT</a><br><a href="https://www.postgresql.org/docs/current/sql-expressions.html#1">4.2. Value Expressions - Value expressions are used in a variety of contexts, such as in the target list of theSELECT command, as new column values in IN...</a><br><a href="https://www.postgresql.org/docs/current/queries-table-expressions.html#2">7.2. Table Expressions - and:</a></span></li>
<li id="ref-cit-3-01" data-citation-id="CIT-3-01"><span data-ref-number="14">Web Search: PostgreSQL official documentation three-valued logic NULL comparison WHERE GROUP BY DISTINCT aggregates IS NULL COALESCE NULLIF<br><a href="https://momjian.us/main/blogs/pgblog/cache/2013.html#4">Visualizing Postgres Feature Growth - Friday, January 18, 2013</a><br><a href="https://momjian.us/main/blogs/pgblog/2013.html#4">Bruce Momjian: Postgres Blog - ;</a><br><a href="https://www.postgresql.org/files/documentation/pdf/19/postgresql-19-US.pdf#41#444#41">Name Description anycompatiblerange Indicates that a function accepts any range ...</a><br><a href="https://www.postgresql.org/message-id/attachment/177582/postgres-US.pdf#1#35#1">Chapter 9. Functions and Operators</a><br><a href="https://www.crunchydata.com/blog/postgres-calculations-and-the-ambiguity-of-null#nulls-sort-higher-than-real-values#1">Postgres Calculations and the Ambiguity of NULL | Crunchy Data Blog</a></span></li>
<li id="ref-cit-3-02" data-citation-id="CIT-3-02"><span data-ref-number="15">Web Search: SQL standard NULL NOT IN subquery empty set EXISTS official documentation three valued logic<br><a href="https://stackoverflow.com/posts/69144126/revisions#1">Revisions to SQL &quot;select where not in subquery&quot; returns no results</a><br><a href="https://blog.sqlauthority.com/2013/05/15/three-valued-logic-true-false-and-unknown-in-a-where-clause/#1">Three-Valued Logic: TRUE, FALSE and UNKNOWN in a WHERE Clause</a><br><a href="https://github.com/princepsr/Backend-Interview-Handbook/blob/master/docs/combined/Volume4_Databases/Chapter14_SQL.html#6">Backend-Interview-Handbook/docs/combined/Volume4_Databases/Chapter14_SQL.html at master · princepsr/Backend-Interview-Handbook · GitHub - OR:   TRUE  OR TRUE    = TRUE</a><br><a href="https://users.informatik.uni-halle.de/~brass/db18/print/d8_sqnul.pdf#2#2#2">“unbekannt” und “falsch” ist wichtig, wenn anschließend eine Negation erfolgt (wegen NOT IN)</a><br><a href="http://www.doc.ic.ac.uk/~pjm/idb/lectures/idb-sql-handout.pdf#5#5#5">9: SQL Null Values</a></span></li>
<li id="ref-cit-3-03" data-citation-id="CIT-3-03"><span data-ref-number="16">Code Execution: </span></li>
</ol>
</details>

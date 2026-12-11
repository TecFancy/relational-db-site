---
title: "订单宽表规范化：从依赖诊断到分解验收"
description: "用一张订单宽表讲规范化：识别函数依赖与设计异常，沿 1NF→2NF→3NF→BCNF 分解，再用无损连接与依赖保持验收。上下两篇合并为一页。"
tableOfContents:
  minHeadingLevel: 2
  maxHeadingLevel: 3
---

<!-- 本页由 scripts/sync-notes.mjs 从 notes/relational-db 的原文生成：只做格式转换，不改原文用词。请勿直接手改本文件。 -->

## 1. 引言

订单宽表常被用作报表、接口交换或分析建模的统一数据载体：一行同时承载订单头、订单明细、客户与商品信息，查询时不必频繁关联，业务人员也容易理解。但这种“把相关字段放在一起”的便利，并不等于关系模式已经合理。若同一客户的地址随每条明细重复、同一商品的价格描述散落在不同订单中，或订单日期只能依附于某一条商品明细存在，那么冗余就不只是存储问题，而会进一步表现为插入、更新和删除异常。规范化的价值正在于把这些表面分散的问题还原为同一类结构问题：属性之间的函数依赖，与当前表的行粒度和键并不匹配。

本报告以一张混合订单头、订单明细、客户和商品信息的订单宽表为主线，核心判断是：**拆表不能从“字段看起来属于哪个实体”直接开始，而应先回答“一行代表什么”，再以候选键和函数依赖为依据决定分解，并用无损连接与依赖保持检验结果。** 例如，“一张订单”“一张订单中的一件商品”和“订单、商品、数量的某种组合”可能导向不同的键与依赖判断；若粒度含混，后续关于部分依赖、传递依赖乃至范式的结论都可能失去基础。同样，商品表中的当前标价与订单明细中的成交单价也不能仅因名称相近就合并处理，后者是否需要随订单保存，应由业务语义和依赖关系决定。

围绕这一判断，报告先用同一组具体样例数据完成诊断：明确关系实例与业务语义，列出候选键，区分原子性问题、重复组、非主属性对候选键的部分函数依赖，以及经由非键属性形成的传递函数依赖。随后把异常逐一映射回成因，而不是把“数据重复”笼统当作所有问题的解释。例如，某类事实无法在没有另一事实时录入，指向插入异常；同一逻辑事实需要在多行同步修改，指向更新异常；删除最后一行时连带丢失另一种仍应存在的事实，则指向删除异常。这一诊断基线将决定后续每次分解究竟解决了什么，又可能保留什么。

在拆表部分，报告沿 1NF→2NF→3NF 的顺序推进，并在确有必要时讨论 BCNF 的更强条件及其与依赖保持之间的取舍。每一步都会区分“满足某范式的判定”与“为达到该范式而采用的具体分解”，逐步拆出客户、商品、订单和订单明细等关系，说明主键、外键、关键 SQL 以及拆表前后的字段与数据对照。这里不会把高范式自动等同于最佳物理设计：规范化首先保证逻辑事实有恰当的归属，至于订单视图、查询性能和必要的冗余控制，则应在约束清晰之后另行评估。

最后，报告把“拆完”与“拆对”分开验收：无损连接要求对所有满足给定依赖的合法实例都能恢复原关系，而非只对展示的几行样例碰巧成立；依赖保持则关注原有约束能否在各分解关系中直接得到保证，避免每次维护数据都必须跨表连接才能检查。报告将结合二元分解判定、chase 或逐步无损连接序列说明验证思路，再通过主外键重建订单视图，核对行粒度、字段语义与还原结果。末尾的练习采用“先判断、再看解析”的方式，覆盖粒度、候选键、依赖类型、范式与分解验收，最终沉淀为一条可迁移的分析路线：**先定语义与粒度，再定键和依赖；按异常选择分解，按性质完成验收；最后才讨论视图呈现与实现取舍。**

## 2. 订单宽表样例与依赖诊断

规范化的第一步不是立即拆表，而是先确定当前关系究竟记录了什么事实、哪些列共同标识一行，以及各列之间由业务规则保证的函数依赖。只有把这些判断固定下来，插入、更新和删除异常才能被追溯到具体成因，后续分解也才有可检验的基线。规范化通过分解关系减少冗余并提高完整性，但函数依赖和范式判断不能仅凭一张小样本表“看起来如此”便下结论。[CIT-1-01]

### 2.1 样例宽表与行粒度

以下数据是本节构造的教学样例，并非外部实证数据。暂设业务规则如下：

- 一张订单只有一个下单日期和一个客户；
- 同一订单中，同一商品至多出现一次；
- 客户号决定客户姓名和客户城市；
- 商品号决定商品名和类别号，类别号决定类别名；
- 数量和成交单价属于某张订单中的某条商品明细，而不是商品本身的固定属性。

| 订单号 O | 下单日期 | 客户号 C | 客户姓名 | 客户城市 | 商品号 P | 商品名 | 类别号 T | 类别名 | 数量 | 成交单价 |
|---|---|---|---|---|---|---|---|---|---:|---:|
| O1001 | 2026-03-01 | C01 | 林岚 | 杭州 | P01 | 键盘 | T10 | 外设 | 1 | 379 |
| O1001 | 2026-03-01 | C01 | 林岚 | 杭州 | P02 | 鼠标 | T10 | 外设 | 2 | 179 |
| O1002 | 2026-03-02 | C02 | 陈明 | 南京 | P01 | 键盘 | T10 | 外设 | 1 | 389 |
| O1003 | 2026-03-03 | C01 | 林岚 | 杭州 | P03 | 显示器 | T20 | 显示设备 | 1 | 1249 |
| O1004 | 2026-03-04 | C03 | 王雪 | 上海 | P02 | 鼠标 | T10 | 外设 | 1 | 189 |

这张表的一行代表“**某订单购买某商品的一条明细**”，而不是一张订单、一个客户或一个商品。这个粒度解释直接决定了键和依赖的分析方式：O1001 占用两行，是因为一张订单有两条明细；P01 也占用两行，是因为同一商品出现在不同订单中。订单头信息、客户信息和商品信息因此被重复存放在明细行上。

成交单价尤其需要与商品目录价格区分。P01 在 O1001 和 O1002 中的成交单价分别为 379 和 389，所以本例不能假定 `P → 成交单价`。如果把成交单价误当成由商品号单独决定，后续就可能把它错误地拆入商品表，丢失不同订单实际成交价格的差异。

### 2.2 用函数依赖和属性闭包确定候选键

依据上述业务规则，可以写出基础函数依赖：

$$
\begin{aligned}
O &\rightarrow \text{下单日期}, C \\
C &\rightarrow \text{客户姓名}, \text{客户城市} \\
P &\rightarrow \text{商品名}, T \\
T &\rightarrow \text{类别名} \\
(O,P) &\rightarrow \text{数量}, \text{成交单价}
\end{aligned}
$$

函数依赖 `X → Y` 的语义是：在关系的任意合法实例中，只要两个元组在 `X` 上取值相同，它们在 `Y` 上就必须取值相同；`X` 是决定因素。它约束的是所有合法实例，而不只是当前五行数据。样本若出现“决定因素相同、被决定属性不同”的两行，可以否定相应依赖；但样本没有反例，并不能代替业务规则证明依赖成立。[CIT-1-01]

由传递律还可以得到：

$$
O \rightarrow \text{客户姓名},\text{客户城市},\qquad
P \rightarrow \text{类别名}
$$

例如，`O → C` 且 `C → 客户姓名`，所以订单号可以间接决定客户姓名；`P → T` 且 `T → 类别名`，所以商品号可以间接决定类别名。这些间接决定关系正是宽表冗余的重要来源。

令 `K=(O,P)`。从 `K` 出发，先由 `O` 得到下单日期和客户号，再由客户号得到客户姓名、客户城市；由 `P` 得到商品名和类别号，再由类别号得到类别名；最后由 `(O,P)` 得到数量和成交单价。因此，`K` 的属性闭包 `K⁺` 覆盖宽表全部属性。另一方面，单独 `O` 不能确定商品，单独 `P` 不能确定订单，二者都不是超键，所以 `(O,P)` 具有最小性。在不额外假定“商品名唯一”等规则时，它是本例的候选键，并可指定为主键。候选键的一般定义就是能够唯一标识一行的一列或一组列。[CIT-1-02]

样例也提供了直观反证：O1001 同时对应 P01 和 P02，说明 `O` 不能单独标识明细行；P01 同时出现在 O1001 和 O1002，P02 同时出现在 O1001 和 O1004，说明 `P` 也不能单独标识明细行。

这里有一个必须保留的边界条件：如果业务允许同一商品在同一订单中出现多条明细，例如分批录入、不同促销批次或不同备注，那么 `(O,P)` 就不再足以唯一标识一行。此时应引入订单明细号等区分信息，并重新计算闭包和依赖，不能继续沿用本例的键假设。

### 2.3 重复组、部分依赖与传递依赖分别诊断

**重复组与 1NF。** 当前表每个行列交叉位置都是标量，每行只记录一个商品，没有 `商品清单="P01×1；P02×2"` 这样的多值单元格，也没有 `商品号1、数量1、商品号2、数量2……` 这样的重复列组。因此，它可以视为已经满足 1NF。1NF 的核心要求是每个行列位置只含原子值且不存在重复组，而不是“所有冗余都已经消失”。[CIT-1-02] 若原始数据把整张订单压成一行，并在单元格中存放商品列表，才需要先展开为明细粒度，再讨论 2NF 和 3NF。

**部分函数依赖。** 在复合候选键 `(O,P)` 下，以下非键属性只依赖键的一部分：

| 非键属性 | 实际决定因素 | 对 `(O,P)` 的依赖性质 | 重复表现 |
|---|---|---|---|
| 下单日期、客户号 | `O` | 部分依赖 | 同一订单的多条明细重复订单头信息 |
| 客户姓名、客户城市 | `O → C → 客户资料` | 经由键的一部分间接决定 | 同一客户在不同订单中重复客户资料 |
| 商品名、类别号 | `P` | 部分依赖 | 同一商品每次被订购都重复商品资料 |
| 类别名 | `P → T → 类别名` | 经由商品号间接决定 | 同类别商品重复类别名称 |
| 数量、成交单价 | `(O,P)` | 完全依赖整个复合键 | 属于具体明细，不应移入订单头或商品表 |

2NF 所针对的正是 1NF 关系中非键属性只依赖复合主键一部分的问题；其目标是让非键属性完全依赖整个键。若关系已经满足 1NF 且主键只有一列，就不存在这种“只依赖复合键一部分”的情形，因而自动满足这一层面的 2NF 要求。[CIT-1-01] 本例不能借这条规则跳过分析，因为它的键明确包含 `O` 和 `P` 两列。

**传递函数依赖。** `O → C` 与 `C → 客户姓名,客户城市` 表明，客户资料通过客户号间接依赖于订单；`P → T` 与 `T → 类别名` 则形成“商品号 → 类别号 → 类别名”的链。其中，`T → 类别名` 是典型的非键属性决定另一非键属性：类别名并不是直接由订单明细键决定，而是随类别号被重复携带。3NF 进一步处理这类传递依赖，常用概括是非键属性应依赖“键、整个键、且只依赖键”。[CIT-1-01]

需要避免把“部分依赖”和“传递依赖”混为同一个标签。就订单明细关系而言，商品名直接由键的一部分 `P` 决定，是部分依赖；类别名则还经过 `T` 这一非键决定因素，呈现传递链。客户姓名、客户城市也同时处在 `O → C → 客户资料` 的间接链上。诊断时应把完整依赖链写出来，而不是只给整行贴一个范式标签。

### 2.4 三类异常及其成因对应

冗余本身不是全部问题，真正的问题在于同一业务事实被多个物理行共同承载，而数据库无法仅靠当前表结构保证这些副本同步。三类异常可分别对应到上述依赖：

| 异常 | 用本例构造的具体情形 | 直接成因 | 应归属的事实 |
|---|---|---|---|
| 插入异常 | 新客户 C04 已建档但尚未下单，若客户资料只能存入宽表，就没有合法的 `(O,P)` 可填；新商品 P04 尚未被订购也有同样问题 | 客户、商品事实依附于订单明细键才能出现 | 客户资料应属于客户，商品资料应属于商品 |
| 更新异常 | 林岚从杭州迁至苏州，需要修改 O1001 的两行和 O1003 的一行；只改其中一行，就会同时出现“杭州”和“苏州” | `C → 客户城市`，但同一客户城市存了多个副本 | 客户城市应在客户号对应的一处维护 |
| 删除异常 | 若 O1004 是王雪唯一一张订单，删除其唯一明细后，C03、王雪、上海也随之消失；若某商品只出现在被删订单中，商品资料也会消失 | 删除一条订单明细，连带删除了独立的客户或商品事实 | 客户、商品的生命周期不应由明细行决定 |

这些异常与规范化讲义中的典型描述一致：新实体在尚未发生关联事件时可能无法插入，冗余副本需要多处更新且容易不一致，删除某个关联事实又可能误删仍需保留的独立事实。[CIT-1-01] 供应商地址只更新部分元组会造成潜在不一致，也是同一机制的例子。[CIT-1-01]

插入异常还有一种“用空值绕过去”的伪解决方案：为了保留尚无订单的客户，插入一行客户资料，并把订单号、商品号、数量等置为 `NULL`。这并没有修复依赖错位，反而让主键或候选键中出现空值，使“这一行代表哪条明细”失去明确答案，也会增加连接、唯一性约束和查询判断的复杂度。相关讲义同样讨论了为保留供应商而在其他属性置空、键中含空值难以查询的问题。[CIT-1-01]

### 2.5 为后续拆表建立诊断基线

至此，宽表的问题可以归结为：**明细粒度是正确的，但订单头、客户、商品和类别等不同生命周期的事实都被塞进了同一个以 `(O,P)` 为键的关系。** 后续分解不能简单按“看起来相似的列”分组，而应让每个决定因素及其直接决定的属性回到合适的关系中：订单头围绕 `O`，客户围绕 `C`，商品围绕 `P`，类别围绕 `T`，数量和成交单价则留在以 `(O,P)` 标识的订单明细中。

拆表验收也应反向覆盖本节发现的问题：O1001 的订单日期和林岚的客户资料不再随两条明细重复；P01 的商品名和类别不再随不同订单重复；修改客户城市只需修改一处；没有订单的客户和没有被订购的商品可以独立存在；删除最后一张订单不会顺带抹去客户或商品档案。同时，数量和成交单价仍须能按原订单、原商品完整恢复。只有同时满足这些条件，分解才算针对异常成因生效，而不只是把一张宽表机械切成几张小表。

最后还需保留一个权衡：分解减少了冗余，却会使原本一次扫描即可取得的订单视图需要重新连接多张表，查询可能因此承担额外的 join 成本。[CIT-1-01] 因而，本节建立的是逻辑设计的诊断基线；是否为了特定读取负载再引入受控反规范化，应在完整性约束、连接成本和实际查询需求之间另行评估，而不能把宽表的更新风险默认为性能优化的必要代价。

## 3. 逐级规范化与拆表落地

规范化的目标不是机械地把一张宽表切成若干小表，而是让每项事实只由一个合适的决定因素负责，并用主键、外键和约束把业务规则固化下来。本节沿用前述订单宽表，将一行固定为“某订单购买某商品的一条明细”，暂以 `(order_id, product_id)` 为候选键；随后沿 1NF、2NF、3NF 逐步分解，最后检查是否还需要 BCNF。这里的函数依赖来自约定的业务规则，而不是从少量样例行中归纳出来的：样例可以暴露反例，却不能证明依赖对所有合法数据都成立。

### 3.1 从重复组到原子明细：完成 1NF

假设拆表前采用“一张订单一行”的存储方式，把多个商品塞进 `lines` 字段：

| order_id | order_date | customer_id | customer_name | lines |
|---|---|---|---|---|
| O1001 | 2026-03-01 | C01 | 林岚 | `(P01,1,379.00)；(P02,2,179.00)` |
| O1002 | 2026-03-02 | C02 | 陈明 | `(P01,1,389.00)` |

`lines` 同时包含商品号、数量和成交单价的多组值，应用层必须解析字符串才能回答“P01 被哪些订单购买”“某订单明细数量是多少”等问题，也无法直接为其中的商品号建立普通外键。1NF 要求每个行—列交叉位置只保存原子值，并消除重复组；候选键则是能够唯一标识一行的一列或一组列。[CIT-1-02] 因此，第一步不是拆出客户表，而是**展开重复组，固定明细粒度**：

| order_id | product_id | order_date | customer_id | customer_name | product_name | category_id | category_name | quantity | unit_price |
|---|---|---|---|---|---|---|---|---:|---:|
| O1001 | P01 | 2026-03-01 | C01 | 林岚 | 键盘 | T10 | 外设 | 1 | 379.00 |
| O1001 | P02 | 2026-03-01 | C01 | 林岚 | 鼠标 | T10 | 外设 | 2 | 179.00 |
| O1002 | P01 | 2026-03-02 | C02 | 陈明 | 键盘 | T10 | 外设 | 1 | 389.00 |

展开后的关系记为：

```text
W(order_id, product_id, order_date,
  customer_id, customer_name, customer_city,
  product_name, category_id, category_name,
  quantity, unit_price)
```

其中 `unit_price` 表示**该明细的成交单价**，不是商品当前目录价；O1001 与 O1002 中 P01 的成交价不同，正说明不能擅自添加 `product_id → unit_price`。在“一张订单只有一个客户和一个下单日期、同一订单中同一商品至多一行”的规则下，有：

$$
\begin{aligned}
O &\rightarrow order\_date,\ customer\_id,\\
C &\rightarrow customer\_name,\ customer\_city,\\
P &\rightarrow product\_name,\ category\_id,\\
T &\rightarrow category\_name,\\
(O,P) &\rightarrow quantity,\ unit\_price .
\end{aligned}
$$

这里分别用 $O,C,P,T$ 表示订单号、客户号、商品号和类别号。由 $O$ 与 $P$ 可以确定订单、客户、商品及类别，再由 $(O,P)$ 确定数量和成交价，所以 $(O,P)$ 的闭包覆盖全部属性；其两个真子集都不能单独确定一行，故它是该业务假设下的候选键。

若真实业务允许同一商品在同一订单出现多行，例如分别记录不同促销批次，就必须引入 `line_no`，改用 `(order_id, line_no)` 标识明细。此时 `product_id` 通常由明细行记录，不能再未经分析地沿用本节的键和部分依赖结论。

### 3.2 消除部分依赖：从 1NF 宽表到 2NF

当前宽表虽然已经原子化，却仍把三种粒度的事实混在明细行中：订单事实由 `order_id` 决定，商品事实由 `product_id` 决定，明细事实才由整个 `(order_id, product_id)` 决定。2NF 要求非主属性完全依赖整个候选键，不能仅依赖复合键的一部分；CMU 讲义给出的同类反例正是 `(ssn, c-id) → grade`，但 `ssn → name, address`，因此学生姓名和地址被错误地放在选课明细中。[CIT-2-01]

在本例中，以下依赖构成对 2NF 的破坏：

- `order_id → order_date, customer_id`：订单日期和客户号只依赖复合键中的订单号；
- `product_id → product_name, category_id`：商品名称和类别号只依赖商品号；
- `customer_name、customer_city、category_name` 虽通过传递闭包也能由整个键确定，但其直接决定因素仍不是整个明细键，留待 3NF 一并处理。

部分依赖直接解释了三类异常。客户姓名随该客户的每条订单明细重复，改名时必须更新多行，漏改便产生更新异常；尚无订单的新客户或新商品没有明细行可依附，形成插入异常；删除某商品最后一条明细时，商品名称和类别也会随之消失，形成删除异常。规范化正是通过分解减少冗余、提高完整性，而不是仅靠应用程序提醒“记得同步修改”。[CIT-1-01]

先按决定因素拆出订单头、商品和订单明细：

```text
Order2(order_id, order_date, customer_id,
       customer_name, customer_city)

Product2(product_id, product_name,
         category_id, category_name)

OrderLine2(order_id, product_id, quantity, unit_price)
```

此时：

- `OrderLine2` 的非主属性 `quantity、unit_price` 完全依赖 `(order_id, product_id)`；
- `Order2` 和 `Product2` 分别使用单属性主键，不再存在“只依赖复合键一部分”的问题；单属性主键的 1NF 表自动满足 2NF。[CIT-1-01]

但这一步尚未完成 3NF：`Order2` 中仍有 `order_id → customer_id → customer_name, customer_city`，`Product2` 中仍有 `product_id → category_id → category_name`。换言之，2NF 拆表消除了订单头和商品资料在明细中的重复，却没有消除客户资料在订单头中的重复，也没有消除类别名称在商品表中的重复。

### 3.3 消除非主属性的传递依赖：落地 3NF 四表及类别表

“非键属性必须依赖键、整个键，并且只依赖键”是便于记忆的口诀，但正式判定时应使用依赖条件：对关系中的每个非平凡依赖 $X\to A$，3NF 至少要求 $X$ 是超键，或者 $A$ 是主属性；BCNF 则进一步要求 $X$ 必须是超键。[CIT-2-01][CIT-2-03] 本例的客户名、客户城市和类别名都不是任何候选键的组成部分，却分别由非超键 `customer_id`、`category_id` 决定，因此应继续拆出客户表和类别表。

最终逻辑模型如下：

```text
Customer(customer_id PK, customer_name, customer_city)

Category(category_id PK, category_name)

Product(product_id PK, product_name,
        category_id FK → Category)

Orders(order_id PK, order_date,
       customer_id FK → Customer)

OrderLine(order_id PK/FK → Orders,
          product_id PK/FK → Product,
          quantity, unit_price)
```

这里使用 `Orders` 而非 `Order` 作为表名，以避免与 SQL 的 `ORDER BY` 关键字混淆。`OrderLine` 的 `(order_id, product_id)` 同时是复合主键；其中两列又分别是外键。它表达“一件商品在某订单中至多一条明细”，而 `Orders` 与 `OrderLine`、`Product` 与 `OrderLine` 都是一对多关系。

```mermaid
erDiagram
    CUSTOMER ||--o{ ORDERS : places
    ORDERS ||--|{ ORDER_LINE : contains
    PRODUCT ||--o{ ORDER_LINE : appears_in
    CATEGORY ||--o{ PRODUCT : classifies

    CUSTOMER {
        string customer_id PK
        string customer_name
        string customer_city
    }
    ORDERS {
        string order_id PK
        date order_date
        string customer_id FK
    }
    ORDER_LINE {
        string order_id PK,FK
        string product_id PK,FK
        int quantity
        decimal unit_price
    }
    PRODUCT {
        string product_id PK
        string product_name
        string category_id FK
    }
    CATEGORY {
        string category_id PK
        string category_name
    }
```

每一步消除的问题可以明确对应起来：

| 阶段 | 主要结构问题 | 本步操作 | 消除或保留的异常 |
|---|---|---|---|
| 未规范化 | 一个单元格含多组商品明细 | 展开 `lines`，固定“一行一明细” | 可单独定位、约束明细；冗余仍在 |
| 1NF 宽表 | 订单、商品只依赖复合键的一部分 | 拆出订单头、商品、明细 | 明细不再重复订单日期和商品资料 |
| 2NF 中间表 | 客户、类别经非键属性传递决定描述字段 | 拆出 `Customer`、`Category` | 客户改名只改一行；无订单客户、无商品类别可独立存在 |
| 3NF 结果 | 检查所有非平凡依赖的决定因素 | 增加主外键及必要唯一约束 | 删除最后一条明细不再误删客户、商品或类别资料 |

需要特别注意：拆表本身不会自动保留历史成交价。`OrderLine.unit_price` 仍应留在明细表，而不能被 `Product` 中可能变化的当前价格替代。同理，如果业务要求订单永久保存下单时的客户姓名或地址快照，那是额外的历史建模规则，应显式命名为快照字段，不能一边宣称 `customer_id → customer_name` 永远保存历史事实，一边又允许客户资料回溯修改。

### 3.4 用 DDL 固化键与参照完整性

以下以 PostgreSQL 风格给出核心 DDL。PostgreSQL 支持列级和表级约束；复合主键可写成表级 `PRIMARY KEY`，外键可写成 `FOREIGN KEY (...) REFERENCES ...`，并可声明 `ON DELETE`、`ON UPDATE` 动作。[CIT-2-02]

```sql showLineNumbers
CREATE TABLE customer (
    customer_id    varchar(20) PRIMARY KEY,
    customer_name  varchar(100) NOT NULL,
    customer_city  varchar(100) NOT NULL
);

CREATE TABLE category (
    category_id    varchar(20) PRIMARY KEY,
    category_name  varchar(100) NOT NULL
);

CREATE TABLE product (
    product_id     varchar(20) PRIMARY KEY,
    product_name   varchar(200) NOT NULL,
    category_id    varchar(20) NOT NULL,
    CONSTRAINT fk_product_category
        FOREIGN KEY (category_id)
        REFERENCES category(category_id)
);

CREATE TABLE orders (
    order_id       varchar(20) PRIMARY KEY,
    order_date     date NOT NULL,
    customer_id    varchar(20) NOT NULL,
    CONSTRAINT fk_orders_customer
        FOREIGN KEY (customer_id)
        REFERENCES customer(customer_id)
);

CREATE TABLE order_line (
    order_id       varchar(20) NOT NULL,
    product_id     varchar(20) NOT NULL,
    quantity       integer NOT NULL,
    unit_price     numeric(12, 2) NOT NULL,
    CONSTRAINT pk_order_line
        PRIMARY KEY (order_id, product_id),
    CONSTRAINT fk_line_order
        FOREIGN KEY (order_id)
        REFERENCES orders(order_id),
    CONSTRAINT fk_line_product
        FOREIGN KEY (product_id)
        REFERENCES product(product_id),
    CONSTRAINT ck_line_quantity
        CHECK (quantity > 0),
    CONSTRAINT ck_line_price
        CHECK (unit_price >= 0)
);
```

建表顺序先被引用表、后引用表；数据装载也遵循 `Customer/Category → Product/Orders → OrderLine`。外键动作不应一律设为级联删除：删除客户时级联删除全部订单，或删除商品时抹掉历史明细，往往破坏审计与财务记录。更稳妥的默认是限制仍有订单或明细引用的主数据被删除，是否采用 `RESTRICT`、`NO ACTION`、`CASCADE` 或 `SET NULL`，必须按业务保留策略逐项决定；这些动作均是 PostgreSQL 外键提供的参照选项。[CIT-2-02]

此外，主键只保证标识唯一，并不自动保证所有业务唯一性。例如商品名是否唯一、客户邮箱是否唯一，必须由业务规则另行确认后添加 `UNIQUE`，不能为了提高范式级别而臆造约束。

### 3.5 拆表前后对照：异常为何消失

将样例装入最终模式后，核心事实变为：

| 表 | 样例行 | 单行所表达的事实 |
|---|---|---|
| `Customer` | `(C01, 林岚, 杭州)`、`(C02, 陈明, 南京)` | 一个客户的当前资料 |
| `Category` | `(T10, 外设)` | 一个类别的名称 |
| `Product` | `(P01, 键盘, T10)`、`(P02, 鼠标, T10)` | 一个商品及其类别 |
| `Orders` | `(O1001, 2026-03-01, C01)`、`(O1002, 2026-03-02, C02)` | 一张订单的日期与客户 |
| `OrderLine` | `(O1001,P01,1,379)`、`(O1001,P02,2,179)`、`(O1002,P01,1,389)` | 一条明细的数量与成交价 |

更新异常的变化最直接：林岚搬家时，只更新 `Customer` 中 `C01` 一行，不再扫描她所有订单明细。插入异常也随之解除：新客户可以先进入 `Customer`，新类别可以先进入 `Category`，都不必伪造订单或把明细键字段置空。删除异常则被粒度隔离：删除 O1001 的 P01 明细，只会减少一条购买事实，不会删除 P01 商品、T10 类别或 C01 客户。

这种收益并非没有代价。原来一次扫描宽表即可取得的订单视图，现在需要多次连接；爱丁堡大学资料也提醒，分解后的查询可能需要代价较高的连接。[CIT-1-01] 因而规范化的合理工程路径是：**基表保持无冗余，读取侧用视图、索引或受控派生数据优化**，而不是为了少写 `JOIN` 又把客户名和类别名复制回明细表。

### 3.6 BCNF 判别：本例何时停止，何时继续拆

BCNF 的检查对象不是“表看起来是否足够小”，而是该关系上**全部相关非平凡函数依赖**。只要存在 $X\to Y$，其中 $X$ 不是超键且依赖非平凡，就违反 BCNF。任意关系都可以无损分解到 BCNF，但分解可能不再保持全部依赖；3NF 则通过允许“右侧属性属于某个候选键”的例外，提供另一种取舍。[CIT-2-01]

对前述最终五表，在已经声明的依赖集合下：

- `Customer` 的决定因素 `customer_id` 是键；
- `Category` 的决定因素 `category_id` 是键；
- `Product` 的决定因素 `product_id` 是键，`category_id` 只作为外键，不决定商品号或商品名；
- `Orders` 的决定因素 `order_id` 是键；
- `OrderLine` 的决定因素 `(order_id, product_id)` 是键。

因此，本例在既定依赖下已经满足 BCNF，无须为了“走完整流程”再拆一次。真正需要补充 BCNF 分析的是出现**多个候选键或隐藏决定因素**的情形。例如，若另建：

```text
OrderShipment(order_id, tracking_no, warehouse_id)
```

并规定 `tracking_no` 唯一且 `tracking_no → order_id`，那么 `order_id` 和 `tracking_no` 都可能是候选键；此时必须把所有非平凡依赖列出后重新判断，不能只检查建表语句中碰巧被选为主键的那一列。又如，若额外规定 `category_name → category_id`，则 `Product` 中会出现非超键 `category_id → category_name` 之外的反向决定因素，键与依赖保持分析都会改变。

实践上应优先争取 BCNF、无损连接和依赖保持；若 BCNF 与依赖保持无法兼得，可以接受 3NF，但仍应坚持无损连接，并明确哪些依赖需要额外约束或事务逻辑维护。[CIT-2-01] 这不是“BCNF 不好”，而是把数据库约束能自动检查的规则与必须另行实施的规则区分清楚。

### 3.7 分解验收：先证明可还原，再讨论查询便利

本节分解的自然连接链为：

$$
OrderLine \bowtie Orders \bowtie Customer
\bowtie Product \bowtie Category .
$$

`OrderLine.order_id` 引用 `Orders` 主键，`product_id` 引用 `Product` 主键；`Orders.customer_id` 和 `Product.category_id` 也分别引用主键。只要所有原始行都满足这些参照关系，沿外键连接不会把一条明细复制成多份，也不会凭空组合出原宽表不存在的明细。因而可以重建包含原始字段的订单视图：

```sql showLineNumbers
CREATE VIEW order_wide_v AS
SELECT
    o.order_id,
    ol.product_id,
    o.order_date,
    c.customer_id,
    c.customer_name,
    c.customer_city,
    p.product_name,
    cat.category_id,
    cat.category_name,
    ol.quantity,
    ol.unit_price
FROM order_line AS ol
JOIN orders AS o
    ON o.order_id = ol.order_id
JOIN customer AS c
    ON c.customer_id = o.customer_id
JOIN product AS p
    ON p.product_id = ol.product_id
JOIN category AS cat
    ON cat.category_id = p.category_id;
```

验收不能止于“五行样例连接后看起来一样”。至少应完成以下检查：

1. **无损连接**：以原始宽表为基准，按候选键及全部字段比较 `W` 与重连结果，确认没有丢行、重复行或伪行；再分别用含空订单、无订单客户、无商品类别的数据检查基表是否仍能表达这些合法状态。
2. **依赖保持**：逐项核对 `order_id → order_date, customer_id`、`customer_id → 客户资料`、`product_id → 商品资料`、`category_id → category_name` 和 `(order_id, product_id) → quantity, unit_price`，确认都能由单表键约束或明确的跨表参照路径维护。
3. **异常回归测试**：新增无订单客户、修改一次客户城市、删除某商品最后一条明细，验证不再分别触发插入、更新、删除异常。
4. **业务边界测试**：尝试插入重复 `(order_id, product_id)`、不存在的客户或商品、非正数量，确认约束按预期拒绝；若业务允许多行同商品，则验证带 `line_no` 的替代模型，而不是放宽主键后仍沿用旧结论。

最终判断是：对本例给定依赖，展开重复组完成 1NF，拆出订单头、商品和明细以消除部分依赖，再拆出客户与类别以消除非主属性的传递依赖，即得到同时满足 3NF、且在当前依赖集合下满足 BCNF 的设计。其可信度来自“业务规则—函数依赖—键—约束—重连验证”的完整链条，而不是来自表数量增加或样例查询暂时正确。

## 4. 分解验收与订单视图重建

分解完成并不等于验收完成。订单宽表拆成客户、商品、订单和订单明细后，至少要分别回答两个独立问题：**重新连接是否恰好恢复原关系，以及原有业务依赖能否在分解后的模式中继续检查**。前者是无损连接，后者是依赖保持；二者不能互相替代。即使 BCNF 分解能够保证无损，也仍可能丢失依赖，因此不能仅凭“各表已经达到较高范式”就宣布设计合格。[CIT-3-01]

本节沿用带行号的明细模型，以容纳“同一商品在同一订单中出现多行”的情况。设四张表为：

```text
customers(customer_id, customer_name, customer_email)
products(product_id, product_name, category_id, list_price_cents)
orders(order_id, order_date, customer_id)
order_items(order_id, line_no, product_id, quantity, deal_price_cents)
categories(category_id, category_name)
```

其中 `orders` 的主键是 `order_id`，`order_items` 的主键是 `(order_id,line_no)`；`deal_price_cents` 表示本次成交价，不能由商品当前标价替代。若业务另行规定“一张订单中同一商品只能出现一次”，才可以把 `(order_id,product_id)` 作为明细键，并相应调整下面的依赖和连接证明。

### 4.1 无损连接：证明对所有合法实例成立

设原关系模式为 $R$，函数依赖集为 $F$，分解结果为 $R_1,\ldots,R_n$。无损连接要求对**所有**满足 $F$ 的合法实例 $r$，均有

$$
\pi_{R_1}(r)\bowtie\pi_{R_2}(r)\bowtie\cdots\bowtie\pi_{R_n}(r)=r .
$$

这里的关键不是“当前几行样例能够连回来”，而是等式对任意合法实例都成立。样例只能帮助发现反例，不能代替普遍性的证明。对于二元分解，可以使用充分必要条件：

$$
(R_1\cap R_2)\to R_1\in F^+
\quad\text{或}\quad
(R_1\cap R_2)\to R_2\in F^+ .
$$

也就是说，公共属性必须至少决定其中一侧；常见表述是连接属性至少在一个分解结果中是超键。多元分解可以使用 chase，也可以构造一条逐步无损的二元连接序列。[CIT-3-01]

订单分解适合采用后一种方法。先记 $O,I,C,P$ 分别为 `orders`、`order_items`、`customers`、`products` 的属性集，按以下顺序连接：

1. **订单与明细**：$O\cap I=\{order\_id\}$，而 `order_id` 是 `orders` 的键，因此公共属性决定 $O$。`orders ⋈ order_items` 无损，结果仍保持“每个订单明细一行”的粒度。
2. **接入客户**：$(O\cup I)\cap C=\{customer\_id\}$，而 `customer_id` 是 `customers` 的键，因此再连接 `customers` 不会复制或混淆明细。
3. **接入商品**：加入 `products` 时，公共属性为 `{product_id}`，而 `product_id` 是 `products` 的键，故该步同样无损。
4. **接入类别**：若视图还需要 `category_name`，再以 `category_id` 连接 `categories`；该属性是类别表的键，因此可以沿用同一判定。

这条论证真正依赖的是“**交集属性能决定一侧**”，而不是“已经声明外键”这句话。外键主要阻止明细引用不存在的订单、订单引用不存在的客户等悬挂引用；如果连接列在被引用侧不唯一，仅声明一个普通约束并不能自动获得无损性。反过来，即使尚未装载任何数据，只要键和函数依赖的设计成立，也可以进行模式层面的无损证明。

还要区分**无损**与**无遗漏**。自然连接或内连接只保留能够匹配的行：若允许存在尚无明细的订单，内连接视图就不会出现该订单，尽管分解仍可能无损。若业务要求订单视图同时展示零明细订单，应以 `orders` 为保留侧使用 `LEFT JOIN`，并明确此时视图粒度包含“无明细订单”这一特殊情况。验收时因此既要检查是否产生伪元组，也要检查连接谓词和空值、缺失引用是否造成意外过滤。

### 4.2 依赖保持：逐表投影后再检查闭包

无损连接关注实例能否恢复，依赖保持关注约束能否留在局部表中检查。令

$$
G=\bigcup_i\pi_{R_i}(F),
$$

其中 $\pi_{R_i}(F)$ 表示只涉及 $R_i$ 内属性、且能由 $F$ 推出的依赖。若 $G^+=F^+$，则分解保持依赖。实际验收不必机械枚举整个闭包，可以选取一个覆盖，逐项确认其中每个非平凡依赖都能由各表上的局部依赖推出。[CIT-3-03]

本例可采用以下覆盖：

| 原业务依赖 | 承载表及局部约束 | 验收判断 |
|---|---|---|
| `order_id → order_date, customer_id` | `orders` 中以 `order_id` 为主键 | 局部保持 |
| `customer_id → customer_name, customer_email` | `customers` 中以 `customer_id` 为主键 | 局部保持 |
| `product_id → product_name, category_id, list_price_cents` | `products` 中以 `product_id` 为主键 | 在业务确实承认这些依赖时局部保持 |
| `category_id → category_name` | `categories` 中以 `category_id` 为主键 | 局部保持 |
| `(order_id,line_no) → product_id, quantity, deal_price_cents` | `order_items` 中以 `(order_id,line_no)` 为主键 | 局部保持 |

因此，这个覆盖中的依赖都能由分解后的键约束表达，不需要回到订单宽表才能检查。这里的主键不仅用于唯一标识，也直接承载了函数依赖：例如同一 `customer_id` 不可能对应两个客户姓名，同一明细键也不可能对应两个数量。

不过，不能为了得到“全部保持”的结论而虚构依赖。`product_id → list_price_cents` 只有在 `products` 被定义为**当前商品资料表**、且每个商品在该表只有一个当前标价时才成立；它并不意味着历史订单的成交价始终等于当前标价。若商品还存在按时间变化的有效价格，就应另建带有效期的价格表，不能把几行样例中恰好相同的价格归纳成永久函数依赖。类似地，客户改名后是否保留订单发生时的姓名快照，也是业务语义问题，而不是规范化算法能够替设计者决定的问题。

依赖保持也不是绝对免费的。某些跨表业务规则，例如“同一订单内商品不得重复”或“订单总额必须等于明细汇总”，未必能由上述单表键约束直接表达。此时应明确区分：给定的 $F$ 是否已经保持，以及额外业务不变量是否需要断言、触发器或事务内校验。不要因为增加了跨表约束，就误称原分解失去了对 $F$ 的依赖保持；也不要因为 $F$ 全部保持，就声称所有业务规则都已自动落实。

### 4.3 用主外键重建订单宽表视图

完成模式论证后，再用视图验证工程上的还原路径。PostgreSQL 的普通视图是查询的定义，不会像物化表那样保存一份查询结果；每次引用视图时都会运行其查询。`CREATE OR REPLACE VIEW` 还必须保留已有输出列的名称、顺序和数据类型，虽然可以追加列或改变计算方式，因此重建视图时应把列清单视为需要稳定维护的接口。[CIT-3-02]

下面的视图保持“每个订单明细一行”的粒度，并同时保留当前标价与成交价，避免二者混用：

```sql showLineNumbers
CREATE VIEW order_wide_v AS
SELECT o.order_id,
       i.line_no,
       o.order_date,
       c.customer_id,
       c.customer_name,
       c.customer_email,
       p.product_id,
       p.product_name,
       p.category_id,
       cat.category_name,
       p.list_price_cents,
       i.quantity,
       i.deal_price_cents
FROM orders AS o
JOIN order_items AS i
  ON i.order_id = o.order_id
JOIN customers AS c
  ON c.customer_id = o.customer_id
JOIN products AS p
  ON p.product_id = i.product_id
JOIN categories AS cat
  ON cat.category_id = p.category_id;
```

该查询的连接顺序与前面的无损序列一致：先由订单扩展到明细，再补充客户、商品和类别描述。每个被接入的描述表都以自身主键匹配，所以一个明细行不会因为客户、商品或类别而倍增。视图中的 `(order_id,line_no)` 仍应唯一，这一性质可以作为还原结果的粒度检查。

若迁移目标要求严格复现旧宽表，还应注意列名和派生口径：旧表若只有 `unit_price`，可以在视图中使用 `i.deal_price_cents AS unit_price`，但必须统一金额单位；若旧表存的是元而视图输出分，直接比较会产生假差异。若旧表的 `product_name` 表示下单时快照，而 `products.product_name` 是当前名称，则简单连接只能恢复“当前资料视角”，不能恢复历史快照。此时需要保留明细快照列或历史维表，不能把这种语义差异误判为连接算法有误。

### 4.4 用样例、反向差集和异常用例完成验收

形式化证明之外，还应做可执行的对账。设旧宽表已经展开为与视图相同的粒度，并暂记为 `order_wide_legacy`，可用两个方向的 `EXCEPT` 检查行集合是否一致：

```sql showLineNumbers
-- 旧宽表有、重建视图没有
SELECT order_id, line_no, product_id, quantity, deal_price_cents
FROM order_wide_legacy
EXCEPT
SELECT order_id, line_no, product_id, quantity, deal_price_cents
FROM order_wide_v;

-- 重建视图有、旧宽表没有
SELECT order_id, line_no, product_id, quantity, deal_price_cents
FROM order_wide_v
EXCEPT
SELECT order_id, line_no, product_id, quantity, deal_price_cents
FROM order_wide_legacy;
```

两个查询都应为空；若要核对全部描述字段，可将相同字段清单和类型转换应用到两个方向。与此同时，应检查行数与键唯一性，而不是只比较订单总额：总额相同仍可能掩盖一行丢失、一行重复的情况。

| 验收用例 | 预期结果 | 能发现的问题 |
|---|---|---|
| 一个订单含两条明细 | 视图恰好两行，`(order_id,line_no)` 不重复 | 明细键或连接粒度错误 |
| 两个订单购买同一商品 | 商品资料只存一份，视图分别还原两行 | 商品表重复存储或连接条件过窄 |
| 同一商品以不同成交价出现 | 两行分别保留各自 `deal_price_cents` | 错把当前标价当作成交价 |
| 客户或商品描述更新 | 新视图反映当前资料；历史快照需求另行处理 | 混淆当前主数据与历史语义 |
| 明细引用不存在的商品 | 外键拒绝该非法状态 | 悬挂引用导致内连接静默漏行 |
| 尚无明细的订单 | 内连接视图不出现；若业务要求展示则改用左连接 | 把“无损”误当成“内连接绝不漏行业务对象” |

最后应把验收结论写成两个明确判断，而不是一句笼统的“拆表成功”：**其一，依据公共属性决定一侧的逐步连接序列，该分解对所有满足给定依赖的合法实例无损；其二，所选依赖覆盖分别落在各局部表的键上，因而保持依赖。** 视图对账和异常用例则提供工程佐证，但不能取代前一判断所需的普遍性证明。只有模式证明、约束落实和数据对账三者一致，订单宽表的分解才算真正通过验收。

## 5. 迁移练习与可复用分析方法

前面的诊断和拆表不能只留下“订单宽表应该分成四张表”这一结论，因为真正可迁移的能力，是在业务规则改变时重新判断粒度、键和依赖，而不是背诵本例的表名。本节先用四道“先判断、再看解析”的练习检验分析链条，再把它压缩成一套可用于其他宽表的工作顺序。练习中的样例均为教学构造；尤其要注意，**几行数据没有违反某条函数依赖，并不等于该依赖成立，样本可以证伪，却不能替代业务规则证明其对所有合法实例成立**。[CIT-1-07]

### 5.1 练习一：粒度与候选键——先问“一行是什么”，不要先数重复列

**先判断。** 某团队把订单导出表设计成每行一张订单，并设置以下列：

```text
order_id, order_date, customer_id, customer_name,
product_id_1, quantity_1, deal_price_1,
product_id_2, quantity_2, deal_price_2,
product_id_3, quantity_3, deal_price_3
```

业务规定一张订单最多三件商品，不足三件时后面的列填 `NULL`。请判断：

1. 这张表的一行代表什么？
2. 固定三组商品列是否已经消除重复组、满足 1NF？
3. 若改成“每个订单商品组合一行”，且同一订单中同一商品至多出现一次，最小候选键是什么？若允许同一商品在同一订单出现多行，又应怎样修正？

**再看解析。** 原表的一行代表“一张订单及其最多三条明细”，而不是一条明细。把重复组展开成固定的 `1、2、3` 三组列，并没有把多值结构变成清晰的标量明细模型：空槽位会引入大量 `NULL`，第四件商品需要修改模式，按商品统计还要分别扫描三组列。1NF 的核心要求是每个行列交叉位置为原子值且没有重复组；候选键则是能够唯一标识一行的一列或一组列。[CIT-1-02] 因而，“每格只存一个值”是必要条件，但不能据此认为把重复列编号后就完成了合理建模。

改成明细粒度后，在“同一订单中同一商品至多出现一次”的规则下，可暂取：

$$
K=(order\_id,product\_id).
$$

其最小性来自两个方向：单独 `order_id` 无法区分一张订单中的不同商品，单独 `product_id` 也无法区分同一商品在不同订单中的明细。若业务允许同一商品在同一订单出现多条明细，就不能继续沿用这个键；应引入具有明确语义的 `line_no` 或明细标识，并重新写出键和依赖，而不是简单增加一行重复数据。这里也说明，**范式判断依附于业务规则，不是对列名做机械模式匹配**。

### 5.2 练习二：依赖类型与异常——“部分”和“传递”不能混用

**先判断。** 沿用明细粒度，设：

- `order_id → order_date, customer_id`
- `customer_id → customer_name, customer_city`
- `product_id → product_name, category_id`
- `category_id → category_name`
- `(order_id, product_id) → quantity, deal_price`

宽表仍包含上述全部属性。请分别指出 `order_date`、`customer_name`、`category_name`、`quantity` 的依赖性质，并回答：新增一个尚无订单的商品、修改某客户城市、删除某客户最后一张订单，各可能发生什么异常？

**再看解析。** 以 `(order_id, product_id)` 为键时，`order_date` 只由键的一部分 `order_id` 决定，属于**部分依赖**；`quantity` 和 `deal_price` 由整个复合键决定，属于对键的完全依赖。`customer_name` 经 `order_id → customer_id → customer_name` 被决定，而 `category_name` 经 `product_id → category_id → category_name` 被决定；分析时既要识别部分依赖，也要继续追踪非键属性之间的传递链。函数依赖左侧是决定因素，部分依赖是只依赖复合键的一部分，传递依赖则涉及经另一非键属性形成的依赖；2NF 在 1NF 基础上消除部分依赖，3NF 进一步处理传递依赖。[CIT-1-01]

三类异常应与成因逐一对应，而不是笼统归为“数据冗余”：

| 操作 | 宽表中的障碍 | 直接成因 |
|---|---|---|
| 插入尚无订单的商品 | 商品资料没有独立的安放位置；若强行插入，订单键或明细属性只能留空或虚构 | 商品存在性被绑定到订单明细的存在性 |
| 修改客户城市 | 同一客户出现在多行，必须同步修改全部副本，漏改即产生互相矛盾的城市值 | 同一事实被重复存储 |
| 删除客户最后一张订单 | 删除最后的明细行时，客户姓名、城市也随之消失 | 客户事实的生命周期被订单明细控制 |

更新异常尤其不是“多执行几条 `UPDATE`”这么简单，而是冗余使数据库能够表示“同一客户同时有多个城市”的不一致状态；供应者地址只更新部分元组的经典示例正说明了这一点。[CIT-1-01] 反过来，拆表也不会自动解决所有写入问题：若应用绕过约束直接写库，或把订单视图当成天然可随意更新的表，仍需另行设计约束和写入接口。

### 5.3 练习三：范式判断与分解——键变了，结论也可能变

**先判断。** 考虑下面两种看似相近的情况：

- 情况 A：关系只有单属性键 `order_id`，且每个非键属性都直接依赖 `order_id`，但存在 `customer_id → customer_city`。
- 情况 B：关系键为 `(order_id, line_no)`，存在 `order_id → customer_id`，且 `order_id` 不是整个关系的超键。

请判断二者是否可能存在部分依赖，并说明为什么不能仅凭“已经是 2NF”就断言没有插入、更新、删除异常。进一步说明：把 BCNF 当作唯一目标是否总能同时保住全部依赖？

**再看解析。** 情况 A 使用单属性键，不存在“只依赖复合键真子集”的部分依赖；在满足 1NF 的前提下，这类关系自动满足 2NF，但仍可能因 `customer_id → customer_city` 等传递依赖而不满足 3NF。[CIT-1-01] 情况 B 中，`order_id` 是复合键的真子集，却能决定 `customer_id`，因此存在典型的部分依赖。可见，2NF 与 3NF 检查的是不同性质的依赖，不能把“没有部分依赖”误读成“没有冗余”。

BCNF 的判定也不能简化为“非键属性都依赖键”。它要求每个非平凡函数依赖 $X\to A$ 的决定因素 $X$ 都是超键；BCNF 必然属于 3NF，但反之不然。[CIT-3-01] 按违反 BCNF 的依赖递归分解，可以得到无损的 BCNF 分解，却可能丢失某些依赖的局部可检查性。因此工程上应同时列出三个目标：**目标范式、无损连接、依赖保持**。无法兼得时，可以接受满足 3NF 的方案，但不应悄悄放弃无损连接；若某项跨表依赖无法在各分表内保持，就必须显式补充跨表约束、事务校验或其他完整性机制，而不能声称“已经规范化，所以约束都保留了”。[CIT-3-01]

### 5.4 练习四：分解验收——“能连回样例”和“建了外键”都不是证明

**先判断。** 某人把宽表拆成：

```text
R1(order_id, order_date, customer_id, product_id)
R2(product_id, product_name, quantity, deal_price)
```

他发现当前五行样例按 `product_id` 连接后“看起来差不多”，便宣布分解无损；随后又认为，只要给所有关联列建立外键，就同时保证了无损连接和依赖保持。请指出这两处推理的问题，并给出正确验收顺序。

**再看解析。** 当前样例能连接回来，最多是一次冒烟测试，不能证明对所有合法实例都无损。无损连接要求：对原关系 $R$ 的每个满足依赖集 $F$ 的合法实例 $r$，都有

$$
\pi_{R_1}(r)\bowtie\cdots\bowtie\pi_{R_n}(r)=r.
$$

对二元分解，实用判定是检查 $R_1\cap R_2\to R_1$ 或 $R_1\cap R_2\to R_2$ 是否属于 $F^+$，即交集属性至少要能决定其中一侧；多元分解可使用 chase，或构造一条逐步满足二元条件的连接序列。[CIT-3-01] 上例仅以 `product_id` 相交，而 `product_id` 显然不能决定 `R1` 中的订单，也不能决定不同订单明细的数量和成交价，因此不能据此认定无损；把 `quantity` 放到只按商品区分的表中，本身还混淆了商品事实与订单明细事实。

外键的作用也要划清：它能阻止明细引用不存在的订单、客户或商品，减少悬挂引用，但 **“存在外键”不等于“交集属性是某一侧的超键”**，更不自动证明所有原函数依赖仍可局部检查。依赖保持应另算：令

$$
G=\bigcup_i\pi_{R_i}(F),
$$

检查 $G^+=F^+$；实务上可逐项确认原依赖覆盖中的每个非平凡依赖能否由 $G$ 推出。无损与依赖保持是两个独立验收项，BCNF 分解也可能失去依赖保持。[CIT-3-03]

对订单分解，可以用一条明确的连接序列完成无损论证，再用视图重建读取接口：

1. `orders` 与 `order_items` 的交集为 `{order_id}`，而 `order_id` 是 `orders` 的键；
2. 加入 `customers` 时，交集为 `{customer_id}`，而 `customer_id` 是 `customers` 的键；
3. 加入 `products` 时，交集为 `{product_id}`，而 `product_id` 是 `products` 的键。

随后创建保持“每个订单明细一行”粒度的视图，把订单、客户、商品和明细重新关联起来。PostgreSQL 的普通视图是查询的定义，并非物理物化结果；每次引用视图时会运行其查询，因此它适合统一读取口径，但不能被当作已经完成的物理性能优化。[CIT-3-02] 验收时还应比较拆表前后的行数、键值集合和关键字段，并专门检查一对多连接是否造成意外扇出；这些测试能发现实现错误，却仍不能替代上述形式化判定。

### 5.5 可迁移的分析顺序：从业务语义到可执行验收

把四道练习串起来，可以得到一套不依赖“订单”这一特定领域的顺序。它既适用于订单宽表，也适用于“学生—课程—教师”“住院—床位—医生”“工单—设备—维修项目”等混合事实的宽表。

```mermaid
flowchart TD
    A[明确一行代表的业务事实] --> B[写出业务规则与候选键]
    B --> C[列出函数依赖并计算属性闭包]
    C --> D[分别检查重复组、部分依赖、传递依赖]
    D --> E[把异常映射到具体依赖与冗余]
    E --> F[按依赖分解并定义主键、外键和约束]
    F --> G[分别验收无损连接与依赖保持]
    G --> H[用视图重建读取粒度并做数据对照]
    H --> I{业务规则或查询负载变化?}
    I -- 是 --> A
    I -- 否 --> J[保留依赖清单与验收记录]
```

实际执行时，应守住几个容易失守的边界：

- **先固定语义，再谈键。** “订单号加商品号”不是普遍答案；明细行号、订单商品唯一性、商品是否可重复出现，都会改变键。
- **依赖来自业务规则，不来自当前数据的样子。** 商品当前目录价与订单历史成交价必须分开；即使样例中二者暂时相等，也不能据此写出 `product_id → deal_price`。
- **重复组、部分依赖、传递依赖分别诊断。** 它们对应不同问题，不能用一次“拆成四表”的动作代替推理。
- **异常必须能回指成因。** 插入异常是事实无处安放，更新异常是副本可能不一致，删除异常是无关事实随最后载体消失；若解释不了成因，通常说明依赖图尚未画清。
- **范式、无损、依赖保持分别签字验收。** 达到某个范式不自动证明分解可逆，外键也不替代无损证明。
- **逻辑正确与物理性能分开决策。** 分解后查询可能需要连接，存在连接成本的权衡。[CIT-1-01] 视图可以恢复熟悉的宽表读取方式，但若连接成为热点，应依据执行计划和真实负载评估索引、物化或受控反规范化，而不是在诊断阶段预先牺牲完整性。

最终应沉淀下来的不是一张固定 ER 图，而是一组可复核的工件：**粒度声明、业务规则清单、候选键及闭包依据、函数依赖图、异常—成因对照、分解后的键与约束、无损连接证明、依赖保持检查，以及视图和样例对照结果**。当规则变化时，先修改这些工件，再决定是否调整表结构；这样，规范化才从一次性的拆表技巧，变成能够迁移、审查和回归验证的设计方法。

## 6. 结论

本报告的核心结论是：订单宽表的规范化不能从“把重复字段拆出去”开始，而应从“一行代表什么”开始。样例宽表同时承载订单头、订单明细、客户和商品信息，一行实际代表“某订单中的一条商品明细”，因此候选键应围绕 `(order_id, product_id)` 判断，而不能把 `order_id` 单独当作整行主键。以这一粒度为基准，客户与订单头属性对整行键的部分依赖、商品属性对 `product_id` 的依赖，以及客户属性经 `customer_id` 产生的传递依赖，才有清晰、可检验的解释。重复组、冗余和更新异常并非彼此独立的问题，而是同一依赖结构在存储层面的不同表现；插入、更新、删除异常也因此可以分别追溯到“事实被迫捆绑”“同一事实多处维护”和“删除一种事实时误删另一种事实”。

沿 1NF→2NF→3NF 的拆分，最终得到客户、商品、订单、订单明细四类关系，其价值不只是减少列数或消除视觉上的重复，而是让每张表承担一种相对稳定的事实：客户表保存客户自身属性，商品表保存商品自身属性，订单表保存一次订单及其客户归属，订单明细表保存订单与商品之间的数量、成交单价等明细事实。主键使各类事实可被唯一识别，外键使跨表引用受到约束，成交单价保留在明细中则避免把当前商品价误当作历史成交价。由此，规范化与业务语义相互支撑：依赖分析指导拆表，业务上“哪些属性属于哪种事实”又反过来检验依赖判断是否成立。若存在多个候选键或更复杂的非平凡依赖，还应进一步检查 BCNF，而不能把到达 3NF 机械地视为所有场景的终点。

拆表是否合格，不能只看表结构是否“像标准答案”，还要同时验收无损连接、依赖保持和约束可执行性。订单视图能够按 `order_id`、`product_id` 等键重新关联出原有信息，只能说明连接路径可行；真正的无损性要求分解不制造原宽表没有的伪订单明细，也不丢失原有事实。依赖保持则要求关键业务规则仍能在各关系及必要约束中表达，例如订单必须引用有效客户、明细必须引用有效订单和商品，同一订单同一商品是否允许重复出现应由业务规则决定并落实到键或唯一约束。这里存在一个需要明确的制约关系：规范化降低冗余，却增加连接、约束设计和迁移核验的复杂度；因此验收应同时包含行数与关键聚合对照、重复连接检查、孤儿记录检查，以及插入、更新、删除异常的回归演示，而不能仅凭视图查询成功便宣告完成。

可迁移的方法也因此比本次拆出的四张表更重要：先声明关系粒度和业务假设，再列候选键与函数依赖，随后把异常逐一映射到依赖成因，完成分解后用数据与约束双重验收。练习中“先判断、再看解析”的安排，正是为了避免背诵“订单—明细—客户—商品”的固定模式；在真实系统中，同一字段是否冗余、是否应拆表，往往取决于它描述的是当前主数据还是下单时点的历史快照。例如客户地址、商品名称或价格若用于履约和审计，可能需要按业务要求保留订单时点副本，这并不自动意味着规范化失败，但必须明确其语义、同步策略和一致性边界。

目前可以较有把握地认为，在报告给定的样例数据与依赖假设下，上述分解能够解释主要异常、重建订单视图，并作为实施关系约束的基础；但样例中的函数依赖不能仅凭少量数据被永久证明，生产落地仍需由业务规则和数据画像共同确认。后续实施应优先核验订单明细是否允许同商品多行、客户与商品编码是否长期唯一、历史快照字段的保留范围，以及多币种、退货、改单等场景是否引入新的依赖。上线决策宜采用明确标准：关键依赖有业务确认，主外键与唯一性约束可执行，迁移前后事实数量和金额数量等聚合一致，视图无重复或丢失，异常用例通过；任一关键项未满足时，应先修正粒度、键或依赖假设，而不是以增加索引、视图或应用层去重来掩盖模型问题。

<details id="references" open>
<summary>参考资料</summary>
<ol>
<li id="ref-cit-1-01" data-citation-id="CIT-1-01"><span data-ref-number="1">Web Search: database normalization lecture notes functional dependencies partial transitive insertion update deletion anomalies university<br><a href="https://minesec.schoolfaqs.net/learn/lesson-97-relational-database-modeling-normalization-97#1">Lesson 97: Relational Database Modeling &amp; Normalization</a><br><a href="https://era.ed.ac.uk/bitstream/handle/1842/7485/380434.pdf?isAllowed=y&amp;sequence=3#7#17#7">• potential inconsistency (update anomalies) - As a consequence of the redundancy, we could update the address for a supplier in...</a><br><a href="https://ecampusontario.pressbooks.pub/relationaldatabasesandmicrosoftaccess365/open/download?type=pdf#16#19#16">|---|---|---|---|---|</a><br><a href="https://www.ida.liu.se/~TDDD37/fo/fo-normalization#1#1#1">Functional Dependencies and Normalization</a><br><a href="https://elearning.reb.rw/course/view.php?id=1071&amp;section=1#4">ICT SME, SSE, LE, ECLPE - c) Books which are in the Mathematics category</a></span></li>
<li id="ref-cit-1-02" data-citation-id="CIT-1-02"><span data-ref-number="2">Web Search: first normal form repeating groups atomic values candidate key relation lecture notes university<br><a href="https://courses.ischool.berkeley.edu/i202/f97/Lecture8/Lecture8.html#1">Database Design: Normalization</a><br><a href="https://elearning.reb.rw/course/view.php?id=1071#section-0#4">ICT SME, SSE, LE, ECLPE - a) Students whose sex is Male</a><br><a href="https://elearning.reb.rw/course/section.php?id=6640#4">UNIT 1:DATABASE CREATION AND MANIPULATION - c) Books which are in the Mathematics category</a><br><a href="https://elearning.reb.rw/course/view.php?id=1071&amp;section=1#4">ICT SME, SSE, LE, ECLPE - c) Books which are in the Mathematics category</a><br><a href="https://learn.microsoft.com/de-de/previous-versions/tn-archive/cc505842%28v%3dtechnet.10%29#1">Lesson 2: Designing a Normalized Database</a></span></li>
<li id="ref-cit-2-01" data-citation-id="CIT-2-01"><span data-ref-number="3">Web Search: site:cs.cmu.edu database normalization 1NF 2NF 3NF BCNF lecture notes functional dependencies<br><a href="http://www.cs.cmu.edu/%7echristos/courses/dbms-F09/slides/18NormII.pdf#1#1#1">Carnegie Mellon Univ</a><br><a href="http://www.cs.cmu.edu/afs/andrew/course/15/415-f11/www/applications/ln/lecture21.pdf#3#3#3">| 125   | Paris    | 125  | E    |</a><br><a href="http://www.cs.cmu.edu/afs/andrew/course/15/415-f10/www/applications/ln/2627NormII.pdf#1#1#1">Carnegie Mellon Univ. Dept. of Computer Science 15-415 - Database Applications</a><br><a href="http://www.cs.cmu.edu/~christos/courses/dbms.S14-old/slides/17NormII.pdf#2#2#2">Faloutsos &amp; Pavlo</a><br><a href="https://15445.courses.cs.cmu.edu/fall2017/notes/05-notes-normalforms.pdf#1#1#1">Lecture 05: Normal Forms</a></span></li>
<li id="ref-cit-2-03" data-citation-id="CIT-2-03"><span data-ref-number="4">Web Search: site:stanford.edu normalization BCNF 3NF functional dependencies database lecture<br><a href="http://infolab.stanford.edu/%7Eullman/fcdb/aut07/slides/fds.pdf#1#1#1">Design Theory for Relational Databases</a><br><a href="http://infolab.stanford.edu/~junyang/cs145/lec14.pdf#1#1#1">CS145 Lecture Notes #14</a><br><a href="http://infolab.stanford.edu/pub/gio/dbd/acm/chap07.pdf#4#9#4">In any relation the ruling and dependent parts should be clearly identified</a><br><a href="http://web.stanford.edu/class/cs145/cs145-notebooks-2016/bonus/Activity-3NF-4NF.pdf#1#1#1">CS145</a><br><a href="http://infolab.stanford.edu/%7Eullman/cs345notes/slides01-1.pdf#1#1#1">Background: Functional Dependencies</a></span></li>
<li id="ref-cit-2-02" data-citation-id="CIT-2-02"><span data-ref-number="5">Web Search: site:postgresql.org/docs current CREATE TABLE PRIMARY KEY FOREIGN KEY constraints SQL<br><a href="https://www.postgresql.org/docs/19/sql-createtable.html#4">CREATE TABLE - Unique table constraints can be defined on one or more columns of the table:</a><br><a href="https://www.postgresql.org/docs/current/sql-createtable.html">Documentation → PostgreSQL 19</a><br><a href="https://www.postgresql.org/docs/current/sql-createtable.html#1">CREATE TABLE - CREATE TABLE</a><br><a href="https://www.postgresql.org/docs/08/sql-createtable.html#1">CREATE TABLE</a><br><a href="https://www.postgresql.org/docs/15/ddl-constraints.html">5.4. Constraints</a></span></li>
<li id="ref-cit-3-01" data-citation-id="CIT-3-01"><span data-ref-number="6">Web Search: site:cs.cmu.edu database normalization lossless join dependency preserving decomposition lecture notes<br><a href="http://www.cs.cmu.edu/%7echristos/courses/dbms-F09/slides/18NormII.pdf#1#1#1">Carnegie Mellon Univ</a><br><a href="http://www.cs.cmu.edu/afs/andrew/course/15/415-f10/www/applications/ln/2627NormII.pdf#1#1#1">Carnegie Mellon Univ. Dept. of Computer Science 15-415 - Database Applications</a><br><a href="http://www.cs.cmu.edu/~christos/courses/dbms.S14-old/slides/17NormII.pdf#1#2#1">Faloutsos &amp; Pavlo    CMU SCS 15-415/615</a><br><a href="https://www.cs.cmu.edu/~natassa/courses/15-721/handouts/RelFD.pdf#2#2#2">S N L R H 123-22-3666 Attishoo 48 8 ...</a><br><a href="http://www.cs.cmu.edu/afs/andrew/course/15/415-f11/www/applications/ln/lecture21.pdf#3#3#3">| 125   | Paris    | 125  | E    |</a></span></li>
<li id="ref-cit-3-03" data-citation-id="CIT-3-03"><span data-ref-number="7">Web Search: site:cs.cmu.edu database dependency preserving decomposition F+ G+ normalization lecture<br><a href="http://www.cs.cmu.edu/%7echristos/courses/dbms-F09/slides/18NormII.pdf#1#1#1">Carnegie Mellon Univ</a><br><a href="http://www.cs.cmu.edu/~christos/courses/dbms.S14-old/slides/17NormII.pdf#1#2#1">Faloutsos &amp; Pavlo    CMU SCS 15-415/615</a><br><a href="http://www.cs.cmu.edu/afs/andrew/course/15/415-f10/www/applications/ln/2627NormII.pdf#1#1#1">Carnegie Mellon Univ. Dept. of Computer Science 15-415 - Database Applications</a><br><a href="http://www.cs.cmu.edu/afs/andrew/course/15/415-f11/www/applications/ln/lecture21.pdf#2#3#2">B-&gt;C (3)</a><br><a href="https://15445.courses.cs.cmu.edu/fall2017/slides/?sort=name&amp;order=asc#1">/fall2017/slides/</a></span></li>
<li id="ref-cit-3-02" data-citation-id="CIT-3-02"><span data-ref-number="8">Web Search: site:postgresql.org/docs current CREATE VIEW SQL JOIN view documentation<br><a href="https://www.postgresql.org/docs/15/rules-views.html#RULES-SELECT#1">41.2. Views and the Rule System</a><br><a href="https://www.postgresql.org/docs/16/rules-views.html#1">41.2. Views and the Rule System</a><br><a href="https://www.postgresql.org/docs/19/sql-createview.html">CREATE VIEW</a><br><a href="https://www.postgresql.org/docs/current/tutorial-views.html">3.2. Views</a><br><a href="https://www.postgresql.org/docs/14/tutorial-views.html">3.2. Views</a></span></li>
<li id="ref-cit-1-07" data-citation-id="CIT-1-07"><span data-ref-number="9">Web Search: functional dependencies cannot be inferred from sample data relation instance business rules lecture notes<br><a href="https://www.cse.iitb.ac.in/~cs317/Resources/lectures/functionalDependencies.pdf#1#1#1">Functional Dependencies</a><br><a href="https://stackoverflow.com/feeds/question/5782062#1">Identifying Functional Dependencies II</a><br><a href="https://stackoverflow.com/questions/5782062/identifying-functional-dependencies-ii/49475039#49475039#1">Identifying Functional Dependencies II</a><br><a href="http://infolab.stanford.edu/%7Eullman/fcdb/slides/slides3.pdf#1#1#1">Relational Model</a><br><a href="https://dcm.uhcl.edu/yue/courses/joinDB/Fall2024/demo/s1/2024_11_6.docx#1#2#1">CSCI 4333.2 Fall 2024</a></span></li>
</ol>
</details>

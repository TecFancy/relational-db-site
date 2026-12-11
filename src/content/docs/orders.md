---
title: "简化电商订单场景的关系数据库设计练习"
description: "以简化的电商订单场景为练习，从业务事实推导实体、关系基数、表结构、主外键与约束，最后给出参考方案与 SQL 验证。上下两篇合并为一页。"
tableOfContents:
  minHeadingLevel: 2
  maxHeadingLevel: 3
---

<!-- 本页由 scripts/sync-notes.mjs 从 notes/relational-db 的原文生成：只做格式转换，不改原文用词。请勿直接手改本文件。 -->

## 1. 引言

把“客户购买商品”转化为可执行的数据库结构，难点并不只是写出几张表，而是把业务语言中的对象、行为和规则，准确映射为实体、关系与约束。例如，一个客户能否拥有多个订单，一个订单能否包含多种商品，同一商品在不同订单中是否可能以不同价格成交，这些判断都会影响表如何拆分、键如何选择以及数据一致性如何保障。若直接给出完整模型，学习者可能记住结果，却难以理解每项设计背后的依据。因此，本报告以一个简化的电商订单场景为练习，采用通用关系型数据库思路，展示如何从业务需求逐步推导结构，而不是从既定答案反推解释。

本练习的核心判断是：**订单与订单明细的拆分，是连接业务语义、关系基数和数据完整性的关键。** 客户与订单通常可建模为一对多关系；订单与商品之间则具有多对多特征，需要通过订单明细进行拆解。订单明细不仅承担关联订单和商品的作用，还应承载购买数量、成交单价等只属于“某订单中的某商品”的信息。由此，主键用于稳定标识记录，外键用于表达归属与引用，非空、唯一和检查约束则把关键业务规则落实到数据库层面。报告将围绕这条主线展开，而不是把表、键和约束视为彼此独立的知识点。

为避免把练习中的简化处理误认为唯一标准，本文首先限定范围：仅讨论客户、商品、订单和订单明细，不展开支付、物流、库存、退款或价格历史等完整电商业务。客户下单、订单归属、商品购买等关系的基数，以及主键和部分约束的具体方案，先作为待确认假设，通过逐步提问、回答反馈和必要提示加以明确。在这一过程中，重点不是尽快得到“正确表结构”，而是检验每项设计能否回答三个问题：它表达了什么业务事实，依赖了什么假设，又能防止哪些不一致数据。

后续内容将依次完成从需求到结构的推导：先识别实体并确认一对多与多对多关系，再落实表、主键和外键，随后用非空、唯一、检查及外键约束对应关键业务规则。练习完成后，报告再给出参考方案，复盘订单与明细拆分、键选择和约束设置中的取舍；在需要时，还可通过 SQL 建表与测试数据观察约束是否按预期生效。参考方案用于对照和验证，而非替代前面的思考过程，其结论也应始终放在既定业务范围与假设之下理解。

## 2. 练习范围与业务假设

本练习把问题限定在一个足够小、但足以暴露关系建模关键难点的电商订单场景中：只讨论**客户、商品、订单和订单明细**四个对象，以及它们之间的关系、主外键和基本约束。支付单、发货单、退款、库存流水、优惠分摊等虽然都是真实电商系统的重要组成部分，但暂不纳入本轮练习。这样处理并不是认为这些业务不重要，而是为了避免在基数尚未确认之前，就用一张“大而全”的模型替代分析过程。练习首先要求回答的是：哪些信息属于独立业务对象，哪些信息属于对象之间的关系，以及数据库应当阻止哪些不可能或不合法的状态。

本节采用逐步提问、回答、反馈和提示的方式推进，不在开始时展示完整表结构。尤其在客户下单、订单归属和商品购买等规则上，以下基数只能视为**待确认的建模假设**，不能当作普遍适用的业务事实：

- 一个客户可以提交多张订单，也可以暂时没有订单；
- 每张已登记订单必须且只能归属一个客户；
- 一张订单可以包含多个商品，一个商品也可以出现在多张订单中；
- 每次购买需要记录购买数量和下单时的成交单价；
- 同一商品在同一订单中是否只能出现一次，留待后续确认，因为它会直接影响订单明细的主键选择。

这些假设中的“可以”和“必须”需要分开理解。“一个客户可以有多张订单”描述的是客户一侧可能对应多个订单，并不表示每个客户都必须已经消费；“每张订单必须归属一个客户”则是更强的约束，意味着在后续设计中，`orders.customer_id` 通常应设为非空，并通过外键引用客户主键。如果以后允许游客下单、匿名订单或订单先创建后补登记客户，这一参与约束就需要重新讨论，而不能只修改界面流程却保留原有数据库假设。

### 2.1 从业务事实识别实体，而不是先画完整模型

练习的第一个问题应当是：“一个客户能有几张订单？一张订单能属于几个客户？”其目的不是让学习者立即背出“一对多”，而是分别检查关系的两个方向。若回答是一个客户可以有多张订单，而一张订单只能属于一个客户，那么客户与订单构成一对多关系。实现时通常把客户的主键作为外键放入订单表，而不是在客户表中增加多个订单编号列。Microsoft 对一对多关系的通用说明也是将“一方”的主键作为额外列加入“多方”表，以便从多方记录追溯其所属的一方记录。[CIT-1-01]

在这一阶段，可以暂时用业务语言描述对象，而不急于确定全部列和 SQL 类型：

| 候选对象 | 它表达的业务事实 | 初步关键属性 | 不应混入的信息 |
|---|---|---|---|
| 客户 | 一个可持续识别的交易主体 | `customer_id`，以及姓名、联系方式等客户自身属性 | 该客户所有订单的重复描述 |
| 商品 | 一个可被购买的商品对象 | `product_id`，以及名称、SKU、当前展示价格等商品自身属性 | 某次购买的数量和成交价 |
| 订单 | 一次独立交易及其归属 | `order_id`、`customer_id`、下单时间、订单状态等 | 每个所购商品都重复一遍的客户和订单信息 |
| 订单明细 | 某订单购买某商品的一次具体关系 | `order_id`、`product_id`、`quantity`、`unit_price` 等 | 与本次购买无关的商品主数据或客户资料 |

这里的“订单”和“订单明细”不能合并理解。订单回答的是“谁在何时发起了哪一次交易”，订单明细回答的是“这次交易具体购买了什么、买了多少、按什么价格成交”。Microsoft 的订单示例同样把订单明细中的行项目作为独立记录，并展示了 `OrderQty`、`UnitPrice` 等附着在关系上的属性。[CIT-1-02] 因此，数量和成交价并不是商品自身的永久属性，也不是整张订单共享的单一属性，而应归属于具体订单行。

### 2.2 用双向基数识别订单与商品的多对多关系

第二步应追问：“一张订单能有几个商品？一个商品能出现在几张订单中？”只有同时检查两个方向，才能避免仅凭“订单里有商品”就把订单与商品误判为一对多。在本练习的假设下，一张订单可对应多个商品，一个商品也可被多张订单购买，所以订单与商品之间是多对多关系。

直接在任意一端增加对方外键都会破坏这一关系。若把 `product_id` 放进订单表，一张订单包含多个商品时，就不得不为同一订单保存多行，并重复客户、下单时间和状态等订单信息；若把 `order_id` 放进商品表，一个商品出现在多张订单中时，又会重复商品资料。Microsoft 明确指出，这两种做法都会造成重复记录、重复订单信息、低效设计甚至数据不准确；其参考做法是建立 Order Details，将 Orders 和 Products 的主键放入其中，从而把一个多对多关系拆成两个一对多关系。[CIT-1-01]

```mermaid
erDiagram
    CUSTOMER ||--o{ ORDER : "提交"
    ORDER ||--|{ ORDER_DETAIL : "包含"
    PRODUCT ||--o{ ORDER_DETAIL : "被购买为"
```

这张关系图只表达当前待确认假设，不是提前给出的完整建表答案。它引出的核心判断是：订单与商品不再直接互相持有外键，而是分别与订单明细建立关系。订单明细一方面承担连接表的作用，另一方面又是一个有独立业务含义的**关联实体**，因为 `quantity` 和 `unit_price` 描述的是某次购买关系本身。若只把它看成可有可无的技术中间表，就容易遗漏这些属性，也无法准确表达历史交易。

订单明细的存在还带来两个自然的查询方向：从一张订单出发，可以经明细找到该订单购买的全部商品；从一个商品出发，也可以经明细找到它出现过的全部订单。Microsoft 的订单示例正是通过 Order Details 间接关联 Orders 与 Products，并支持这两个方向的查询。[CIT-1-01] 这说明连接表并没有削弱订单与商品之间的业务关系，反而使关系的每次实例都能被单独记录和约束。

### 2.3 把主键、价格与规则留到后续问题中确认

在识别出订单明细之后，不应立即机械地指定 `(order_id, product_id)` 为唯一可能的主键，而应继续问：“同一订单能否重复出现同一商品？”如果业务明确规定同一商品在同一订单中只能出现一次，那么两个外键的组合可以作为复合主键；Microsoft 的 Order Details 示例采用 Order ID 与 Product ID 的组合，并指出单独的 Order ID 或 Product ID 都可能重复，但二者组合始终唯一。[CIT-1-01] 这一结论依赖“每单每商品最多一行”的前提，而不是复合主键天然适合所有订单系统。

如果同一商品可以因不同成交价、优惠或履约批次拆成多行，那么 `(order_id, product_id)` 就不再唯一。此时可以引入独立的 `order_line_id`，或者使用订单内行号与 `order_id` 组合标识每一行，同时保留指向订单和商品的外键。两种方案没有脱离业务规则的绝对优劣：前者直接以数据库约束落实“每单每商品一行”，后者允许更细的行项目语义，但也要求额外定义哪些重复是合法的。练习中应让学习者先说明规则，再选择键，而不是先给键再反推业务。

价格字段同样需要单独追问：“商品调价后，历史订单应按当前价格还是成交时价格显示？”在本练习中，`unit_price` 宜保存下单时的成交单价，而不能只在查询历史订单时读取商品表的当前价格。否则商品调价会改变既有订单的金额呈现，使同一订单在不同时间得到不同结果。工程资料中的订单明细示例也普遍把商品引用、数量和购买时单价保存在独立的 `order_items` 类表中，以避免当前商品价格影响历史订单的准确呈现。[CIT-1-03] 在本节范围内，这是一项面向历史准确性的设计取舍；至于成交价如何由原价、折扣和优惠计算得出，则属于后续更完整的业务问题，不在当前练习中展开。

因此，本轮互动可以按以下真实顺序推进：

1. 先确认客户与订单的两个方向，判断客户—订单的一对多关系及订单侧是否必须归属客户；
2. 再确认订单与商品的两个方向，识别多对多关系，并讨论为什么不能把对方外键直接塞入任一端；
3. 引导学习者提出订单明细，判断数量和成交价应记录在哪里；
4. 最后确认同一订单能否重复出现同一商品，再决定复合主键或独立行标识；
5. 在后续步骤中，才把上述规则落实为主键、外键以及非空、唯一、检查等约束，并可选地用 SQL 验证非法数据是否会被拒绝。

这样的顺序把“完整模型长什么样”暂时放到次要位置，把“为什么需要这张表、这个键和这条约束”放在首要位置。当前阶段只需形成一个可检验的共识：客户与订单暂按一对多处理，订单与商品通过订单明细拆解多对多，订单明细同时保存关系标识和购买事实；其余规则仍需根据回答逐步确认，而不是提前固化为唯一答案。

## 3. 实体识别与关系建模

从业务需求进入关系建模时，第一步不是画表，而是把句子里的名词区分为“需要长期保存、拥有自身生命周期的对象”和“描述对象之间一次具体发生关系的事实”。在本练习限定的范围内，可识别出四类实体：**客户、商品、订单、订单明细**。这里先固定业务边界：不提前引入支付、发货、退款、库存流水等主题；同时把“客户可多次下单、每张订单只归属一个客户、订单可包含多个商品、商品也可出现在多张订单中、每次购买记录数量与成交单价”视为**待用户确认的建模假设**，而不是不证自明的唯一答案。这样处理的意义在于，基数一旦变化，表结构与约束也会随之变化，例如若允许游客下单，订单对客户的外键就不能再默认非空。

四个实体的职责可以先用一句话划清：客户与商品保存各自相对稳定的属性，订单表达一次交易，订单明细表达“某订单购买了某商品”这一行级业务事实。

| 实体 | 关键属性示例 | 它回答的问题 | 不应塞入的内容 |
|---|---|---|---|
| 客户 | `customer_id`、姓名、联系方式 | 谁在交易 | 该客户每张订单的商品与数量 |
| 商品 | `product_id`、名称、SKU、当前展示价格 | 卖的是什么 | 该商品出现在哪些订单的重复列表 |
| 订单 | `order_id`、`customer_id`、下单时间、订单状态 | 发生了哪一次交易 | 多行商品及其数量、单价 |
| 订单明细 | `order_id`、`product_id`、`quantity`、`unit_price` | 这次交易中每一行买了什么、买多少、以何价成交 | 客户资料或整单状态的重复副本 |

订单明细不是“为了画图好看”而增加的中间表。Microsoft 的订单示例同样把行项目作为独立记录，并在连接两端的结构中展示 `OrderQty`、`UnitPrice` 等附加属性；当连接表除两个外键外还携带这类字段时，它本身就需要被作为可查询的对象暴露，而不只是隐藏的技术连接。[CIT-1-02]

### 3.1 用双向提问确定关系基数

判断一对多还是多对多，必须分别沿两个方向提问，而不能只看业务名词的直觉。对**客户—订单**，先问“一个客户能有几张订单”，再问“一张订单能属于几个客户”。在前述假设下，答案是“一个客户对应多张订单，一张订单只对应一个客户”，因此是一对多；实现时把“一方”的主键作为额外列放进“多方”表，即在订单中保存 `customer_id`。Microsoft 对一对多关系的通用说明也是把一方主键加入多方表，以便由多方记录追溯其归属。[CIT-1-01]

对**订单—商品**，同样双向追问：“一张订单能有几个商品”与“一个商品能出现在几张订单中”。两个方向都可能为多，所以它是多对多，不能因为日常语言说“订单里有商品”就误判为订单对商品的一对多。此时若把 `product_id` 直接放进订单表，一张订单含多个商品就得重复整张订单；若把 `order_id` 放进商品表，一个商品被多张订单购买又会重复商品。Microsoft 明确指出，这两种做法都会造成重复记录、重复订单信息、低效设计甚至数据不准确。[CIT-1-01]

因此需要引入订单明细，把一个多对多拆成两个一对多：**订单—订单明细**与**商品—订单明细**。每条明细只属于一张订单、只指向一个商品，而一张订单和一个商品都可以对应多条明细；订单与商品不再直接互存外键，而是通过明细间接关联。Microsoft 的参考做法正是以 Order Details 连接 Orders 和 Products，并据此查询某订单的全部产品或某产品的全部订单。[CIT-1-01] 这一结构也意味着明细同时具有两种身份：在关系实现上它是**连接表**，在业务语义上它是承载数量与成交价的**关联实体**。

```mermaid
erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--|{ ORDER_DETAIL : contains
    PRODUCT ||--o{ ORDER_DETAIL : appears_in
```

### 3.2 数量与成交单价为何归属于订单明细

归属判断的准则是：属性描述的是哪一个事实，而不是它眼下能从哪里查到。`quantity` 只有在“某订单中的某商品”这一组合确定后才有意义；它既不是商品自身的属性，也不是整张订单共享的属性，因为同一订单不同商品行的数量可以不同。`unit_price` 若定义为本次成交单价，同样依赖这次购买关系：它可能与商品当前展示价格不同，也可能因订单、活动或购买时点而不同。因此二者应落在订单明细，而不是订单或商品表。

价格还涉及历史准确性。若历史订单只保存 `product_id`，展示金额时再去读取商品当前价格，商品调价就会 retroactively 改变旧订单的呈现，使“现在看到的单价”冒充“当时成交的单价”。工程资料中的订单明细示例普遍把商品/SKU 引用、`quantity` 与购买时 `unit_price` 一起规范化到独立的 `order_items` 类表，理由正是不能只关联当前商品表价格。[CIT-1-03] 需要区分的是：**把成交价保存在明细上是本练习为历史准确性作出的设计推论**；至于是否还要保存下单时商品名称、SKU 快照、原价与优惠分摊，则属于更完整的可追溯性要求，本练习不提前展开，但应承认“只存成交价”并不自动等于能还原全部价格来源。

这也解释了为什么订单明细不能只被理解成两个外键。若它只有 `order_id` 与 `product_id`，可以回答“订单和商品是否相关”，却无法回答“买了多少、以什么价格成交”；加入 `quantity`、`unit_price` 后，它记录的是关系的每次实例及其业务事实。

### 3.3 主键选择取决于“同一商品能否在同一订单重复成行”

在“同一商品在同一订单中只能出现一次”的规则下，可采用 `(order_id, product_id)` 作为订单明细的复合主键。Microsoft 的示例正采用这一组合：单独的 `order_id` 会因一个订单有多个行项目而重复，单独的 `product_id` 会因一个产品出现在多个订单中而重复，但二者组合始终唯一。[CIT-1-01] 这个主键不仅是标识手段，也把“不重复购买行”的业务规则固化成唯一性约束。

但它不是无条件适用的模板。若业务允许同一商品在同一订单拆成多行，例如对应不同优惠或履约批次，那么 `(order_id, product_id)` 会错误地拒绝合法记录；此时应引入 `order_line_id`，或使用订单内行号与 `order_id` 组合来标识每一行。换言之，先确认“明细行的粒度是什么”，再决定主键，而不是先背一个复合主键答案。

### 3.4 练习中的引导顺序与反馈点

为保持互动而不一开始展示完整模型，提问可按依赖关系推进：先确认客户—订单的两个方向，再确认订单—商品的两个方向；当学习者试图把商品外键塞进订单、或把订单外键塞进商品时，用“多值会迫使哪一行重复”作为反馈，引出明细表。随后追问“同一订单能否重复出现同一商品”，让主键方案由回答决定；最后问“数量、成交价描述的是谁”，并追加“商品明天涨价，昨天的订单金额是否应变”，检验学习者是否把历史事实与当前商品状态分开。若后续出现游客下单、订单可不属于客户等新规则，还应回到第一步，重新确认客户—订单关系在订单侧是否强制，而不是只修补某一张表。

## 4. 表结构与键设计

在完成实体与关系识别后，下一步不是立即写出完整建表脚本，而是先确定每张表“代表什么”、由什么键唯一标识一行，以及引用关系如何落到外键上。本练习采用四张核心表：`customers`、`products`、`orders` 和 `order_items`。其中，订单头与订单明细的拆分是设计的关键：`orders` 保存整单只出现一次的信息，`order_items` 保存每个购买行各自不同的信息。主键可以由单列或列组合构成，要求唯一且非空，每张表最多有一个主键；外键则要求引用值能够匹配被引用表中的某一行，省略被引用列清单时默认引用对方主键。[CIT-2-03]

### 4.1 从实体到表：先确定字段归属

`customers` 表以 `customer_id` 为主键，保存客户资料。若登录名或邮箱在业务上必须唯一，应分别声明 `NOT NULL` 和 `UNIQUE`，不能只依赖应用层“先查再插”的查重逻辑，因为并发注册仍可能制造重复值。`products` 表以 `product_id` 为主键，同时把 `sku` 作为业务标识设置为 `NOT NULL + UNIQUE`；当前售价、库存等属于产品当前状态的信息也放在这里。

`orders` 表以 `order_id` 为主键，并增加外部展示或对接使用的 `order_no`，同样设置 `NOT NULL + UNIQUE`。`customer_id` 必须非空，并作为外键引用 `customers(customer_id)`，从而表达“每张订单必须属于一个已存在的客户”。订单时间、订单状态、币种，以及整单只计算一次的优惠、税费或应付总额，都归属于订单头。这里需要区分内部主键与业务编号：`order_id` 主要服务数据库内部的稳定引用，`order_no` 主要服务用户、支付或外部系统；二者可以同时存在，不必强行让外部订单号承担所有内部关联。

`order_items` 表则保存订单行。建议采用 `(order_id, line_no)` 作为复合主键，其中 `line_no` 是订单内部从 1 开始的行号，并附加 `CHECK (line_no > 0)`。`order_id` 非空并引用 `orders(order_id)`，`product_id` 非空并引用 `products(product_id)`；数量、成交单价和行级优惠归属于明细表。这样，订单到明细是一对多，订单与商品则通过明细表形成多对多。PostgreSQL 官方文档也用 `products—order_items—orders` 说明这一结构，但其示例以 `(product_no, order_id)` 为主键，这只是可行方案之一，而不是所有订单系统都必须遵循的规则。[CIT-2-03]

| 表 | 建议主键 | 关键外键与唯一键 | 字段归属的核心判断 |
|---|---|---|---|
| `customers` | `customer_id` | 登录名、邮箱按业务需要分别唯一 | 一行代表一个客户 |
| `products` | `product_id` | `sku NOT NULL UNIQUE` | 保存商品当前资料，不替代历史成交价 |
| `orders` | `order_id` | `customer_id → customers`；`order_no NOT NULL UNIQUE` | 保存整单一次的信息 |
| `order_items` | `(order_id, line_no)` | `order_id → orders`；`product_id → products` | 一行代表某订单中的一个购买行 |

### 4.2 为什么订单与订单明细必须拆分

如果不拆分，把客户、订单时间、商品、数量和成交价全部放进一张“宽订单表”，同一订单有多个商品时，订单号、客户和订单时间就会被重复存储；更新订单状态或币种时，也必须同步修改多行。反过来，如果一张订单只保留一个商品字段，又无法自然表达多商品订单。拆成订单头和明细后，订单头只保存一次整单事实，明细通过 `order_id` 回到所属订单，商品维度则通过 `product_id` 回到商品表。

明细主键的选择还直接决定业务表达能力。采用 `(order_id, line_no)`，意味着同一商品可以在同一订单中出现多行，例如分别适用不同促销活动或不同成交单价；行号只负责区分订单内的行，不承担商品含义。只有业务明确规定“每单每商品最多一行”时，才应追加 `UNIQUE(order_id, product_id)`，或者直接评估 `(order_id, product_id)` 主键方案。不能仅仅因为官方多对多示例使用了订单与商品的组合键，就把“同商品不可重复”误当成关系数据库的普遍要求。[CIT-2-03]

成交单价 `unit_price` 应保存下单时的价格快照，而不是在查询历史订单时读取 `products` 的当前售价。否则商品调价后，历史订单金额会随之改变，订单就不再是稳定的交易事实。同理，若未来商品改名或客户修改资料，也要明确哪些信息需要快照、哪些信息只保留当前值；本练习至少应把成交单价视为不可被当前产品价格替代的历史数据。

### 4.3 外键不仅声明关系，还要决定删除行为

`order_items` 同时引用订单和商品，但两个外键的删除策略不应机械地设成一样。对 `product_id`，可采用 `ON DELETE RESTRICT`，阻止删除仍被订单明细引用的商品，避免历史订单失去商品参照；对 `order_id`，若业务允许整单删除且明细没有独立保留价值，可采用 `ON DELETE CASCADE`，让删除订单时同步删除其明细。PostgreSQL 官方订单示例正是分别使用商品引用 `RESTRICT`、订单引用 `CASCADE`。[CIT-2-03]

这里的取舍必须结合业务语义，而不是把级联删除当作默认最佳实践。默认 `NO ACTION` 在操作会造成外键违规时报错；`RESTRICT` 更严格，只要存在匹配引用行就阻止删除或更新；`CASCADE` 会删除引用行，或在外键更新场景下把引用列更新为被引用列的新值。`SET NULL` 和 `SET DEFAULT` 也可用于部分场景，但若本练习要求明细必须属于订单和商品，把外键置空就与 `NOT NULL` 及业务含义冲突。[CIT-2-03] 对已经用于支付、履约或审计的真实订单，通常还应优先考虑状态流转、逻辑作废或归档，而不是物理删除；本练习中的 `CASCADE` 主要用于演示数据库如何维护订单与明细的生命周期一致性。

### 4.4 用键和基础约束守住单行合法性

表结构确定后，应把不依赖其他行业务计算即可判断的规则尽量交给数据库执行。`quantity` 使用整数类型，并同时声明 `NOT NULL` 与 `CHECK (quantity > 0)`；零数量明细没有实际购买含义，应删除该行，而不是保留一条数量为零的记录。`unit_price`、优惠金额、税额和行金额使用精确十进制类型并设非空，通常检查单价、税额和行金额大于等于零。若允许赠品，单价就不能被错误地限制为严格大于零；若保存行优惠，还可增加“优惠金额不得超过 `quantity * unit_price`”这类同行检查。

尤其要注意，`CHECK` 不能替代 `NOT NULL`。PostgreSQL 中检查表达式结果为 `true` 或 `NULL` 都算满足约束，因此仅写 `CHECK (quantity > 0)`，并不能可靠排除空数量；显式 `NOT NULL` 在功能上等价于 `CHECK (quantity IS NOT NULL)`，但实现效率更高。[CIT-2-02] 状态列同样应设非空，并用检查约束限制为约定状态集合；如果状态会频繁扩展，再考虑状态字典表和外键，避免每次增加状态都修改表结构。

唯一性也应分层处理：`order_no` 和 `sku` 的唯一约束防止关键业务标识重复，`(order_id, line_no)` 主键防止同一订单内行号重复。若还要防止客户端因重试而重复提交订单，可为客户端生成的幂等键增加独立唯一约束，而不是指望订单号或外键顺带解决所有防重问题。PostgreSQL 的唯一约束可作用于单列或列组合，并自动创建唯一 B-tree 索引；但其默认 NULL 处理允许某些含 NULL 的重复行存在，跨数据库移植时还需注意实现差异，因此关键业务标识仍应显式非空。[CIT-2-02]

### 4.5 键设计能保障什么，又不能保障什么

到这一步，数据库已经能够保障：订单必须引用存在的客户，明细必须引用存在的订单和商品，订单号与 SKU 不重复，订单内行号不重复，以及数量和金额满足基本的单行规则。但它还不能自动证明“订单总额等于所有明细及整单费用计算后的结果”，也不能保证同一订单的所有明细使用一致币种，或保证状态迁移一定符合完整业务流程。这些属于跨行、跨表或流程级一致性，需要事务、受控写入、触发器或应用层领域逻辑共同完成，不能误以为声明主外键后所有一致性问题都已解决。

金额汇总尤其需要明确边界：默认可由明细的“数量 × 成交单价”，再结合行级优惠、整单优惠和税费计算订单总额，避免让多个可独立修改的金额字段互相漂移。若为了性能或审计确需冗余保存总额，就必须进一步规定计算口径、更新时机和校验方式。练习复盘时，应重点对照三项取舍：为什么采用行号复合主键而不是订单—商品组合主键，为什么商品与订单外键采用不同删除策略，以及哪些规则能由声明式约束表达、哪些必须留给更高层的一致性机制。

## 5. 数据约束与一致性保障

约束设计的核心判断是：**订单模型的正确性不能只依赖应用代码“按约定写入”，而应尽可能由数据库在每次插入、更新和删除时强制执行**。主键、外键、非空、唯一和检查约束分别解决不同问题，不能互相替代。主键负责稳定标识一行，外键负责维持表间引用，非空约束保证关键事实必须存在，唯一约束防止业务标识或组合关系重复，检查约束则限制字段取值及其同行关系。PostgreSQL 的系统目录也按这些类型保存约束，说明它们是数据库结构的一部分，而不只是建表语句中的说明性文字。[CIT-2-01]

不过，数据库约束并不能自动证明整个订单在业务上完整。例如，外键可以阻止明细引用不存在的订单，却不能阻止系统暂时存在一张没有任何明细的订单；检查约束可以要求数量为正，却不能独立验证订单总额是否等于所有明细、优惠和税费的计算结果。因此，本节将“单字段合法性”“行内一致性”“表间引用完整性”和“跨行、跨表业务一致性”分开处理，避免把外键或非空约束误当成完整的一致性方案。

### 5.1 用主键与唯一约束确定身份、防止重复

在本场景中，`customers(customer_id)`、`products(product_id)`、`orders(order_id)` 分别作为客户、产品和订单的内部身份；`order_items` 则采用 `(order_id, line_no)` 作为复合主键。主键要求列或列组合的值唯一且非空，每张表最多只能有一个主键，但还可以拥有多个唯一约束；PostgreSQL 并不强制每张表都必须声明主键，因此“有主键”仍是设计者需要主动作出的选择，而不是数据库自动提供的保障。[CIT-2-03]

订单明细使用复合主键有两层含义。第一，行号只在订单内部有意义，不能单独用 `line_no` 标识全系统的一条明细；第二，`order_id` 与 `line_no` 的组合既确定明细属于哪张订单，也禁止同一订单内出现重复行号。与之相对，如果采用独立生成的 `order_item_id` 作为主键，也仍应增加 `UNIQUE (order_id, line_no)`，否则行号唯一性就失去了数据库保障。

业务标识与内部主键应分别约束：

| 约束对象 | 建议约束 | 直接防止的问题 | 不能单独保证的事项 |
|---|---|---|---|
| `customers.customer_id` | 主键 | 客户内部标识重复或为空 | 登录名、邮箱不会重复 |
| `products.sku` | `NOT NULL + UNIQUE` | 两个产品使用同一 SKU，或 SKU 缺失 | SKU 是否始终符合企业编码规则 |
| `orders.order_no` | `NOT NULL + UNIQUE` | 外部订单号重复或缺失 | 同一用户是否因重试创建了不同订单号 |
| `order_items(order_id, line_no)` | 复合主键 | 同一订单内行号重复，或组成键的字段为空 | 同一产品是否被拆成多行 |
| 客户端幂等键 | 独立唯一约束，若采用该机制 | 同一请求标识被重复登记 | 不同请求标识是否实际代表同一业务操作 |

唯一约束也有值得明确的边界。PostgreSQL 的唯一约束可作用于单列或列组合，并自动创建唯一 B-tree 索引；默认情况下，两个 `NULL` 被视为不相等，因此只要约束列中至少一个为 `NULL`，看似重复的行仍可能被接受。需要改变这一行为时可以使用 `UNIQUE NULLS NOT DISTINCT`，但 SQL 标准把默认 NULL 处理留作实现定义，跨数据库移植时不能想当然。[CIT-2-02] 这也是 `order_no`、`sku` 等关键业务标识应同时声明非空和唯一，而不能只写 `UNIQUE` 的原因。

同理，唯一约束只适合约束全部目标行。如果业务要求“仅未取消订单的订单号唯一”或“仅启用产品的 SKU 唯一”，普通唯一约束无法表达这种部分唯一性；PostgreSQL 可用唯一部分索引实现，但这已经超出普通 `UNIQUE` 列约束的能力。[CIT-2-02]

订单与产品之间的多对多关系由 `order_items` 承担，但明细主键并不必然等于 `(order_id, product_id)`。PostgreSQL 官方示例确实使用 `order_items(product_no, order_id, quantity)`，并以 `(product_no, order_id)` 为主键；这是一种可行方案，而非所有订单系统必须遵循的规则。[CIT-2-03] 本练习采用 `(order_id, line_no)`，是为了允许同一产品因不同成交价、促销活动或履约批次出现多行。只有业务明确规定“每单每产品最多一行”时，才应追加：

```sql showLineNumbers
UNIQUE (order_id, product_id)
```

这条约束会改变模型能力：它减少重复商品行的歧义，却也禁止合法的拆行。因此不能把“防止重复”直接等同于“所有看起来相似的行都应合并”。

### 5.2 非空与检查约束必须配套表达合法性

字段是否必填，应由业务事实是否可缺省决定，而不是由字段类型决定。`orders.customer_id` 若代表每张订单必须归属一个已登记客户，就应声明 `NOT NULL`；`order_items.order_id`、`product_id`、`quantity`、`unit_price` 同样属于明细成立所必需的信息。订单时间、状态和币种若被设计为订单头的必备属性，也应设为非空，并由默认值或写入流程提供明确来源。

数量可以写成整数类型，并同时声明：

```sql showLineNumbers
quantity integer NOT NULL,
CONSTRAINT order_items_quantity_positive CHECK (quantity > 0)
```

这里 `NOT NULL` 不可省略。PostgreSQL 中，检查表达式得到 `true` **或 `NULL`** 都视为满足约束；因此单独写 `CHECK (quantity > 0)`，在 `quantity` 为 `NULL` 时并不能可靠拒绝该行。显式 `NOT NULL` 在功能上等价于 `CHECK (quantity IS NOT NULL)`，但 PostgreSQL 对其处理更高效。[CIT-2-02] 这一语义也适用于 `unit_price >= 0`、`line_no > 0` 等检查：只要表达式可能因空操作数而得到 `NULL`，就必须另外决定该列是否允许为空。

金额字段宜使用精确十进制类型，避免把浮点近似带入价格、优惠和税额计算。具体精度应按币种、最大订单金额和内部计价精度确定，而不是机械套用某一组 `NUMERIC` 参数。检查规则则应与业务允许的范围一致：

- `line_no > 0`：行号从正整数开始，避免零或负数成为含义不清的特殊行。
- `quantity > 0`：零数量明细没有实际购买内容，应删除该行，而不是保留无意义记录。
- `unit_price >= 0`：允许免费商品或全额优惠后的零价行；若一律要求 `unit_price > 0`，会误伤合法业务。
- 税额、行金额通常要求 `>= 0`，但是否允许负调整、退款或折让，应由单独的业务单据和字段语义决定，不能悄悄混入普通销售明细。
- 若保存行级优惠，可增加同行检查，例如优惠金额不得超过 `quantity * unit_price`；但该行金额如何舍入、是否含税，仍需统一计算规则。

`unit_price` 应保存**下单时的成交单价快照**，而不是在查询历史订单时读取 `products` 的当前售价。产品表中的当前价格可以随时间变化，订单明细中的成交价则是历史事实；两者用途不同。即使产品后来涨价、下架或被限制删除，也不应反向改写已经成立的订单金额。

状态字段可以设为非空，并用检查约束限制为约定集合，例如草稿、待支付、已支付、已取消等。这里存在一个实际取舍：检查约束简单、直接，适合稳定且很少变化的状态集合；若状态会频繁扩展，或不同状态还需要名称、说明和允许流转等元数据，则状态字典表加外键更便于维护。无论采用哪种方式，**“状态值合法”不等于“状态迁移合法”**：从已取消直接变为已支付是否允许，通常还需要事务内的业务校验、触发器或其他机制，不能仅靠取值集合检查完成。

### 5.3 外键保障引用存在，但删除策略体现业务取舍

`orders.customer_id` 应引用客户主键，`order_items.order_id` 应引用订单主键，`order_items.product_id` 应引用产品主键。外键要求引用列的值匹配被引用表中的某行，从而维护参照完整性；省略被引用列清单时，PostgreSQL 默认引用被引用表的主键。外键也可以涉及多个列、形成自引用，而且一张表可以有多个外键。[CIT-2-03]

在本模型中，这三条外键分别防止三类问题：订单指向不存在的客户、明细挂在不存在的订单上、明细购买不存在的产品。尤其是 `order_items` 的两个非空外键共同作用，才能避免“孤立明细”和“产品引用缺失”。如果只定义外键而允许外键列为空，默认 `MATCH SIMPLE` 语义下，任一外键列为 `NULL` 就可能不要求匹配；因此，对必须建立引用的字段，仍应把外键与 `NOT NULL` 配套使用。[CIT-2-03]

删除行为不能全部交给默认值，应按引用关系分别决定：

| 引用关系 | 建议策略 | 理由与代价 |
|---|---|---|
| 明细 → 订单 | `ON DELETE CASCADE` | 删除订单时一并删除其从属明细，避免遗留孤立行；代价是删除订单会扩大影响范围 |
| 明细 → 产品 | `ON DELETE RESTRICT` | 阻止删除仍被订单引用的产品，保留历史成交所指对象；产品退出销售可另用状态表示 |
| 订单 → 客户 | 通常限制删除，或采用更高层的归档策略 | 保留订单归属与历史审计；若允许匿名化，应另设计数据保留流程 |

PostgreSQL 官方订单示例正是用产品外键的 `ON DELETE RESTRICT` 阻止删除仍被订单引用的产品，并用订单外键的 `ON DELETE CASCADE` 在删除订单时级联删除明细。[CIT-2-03] 但 `CASCADE` 并不意味着“订单可以随意删除”。对已支付、已发货或需要财务审计的订单，业务上可能禁止物理删除，只允许取消或归档；级联删除更适合草稿订单、测试数据或明确允许整体删除的聚合。

默认 `NO ACTION` 在操作会造成外键违规时报错；`RESTRICT` 则只要存在匹配引用行就阻止删除或更新，即使操作后的状态本可不违规。`CASCADE` 会删除引用行，或把引用列更新为被引用列的新值。`SET NULL` 和 `SET DEFAULT` 也可用于部分场景，但若列本身非空，或默认值不能匹配被引用表中的有效行，操作仍会失败。[CIT-2-03] 因而，不能为了让删除“总能成功”而随意把 `order_items.product_id` 设为空；那会破坏明细必须指向产品的基本假设。

### 5.4 从字段合法到订单一致：约束能力的边界

将前述约束组合起来，可以得到一个较强但仍有限的一致性基线：订单号与 SKU 不重复且必填；订单必须引用有效客户；明细必须属于有效订单并引用有效产品；行号在订单内唯一且为正；数量非空且大于零；成交单价非空且不小于零；状态只能取约定值。唯一约束背后的索引还有助于执行唯一性检查，外键和主键也有相应的索引支撑信息，但是否需要为外键列额外建立查询索引，还应结合删除、连接和明细查询负载评估，不能把约束自动创建的索引等同于所有访问路径都已优化。[CIT-2-02]

跨行和跨表规则则需要更谨慎。订单总额若同时由应用保存，又由明细的“数量 × 成交单价”结合行级优惠、整单优惠和税费计算，就产生了两份可能不一致的事实。默认更稳妥的做法是明确一个权威来源：可以由明细和费用规则计算总额，也可以保存总额但用受控事务重新计算和核验，而不是允许多个写入路径各自修改。类似地，“订单至少有一行明细”“订单应付总额等于各组成部分之和”“库存不得因并发下单被超卖”都不是简单列约束能够完整表达的规则。

这些规则通常需要事务、受控写入流程、适当的并发控制，必要时再辅以触发器或定期审计查询。即便采用这些机制，也应区分数据库已经强制保证的内容与应用仍需保证的内容：外键能证明引用目标存在，却不能证明订单业务上完整；检查约束能证明单行金额范围合法，却不能证明汇总金额正确；唯一约束能阻止同一幂等键重复登记，却不能自动识别所有语义相同的重复请求。

因此，本练习最终应把一致性保障分成两层理解。**第一层是结构化、可声明、应优先落入 DDL 的规则**，包括主键、非空、唯一、检查和外键；**第二层是跨行、跨表及时序相关的业务规则**，需要事务和应用流程共同完成。只有同时说明这两层及其边界，才能既充分利用数据库防止非法数据，又避免宣称“加了约束，订单数据就已经完全一致”。

## 6. 参考方案复盘与 SQL 验证

完成前面的逐步建模后，参考方案的价值不在于给出“唯一正确的表结构”，而在于把业务假设、关系表达和约束语义对应起来：哪些信息属于订单头，哪些属于订单行；哪些重复应由数据库直接阻止，哪些一致性仍需事务或业务流程保障。以下方案采用 `customers`、`products`、`orders` 和 `order_items` 四张表，用订单明细表同时承担一对多关系的“多端”和订单—商品多对多关系的连接表。PostgreSQL 官方文档也使用 `products—order_items—orders` 说明这种建模方式，但其键选择和删除动作只是示例，不应脱离业务直接照搬。[CIT-2-03]

### 6.1 参考模型及其设计取舍

`orders` 保存整单只出现一次的信息，例如客户、外部订单号、状态、创建时间、币种，以及可选的整单优惠和税费；`order_items` 保存商品、数量、成交单价和行级优惠等行项目数据。这样，一个订单可以有多行明细，每行只属于一个订单，而一个商品也能出现在不同订单、甚至同一订单的不同明细行中。若把商品直接设计成 `orders.product_1`、`orders.product_2` 等重复列，不仅会限制订单行数，还会使数量、成交价等属性难以归属；若只保存商品而不保存行级成交信息，则无法准确还原交易发生时的订单内容。

推荐的键与约束如下。这里的 `order_id`、`product_id` 等是内部标识，`order_no`、`sku` 则是需要独立防重的业务标识；两者不应混为一谈。

| 表 | 键与主要字段 | 关键约束及理由 |
|---|---|---|
| `customers` | `customer_id` 主键；`email` 等客户资料 | 若邮箱是必填且唯一的登录或联系标识，应同时声明 `NOT NULL`、`UNIQUE`，不能只靠应用先查后插 |
| `products` | `product_id` 主键；`sku`、`current_price` | `sku NOT NULL UNIQUE`；当前价格非空并检查不小于零 |
| `orders` | `order_id` 主键；`order_no`、`customer_id`、状态、时间 | `order_no NOT NULL UNIQUE`；`customer_id NOT NULL` 并引用客户；状态限制在约定集合内 |
| `order_items` | `(order_id, line_no)` 复合主键；`product_id`、`quantity`、`unit_price` | 两个外键列均非空；`line_no > 0`；数量为非空正整数；成交单价非空且不小于零 |

主键要求唯一且非空，每张表最多有一个主键，但可以有多个唯一约束；外键省略被引用列清单时，默认引用被引用表的主键。[CIT-2-03] 明细采用 `(order_id, line_no)`，可以直接表达“行号只在订单内唯一”，并阻止同一订单出现重复行号，无须为了每行再引入代理键。不过，这不是强制答案：如果明细需要被售后、履约或评论等表跨订单独立引用，可以增加 `order_item_id` 作为主键，同时保留 `UNIQUE(order_id, line_no)`。两种方案都能保证行号唯一，差别在于外部引用是否愿意携带复合键，以及明细是否具有独立身份。

同样，不能默认把 `(order_id, product_id)` 设为明细主键。PostgreSQL 的官方多对多示例确实使用 `(product_no, order_id)` 作为主键，但这隐含了“一张订单中同一商品最多一行”的限制。[CIT-2-03] 本练习允许同一商品因不同成交价、促销活动或履约批次拆成多行，因此使用订单内行号更合适。只有业务明确规定每单每商品最多一行时，才追加 `UNIQUE(order_id, product_id)`；否则，这个约束会把合法业务误判为重复数据。

价格字段也必须区分当前目录价和历史成交价：`products.current_price` 可以随商品调价而变化，`order_items.unit_price` 则保存创建明细时的价格快照。外键只验证商品是否存在，不会自动复制价格，也不会阻止商品以后改价。因此，快照需要由创建订单的业务事务显式写入。金额宜使用精确十进制类型；数量、单价和金额除检查范围外还应明确非空。允许赠品时，`unit_price >= 0` 比 `unit_price > 0` 更合理，而 `quantity` 通常仍应大于零，零数量行应删除而不是保留。

### 6.2 删除策略不是通用的技术默认值

外键动作应服从数据的生命周期，而不是统一设置成级联删除。对本场景，较稳妥的起点是：

- `orders.customer_id`：使用 `RESTRICT` 或经过事务设计后的 `NO ACTION`，避免删除仍被历史订单引用的客户。
- `order_items.product_id`：同样限制删除被明细引用的商品；商品下架可以通过状态表达，不必物理删除。
- `order_items.order_id`：对可随意丢弃的购物草稿，可以使用 `ON DELETE CASCADE`；对正式交易订单，通常应取消、关闭或归档，而不是因为数据库支持级联就物理删除。

`NO ACTION`、`RESTRICT` 和 `CASCADE` 并非同一行为的别名。SQLite 文档将未指定动作时的默认行为定义为 `NO ACTION`；`RESTRICT` 在存在映射子行时禁止删除或修改父键，并立即处理；`CASCADE` 则把父行删除或父键更新传播到依赖子行。[CIT-3-02] PostgreSQL 文档进一步区分：默认 `NO ACTION` 在造成外键违规时报错，而 `RESTRICT` 只要存在匹配引用行就阻止删除或更新，即使操作后的状态本可不违规；其官方订单示例也正是对商品使用 `ON DELETE RESTRICT`、对订单明细使用 `ON DELETE CASCADE`。[CIT-2-03] 因而，验证脚本中的“订单删除后明细消失”只能证明所选规则按预期执行，不能证明正式订单应该这样删除。

### 6.3 用 SQL 验证“数据库确实会拒绝什么”

下面是一份可选的 SQLite 验证骨架。它不是要求学习者照抄的完整生产模型，而是把前面的关键假设转化为可观察的通过或失败。实际运行前必须显式启用外键，并确认设置生效；SQLite 外键默认关闭，而且需要按连接启用，不能假定其他连接已经启用。[CIT-3-06]

```sql showLineNumbers
PRAGMA foreign_keys = ON;

CREATE TABLE customers (
  customer_id INTEGER PRIMARY KEY,
  email       TEXT NOT NULL UNIQUE
);

CREATE TABLE products (
  product_id    INTEGER PRIMARY KEY,
  sku           TEXT NOT NULL UNIQUE,
  current_price NUMERIC NOT NULL CHECK (current_price >= 0)
);

CREATE TABLE orders (
  order_id    INTEGER PRIMARY KEY,
  order_no    TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('DRAFT', 'PAID', 'CANCELLED')),
  FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
    ON DELETE RESTRICT
);

CREATE TABLE order_items (
  order_id   INTEGER NOT NULL,
  line_no    INTEGER NOT NULL CHECK (line_no > 0),
  product_id INTEGER NOT NULL,
  quantity   INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (order_id, line_no),
  FOREIGN KEY (order_id) REFERENCES orders(order_id)
    ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(product_id)
    ON DELETE RESTRICT
);
```

验证不应只插入一条合法订单便宣告成功，而应同时建立“合法基线”和“预期失败”两组用例。合法基线用于确认约束没有严到拒绝正常业务；异常用例则用于确认错误确实由目标约束拦截。可以按以下顺序执行，并将每个预期失败语句放在独立测试步骤中，避免一次失败中断整批脚本：

1. 插入一个客户、一个商品和一张订单，再插入 `quantity = 2`、`unit_price = 90` 的明细，确认合法基线可以提交。
2. 分别尝试空邮箱、重复邮箱、空 `orders.customer_id`、重复 `(order_id, line_no)`，确认非空、唯一或主键约束生效。
3. 分别尝试负商品现价、零或负数量、负成交单价，以及不存在的客户、订单和商品引用，确认检查约束和外键约束生效。
4. 单独尝试 `quantity = NULL`。这一行必须被 `NOT NULL` 拒绝，不能把它当作 `CHECK (quantity > 0)` 的功劳。
5. 将商品当前价改为 120，再读取历史明细，确认其 `unit_price` 仍为 90；随后分别尝试删除被引用的客户和商品，并删除测试订单，观察 `RESTRICT` 与 `CASCADE` 的不同结果。

本次已在 SQLite 3.45.1、`foreign_keys=ON` 的环境中实际执行验证，12 项基线及约束测试和 3 项外键动作测试全部符合预期，退出码为 0。空或重复邮箱、空客户编号、重复明细主键均被拦截；负商品价格、零数量和负成交单价被相应约束拒绝；不存在的客户、订单和商品引用均触发外键错误。删除被订单引用的客户和被明细引用的商品被 `RESTRICT` 拒绝，删除订单后剩余明细数为 0。商品现价改为 120 后，历史快照仍为 90。[CIT-3-03]

其中最值得复盘的是空数量用例：PostgreSQL 当前文档明确说明，`CHECK` 表达式结果为真或为 `NULL` 都算满足，所以仅写 `CHECK (quantity > 0)` 不能可靠排除空数量；显式 `NOT NULL` 在功能上等价于 `CHECK (quantity IS NOT NULL)`，但效率更高。[CIT-2-02] 本次测试中的空数量正是由 `order_items.quantity` 的 `NOT NULL` 拦截，而不是由正数检查拦截。[CIT-3-03] 这也说明，测试报告应记录“哪个约束拒绝了哪条语句”，不能只记录一句笼统的“校验失败”。

### 6.4 验证结论的边界与后续改进

这些结果证明的是：**在上述 SQLite 版本、连接设置和测试数据下，所列约束及外键动作产生了预期行为。** 它们不代表已经在 PostgreSQL 或 MySQL 上复现，也没有覆盖并发下单、延迟约束、事务回滚、金额精度差异和既有脏数据迁移。尤其是价格快照测试，只证明商品改价不会回写历史明细，并未证明高并发下“读取价格—计算订单—写入快照”始终使用同一价格版本。[CIT-3-03]

数据库约束也不是越多越好，而应放在能够局部、明确判定的位置。单列非空、业务标识唯一、数量与金额范围、订单内行号唯一以及引用存在性，都适合由数据库直接保障；订单应付总额与所有明细、整单优惠和税费的跨行一致性，则不宜假设几个列级 `CHECK` 就能完整解决。可以由业务事务根据明细和整单规则计算总额，必要时再增加对账查询或其他机制。若状态集合频繁扩展，也可把状态检查改为状态字典表加外键，以避免每次增加状态都修改表定义。

最终复盘时，应能区分三类结论：订单与明细拆分、快照字段归属和删除策略是基于当前业务假设的**设计选择**；主键、非空、唯一、检查和外键的拒绝行为是本次运行得到的**验证结果**；并发价格一致性、订单总额一致性及正式订单归档流程仍是**未由本测试覆盖的问题**。保留这三者的边界，比记住一套固定建表语句更接近可迁移的关系数据库设计能力。

## 7. 结论

本练习表明，简化电商订单模型的关键不在于尽快列出数据表，而在于先把业务事实、对象生命周期和关系基数说清楚。将客户、商品、订单与订单明细识别为不同实体，能够避免把一次购买行为、订单整体信息和具体商品行项目混在同一结构中；其中，订单明细同时承担记录购买内容和连接订单与商品的作用，是多对多关系在关系型数据库中的具体落地方式。由此形成的“客户—订单—订单明细—商品”主线相互支撑：实体边界决定表的拆分，关系基数决定外键的位置，而业务不变量则进一步决定约束应放在哪里。

键设计的核心结论是，主键负责稳定标识一行记录，外键负责表达并强制关系，两者不能互相替代。订单明细采用由订单标识和商品标识组成的复合主键，可以自然表达“同一订单中同一商品只占一行”的假设，并同时防止明细悬空；但如果业务允许同一商品在同一订单中分多行出现，或需要独立跟踪每一行的履约、退款状态，就应改用独立明细标识，并对订单与商品组合是否唯一重新决策。因此，参考方案不是脱离业务规则即可套用的唯一答案，复合键与代理键的取舍必须回到行项目的业务含义。

约束体系应与事务共同理解，而不能把数据一致性完全寄托于应用代码。非空约束保障关键事实完整，唯一约束防止身份或业务组合重复，外键约束维护引用有效性，检查约束则可排除非正数量、非法金额等明显异常；订单创建与明细写入还需要事务保证原子性。不过，库存不超卖、订单总额与明细汇总一致、跨表状态流转合法等规则，通常无法仅靠单表约束完整保证，还涉及并发控制、汇总冗余策略及事务隔离。尤其需要区分“订单成立时的成交单价”和“商品当前价格”：前者应作为订单明细的历史事实保存，否则商品调价会 retroactively 改变既有订单的含义。

SQL 验证的价值在于把设计判断转化为可观察的数据库行为。有效订单能够提交，只是基本路径；还应尝试插入不存在的客户或商品引用、重复明细、空关键字段以及非正数量，并确认数据库按预期拒绝，同时在多步写入失败时验证回滚结果。若这些测试通过，可以较有把握地认为所设计的键和基础约束在目标数据库上生效；但这并不能证明高并发库存安全、复杂取消退款流程或所有金额计算均正确。测试还应明确所用数据库及其实际行为，因为外键是否默认启用、检查约束是否执行、空值在唯一约束中的处理方式等，可能因产品和配置而异。

综合而言，本练习最可靠的成果是一套可解释、可验证的建模方法，而非一个已经覆盖真实电商全部复杂性的生产模型。进入实现或扩展阶段时，可依次把握以下标准：先确认订单行是否允许重复商品及金额采用何种精度，再确定复合键或代理键；先明确删除、改价、取消和退款的业务规则，再选择外键动作与状态约束；凡涉及库存和跨表资金一致性的规则，必须补充事务与并发测试。后续可围绕库存预占与释放、订单状态机、支付和退款拆分、软删除及历史价格审计扩展模型，并通过并发下单和故障回滚测试检验其边界。

<details id="references" open>
<summary>参考资料</summary>
<ol>
<li id="ref-cit-1-01" data-citation-id="CIT-1-01"><span data-ref-number="1">Web Search: site:support.microsoft.com database design basics orders products order details many-to-many one-to-many<br><a href="https://support.microsoft.com/sk-sk/access/database-design-basics?ad=sk&amp;rs=sk-sk&amp;ui=sk-sk#3">Základy navrhovania databázy - a tabuľku Podrobnosti objednávok</a><br><a href="https://support.microsoft.com/es-es/access/database-design-basics?ad=es&amp;correlationid=689f2e8e-3c8f-40a8-a0b6-a51c1f6c7368&amp;ctt=3&amp;ocmsassetid=ha001224247&amp;rs=es-es&amp;ui=es-es#2">Conceptos básicos del diseño de una base de datos - Si en algún momento el valor de una columna puede quedar sin asignar o ser desconocido (un valor que falta), no se puede usar co...</a><br><a href="https://support.microsoft.com/ru-ru/access/database-design-basics#2">Основные сведения о создании баз данных - - Разбивайте информацию на минимальные логические компоненты</a><br><a href="https://support.microsoft.com/sk-sk/topic/sprievodca-vz%C5%A5ahmi-tabuliek-30446197-4fbe-457b-b992-2f6fb812b58f#1">Sprievodca vzťahmi tabuliek</a><br><a href="https://support.microsoft.com/sv-se/access/database-design-basics#2">Grundläggande databasdesign - Varje post innehåller information om en viss kund, och fältet Adress innehåller just den kundens adress</a></span></li>
<li id="ref-cit-1-02" data-citation-id="CIT-1-02"><span data-ref-number="2">Web Search: site:learn.microsoft.com many-to-many relationship junction table order details products orders<br><a href="https://learn.microsoft.com/ro-ro/fabric/data-engineering/manage-relationships-graphql?source=recommendations#1">Manage relationships in Fabric API for GraphQL - Microsoft Fabric</a><br><a href="https://learn.microsoft.com/zh-hk/fabric/data-engineering/manage-relationships-graphql#1">在 Fabric API for GraphQL 中管理關聯性 - Microsoft Fabric</a><br><a href="https://learn.microsoft.com/ar-sa/Fabric/data-engineering/manage-relationships-graphql#1">Manage relationships in Fabric API for GraphQL - Microsoft Fabric</a><br><a href="https://learn.microsoft.com/lt-lt/fabric/data-engineering/manage-relationships-graphql?source=recommendations#1">Manage relationships in Fabric API for GraphQL - Microsoft Fabric</a><br><a href="https://learn.microsoft.com/ka-ge/fabric/data-engineering/manage-relationships-graphql?source=recommendations#1">Manage relationships in Fabric API for GraphQL - Microsoft Fabric</a></span></li>
<li id="ref-cit-1-03" data-citation-id="CIT-1-03"><span data-ref-number="3">Web Search: ecommerce order line item quantity unit price historical price database design orders products<br><a href="https://www.eshutong.com/archives/169713.html#1">电商系统开发：品牌商家团队版教程：数据库设计从准备到复盘 - 电商系统开发：品牌商家团队版教程：数据库设计从准备到复盘 ｜ 九数云-E数通</a><br><a href="https://www.volcengine.com/article/192153#1">无共享数据库的产品与订单微服务设计及数据关联方案咨询</a><br><a href="https://github.com/nitin27may/e-commerce-agents/blob/refs/heads/main/docs/database-schema.md#1">e-commerce-agents/docs/database-schema.md at refs/heads/main · nitin27may/e-commerce-agents</a><br><a href="https://aipay.alipay.com/article/2342#1">是否应为 single attribute sticker_prize 创建独立表？</a><br><a href="https://github.com/flemming-n-larsen/architecture-as-code-example/blob/main/docs/architecture/models/domain/order-item.md#1">architecture-as-code-example/docs/architecture/models/domain/order-item.md at main · flemming-n-larsen/architecture-as-code-example</a></span></li>
<li id="ref-cit-2-03" data-citation-id="CIT-2-03"><span data-ref-number="4">Web Search: site:postgresql.org/docs/current/ddl-constraints.html &quot;Primary Keys&quot; &quot;Foreign Keys&quot; &quot;ON DELETE&quot;<br><a href="https://www.postgresql.org/docs/current/ddl-constraints.html">5.5. Constraints</a><br><a href="https://www.postgresql.org/docs/current/sql-createtable.html#3">CREATE TABLE - If the last column is marked with</a><br><a href="https://www.postgresql.org/docs/current/contrib-spi.html">F.43. spi — Server Programming Interface features/examples</a></span></li>
<li id="ref-cit-2-02" data-citation-id="CIT-2-02"><span data-ref-number="5">Web Search: site:postgresql.org/docs current ddl-constraints check constraints null foreign key indexes unique nulls not distinct<br><a href="https://www.postgresql.org/docs/current/infoschema-table-constraints.html">35.52. table_constraints</a><br><a href="https://www.postgresql.org/docs/current/ddl-constraints.html">5.5. Constraints</a><br><a href="https://www.postgresql.org/docs/current/catalog-pg-constraint.html">52.13. pg_constraint</a><br><a href="https://www.postgresql.org/docs/17/catalog-pg-constraint.html#1">51.13. pg_constraint</a><br><a href="https://www.postgresql.org/docs/10/sql-createtable.html#2">CREATE TABLE - If the constraint is violated, the constraint name is present in error messages, so constraint names like</a></span></li>
<li id="ref-cit-2-01" data-citation-id="CIT-2-01"><span data-ref-number="6">Web Search: site:postgresql.org/docs current ddl-constraints primary keys foreign keys unique check not null<br><a href="https://www.postgresql.org/docs/current/catalog-pg-constraint.html">52.13. pg_constraint</a><br><a href="https://www.postgresql.org/docs/15/ddl-constraints.html">5.4. Constraints</a><br><a href="https://www.postgresql.org/docs/7.1/sql-createtable.html#2">CREATE TABLE - ] )</a><br><a href="https://www.postgresql.org/docs/10/sql-createtable.html#2">CREATE TABLE - If the constraint is violated, the constraint name is present in error messages, so constraint names like</a><br><a href="https://www.postgresql.org/docs/17/catalog-pg-constraint.html#1">51.13. pg_constraint</a></span></li>
<li id="ref-cit-3-02" data-citation-id="CIT-3-02"><span data-ref-number="7">Web Search: site:sqlite.org foreignkeys.html PRAGMA foreign_keys ON DELETE CASCADE RESTRICT NO ACTION immediate deferred<br><a href="http://www2.sqlite.org/draft/matrix/foreignkeys.html#R-00279-52283-49814-15354-28909-18424-55374-18430#2">4.3. ON DELETE and ON UPDATE Actions - ]</a><br><a href="https://www2.sqlite.org/foreignkeys.html#2">4.3. ON DELETE and ON UPDATE Actions - To mark a foreign key constraint as deferred, its declaration must include the following clause:</a><br><a href="https://wasm-testing.sqlite.org/draft/foreignkeys.html#parentchild#2">4.3. ON DELETE and ON UPDATE Actions - The defer_foreign_keys pragma can be used to temporarily change all foreign key constraints to deferred regardless of how they a...</a><br><a href="https://www.sqlite.org/forum/forumpost/2064bc7d9b">SQLite User Forum: Documentation for ON DELETE NO ACTION is slightly confusing.</a><br><a href="https://sqlite.org/forum/forumpost/c0944f2e8a?t=h&amp;unf&amp;hist#1">SQLite Forum: Can&#x27;t see why: FOREIGN KEY constraint failed</a></span></li>
<li id="ref-cit-3-06" data-citation-id="CIT-3-06"><span data-ref-number="8">Web Search: site:sqlite.org/foreignkeys.html &quot;PRAGMA foreign_keys&quot; &quot;disabled&quot; &quot;enabled&quot;<br><a href="https://www.sqlite.org/foreignkeys.html#1">4.3. ON DELETE and ON UPDATE Actions - Small</a><br><a href="https://www.sqlite.org/foreignkeys.html">SQLite Foreign Key Support</a><br><a href="https://sqlite.org/foreignkeys.html?source=-----1a0937ab43d5---------------------------------------#fk_enable#2">4.3. ON DELETE and ON UPDATE Actions - The defer_foreign_keys pragma can be used to temporarily change all foreign key constraints to deferred regardless of how they a...</a><br><a href="https://www2.sqlite.org/foreignkeys.html#2">4.3. ON DELETE and ON UPDATE Actions - To mark a foreign key constraint as deferred, its declaration must include the following clause:</a></span></li>
<li id="ref-cit-3-03" data-citation-id="CIT-3-03"><span data-ref-number="9">Code Execution: </span></li>
</ol>
</details>

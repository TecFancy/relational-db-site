---
title: "关系模型、键与完整性入门"
description: "从表、行、列讲起，辨析超键、候选键、主键与外键，说明实体完整性与参照完整性，末尾附两道客户—订单练习。"
tableOfContents:
  minHeadingLevel: 2
  maxHeadingLevel: 3
---

<!-- 本页由 scripts/sync-notes.mjs 从 notes/relational-db 的原文生成：只做格式转换，不改原文用词。请勿直接手改本文件。 -->

> 来源：DeepTutor 会话 `unified_1796028260773_7226401d` 的最后一轮回复（2026-11-30 18:24，能力 `deep_research`，模型 Kimi K3.1 Pro）。
> 当时提问：「请围绕关系模型与键给我做一个简短讲解，并用客户和订单的例子出两道练习，先等我回答再公布答案。」
> 原文保留 `[CIT-x-xx]` 引用标记与末尾参考资料；第六节的两道练习**没有公布答案**，待作答后再点评。
> 会话 URL：https://dp.hi-ruofei.com/chat/unified_1796028260773_7226401d

## 1. 引言

把数据放进表格，并不等于已经建立了清晰、可靠的数据结构。一张表中的每一行究竟代表什么，凭什么把两行数据区分开，另一张表又如何准确引用这一行，都是数据库设计必须回答的问题。如果缺少唯一标识，客户可能被重复记录或无法准确定位；如果引用关系不受约束，订单就可能指向一个并不存在的客户。关系模型、键与完整性约束正是围绕这些问题展开的：它们不仅决定数据如何组织，也决定系统能否持续识别对象、表达联系并发现不一致的数据。

本报告以“表—行—列”为入门线索：表用于描述同一类对象或事件，行表示一个具体实例，列表示实例的属性。在这一框架下，超键、候选键、主键和外键并不是需要孤立背诵的名词，而是一组逐层回答不同问题的工具。分析时将采用三个递进的判断维度：一组列能否唯一标识一行，即是否具备唯一性；在具备唯一性的前提下，去掉其中任何一列是否就会失去唯一性，即是否满足最小性；若存在多个候选键，又应依据稳定性、简洁性和使用场景选择哪一个作为主键。外键则从另一个方向发挥作用，它把一张表中的引用与另一张表中被引用的键联系起来。

贯穿全文的例子是客户表与订单表。客户表记录客户，订单表记录订单；一个客户可以对应多个订单，而一个订单在示例中只归属于一个客户。因此，“一对多”并不意味着在客户表中重复存放多笔订单，而是让每笔订单保存对客户标识的引用。这个例子同时揭示了两类容易混淆的要求：实体完整性关注表内的行能否被可靠标识，核心表现为主键值必须非空且唯一；参照完整性关注表之间的引用是否有效，要求外键要么引用已存在的目标行，要么在业务与设计允许的情况下取空值。前者回答“这个客户或订单是谁”，后者回答“这笔订单所指向的客户是否真实存在”。

报告将先建立客户表和订单表及必要的示例数据，再依次辨析超键、候选键与主键，说明外键的位置和作用，并用数据检查实体完整性与参照完整性。最后安排两道练习：第一题要求判断并选择合适的主键、分析候选键；第二题要求识别外键，并判断给定数据是否违反参照完整性。讲解和题目阶段不提前给出答案；待两题作答提交后，再逐题点评推理过程并公布参考答案。阅读时值得始终保留的中心判断是：键的选择与完整性检查不是彼此分离的规则记忆，而是从“唯一标识一行”到“可靠连接多表”的同一套数据建模逻辑。

## 2. 关系模型与客户—订单示例

理解关系模型，可以先建立一组直观对应：**表近似表示关系，行近似表示元组，列近似表示属性**。一张表集中描述某一类对象，一行保存其中一个对象的一组相关值，一列则规定这些值的名称、取值范围和含义。例如，客户表中的一行表示一个客户，“姓名”列保存各客户的姓名，“邮箱”列保存各客户的邮箱地址。这里的“近似”很重要：表是便于阅读和操作的表示形式，而关系模型中的关系具有更严格的数学含义。

从形式上看，给定值域 $D_1,\ldots,D_n$，一个关系是其笛卡尔积 $D_1\times\cdots\times D_n$ 的子集；其中每个 $n$ 元组对应表中的一行，属性则是标识元组各个值位置的列名。属性不仅提供名称，还关联相应值域以及该位置数据的语义。例如，“订单金额”和“客户编号”都可能表现为字符或数字，但二者显然不能仅因存储形式相近就互换解释。值域通常由原子值组成；特殊值 `NULL` 可表示“未知”或“无效”，但它并不等同于空字符串或数值零，并且会使若干运算的定义更加复杂。[CIT-1-01]

### 2.1 表、行、列与关系实例

关系是集合，因此**元组不应重复，行的排列顺序也不承载关系本身的含义**；同样，关系模式中属性的先后顺序并不重要。把订单表按下单日期重新排序，只是改变了展示方式，并不会凭空增加、删除或修改业务事实。关系的基数指其中元组的数量，在这层意义上也就是当前表中的行数。因此，入门阶段不应使用“第几行”作为识别客户的持久依据：排序、筛选或重新导入数据后，行的位置可能变化，而客户身份并不会因此改变。[CIT-1-01]

还要区分“表的结构”和“表中某时刻的内容”。**关系模式**相当于设计图纸，说明关系名称、属性名称以及属性可取的值域，可记作 $R(A_1,\ldots,A_n)$；**关系实例**则是某一时刻实际填入关系中的元组集合。整个数据库在某时刻的内容，也可以理解为该时刻的数据库实例或快照。[CIT-1-01]

本报告采用以下两个关系模式：

- `客户(客户编号, 姓名, 邮箱)`
- `订单(订单编号, 客户编号, 下单日期, 订单金额)`

例如，向订单表插入一笔新订单，或者修改某笔订单的金额，通常只是改变关系实例；如果给订单表增加“收货地址”列，则改变了关系模式。这个区分有助于避免把“调整表结构”和“录入业务数据”混为一谈。

### 2.2 贯穿全文的客户表与订单表

下面给出一组最小示例数据。**这些字段、姓名、日期和金额是为本教学路径专门设计的示例，并非所引来源中的原样案例。** 后续对键和完整性的讨论都尽量复用这组数据，以便观察同一个概念在不同表中的作用。

**客户表**

| 客户编号 | 姓名 | 邮箱 |
|---|---|---|
| C001 | 林晓 | linxiao@example.com |
| C002 | 陈宇 | chenyu@example.com |
| C003 | 王宁 | wangning@example.com |

**订单表**

| 订单编号 | 客户编号 | 下单日期 | 订单金额 |
|---|---|---|---|
| O1001 | C001 | 2026-03-01 | 199.00 |
| O1002 | C001 | 2026-03-03 | 89.50 |
| O1003 | C002 | 2026-03-04 | 320.00 |

在客户表中，每一行表示一个客户；在订单表中，每一行表示一笔订单。两张表都出现“客户编号”，但其当前角色需要结合所在关系理解：在客户表中，它用于标示客户；在订单表中，它记录这笔订单归属于哪个客户。这里先建立这种读表直觉，不提前展开候选键、主键和外键的正式判定。

从订单表可以直接看到，`C001` 同时出现在 `O1001` 和 `O1002` 两行中，因此林晓对应两笔订单；`C002` 对应 `O1003` 一笔订单。订单行中的客户编号提供了从订单找到客户的依据，而若要列出一个客户的全部订单，则可以在订单表中查找具有该客户编号的所有行。这种“一个客户可对应多个订单”的联系，通常称为客户到订单的**一对多**联系。类似的客户—订单设计也常见于实际数据库示例：客户表保存客户信息，订单表保存订单编号、订单日期和客户编号，并通过客户编号把订单关联到客户。[CIT-1-02]

一对多并不意味着每个客户在任何时候都必须已有订单。示例中的 `C003` 王宁没有对应订单，这并不妨碍他作为客户存在；它只说明当前订单实例中没有王宁的订单。因此，应区分“**允许一个客户对应多笔订单**”与“**强制每个客户至少有一笔订单**”：前者描述联系的最大数量特征，后者还涉及额外的参与约束，不能仅凭当前表结构或这几行数据自行补出。

同样，也不能仅凭“当前没有重复值”就断定某列永远适合作为身份标识。例如，当前三位客户的姓名和邮箱都没有重复，但样本很小，无法证明未来不会出现同名客户，也无法证明邮箱永远唯一且始终有值。关系实例展示的是某时刻的事实，而键的设计需要考虑所有被允许的可能实例；超键所要求的唯一标识能力，正是面向任意可能实例而言的。[CIT-1-01] 因此，本示例暂时只使用“客户编号”和“订单编号”帮助导航数据，把“哪些属性组合构成候选键、应选择什么作为主键”留作后续分析。

最后，可以用一条简洁的阅读路径串联两张表：

```text
客户表中的一行
      │
      │ 客户编号相同
      ▼
订单表中的零行、一行或多行
```

这条路径表达的是当前示例所采用的联系方向：从客户出发，可以找到其订单；从一笔订单出发，也可以通过订单中的客户编号回到相应客户。至于“订单所填客户编号是否必须已经存在于客户表”“客户编号能否为空”“删除已有订单的客户会产生什么影响”，都涉及外键及完整性规则，将在后续环节正式讨论。本节先确保一个基础判断清晰：**表中的行表示对象或事件，列赋予各位置以明确语义，而跨表的相同属性值为客户与订单之间建立了可追踪的联系。**

## 3. 超键、候选键与主键

辨析这三类键，可以沿着一条清晰的主线展开：**先看能否唯一标识一行，再看这种唯一标识是否已经最小，最后才从合格的候选键中选择主键。** 这里的“键”不是某一张表在当前数据里看起来没有重复的列，而是由关系模式和业务规则共同保证、对所有合法数据状态都成立的约束。因此，样本数据可以帮助发现反例，却不能单独证明某个属性或属性组就是键。

### 3.1 超键：只要求唯一标识，不要求最小

设关系模式为 $R$，属性集合 $SK\subseteq R$。若对任意合法关系实例中的两个不同元组 $t_1,t_2$，都有

$$
t_1\neq t_2\ \Rightarrow\ t_1[SK]\neq t_2[SK],
$$

则 $SK$ 是超键（superkey）。直观地说，只要给出超键的值，就不会把它对应到两个不同的行。超键可以是一列，也可以是多列；在集合语义下，包含关系全部属性的属性集合也是一个平凡超键。[CIT-2-01]

超键定义只关心**唯一标识性**，不关心其中是否存在多余属性。因此，如果 $K$ 能唯一标识行，那么把姓名、电话等额外属性加入 $K$，通常仍能得到超键。例如，在教学约定的客户表

`客户(客户编号, 电子邮箱, 姓名, 电话)`

中，假设业务规则保证每个客户拥有永不与其他客户重复的`客户编号`，那么：

- `{客户编号}`是超键；
- `{客户编号, 姓名}`也是超键，因为其中的`客户编号`已经足以区分客户；
- `{客户编号, 电子邮箱, 电话}`同样可以是超键，尽管它包含了许多对唯一标识并非必要的属性。

相反，`姓名`和`电话`不能仅凭“常见情况下似乎能区分人”就被当作超键。不同客户可能重名，也可能共用电话；只要合法业务状态允许重复，它们就不能保证唯一标识。即使当前`电子邮箱`列没有重复，也只能说明**这份样本尚未出现反例**。只有当业务规则保证它持续唯一、每个适用客户都具有相应值，并且这种规则确实要作为数据库约束执行时，才有依据把`电子邮箱`视为候选键的备选。

订单表也遵循同样的判断方式。设

`订单(订单号, 客户编号, 下单日期, 金额)`，

并约定`订单号`全局唯一，则`{订单号}`是超键，`{订单号, 客户编号}`也是超键。可是，`{客户编号, 下单日期}`并不当然是超键：一个客户完全可能在同一天提交多个订单。这一反例说明，**多列组合并不会自动获得唯一性，列多也不等于键更可靠**。

### 3.2 候选键：在超键之上增加最小性

候选键（candidate key）是**极小超键**。它首先必须能唯一标识行，其次必须满足：去掉其中任何一个属性后，剩余属性集合都不再是超键。形式化地说，若 $K$ 是超键，且不存在真子集 $K'\subset K$ 仍为超键，则 $K$ 才是候选键。[CIT-2-01]

因此，“能唯一标识的一列或多列”只完成了超键层面的判断，不能直接推出它是候选键。以前面的客户表为例：

| 属性或属性组 | 能否唯一标识（依教学约定） | 是否最小 | 判断 |
|---|---:|---:|---|
| `{客户编号}` | 能 | 是，单属性无法再删 | 候选键 |
| `{客户编号, 姓名}` | 能 | 否，删去`姓名`后仍唯一 | 非极小超键 |
| `{姓名}` | 不能保证，可能重名 | 无需继续检查 | 不是超键 |
| `{客户编号, 下单日期}`（若放在订单语境） | 需另行证明，不能由组合形式推出 | 未知 | 不能贸然认定为键 |

最小性不是“列越少越好”的模糊偏好，而是严格的可删除性检验。对复合属性组，应逐列追问：**删掉这一列后，剩余列是否仍能在所有合法状态下唯一标识？** 若答案是“能”，原属性组就不是候选键；只有删掉任何一列都会破坏唯一性，它才满足极小性。

订单表可以进一步说明复合候选键并非人为拼凑。假设业务改用另一套编号规则：每位客户拥有自己的订单流水号，流水号只要求在该客户内部不重复。那么`客户内订单流水号`单独可能在不同客户之间重复，`客户编号`单独更会出现在该客户的多个订单中，但

`{客户编号, 客户内订单流水号}`

合起来可以唯一标识订单。删去任一列都会失去这种保证，所以它能够构成**复合候选键**。这与全局唯一的`订单号`是两种不同的设计方案；究竟哪一种成立，取决于明确的业务规则，而不是哪一种看起来更“像主键”。

大学讲义中的形式化枚举也采用同样的闭包与最小性思路：先把属性闭包覆盖整个关系模式的属性集合视为超键，再排除那些已有真子集能够充当超键的集合。例如其示例关系 $R(a,b,c,d,e)$ 中，$a,e,bc,cd$ 被列为全部候选键，而 $bcd$ 因包含候选键 $bc$ 和 $cd$ 被排除。[CIT-2-01]另一个`CAR(State, Reg#, SerialNo, Make, Model, Year)`示例则给出：`{State, Reg#}`与`{SerialNo}`是候选键，而`{SerialNo, Make}`只是超键，因为`Make`对唯一标识是多余的。[CIT-2-01]

### 3.3 主键：从候选键中选定主要标识

主键（primary key）不是超越候选键的新一类唯一性规则，而是**从候选键中 designated 出来的一个主要行标识**。一个关系可以有多个候选键，但只选择其中一个建立主键约束；其余候选键可称为备用键或 alternate key，并仍应通过唯一性等约束保护，避免落选后被误认为可以重复。[CIT-2-01][CIT-2-02]

三者的关系可以压缩为：

> **主键是被选中的候选键；候选键是极小超键；超键只要求唯一标识。**
> 因而，主键一定是候选键和超键，候选键一定是超键，但反向推导并不成立。

“每表只有一个主键”指的是**一个主键约束、一个被选定的候选键**，并不表示主键只能包含一列。单列主键与多列组成的复合主键都可以唯一标识行。数据库设计资料同样将主键描述为从合格候选键中选出的键，并把多字段主键称为复合主键；未选中的合格候选键则成为备用键。[CIT-2-02]

### 3.4 客户表与订单表中的主键选择

如果客户表同时具有业务上可靠的`客户编号`和`电子邮箱`两个候选键，教学上通常优先选`客户编号`作为主键。理由不是单属性天然“更正确”，而是它简单、含义直接，也便于订单表以后通过客户编号引用客户。`电子邮箱`若确为合格候选键，仍可保留唯一性约束；若它可能缺失、变更或并非适用于所有客户，就不应只因当前数据唯一而仓促选为主键。

订单表若已经约定`订单号`全局唯一，则选择`订单号`作为单属性主键最为直接。`{订单号, 客户编号}`虽然也能唯一标识，却不是候选键，因为删去`客户编号`后仍然唯一，自然也不应被当作“更稳妥”的复合主键。若采用客户内流水号方案，则`{客户编号, 客户内订单流水号}`可以作为复合主键；复合并不意味着次等或错误，只是引用、书写约束和后续维护通常比合适的单属性键更繁琐。

数据库设计资料建议，在没有其他偏好时，可在单字段候选键与复合候选键之间优先选择单字段键，也可优先考虑名称能体现表的含义、对组织最有意义的键，例如销售发票使用发票号、员工使用员工编号；但具体选择仍可能带有设计偏好，而不是由“主键”一词机械决定。[CIT-2-02]据此，本入门示例可采用如下教学约定：

- 客户表以`客户编号`为主键；若`电子邮箱`被明确保证为另一候选键，则继续保护其唯一性。
- 订单表以全局唯一的`订单号`为主键。
- 姓名、电话、金额和下单日期不因出现在表中就成为键；`{客户编号, 下单日期}`也不能保证区分同一客户同日的多个订单。

最后需要把“判断键”和“声明约束”区分开。分析候选键时，应先依据业务规则列出所有能够唯一标识且满足最小性的属性组；选择主键时，再比较简单性、稳定性、语义清晰度以及被其他表引用的便利程度。SQL 声明只是把这些决定落实为约束，例如讲义中的员工表用`Id int NOT NULL PRIMARY KEY`声明主键，同时用`SSN char(10) NOT NULL UNIQUE`保护另一个候选键；其 WorksAt 示例则用`PRIMARY KEY(EmployeeId, CompanyId)`声明复合主键。[CIT-2-01]这正体现了本节的核心顺序：**唯一性解决“能不能标识”，最小性解决“是不是候选”，主键选择解决“实际采用哪一个”。**

## 4. 外键与一对多引用关系

外键（foreign key）可以理解为子表中保存的“引用地址”：它用一个或多个列的值，指向父表中被引用键所标识的一行。PostgreSQL 将外键约束概括为：某列或列组中的值必须与另一张表中某行的值匹配，以维持表之间的参照关系。[CIT-3-03] 在客户—订单示例中，**客户表是父表，订单表是子表**，引用方向为：

$$
\text{订单.客户编号}\;\longrightarrow\;\text{客户.客户编号}
$$

因此，订单通过保存客户编号回答“这笔订单属于谁”，而不是在客户表中保存一串订单编号。SQLite 官方文档也把包含 `REFERENCES` 声明的表称为子表，把被引用的表称为父表。[CIT-3-04]

```mermaid
erDiagram
    客户 ||--o{ 订单 : "拥有"
    客户 {
        string 客户编号 PK
        string 姓名
        string 邮箱
    }
    订单 {
        string 订单编号 PK
        string 客户编号 FK
        date 下单日期
        decimal 订单金额
    }
```

这里的 `||--o{` 表示一个客户可以对应零笔、一笔或多笔订单。图中的主键和外键标记说明了两类键的不同职责：客户表的主键提供可被唯一引用的目标，订单表的外键则保存实际引用。

### 4.1 为什么外键放在订单表

沿用前面的示例数据：

**客户表**

| 客户编号 | 姓名 | 邮箱 |
|---|---|---|
| C001 | 林晓 | linxiao@example.com |
| C002 | 陈宇 | chenyu@example.com |
| C003 | 王宁 | wangning@example.com |

**订单表**

| 订单编号 | 客户编号 | 下单日期 | 订单金额 |
|---|---|---|---|
| O1001 | C001 | 2026-03-01 | 199.00 |
| O1002 | C001 | 2026-03-03 | 89.50 |
| O1003 | C002 | 2026-03-04 | 320.00 |

从 `O1001` 这一行可以沿着外键找到 `C001`，从而知道它属于林晓；`O1002` 也保存 `C001`，所以林晓对应两笔订单。陈宇目前对应一笔订单，王宁则没有订单。可见，“一个客户可对应多个订单”并不要求每个客户都必须已有订单，零笔订单同样符合这种关系。

把外键放在订单表也避免了在客户一行中塞入多个订单编号。每笔订单本来就是订单表中的一行，只需让这一行携带一个客户编号，就能独立表达归属关系。新增订单时增加一行订单，不需要修改客户行来扩充某种“订单列表”。

一种简化的表结构声明如下：

```sql showLineNumbers
CREATE TABLE 客户 (
    客户编号 VARCHAR(10) PRIMARY KEY,
    姓名     VARCHAR(50) NOT NULL,
    邮箱     VARCHAR(100)
);

CREATE TABLE 订单 (
    订单编号 VARCHAR(10) PRIMARY KEY,
    客户编号 VARCHAR(10),
    下单日期 DATE NOT NULL,
    订单金额 DECIMAL(10, 2) NOT NULL,
    CONSTRAINT fk_订单_客户
        FOREIGN KEY (客户编号)
        REFERENCES 客户(客户编号)
);
```

`FOREIGN KEY (客户编号)` 指明订单表中承担引用任务的列，`REFERENCES 客户(客户编号)` 则指明父表及其被引用列。外键约束与“某列恰好也叫客户编号”不是一回事：真正建立引用关系的是约束声明，而不是单纯的列名相同。

### 4.2 被引用值必须唯一，外键值却允许重复

理解一对多关系时，最容易混淆的是：**哪一边必须唯一，哪一边可以重复。** 父表的被引用键必须能唯一确定一行。通常直接引用父表主键；如果引用非主键列，则被引用列或列组应整体具有 `UNIQUE` 约束或唯一索引，以保证一个子行最多匹配一个父行。[CIT-3-04]

订单表中的外键值则不必唯一。普通外键允许同一父行被多个子行引用，子键值可以重复，由此形成一对多关系。[CIT-3-04] 本例中，客户表的 `C001` 只出现一次，而订单表的 `客户编号` 中两次出现 `C001`，这正是“一位客户、多笔订单”的表达方式。

| 比较点 | 客户表中的被引用键 | 订单表中的外键 |
|---|---|---|
| 示例列 | `客户.客户编号` | `订单.客户编号` |
| 主要作用 | 唯一确定被引用的客户 | 指出订单引用哪个客户 |
| 是否要求唯一 | 是，通常由主键或唯一约束保证 | 否，`C001` 可以出现多次 |
| 重复值的含义 | 会造成引用目标不唯一 | 可表示多个订单属于同一客户 |

还要注意“至多一个”与“必须恰好一个”的区别。每笔订单只有一个外键值，所以至多引用一个客户；但如果 `订单.客户编号` 允许为 `NULL`，订单就可能暂时不关联客户。SQLite 对外键的逐行判定中，只要任一子键列为 `NULL`，就不要求存在匹配的父行。[CIT-3-04] 若业务规定每笔有效订单都必须归属一个客户，就应把该列声明为 `NOT NULL`；是否允许空值是额外的业务选择，不能仅凭“一对多”自动推断。

反过来，如果在 `订单.客户编号` 上额外添加 `UNIQUE`，非空客户编号便不能重复，设计会收紧为“每个客户至多一笔订单”，不再符合本例要求。因此，**外键负责表达引用，一对多主要来自父键唯一而子键可重复；`NOT NULL`、`UNIQUE` 等附加约束则分别控制是否必须引用以及是否限制重复。**

## 5. 实体完整性与参照完整性

实体完整性和参照完整性回答两个不同的问题：前者问“**这一行能否被唯一、确定地标识**”，后者问“**这一行对另一行的引用是否有效**”。在客户—订单模型中，实体完整性要求客户表和订单表各自的主键值非 `NULL` 且唯一；参照完整性则要求订单中的客户引用能够指向有效客户，或者在外键允许为空且业务也允许“暂未关联”的情况下取 `NULL`。两项要求必须分别检查：订单能找到客户，并不意味着客户表自身没有重复主键；客户表主键完全合法，也不意味着订单不会引用不存在的客户。

### 5.1 实体完整性：主键非空且唯一

关系表中的主键是行标识符，因此主键列或列组必须同时满足**非空**与**唯一**。非空保证每行都有确定的标识，唯一保证该标识不会同时指向多行。数据库中的主键约束正是用来强制这两项条件的；如果已经声明主键，重复值或 `NULL` 通常会在写入时被拒绝，而不是作为“脏数据”长期保留。[CIT-4-01]

这两个条件不能合并成一句模糊的“主键不能有问题”，因为它们的检查方式不同：

- **非空可以逐行判断**：某一行的主键为 `NULL`，仅凭该行就能判定违规。
- **唯一性必须跨全表判断**：某一行中的 `C01` 单独看没有问题，只有发现另一行也使用 `C01`，才能确定二者共同造成重复。
- **复合主键按整个列组判断**：若主键由多列组成，唯一性针对列值组合，而不是要求每一列分别唯一；不过入门示例中的单列主键不涉及这一细节。

以下数据暂时不假设数据库已经声明约束，而是把 `客户.customer_id` 和 `订单.order_id` 视为**预定主键**，把 `订单.customer_id` 视为**预定外键**，以便练习人工检查。

**客户表（待检查）**

| 记录 | customer_id | 客户姓名 | 实体完整性判断 |
|---|---|---|---|
| 甲 | C01 | 林雪 | 与乙合看时主键重复，不能仅看甲这一行就判定合法 |
| 乙 | C01 | 陈明 | 与甲共同造成主键重复 |
| 丙 | NULL | 王芳 | 主键为 `NULL`，单独即可判违规 |
| 丁 | C02 | 赵磊 | 就当前数据而言，非空且未与其他客户编号重复 |

这里甲、乙说明“唯一”不是逐行孤立检查的属性，丙则说明“非空”与“唯一”不可互相替代。丁本身没有违反主键的非空和唯一要求，但这并不表示整张客户表已经满足实体完整性，因为甲、乙、丙的问题仍然存在。

订单表也要独立进行同样检查：下表中的 `O01` 至 `O04` 均非空且互不重复，因此就当前数据而言，`order_id` 这一预定主键满足实体完整性。不能因为它引用的客户表有问题，就把订单主键本身也误判为重复或缺失。

### 5.2 参照完整性：非空外键必须有有效目标

外键约束建立子表对被引用父表的参照关系。PostgreSQL 将其概括为：某列或列组中的值必须与另一张表中某行的值匹配，从而维持表之间的参照关系。[CIT-3-03] 在本例中，订单表是包含外键声明的子表，客户表是被引用的父表，方向为：

`订单.customer_id → 客户.customer_id`

被引用的列必须能够唯一确定父表中的一行。通常直接引用父表主键；如果引用非主键列，则被引用列或列组应整体具有 `UNIQUE` 约束或唯一索引，否则同一个外键值可能无法明确对应一个父行。[CIT-3-04]

入门阶段可以采用一条便于操作的判断规则：**先按外键列的可空性和数据库匹配规则处理 `NULL`，再检查每个非空外键值是否出现在被引用键中。** SQLite 的官方说明也体现了逐子行判定的思路：在其所述普通匹配情形下，只要任一子键列为 `NULL`，就无需寻找父表匹配行；否则父表必须存在一行，使各对应键值相等。[CIT-3-04] 因此，“外键允许为空”与“业务要求每单必须有客户”是两个层次：前者由外键及列定义处理，后者通常还需要 `NOT NULL` 等额外约束。[CIT-4-04][CIT-4-05]

**订单表（待检查）**

| order_id | customer_id | 参照完整性判断 |
|---|---|---|
| O01 | C01 | 仅做外键值匹配时能找到 `C01`；但客户表仍有主键重复问题，所以整套数据并非合法状态 |
| O02 | C99 | 客户表没有 `C99`，非空外键失配，形成“孤儿订单” |
| O03 | NULL | 在“单列外键可空、`NULL` 表示未关联”的约定下，不违反外键匹配规则；若要求每单必有客户，则违反额外的非空规则 |
| O04 | C02 | 匹配客户丁，合法 |

`O01` 尤其能说明两类完整性不能相互替代。若只问“订单外键值能否在客户编号列中找到”，答案是可以；若问“整套数据是否处于合法状态”，答案仍是否定的，因为 `C01` 在预定主键中重复，客户身份并未被唯一确定。`O03` 则提醒我们不要机械地把所有 `NULL` 都判为参照完整性错误，也不能反过来因为外键允许 `NULL`，就认定它符合“每笔订单必须归属客户”的业务要求。

外键列还**可以重复**。例如，在正常示例中，两笔订单都保存 `C001`，只表示它们属于同一客户；外键并不要求子表中的客户编号唯一。同一父行可以被多个子行引用，因而形成客户到订单的 **1:N** 关系。[CIT-3-04] 若额外给 `订单.customer_id` 添加 `UNIQUE`，非空客户编号便不能重复，设计会收紧为“每个客户至多一笔订单”，不再符合本例的一对多要求。

### 5.3 用固定顺序检查，并关注写操作风险

对这组数据，可以固定采用以下顺序，避免把不同问题混在一起：

1. **逐表检查主键非空**：发现客户丙的 `customer_id` 为 `NULL`。
2. **跨全表检查主键唯一**：发现客户甲、乙共同使用 `C01`；订单号则没有重复。
3. **逐条检查外键**：先确认 `NULL` 是否按当前列定义和业务规则允许，再匹配非空值；由此发现 `O02` 的 `C99` 没有引用目标，而 `O04` 合法。
4. **分别报告结论**：客户表违反实体完整性；订单表的预定主键本身没有重复或缺失，但 `O02` 违反参照完整性，`O03` 是否可接受还取决于非空业务规则。

这些检查对应到实际写操作时，风险并不只发生在插入阶段。插入客户时，重复或缺失主键会破坏实体完整性；插入订单或把订单外键更新为不存在的客户号，会破坏参照完整性。删除仍被订单引用的客户，或修改该客户被引用的键值，也可能使既有订单失去目标。常见外键行动包括拒绝操作、级联删除或更新（`CASCADE`）、把外键置空（`SET NULL`）等；Oracle 对 `DELETE SET NULL` 的说明就是：删除含被引用键值的父行时，依赖它的子行外键值会被设为 `NULL`。[CIT-4-01] 其中 `SET NULL` 以外键列可空为前提，而级联删除可能连带删除订单等业务记录，不能把它当成默认的“安全修复”。

因此，声明 `PRIMARY KEY` 和 `FOREIGN KEY` 的价值，不只是让数据“看起来规范”，而是把上述判断交给数据库在插入、更新和删除时持续执行。不过，约束只保证其明确声明的规则：若业务要求每笔订单必须属于一个客户，还需将订单外键列声明为 `NOT NULL`；若要求一个客户可以拥有多笔订单，则不应对该外键列误加唯一约束。

## 6. 练习与分阶段反馈

本节安排两道练习，分别检验“候选键分析与主键选择”和“外键识别与参照完整性检查”。请先独立完成并提交两题答案；在收到作答前，不公布参考答案，也不通过暗示缩小选择范围。提交后将逐题点评，说明判断中正确与遗漏的部分，再给出参考答案及理由。

### 6.1 练习一：选择主键并分析候选键

某教学系统使用下面的客户表：

`客户(客户编号, 电子邮箱, 姓名, 电话)`

业务规则约定：

- `客户编号`由系统分配，任何两个客户的编号都不同，且每个客户必须有编号；
- 每个客户必须登记一个`电子邮箱`，任何两个客户不能共用同一电子邮箱；
- 不同客户可能同名，也可能使用相同电话号码。

请回答：

1. 找出该表的全部候选键，并分别说明其唯一性和最小性依据。
2. 从候选键中选择一个主键，说明选择理由。
3. 判断`(客户编号, 姓名)`是超键、候选键，还是两者都不是。
4. 若只观察到当前样本中的`电话`没有重复，能否据此认定`电话`是候选键？请说明理由。

作答时应区分“能够唯一标识”和“以最少属性唯一标识”：候选键是极小超键，主键则是从候选键中选定的主要行标识；未被选中的候选键仍可通过唯一性约束保护。[CIT-2-01] 主键选择可以说明偏好，但不能把教学上的简便原则写成唯一正确答案；在合格候选键之间，无其他偏好时通常优先考虑单字段键。[CIT-2-02]

### 6.2 练习二：识别外键并检查参照完整性

继续使用客户表，并增加订单表：

`订单(订单号, 客户编号, 下单日期, 金额)`

约定`客户.客户编号`是客户表主键，`订单.订单号`是订单表主键，`订单.客户编号`声明为引用`客户.客户编号`的外键，且本练习要求每笔订单必须归属一个客户。现有数据如下：

**客户表**

| 客户编号 | 电子邮箱 | 姓名 | 电话 |
|---|---|---|---|
| C001 | &lt;c001@example.com&gt; | 林悦 | 13800000001 |
| C002 | &lt;c002@example.com&gt; | 周航 | 13800000002 |

**订单表**

| 订单号 | 客户编号 | 下单日期 | 金额 |
|---|---|---|---|
| O1001 | C001 | 2026-03-01 | 199.00 |
| O1002 | C001 | 2026-03-03 | 299.00 |
| O1003 | C003 | 2026-03-04 | 399.00 |

请回答：

1. 哪张表是父表，哪张表是子表？写出外键的引用方向。
2. 逐行检查订单数据，指出是否存在违反参照完整性的记录，并说明判定依据。
3. `订单.客户编号`中重复出现`C001`是否违反外键约束？这与“一个客户可对应多个订单”有什么关系？
4. 若另有一张订单的`客户编号`为`NULL`，在本练习“每笔订单必须归属一个客户”的约定下是否可接受？它主要涉及外键匹配问题，还是还涉及非空要求？

外键约束声明在引用其他表的子表上；在本题中，引用关系是`订单.客户编号 → 客户.客户编号`。外键用于要求子表中的引用值与父表中被引用行的值匹配。[CIT-3-03] 被引用列通常就是父表主键；如果引用其他列，则这些列应整体具有唯一性保证，使一个非空外键值至多匹配一个父行。[CIT-3-04]

### 6.3 提交格式与反馈流程

请按以下格式一次性提交两题答案，推理过程比只写结论更重要：

1. **练习一**：候选键清单；主键选择及理由；`(客户编号, 姓名)`的分类；对`电话`的判断。
2. **练习二**：父子表及引用方向；逐行检查结果；重复客户编号的解释；`NULL`情况的判断。

收到答案后，反馈将分两步进行：先逐题指出结论是否正确、理由是否充分，尤其检查是否混淆超键与候选键、是否把外键误认为必须在子表中唯一；随后公布两题参考答案，并解释有争议或表述不严谨之处。外键的逐行检查需要注意：普通外键允许同一父行被多个子行引用，因此子表外键值重复本身并不构成参照完整性违例；对于`NULL`，还需把外键匹配规则与题目额外规定的非空业务要求分开分析。[CIT-3-04]

## 7. 结论

关系模型之所以适合作为数据库入门的起点，不只是因为它能用直观的“表—行—列”组织数据，更因为它把“数据如何存放”与“数据必须满足哪些约束”区分开来。客户表中的一行代表一个客户，订单表中的一行代表一个订单，列则限定各行可记录的属性；但仅有表结构并不能保证客户可被唯一识别，也不能保证订单确实属于某个客户。键与完整性约束正是在这一层补上语义：它们把看似独立的表连接成可检查、可维护的整体，而不是让一致性完全依赖录入人员或应用程序自觉。

超键、候选键和主键构成了一条逐步收窄的识别链条。超键只要求能够唯一区分行，允许包含多余属性；候选键进一步要求极小性，即去掉其中任何属性后都会失去唯一性；主键则是设计者从候选键中选定的主要标识，并不天然比其他候选键更“唯一”。因此，判断一个属性组合是否为候选键，必须同时检查唯一性和极小性，而不能把“包含主键”“由多列组成”或“目前看起来没有重复”当作充分条件。主键选择还应考虑稳定性、简洁性和业务含义是否可能变化；这些是实现上的择优标准，不应与候选键的形式定义混为一谈。

外键解决的是另一类问题：它不负责唯一标识订单，而是限定订单中的客户引用必须落在被引用关系允许的键值范围内。在“一个客户可对应多个订单”的例子中，客户标识位于客户一侧，订单保存其副本作为外键，所以“一对多”体现在多行订单可以引用同一个客户，而不是把多个订单塞进客户表的一行。由此也能看清两个完整性规则的分工与配合：实体完整性约束主键，要求被用作主标识的值完整且不为空，并与键的唯一性共同支撑实体识别；参照完整性约束外键，要求非空引用能够匹配被引用键，或在建模允许时以空值表示“尚无引用”。外键本身并不必然唯一，也不必然非空，是否附加这些限制取决于具体业务规则。

这套结论还有助于避免练习中最常见的混淆：候选键分析关注的是“能否唯一且极小地识别本表的行”，参照完整性检查关注的是“引用值能否在被引用表中找到匹配项”。订单号即使能作为主键，也不会因此自动证明其客户外键有效；反过来，一个订单的客户引用完全有效，也不能补救客户主键为空或重复的问题。对给定数据的判断应逐行、逐约束进行，并明确所依据的表结构和键声明。若题目只提供少量示例数据，则“当前未违反”只表示这份快照通过检查，不能推出相应列永远唯一、永远适合作为主键，或业务上必然是一对多；后两者还需要业务规则、数据定义和更充分的数据证据。

练习采用先作答、后逐题点评的方式，与上述知识层次相互支撑：第一题迫使学习者区分唯一性、极小性和主键选择，第二题则把外键识别与参照完整性验证分开，防止只凭列名或“看起来有关联”作答。后续反馈应优先指出答案所依据的定义是否完整，再核对示例数据，而不是只公布选项；若学习者对空外键、复合候选键或删除客户时的处理方式存在分歧，应把这些分歧还原为“约束如何声明、业务规则是什么”，而不是用单一经验规则覆盖所有场景。

实际落地时，可沿同一条链条检查设计：先明确每张表一行代表什么，再列出全部有依据的候选键并选定稳定主键，随后声明外键及其被引用键，最后分别验证实体完整性与参照完整性，并补充非空、唯一和删除或更新策略等业务约束。若本报告只承担入门讲解与练习任务，这些内容已经足以支撑可靠结论；但候选键在真实业务中的长期稳定性、空外键是否合乎语义，以及客户删除后订单应拒绝删除、级联处理还是保留历史，都不能仅凭当前示例确定，仍需结合需求与数据库中的实际约束定义验证。

<details id="references" open>
<summary>参考资料</summary>
<ol>
<li id="ref-cit-1-01" data-citation-id="CIT-1-01"><span data-ref-number="1">Web Search: relational model relation tuple attribute table row column relation schema instance university lecture notes<br><a href="http://www.cs.helsinki.fi/u/laine/tikape/engl/datamodel.pdf#1#1#1">University of Helsinki / CS</a><br><a href="https://www.riccardotommasini.com/assets/files/slides/20220929-istdb-02.pdf#1#1#1">Chapter 2: Intro to Relational Model</a><br><a href="http://users.dimi.uniud.it/~dario.dellamonica/teaching/19_20_2sem_master_I_livello_filosofia_digitale/slides/ch2_silberschatz.pdf#1#2#1">Chapter 2: Intro to Relational Model</a><br><a href="https://www2.cs.sfu.ca/CourseCentral/354/jpei/2021/relationalmodel.pdf#1#3#1">Outline</a><br><a href="https://userpages.cs.umbc.edu/jsleem1/courses/461/spr18/cmsc_461_spr18_lecture2.pdf#1#2#1">UNBC</a></span></li>
<li id="ref-cit-1-02" data-citation-id="CIT-1-02"><span data-ref-number="2">Web Search: customer orders relational database example customer table order table simple schema<br><a href="https://www.mycompiler.io/view/3GgBf6YX4cp#1">customer_order_management (SQL) - myCompiler</a><br><a href="https://patents.google.com/patent/US20080177716#2">Data retrieval from a database utilizing efficient eager loading and customized queries - - [0040] An exemplary implementation of the database tables 300 follows:</a><br><a href="https://www.mycompiler.io/view/HodyE5WwZBx#1">Docs practice database orders (MySQL) - myCompiler - -- 1. Customers Table</a><br><a href="https://www.mycompiler.io/view/9cr0lOgg3Nw">1) B (MySQL) - myCompiler</a><br><a href="https://stackoverflow.com/questions/17711324/database-structure-for-customer-table-having-many-orders-per-customer-and-many/17711375#17711375#1">Database structure for &quot;customer&quot; table having many orders per customer and many items per order - Loading…</a></span></li>
<li id="ref-cit-2-01" data-citation-id="CIT-2-01"><span data-ref-number="3">Web Search: superkey candidate key minimal superkey primary key database university lecture notes<br><a href="https://crystal.uta.edu/~cli/cse3330/lecture%20notes/lecture%20notes%20on%20database%20normalization.pdf#1#1#1">Lecture Notes on Database Normalization</a><br><a href="https://jan.kudlicka.eu/assets/teaching/19fall/lectures/Lecture_04_Relational_Model.pdf#1#1#1">Lecture 4 – Relational Model</a><br><a href="https://web.csie.ndhu.edu.tw/showyang/DB2024s/03RelationalModel.pdf#2#2#2">$\odot$ The NULL value causes complications in the definition of many operations</a><br><a href="https://dbuniversity.ac.in/dbucdoe/assets/pdf/UGC/Submission/Plag/MCA/Advanced%20Database%20Management%20Systems.pdf#5#17#5">- Atomicity: The values in a tuple must be atomic, meaning each value should be indivisible</a><br><a href="http://www.cs.bilkent.edu.tr/%7Ecanf/CS351Fall2010/cs351lecturenotes/week12/index.html#1">Keys: How do we distinguish an entity from other entities of the some entity set - Week 11 Continued…</a></span></li>
<li id="ref-cit-2-02" data-citation-id="CIT-2-02"><span data-ref-number="4">Web Search: primary key choose among candidate keys single attribute composite key database documentation<br><a href="https://ptgmedia.pearsoncmg.com/images/9780321884497/samplepages/9780321884497.pdf#5#9#5">• A primary key value uniquely identifies a given record within a table and exclusively represents that record throughout the en...</a><br><a href="https://github.com/pproenca/dot-skills/blob/master/skills/.experimental/relational-database-design/references/key-candidate-key-elements.md">dot-skills/skills/.experimental/relational-database-design/references/key-candidate-key-elements.md at master · pproenca/dot-skills</a><br><a href="https://livebook.manning.com/learn/concepts/primary-key--config/grokking-relational-database-design">Primary key in Grokking Relational Database Design · liveBook</a><br><a href="https://www.oreilly.com/library/view/learning-postgresql-10/9781788392013/97873b2c-f52e-41f6-ac2e-8d3e52defdf8.xhtml">Learning PostgreSQL 10 - Second Edition</a><br><a href="https://ptgmedia.pearsoncmg.com/images/0201752840/samplechapter/hernandezch08.pdf#3#3#3">- Make certain that the table names and table descriptions are suitable and meaningful to everyone</a></span></li>
<li id="ref-cit-3-03" data-citation-id="CIT-3-03"><span data-ref-number="5">Web Search: PostgreSQL official documentation foreign key constraint values column match row another table orders customers example<br><a href="https://raw.githubusercontent.com/damusix/skills/refs/heads/main/postgres/references/37-constraints.md#2">Constraints - &gt; [</a><br><a href="http://www.postgresql.fastware.com/hubfs/_Global/Manuals/V9.4-PostgreSQL9-4-1Documentation.pdf#11#413#11">So, to specify a named constraint, use the key word `CONSTRAINT` followed by an identifier followed by the constraint definition</a><br><a href="http://repo.postgrespro.ru/doc/pgpro/9.6.17.1/en/postgres-A4-fop.pdf#12#362#12">Primary keys are useful both for documentation purposes and for client applications</a><br><a href="https://www.postgresql.org/message-id/attachment/12909/ref-action-all-columns.patch">PostgreSQL</a><br><a href="https://docs.postgresql.fr/18/pg18.pdf#360#566#360">Les contraintes d&#x27;exclusion sont implémentées en utilisant un index qui a le même nom que la contrainte, donc chaque opérateur p...</a></span></li>
<li id="ref-cit-3-04" data-citation-id="CIT-3-04"><span data-ref-number="6">Web Search: SQLite official foreign keys documentation child key parent key one to many duplicate child values NULL<br><a href="https://sqlite.org/forum/forumpost/1e9c69e122e8de2c?raw">SQLite User Forum</a><br><a href="https://www.sqlite.org/forum/forumpost/43812b8a927e632d?raw">SQLite User Forum</a><br><a href="https://www2.sqlite.org/forum/forumpost/a71f738d214f843a?raw">SQLite Forum</a><br><a href="https://mail.fossil-scm.org/foreignkeys.html">4.3. ON DELETE and ON UPDATE Actions</a></span></li>
<li id="ref-cit-4-01" data-citation-id="CIT-4-01"><span data-ref-number="7">Web Search: entity integrity referential integrity primary key unique not null foreign key null insert delete update authoritative database documentation<br><a href="https://en.wikipedia.org/wiki/Data_integrity">Data integrity - Wikipedia</a><br><a href="https://www.geeksforgeeks.org/dbms/dbms-integrity-constraints/">DBMS Integrity Constraints - GeeksforGeeks</a><br><a href="https://www.postgresql.org/docs/current/ddl-constraints.html">PostgreSQL: Documentation: 19: 5.5. Constraints</a><br><a href="https://www.w3schools.com/sql/sql_primarykey.asp">SQL PRIMARY KEY Constraint</a><br><a href="https://docs.oracle.com/en/database/oracle/oracle-database/18/cncpt/data-integrity.html">Data Integrity | Oracle Help Center</a></span></li>
<li id="ref-cit-4-04" data-citation-id="CIT-4-04"><span data-ref-number="8">Web Search: site:docs.oracle.com entity integrity referential integrity primary key null foreign key parent key insert update delete<br><a href="https://docs.oracle.com/cd/F19136_01/cncpt/database-concepts.pdf#20#70#20">The example in Unique Constraints indicates that an existing employee has the employee ID of 202, where the employee ID is the p...</a><br><a href="https://docs.oracle.com/cd/F19136_01/cncpt/data-integrity.html#GUID-7E8D0D6D-E7D8-4329-9C36-67A0A79851A1#2">データベース概要 - 自己参照型整合性制約</a><br><a href="https://docs.oracle.com/cd/F39414_01/cncpt/database-concepts.pdf#25#70#25">- Self-Referential Integrity ConstraintsA self-referential integrity constraint is a foreign key that references a parent key in...</a><br><a href="https://docs.oracle.com/zh-tw/database/oracle/oracle-database/26/cncpt/data-integrity.html#2">資料完整性 - 例如，如果使用者嘗試刪除此部門的記錄，則此部門員工的記錄會發生什麼事</a><br><a href="https://docs.oracle.com/en/database/oracle/oracle-database/23/cncpt/database-concepts.pdf#26#84#26">$①$ See Also</a></span></li>
<li id="ref-cit-4-05" data-citation-id="CIT-4-05"><span data-ref-number="9">Web Search: site:learn.microsoft.com primary foreign key constraints referential integrity null insert update delete<br><a href="https://learn.microsoft.com/lv-lv/sql/relational-databases/tables/primary-and-foreign-key-constraints?view=fabric#1">Primary and foreign key constraints - SQL Server - Pāriet uz galveno saturu</a><br><a href="https://learn.microsoft.com/ga-ie/sql/relational-databases/tables/primary-and-foreign-key-constraints?view=sql-server-2017#1">Primary and foreign key constraints - SQL Server</a><br><a href="https://learn.microsoft.com/ar-sa/sql/relational-databases/tables/primary-and-foreign-key-constraints?view=sql-server-2017#referential-integrity#1">Primary and foreign key constraints - SQL Server - تخطي إلى المحتوى الرئيسي التخطي إلى تجربة دردشة اسأل Microsoft Learn</a><br><a href="https://learn.microsoft.com/ms-my/sql/relational-databases/tables/primary-and-foreign-key-constraints?view=azuresqldb-current#1">Primary and foreign key constraints - SQL Server - Langkau ke kandungan utama Langkau ke pengalaman sembang Ask Learn</a><br><a href="https://learn.microsoft.com/bs-latn-ba/sql/relational-databases/tables/primary-and-foreign-key-constraints?view=sql-server-linux-ver16#1">Primary and foreign key constraints - SQL Server - Preskoči na glavni sadržaj Preskoči na iskustvo razgovora usluge Ask Learn</a></span></li>
</ol>
</details>

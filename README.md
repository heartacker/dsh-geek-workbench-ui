# dsh-geek-workbench-ui — DSH 极客 UI 工作台

[![npm version](https://img.shields.io/npm/v/dsh-geek-workbench-ui?logo=npm)](https://www.npmjs.com/package/dsh-geek-workbench-ui)
[![GitHub stars](https://img.shields.io/github/stars/heartacker/dsh-geek-workbench-ui?logo=github)](https://github.com/heartacker/dsh-geek-workbench-ui/stargazers)
[![license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)
[![CI](https://github.com/heartacker/dsh-geek-workbench-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/heartacker/dsh-geek-workbench-ui/actions/workflows/ci.yml)
[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-Plugin-6f42c1)](https://github.com/heartacker/dsh-geek-workbench-ui)

DeepSeek Harness 的极客 UI 工作台：标题栏、会话 Tab 条、聊天宽度、侧栏细节、
手机访问二维码、类 RDP 多会话换心（dsh-like-rdp）。客户端半（client.js）负责全部界面定制，宿主半（index.js）注册
web-server 路由托管手机访问的 web 实例与 PWA 安装清单。

三端运行模式（`html[data-ctb-mode]` 自动判定，无需配置）：

| 模式 | 判定 | 顶部形态 |
|---|---|---|
| `desktop` | Windows 桌面壳（preload 注入 `data-windows-titlebar`） | Windows caption overlay（WCO）标题栏 |
| `wco` | PWA 桌面窗口（`window-controls-overlay`） | PWA 标题栏区域（`env(titlebar-area-*)`，空白处可拖窗） |
| `web` | 普通浏览器标签页（宽 >700px 且非触屏） | 自建 title 栏（官方布局让出 40px 顶带） |

> 手机（触屏 / 窄屏）与 macOS 桌面壳维持原状：继续走移动沉浸阅读，
> 不自建顶带。

## 🚀 安装

需要 Windows 桌面版 DSH（原生 WCO 标题栏模式），或任意能打开 DSH Web GUI
的浏览器 / PWA（自动切换到自建 title 栏 / PWA 标题栏区域）。

### CLI 一键安装

```bash
# Windows 桌面版（原生 WCO 标题栏：控件条 / 会话 Tab 条 / 服务器切换全功能）
dsh plugin --profile desktop add dsh-geek-workbench-ui

# Web 版（浏览器 / PWA 打开 DSH Web GUI 时生效）
dsh plugin --profile web add dsh-geek-workbench-ui
```

### 复制给 AI 安装

> [!TIP]
> **懒人一键装**：把下面代码块整段复制、粘贴给你的 DSH AI 助手，它会帮你装好 👇

```text
为我的 DeepSeek Harness 安装插件 dsh-geek-workbench-ui ——
极客 UI 工作台：标题栏、会话 Tab 条、聊天宽度、侧栏细节、手机访问二维码、类 RDP 多会话换心（dsh-like-rdp）。
GitHub 仓库：https://github.com/heartacker/dsh-geek-workbench-ui
npm 包：dsh-geek-workbench-ui
请按我使用的版本执行（两个都装也可以）：
- Windows 桌面版：dsh plugin --profile desktop add dsh-geek-workbench-ui
- Web 版（浏览器 / PWA）：dsh plugin --profile web add dsh-geek-workbench-ui
（或 install_bundle dsh-geek-workbench-ui）
```

### 其他方式

- **GitHub 直装**：`install_bundle github:heartacker/dsh-geek-workbench-ui`（无构建步骤，`client.js` 即源码即产物）
- **本地路径**：`git clone https://github.com/heartacker/dsh-geek-workbench-ui.git` 后执行 `install_bundle <clone 的路径>`

> [!TIP]
> 开源靠爱发电，也可以靠投喂 —— 一点 token、一杯咖啡，都会变成下一行代码。

| ⚡ 买点 token · 让 AI 写得更 6 | ☕ 请喝杯咖啡 · 给作者提提神 |
| :---: | :---: |
| ![微信收款码 · 给 AI 买 token](docs/sponsor-wechat.png) | ![支付宝收款码 · 请作者喝咖啡](docs/sponsor-alipay.png) |
| 微信扫一扫 | 支付宝扫一扫 |

| 🖥️ 极客 UI 工作台总览 | ⌨️ 创新 `Ctrl+Tab` 快速切换器 |
| :---: | :---: |
| ![DSH 极客 UI 工作台](docs/screenshot.png) | ![创新 Ctrl+Tab 快速切换器](docs/screenshot-quickswitch.png) |
| **🚀 `Ctrl+Shift+P` 命令面板** | **🔔 通知中心 · 任务闭环** |
| ![Ctrl+Shift+P 命令面板](docs/screenshot-palette.png) | ![通知中心 · 任务闭环](docs/screenshot-notify-comfirm.png) |

## ✨ 杀手锏速览

一张图看懂整个工作台：

```mermaid
flowchart TB
    subgraph TITLEBAR["🖱️ 标题栏控件条 · 固定右侧（纯单色图标）"]
        direction LR
        T1["◧ 侧栏开关"] --- T2["🌐 连接中心"] --- T3["🌗 主题"] --- T4["☰ 菜单"] --- T5["🔔 通知中心"] --- T6["⚙ 设置中心"]
    end

    subgraph TABBAR["📋 会话 Tab 条 · 三区模型（永不重排）"]
        direction LR
        Z1["⟳ 运行区"] -->|"跑完"| Z2["● 完成区"]
        Z2 -->|"点开看完"| Z3["👁 已读区 新→老"]
        Z3 -->|"放不下/沉底"| Z4["⋯ 折叠候传区"]
    end

    subgraph BODY["💬 聊天与输入"]
        B1["📐 宽度 5 档：默认 / 1080 / 1200 / 1440 / 全宽"]
        B2["🕘 ↑↓ 输入历史：首末行触发，每会话 50 条，编辑即脱钩"]
        B3["⌨️ Ctrl+Tab 切换器：拼音全拼 / 首字母 / 原文模糊过滤"]
        B4["🗂️ 工作区按钮：左列选区 · 右列选会话，双列级联"]
        B5["🗜️ 问答折叠：长消息预览框 · 轮次概览一键全部折叠/展开"]
    end

    subgraph LOOP["✅ 任务闭环 · 无人值守"]
        direction LR
        L1["会话跑完 / 待交互"] -->|"系统通知"| L2["点击通知"]
        L2 -->|"dsh://open 唤窗"| L3["直达对应会话"]
    end

    TITLEBAR --> TABBAR --> BODY
    LOOP -.->|"🔔 通知中心随时回看"| BODY
```

- 🏷️ **三区标签条 & 工作区色标** — 运行 → 完成 → 已读 分区排队，区内永不重排；支持**📌 固定标签**（右键菜单固定到最前、永不折叠）、**双击重命名**、**右键「在手机打开 📱」**（连接中心出含 `#dsh-open` 深链的二维码，手机落地自动打开该会话）、**滚轮横滑**、**右键存档**（运行中的会话提供「停止运行并存档」），并按工作区自动分配低饱和顶条色标一眼区分多项目；工作区下拉**首行动作钮「按工作区分组」**（⇄ 图标常显，开 = 主色点亮；运行/未读两区内部按工作区排列，纯显示层、关闭即还原）。
- 📑 **对话大纲（Ctrl+Shift+O）** — 左缘「大纲」把手：悬停速览、📌 图钉固定；**0.3 起与官方轮次导航栏（turn rail）共存**——官方栏在场时把手自动叠到它正上方（贴其刻度轨、随其纵向漂移实时跟随），官方栏缺席（轮次 <2 / 全宽档沟槽为 0）时回退左缘垂直居中，两形态互不遮挡；**图钉固定 = 嵌入式侧栏**（聊天列整体右移让位，大纲列贴在沟槽里，正文零遮挡；**换会话自动刷新列表**；面板头部只留一枚「📌 图钉」——点亮即常驻，再点取消：指针在面板上退回悬停速览、移开自动收，否则直接收起；Esc / 点外部同样收起）；一问一答视图（默认只看提问 + 回答，过程折叠为「N 个过程」行）；位置跟随侧边栏；拼音过滤、只看含代码轮次、点击滚动定位；**接入官方 turnOutline 投影**——未加载进 DOM 的旧轮以置灰预览行补齐（超长会话也看得到全量轮次，过滤直接命中投影文本）。
- 🗂️ **工作区折叠按钮** — 左栏「工作区」标题行原本只有「搜索 / 视图选项 / 添加」三个钮；本插件在**搜索钮左边**补上第 4 个「折叠」钮（三个官方钮的原位与顺序不动），VS Code 资源管理器式：**一键收起全部已展开的工作区分组，再点恢复到折叠前的展开状态**——不隐藏任何内容，只切树的开合（点击走官方树行 toggle 通路，折叠集页面内存内可恢复）。挂点全用官方 `data-sidebar-workspace-header` / `data-sidebar-list-area` 稳定钩子，按钮类名克隆官方「添加工作区」钮、图标折叠态旋转 180°；平铺 / 搜索态与窄条模式暂隐；设置中心「界面 · 工作区折叠按钮」即时启停。
- 📤 **一键会话快照导出** — 命令面板或菜单一键导出当前对话为 `.md`，或复制最后一条完整回答。
- ⏱️ **多 Agent 运行计时器** — Tab 悬停与通知中心实时显示各会话运行时长。
- ⌨️ **Ctrl+Tab 快速切换器 & Alt+N 急件直达** — 拼音/原文模糊过滤切会话（浏览器/PWA 用 ``Ctrl+` ``）；`Alt+N` 跳下一个待交互/未读会话。
- 🚀 **命令面板（Ctrl+Shift+P）** — 拼音/关键字模糊搜索全部高频动作。
- 🕘 **输入历史 ↑↓ & 草稿 & Prompt 片段库（Ctrl+Shift+K）** — 首/末行翻最近 50 条历史；会话级草稿自动保存恢复；片段库：输入框下方「片段」按钮（模型左边）弹速选浮层（**右缘贴按钮、底边贴输入卡片顶——0.3 起与聊天宽度档位解耦**，全宽档也不漂移）——分类筛选 + 搜索 + Enter 插入、就地新建（可取输入框内容），插完焦点回输入框；**每行右侧 ▶ 直发**——片段整条以当前会话官方通路直接发出（不进输入框、不碰草稿，行点击仍是插入）；**库跟宿主走**（localStorage 各端各份 → 宿主同源路由 `GET/POST /titlebar-tools/snippets` 落 `~/.dsh/titlebar-tools-snippets.json`，桌面与手机同一份库，启动并集合并、保存防抖推送，离线静默退回本地）。输入框直接打 `/` 同样可选片段——注册为官方斜杠菜单「片段」分组（指令 / 技能 / @ 引用同款管线），拼音过滤、↑↓ 跨组高亮，Enter / Tab 选中后官方输入机把 /词元 原位替换为片段正文；无该服务的老运行时自动跳过；手机浮层两行主区（标题 + 预览）、34px 直发触标。
- 🗂️ **工作区下拉按钮** — 左列选工作区、右列选会话，双列级联。
- 📱 **连接中心（手机访问 + 换心）** — 一个 🌐 按钮合一入口：上半手机扫码直连本机（⏱ 临时 token / ⭐ 稳定收藏·**每设备一把钥匙**，可单独吊销；**授权接入：一次性授权码批准制，访客敲门 → 本机接受才放行（默认 4 小时）→ 随时断开**，转发器 IP 门禁拦截已撤销/到期访客的 HTTP 与 WebSocket；错钥匙 / 限流回友好引导页），下半服务器切换（仅桌面版，类 RDP 多会话：后台保活 + 工具条秒切）；手机端沉浸阅读 + 软键盘防遮挡。
- 👆 **移动端边缘滑动（鸿蒙 / 安卓 / iOS）** — 手机浏览器 / PWA 里滑动直接开合侧栏：左缘右滑开左侧栏、右缘左滑开右侧栏，页面中部快甩同样直开；**关闭优先**——有栏开着时，与它反向的横滑（任意位置，包括面板内容上）关闭它，且绝不在开着的栏上再叠开另一栏（右栏近乎全屏也能滑回去）。纯观察式手势：不拦截系统 / 浏览器边缘返回（最外 18px 让位），输入框 / 横向可滚区让位原生行为，触发轻震动；设置中心「移动端边缘滑动」即时启停。
- ⚙️ **手机设置单（会话头 ⚙）** — 手机上没有控件条：会话头工具列（官方 utilities 席位，桌面自动隐藏）出现 ⚙，呼出底部抽屉——主题快切、功能开关全量（设置注册表单一事实源）、客户端模块诊断入口；诊断也可长按输入药丸直达。
- 🩺 **客户端模块诊断（设置中心「诊断」页签）** — 客户端引导逐模块容错，单模块装载失败只在此处留痕（典型：手机端文件预览「文件资源服务不可用」）：失败模块 + 错误原文、一键重试装载、复制诊断；手机长按输入药丸 / `#dsh-ctb-diag` / 设置抽屉直达。
- 🔔 **通知中心 & 轻提示音** — 铃铛带待交互/未读角标；置顶汇总、一键全标已读、三档提示音、历史回看。
- ⚙️ **设置中心** — ⚙ 呼出，页签式四页：偏好（主题/宽度/提示音）、功能开关（逐项启停、即时生效；**跨端同步**——逐键 last-write-wins 落宿主 `~/.dsh/titlebar-tools-prefs.json`，桌面 / 手机口径一致，桌面端口漂移也不再丢）、标题栏控件（显隐 + 排序）、诊断（客户端模块装载健康 + 重试）；一键恢复默认，命令面板常驻兜底。
- 🫥 **光标隐身** — 切换器打开时输入光标自动隐身，鼠标一动即现。
- 🗜️ **问答折叠（长消息预览 + 整轮收起 + 轮次概览）** — 长消息折叠为预览（输入看开头、回复看结论）；**收起结论 = 整轮过程收成一条「▸ N 个过程步骤」摘要条**（比结论预览矮），点摘要条或药丸展开整轮；展开 / 收起药丸一律悬停浮现；收起时锚点保持、点击处不跳屏；会话头一键全部折叠成一问一答概览；短消息零打扰，状态只存内存。
- ❤️ **服务器切换（换心不换皮，仅桌面版）** — 连接中心下半分区，一键把同一个窗口切到其他 DSH 实例：清单 + 预检 + 智能粘贴拆填；官方 webview 同窗内嵌、返回零重认证；**dsh-like-rdp**：多会话并发保活、信号延迟、会话切换器工具条；智能粘贴同时识别官方「远程连接」登录链接（…?token=…）。
- 🤝 **官方能力优先（official-first）** — 连接中心按运行时能力感知官方插件：官方「远程连接」在场且地址可达时临时二维码让位，官方缺席时本插件全套顶上（见下节）。

## 🤝 官方能力整合（远程连接 / LiveShare）

连接中心不做「二选一」，按**运行时能力**探测（`client.compat.js`，判定走官方同源信号、不比版本号）：

- **官方「远程连接」**（`@deepseek-ai/dsh-client-remote-connection`，DSH 0.3 随 Web bundle 挂载）：在场时手机访问半区顶部出现官方状态行——官方一次性二维码 / 配对批准入口在「设置 → 远程连接」。设置开关**「官方能力优先」**开启（默认）且官方通告地址可达（非回环，宿主半随 web-server 响应下发 `advertised.loopback`）时，临时 token 二维码卡自动收起，附「仍要临时链接」本会话展开钮；**内网转发（免管理员）、稳定收藏设备钥匙、授权接入门禁保留**——这些官方没有。官方缺席、通告地址回环（官方二维码自身不可用）、旧宿主半或关闭开关时，自动回到本插件全套。
- **LiveShare**（`@deepseek-ai/dsh-experimental-liveshare`，默认不启用）：未启用时零感知；主人页启用后经官方分享面板出链。**观看页**（官方中继 carrier 注入 `__DSH_LIVESHARE_VIEWER__`，与官方 client 同一判据）自动收起宿主本地能力——🌐 连接中心、「在手机打开 📱」、授权轮询与连接相关菜单 / 命令面板入口全部让位，阅读态 UI（Tab 条 / 大纲 / 问答折叠 / 快速切换器）保留。
- **主人页联动（LiveShare 启用后）**：🌐 连接按钮左缘紫调角标显示分享总数（20 秒低频轮询，未启用零开销）；连接中心官方状态行补「N 个分享进行中」；命令面板（Ctrl+Shift+P）出现「分享当前会话（LiveShare）」——best-effort 直连官方分享面板（按官方八语文案定位会话头分享按钮，找不到回退引导）；诊断页摘要与复制文本带 `compat:` 快照行（观看页 / 官方远程连接 / LiveShare 三态）。

## 功能总览

```mermaid
flowchart LR
    subgraph TABS["会话 Tab 条 · 三区模型"]
        R["⟳ 运行区"] --> U["● 完成区"] --> B["已读区 新→老"] --> D["⋯ 折叠"]
    end
    subgraph LOOP["任务闭环"]
        N["✅/❓ 系统通知"] -->|点击| J["dsh://open 唤窗<br/>直达会话"]
    end
    subgraph MOD["模块"]
        E["client.js 入口"] --> S1["styles"]
        E --> S2["chatwidth"]
    end
```

```mermaid
flowchart TD
    A["会话开跑"] -->|"进运行区末尾"| R["⟳ 运行区（入序稳定）"]
    R -->|跑完| U["● 完成区（入序稳定）"]
    U -->|点开看完| B["已读区头部（最新位）"]
    B -->|沉底/放不下| D["⋯ 折叠（候传区）"]
    B -->|再发一条| R
    D -->|⋯ 点开| B
```

```mermaid
sequenceDiagram
    participant M as 主 agent
    participant K as 子 agent
    participant U as 你
    M->>U: ✅ 完成 / ❓ 待交互（系统通知，可点击）
    K->>U: ✅ 子代理完成（聚合提示，被动）
    U->>U: 点击通知 → dsh://open 唤窗 + 直达会话
    Note over M,U: 无人陪伴的问题 10 分钟后放行 agent（timed 模式，preset 内配置）<br/>晚到的回答记入投影，下一轮可见
```

## 功能

1. **控件条**：标题栏右侧、WCO 按钮左边 `[🌐 连接中心（手机访问 / 换心）][左栏][右栏][主题][菜单][⚙设置][🔔通知中心]`，
   全员单色线性 SVG 图标，fixed + no-drag：
   - 左右栏切换 = VS Code 风格面板 SVG 图标（描边矩形 + 填充条，
     填充条亮度 = 栏可见性）；右栏走 `ctx.sidebarRight.toggleExpanded()`
     （与 Ctrl+Alt+B 同一命令路径），状态用 `isExpanded()` 查询；
   - 连接中心 = 单色地球图标，一个堆叠面板收编手机访问与服务器切换（见下两节）；
   - 主题 = 单色太阳/月亮图标，浅色 / 深色一键直切（跟随系统在 ⚙ 设置中心内）；
   - 菜单 = 单色汉堡图标，从按钮下方弹出（导航与一次性动作；设置类偏好收进 ⚙ 设置中心）；
   - 通知中心 = 控件条末位铃铛图标（紧邻窗口控制区），带待交互（橙）/ 待查看（绿）实时角标，
     聚合待交互问答/审批、运行中/待查看会话与最近通知历史，点击直达会话。
2. **聊天宽度（吸收自 dsh-chat-width）**：覆盖
   `[data-conversation-content]` 上的 `--dsh-chat-content-width`，
   五档（默认 / 1080 / 1200 / 1440 / 全宽），偏好存
   `localStorage['dsh.chatWidth.mode']`。四个入口：会话头 ⇔ 按钮
   （点击下一档、Shift+点击上一档）、设置 → 通用 → 聊天宽度行、
   ⚙ 设置中心「偏好 · 聊天宽度」、Ctrl+Shift+P 命令面板。
   集成面 `window.__dshChatWidth` 保持原 API。
3. **会话 Tab 条（三区模型）**：官方标题菜单右侧，
   `[运行区 ⟳][完成区 ●][已读区][⋯ 折叠区]`，主会话 tab（最多 6 字标题）：
   - **智能标签**：剥行首装饰、截到首个强标点再按字数截断（6 字满宽）；
   - **位置 = 状态机投影**：越靠右越旧。会话开跑 → 运行区末尾；
     跑完未读 → 完成区；点开看完 → 已读区头部；再发消息 → 回运行区。
     区内永不重排，切换会话只移动高亮；
   - **折叠区** = ⋯ 下拉：放不下的老年份已读会话沉在这里，
     点开即复活到已读区头部（候传区，不是垃圾桶）；
   - **分区显示开关**（工作区下拉「设置」组）：显示正在运行的 /
     显示未读的 / 显示已读的三区独立显隐——关闭的区不占条子（固定
     标签恒显、当前会话所在区保底单显）；隐藏的会话仍在 ⋯ 下拉与
     Ctrl+Tab 快速切换器里全量可切，开回来即还原（旧「隐藏已读」
     状态自动迁移）；「工作区色标」（标签低饱和顶条色）开关也住在
     同一「设置」组——自设置中心功能页迁入，注册表机制照旧；
   - 运行中 = 旋转图标；子代理在跑 = 虚线旋转；跑完未看 = 绿点；
     **完成已读不带图标**（位置让给文字）；
   - 每个 tab 一圈 1px 描边（color-mix 派生），当前会话 = 主题色描边；
   - 空间不足：运行+完成区统一缩字 6→1、按「完成区尾→运行区尾」省略
     （当前绝不省）；已读区仅在 ≥2 字舒适宽度时补位，从最老一侧裁剪；
   - 三条队列分别 localStorage 持久化；当前子代理会话临时插在其父
     tab 右侧，切走即回归只显父；
   - 有子代理的 tab 带 ▸（紧贴标题），点开列出全部子代理，
     名字取父会话 `subagentCatalog` 投影（未加载时后台
     `refreshProjections` 自动补齐）。
4. **⋯ 下拉**：全部主会话（当前 ✓、运行中/未读排前）+ 展开的子代理树
   + 「打开会话列表」入口；点击任意行即 `ctx.uiWorkspace.openSession()` 切换。
5. **侧栏状态圈行尾化**（官方 UI 微调）：左侧栏会话行的运行/完成状态圈
   从行首（与父级树图标抢对齐线）挪到行尾，树干对齐；时间戳/图钉让位。
   依赖官方构建哈希类名 `wnFoaW_*`，大版本更新后需复核。
6. **手机访问（连接中心上半分区）**：🌐 连接中心弹出的堆叠面板，上半为
   手机访问分区——紧凑横排：左 148px 二维码，右信息列（网络标题 / 提示 /
   掩码 URL / 操作行）。**令牌防泄密**：URL 屏显掩码（`?token=••••••`），
   「复制链接」按钮把**含令牌的完整 URL** 写入剪贴板（clipboard API，
   非安全上下文自动 execCommand 兜底，成功反馈「已复制 ✓」+ 轻提示备注
   「token 在软件重启后失效」——token 为进程级，软件重启即换新，旧链接
   打不开，届时重新复制 / 扫码；二维码里的链接同源同限）——完整链接
   只进剪贴板不上屏，防投屏 / 旁窥。分区顶部按
   `networks` 配置列出网络页签
   （WiFi / 蒲公英 / …，只有一个时自动隐藏），点击切换对应网络的二维码。
   手机**直连桌面宿主自身**——同一宿主、同一批实时会话，不再拉起独立的
   `dsh --profile web` 子进程（子进程方案会与桌面宿主抢会话单写者锁）。
   插件**内建用户态 TCP 转发**：普通进程监听配置的本机网络地址，转到
   宿主 webserver 的回环监听，全程无需管理员（netsh portproxy 才需要）。
   URL 经 `ctx.connection.authenticatedUrl()` 对 `http://<网络IP>:<端口>`
   签发进程 token。配套：profile `connection` 行 `trustedHosts` 放行该
   Host 头、`webserver` 行固定端口（见「手机访问网络配置」节）。
   链接模式两档，默认「⏱ 临时 token」（即拿即用，重启即失效，适合临时
   分享）：切「⭐ 稳定收藏」后二维码 / 链接指向免认证
   跳板 `/titlebar-tools/mobile-entry?key=…`（**每设备一把钥匙**：持久
   化于同一配置文件的 mobileKeys 数组，上限 16 台，旧版单钥匙首读原地
   迁移；**桌面壳下经 safeStorage 系统加密落盘**（非桌面壳退回明文 +
   0o600，设备清单首行显示存储形态 🔒/⚠️）；**闲置 30 天自动失效，每次
   成功使用自动续期**（清单显示剩余天数）；设备清单显示上次使用时间 /
   来源 IP，可单独吊销或全量重置；
   进程 token 由宿主半在跳转瞬间现取并以相对路径 302）。手机收藏该
   链接，软件重启后依然有效，免重新扫码 / 复制；错钥匙（403）、闲置
   失效（403）与限流（429）回手机友好引导页（固定文案，不回显请求
   细节）。**会话级
   「在手机打开」**：会话标签右键「在手机打开 📱」，链接与二维码追加
   `#dsh-open=<会话 id>` 深链，手机落地登录后自动打开该会话（稳定收藏
   经跳板 302 时 fragment 由浏览器按 RFC 7231 保留）。

7. **客户端模块诊断（设置中心「诊断」页签，client.modulesdiag.js）**：
   客户端引导对每个模块逐条容错——单个模块 import / 激活失败只记入
   entries failures，其余功能照常、页面无提示（「缺哪个模块哪个功能坏」
   查无此据；典型如手机端文件预览「文件资源服务不可用」= workspace-files
   的 client 半未装载，`file` 资源提供方缺位）。诊断页读 `ctx.modules`：
   - **摘要行**：✓ 模块全部就绪 N / ⚠ 模块未就绪 M / 同步中，附宿主
     release 版本与 rev 前 8 位；
   - **失败行**：模块 id + 错误消息（等宽字体、超长滚动）；
   - **重试装载**：`ctx.modules.entries.retry()` 按最新清单重试失败项，
     同步中禁用，状态订阅即时刷新；
   - **复制诊断**：纯文本事实集（release / rev / 失败 id+message），
     clipboard API + execCommand 兜底；
   - **入口**：桌面设置中心第四页签「诊断」（embed 挂 `.slist.diag`，功能
     开关只藏页签内容；外部 open() = 开设置中心并跳诊断页）；手机（控件
     条不挂载）**长按输入药丸 550ms**（轻震动、抑制一次 click）、会话头
     ⚙ 设置抽屉「诊断」行，或地址加 `#dsh-ctb-diag` 开独立模态（手机端
     为底部抽屉形态 / Esc / 点背板关闭）。`importError(id)` 补齐
     reconcile 之外的引导期失败。
8. **输入历史（↑↓ 翻页）**：输入框内 ↑↓ 默认移动光标（视觉行，折行正确）；
     到第一行再 ↑ = 上一条已发消息（光标落行首），到最后一行再 ↓ =
     下一条（落行尾），连按即链式回溯/返回，走到底还原草稿。修改召回内容即刻脱钩为新草稿（↑↓ 只暂存不覆盖，↓ 到底取回修改版），原样重发不产生重复条目。
     历史 = 发送捕获 + 每会话 localStorage 50 条；**跨端同步**：条目带
     时间戳经宿主路由 `GET/PUT /titlebar-tools/input-hist` 按会话懒拉 /
     防抖推（`~/.dsh/titlebar-tools-input-hist.json`），去重合并（同文本
     取大时间戳、按序截 50）——桌面打过的命令手机 ↑ 也翻得到；IME 组合与
     修饰键组合全放行。事后验证法：不拦截官方移动，光标没动
     才翻页——与官方行为零冲突；**官方弹层（斜杠命令 / @ 引用 /
     技能菜单）打开时 ↑↓ 归弹层导航，绝不翻页覆盖草稿**；
9. **任务完成通知 + 监控面板**：
   - 长任务跑完（非当前会话）→ 系统级通知（会话名，10 秒自灭），
     未读绿点轻脉冲提醒；☰ 菜单「通知」节可关；
   - ☰ → 导航 → 监控面板：右上悬浮任务台，实时列运行中/待查看会话
     （含子代理在跑的父），当前高亮，点行即切——并排监控的轻量形态。
10. **Ctrl+Tab 快速切换器**：按住 Ctrl 敲 Tab 弹出会话列表（三区序 +
     状态图标 + 工作区后缀），高亮停在当前会话；Tab（Shift 反向）或
     ↑↓ 移动（无需按住 Ctrl）；松开 Ctrl：动过 → 切走，没动过 →
     列表留驻继续浏览；直接打字即模糊过滤（拼音全拼/首字母/原文，
     「zj / 总结 / 总下 / zongjie」皆命中，数据块 client.pinyin.js），
     查询框常驻并自动聚焦（IME 中文原生支持）；面板顶部常显当前工作区名；
     Enter 立即确认，Esc 取消；子代理按父位计；
11. **工作区按钮（标签条最前）**：常显当前工作区名，点击下拉列出本区
     会话（✓ 当前 / 🔵 运行中 / 🟢 未读），点行即切——侧栏隐藏时的定位锚；
12. **问答折叠（长消息预览 + 轮次概览，client.chatfold.js）**：
      逐条：内容高度超过 300px 的用户输入（含追问）与 AI 结论文本行自动
      获得「收起 ▴ / 展开全部 ▾」预览框（折叠后保留 132px 预览 + 底部
      渐隐；用户输入预览开头部分，AI 回复只折叠 `group-part=response` 的
      结论文本行——工具调用与推理过程归官方 turn-process 折叠管，不重复
      折叠；折叠目标取 slot 锚点内第一个真实布局盒，锚点本身是官方
      `display:contents` 包装压不住）；流式输出中的回复跳过、流结束自动
      补挂。一键：会话头「折叠 / 展开」按钮（紧邻聊天宽度）**全部折叠 =
      轮次概览**——每轮（按 `data-chat-turn` 分组）只留「用户行 + 最后一条结论
      文本行」两张「收起为预览」样式的预览卡（132px + 渐隐 + 药丸，整行
      点击展开该轮，展开轮悬停「收起该轮 ▴」；短消息（不足一屏预览）
      完全不折叠、无任何 UI），其余步骤文本 / 工具过程行
      整体隐藏；不预展开任何轮次，运行中 / 待交互的会话动态保持最新一轮
      展开；大纲点击条目先展开再
      定位（`window.__dshChatFold.revealTurn` 集成面）；☰ 菜单「问答折叠」
      节与 Ctrl+Shift+P 命令面板同款入口；折叠状态仅存内存（会话 id +
      anchor-key / 轮次号），重启应用 / 重载页面恢复全部展开。
 13. **服务器切换 · 换心不换皮（client.serverswitch.js + serverswitch.js）**：
     连接中心下半分区弹出服务器面板（仅桌面版；web / PWA 分区整体不出现）——
     首项固定「本机（当前实例）」（宿主 token
     自动签发，全程免 key），下面是自定义清单：
     - **清单管理**：表单顶部「智能识别区」整段粘贴任意文字（分享 URL /
       裸 `IP:端口` / 含 key 的零散文本），自动拆出地址、端口与 key 落进
       各字段，名称按 host 预填；名称 / key 来源（手动粘贴 / 本机日志
       文件）/ 日志路径与提取正则可编辑；导入 / 导出 JSON（多机同步）；
       持久化于 `~/.dsh/server-switcher.json`；
     - **连通性预检**：面板打开即并行预检每行（✓ 32ms / ✗ key 失效 /
       ✗ 网络不通……），点击行先预检再切换，5s 超时，不白屏；
     - **key 缓存与补录**：粘贴过的 token 持久化保存（打码显示前 6 位），
       重启后自动复用；预检 401 → 行内输入框现场更新（支持粘贴完整分享
       URL 自动提取 token），保存即自动重连；`logfile` 型条目每次预检
       重读日志文件取**最后一次**匹配——实例重启换 token 后自动拿到新 key；
     - **切换 = 官方 webview 租约同窗内嵌（仅桌面版）**：桌面壳主进程的
       `will-navigate` 守卫会把跨源整页导航外抛给系统浏览器，整页导航
       在桌面窗口走不通——改走官方「侧栏浏览器」同款通道
       （`dshDesktop.browser.acquire` → `<webview>` → `loadURL`），目标实例
       在同一窗口原生运行；外层本机页面全程存活，点顶部
       「❤ \<实例\> · 返回本机」胶囊关层即回家（零重新认证），胶囊 ❤
       小按钮可远程之上再开面板连切；全窗 webview 上方补 10px 拖拽条，
       窗口照常拖动；内嵌分区拒绝通知与下载（官方侧栏浏览器同等限制）；
     - **仅桌面版**：web / PWA 不提供本功能（连接中心的服务器分区 /
       ☰ 菜单 / 命令面板入口均不出现，`init` 无 `dshDesktop` 桥直接不装配）——
       整页导航在浏览器里只是普通跳页，撑不起「同一窗口换心」；
       `location.assign` 与 hash 回程逻辑仅作兜底保留；
     - **返回 = 关层**：内嵌层顶部常驻「❤ 已连接 xxx · 返回本机」胶囊，
       点击关掉 webview 层即回家——外层本机页面全程存活，零重新认证；
       胶囊按住可拖拽换位（4px 位移阈值区分点按，不误触返回），位置
       记忆于 localStorage——整层重建后沿用，拖动 / 落位钳制在视口内，
       窗口缩放自动收回；切走远程或点「本机」行返回时，整个连接中心
       （含二维码分区）一并关闭，不会浮在内嵌层上；
     - **类 RDP（dsh-like-rdp）多会话工作流**：胶囊 = 会话切换器工具条
       ——[⠿ 抓手][📶 4 格信号延迟（约每 5s 重测，断连 ✕，aria-hidden
       不扰读屏）][🏠 本机][❤ 远程A ×][❤ 远程B ×][⇄]，点谁切谁、当前
       视图高亮一目了然；多 WebView 并发连接**后台保活**（点「🏠 本机」
       回本机不清场，远程会话照常在跑，随时点段秒切回来），每段 × 独立
       断开，⇄ 快切菜单直达其他已配置服务器（webview 区域垫薄纱接住
       点击即关，Esc 同；底部保留完整面板入口）——像 mstsc 一样管理
       多台「远程机器」，但本机页面全程保活、切换零重认证；
       面板开在内嵌层之上时自动加模态背板，点击 webview 区域也能
       关闭面板；远程实例若也装本插件，其内部再跳转时胶囊标签跟随
       guest 实际地址；
     - 宿主半路由（`serverswitch.js`）：`GET/PUT /titlebar-tools/`
       `server-switcher`（清单）、`…/resolve`（最终跳转 URL）、
       `…/preflight`（预检）、`…/export`（导出附件），全部经
       `connection.requestRejection` 认证守卫，token 不落日志。

## ❤️ 服务器切换交互图

```mermaid
sequenceDiagram
    participant U as 用户（桌面窗口）
    participant P as 插件（本机实例）
    participant T as 目标实例
    U->>P: 点击 🌐 连接中心（服务器分区）
    P->>P: 打开面板 · 并行预检各行（5s 超时）
    U->>P: 点击目标行
    alt 预检 ✓（200/303）
        P->>U: webview 租约同窗内嵌 loadURL(?token=x)（仅桌面版）
    else 401（key 失效）
        P->>U: 行内输入框 → 粘贴新 key/分享 URL → 保存 → 自动重连
    else 超时/拒绝
        P->>U: 「网络不通——检查 VPN / 实例」不白屏
    end
    Note over U,T: 外层本机页面全程存活，「返回本机」胶囊 = 关层
    U->>T: 在目标实例上正常操作（第一方 cookie，同一套 UI）
    U->>P: 点「返回」胶囊关层回家，无感恢复
```

## ⚙️ 设置中心：偏好与功能开关

设置中心（控件条右端 ⚙ / Ctrl+Shift+P / ☰ 菜单）顶部页签切换三页：

| 分区 | 内容 | 存储 |
|---|---|---|
| 偏好 | 主题 / 聊天宽度 / 提示音当前值（单选） | 官方主题存储 / `dsh.chatWidth.mode` / `dsh-ctb-sound` |
| 功能开关 | 逐项启停插件功能，即时生效 | `dsh-ctb-features`（只存关闭集） |
| 标题栏控件 | 控件显隐 + ↑↓ 排序 | `dsh-ctb-strip` |

分工原则：☰ 菜单只放导航与一次性动作；所有持久化设置（偏好值 + 功能
开关 + 控件显隐排序）都在 ⚙ 设置中心。就地快捷按钮保留——标题栏主题
按钮、会话头宽度按钮、通知中心里的提示音按钮仍可直切，与设置中心双向
同步；「恢复默认」把偏好（主题回跟随系统、宽度回默认、提示音回仅待
交互）、功能开关与标题栏控件一并复位。

可开关的功能（按注册表分组）：

| 分组 | 功能 |
|---|---|
| 界面 | 标题栏控件条 · 会话 Tab 条 · 工作区按钮 · 对话轮次大纲 · 工作区折叠按钮 · 侧栏状态圈行尾化 · 窗口标题同步 |
| 交互 | Ctrl+Tab 快速切换器 · Prompt 片段库 · 输入历史与草稿 |
| 功能 | 聊天宽度 · 通知中心 · 会话快照导出 · 问答折叠 · 服务器切换（换心） · 移动端沉浸阅读（刷新生效） |

设计要点：

- **即时生效**：开 / 关在当前窗口立即落地（DOM 显隐、菜单 / 命令面板 /
  热键入口联动），无需刷新；唯一例外是「移动端沉浸阅读」（启动期判定，
  面板中标注「刷新生效」，改动后标签变「点击刷新」）；
- **档位不丢**：聊天宽度关闭只是撤销宽度覆盖（回到原生行为），存储的
  档位偏好保留，重新开启即恢复；
- **旧设置自动迁移**：v1.3 的 `dsh-ctb-notify` / `dsh-ctb-wscolor`
  散键一次性收编进 `dsh-ctb-features`，无需手工处理；
- **绝不锁死**：命令面板（Ctrl+Shift+P）与设置中心本身不提供开关，
  就算把界面类功能全关，仍能随时找回；存储损坏时回退全默认；
- **依赖级联**：工作区按钮依赖 Tab 条——Tab 条关闭时按钮一并消失，
  但自身开关状态保留，重开 Tab 条即恢复。

## Ctrl+Tab 快速切换器交互图

```mermaid
flowchart TD
    A["Ctrl+Tab 按住Ctrl敲Tab"] --> B["列表弹出<br/>焦点 = 当前 tab"]
    B -->|"没动过就松 Ctrl"| C["列表留驻<br/>继续浏览"]
    B -->|"Tab / Shift+Tab / ↑↓"| D["焦点移动<br/>无需按住 Ctrl"]
    C -->|"Tab / ↑↓"| D
    B -->|"直接打字"| G["即时过滤<br/>拼音 / 首字母 / 原文"]
    C -->|"直接打字"| G
    G -->|"继续打字 / Backspace 删词"| G
    G -->|"删空查询"| C
    G -->|"Tab / ↑↓（过滤结果内走位）"| D
    D -->|"松开 Ctrl（动过）"| E["切走 ✓"]
    D -->|"Enter"| E
    B -->|"Esc / 点背景"| F["取消关闭"]
    C -->|"Esc"| F
    G -->|"Esc"| F
```

过滤匹配一词四路：

| 输入 | 命中方式 | 示例（帮我总结一下） |
|---|---|---|
| `zj` | 首字母子序列 | **z**ong **j**ie |
| `zongjie` | 全拼连续 / 子序列 | zong + jie |
| `总结` | 原文连续 | 直接包含 |
| `总下` | 原文字序列 | 总…下（跳字有序） |

英文标题与工作区名同样参与匹配；查询框常驻并自动聚焦，原生支持中文 IME 与 ASCII 直接输入。

## 建议搭配：ask_user_question timed 模式

本插件的 ❓ 待交互通知与 DSH 官方的 `tool-ask-user` timed 模式是天生一对。
默认（legacy）模式下问题会无限阻塞会话；开启 timed 后，无人陪伴的问题
在超时后放行 agent 继续独立工作（Turn 不中止、问题保持可回答、晚到的
回答记入投影，agent 下一轮可见；用户打开问题卡时倒计时自动暂停）。

在 profile 的 `cordis.patch.yml` 加一行插件配置：

```yaml
- id: tool-ask-user
  name: "@deepseek-ai/dsh-tool-ask-user"
  config:
    mode: timed
    timeout: 300   # 秒；-1 = 无限等；模型可在单次调用自行覆盖
```

注意：仅对配置生效后**新建的会话**生效（老会话的工具绑定是启动时锁定的）。

## 手机访问网络配置

手机直连桌面宿主自身，只需一处配套（一次，无管理员要求）：

1. **固定宿主端口**：profile `cordis.patch.yml` 覆盖 `webserver` 行
   （`host: 127.0.0.1`、`port: 3080`，桌面版默认是随机端口）。

`trustedHosts` 不再是必需项：转发器会把手机拨打的 `Host`/`Origin` 头
规范为回环授权（仅当它等于本转发器自己的地址，外来域名照原样交给宿主
信任墙拒绝），WiFi/VPN IP 怎么变都无需维护 profile。旧配置里的
`trustedHosts` 条目保留作兜底也无妨。

端口转发由插件内建（用户态 HTTP 反向代理，随宿主启停），不需要 netsh。
若 Windows 防火墙拦截了手机入站（表现为手机打不开、电脑端正常），
才需要一次管理员放行：

```powershell
netsh advfirewall firewall add rule name="DSH Desktop Phone" dir=in action=allow protocol=TCP localport=3080
```

网络清单从 `~/.dsh/titlebar-tools-web.json` 的 `networks` 键读取，
每项 `{ "label": "显示名", "port": 3080, "ip": "…", "ifname": "…" }`：
每个键都是面板里的一个切换页签（键名任意，不限于 lan/pgy）。
**IP 全自动解析，网络变化后零维护**，解析顺序：

1. `ifname` 指定适配器的当前地址（换 IP 不换适配器时直接命中，最稳）；
2. 配置里的 `ip` 仍在本机（此时记下它的适配器名，供下次跟踪）；
3. 按条目类别探测当前地址——key/label 含 `pgy`/`vpn`/`蒲公英` 或历史
   `ip` 落在 172.16/12 的视为 VPN 类（优先同 /24 子网），其余视为 LAN 类
   （排除 VPN / 链路本地 / CGNAT / TUN fake-ip 段）。

解析结果会把 `ip`/`ifname` 自动写回配置文件，文件始终反映真实现状，
也可手工预填。未配置文件时自动探测 LAN 作为 `lan`。示例：

```json
{
  "networks": {
    "lan": { "label": "WiFi", "ifname": "WLAN", "ip": "192.168.1.100", "port": 3080 },
    "pgy": { "label": "蒲公英", "ifname": "OrayBoxVpnEnt", "ip": "172.16.10.10", "port": 3081 }
  }
}
```

适配器断开（如 VPN 未连）时对应页签提示稍后自动恢复，联网即好，
无需改任何配置。

## 开发备注（热重载机制）

运行时（dsh-client-modules）的插件 revision **只由入口 `client.js` 的 mtime/ctime/size 派生**，
不对内容求哈希；chunk（如 `client.styles.js`）的 URL 是 `?rev=<entry版本>`，其 body 在
Host 内存中首次 GET 后永久缓存。因此：

> [!WARNING]
> **只改 `client.styles.js` / `client.pinyin.js` 而不动 `client.js`，改动永远不会被加载**
> （entry revision 不变 → chunk URL 不变 → Host 吐内存旧 body）。改完 chunk 必须同时
> touch `client.js`。只改 `package.json` 也要等条目重启才生效。

## 代码结构

```
index.js                    宿主半：web-server 路由、网络自动解析、用户态 HTTP 反向代理与二维码生成；装配 serverswitch.js
serverswitch.js             宿主半：服务器切换——清单 CRUD/token 解析(host/logfile/manual)/预检/导出路由
client.js                   客户端入口：inject 声明 + async apply 装配（控件条/Tab/工作区/通知/监控/输入历史/快速切换器/服务器切换）
client.styles.js            样式模块：全部 CSS 字符串（纯数据）
client.settings.js          设置模块：功能开关注册表 + localStorage 持久化 + 订阅广播 + 跨端同步（逐键 LWW 落宿主）
client.history.js           输入历史模块：↑↓ 召回 + 草稿 + 跨端同步（按会话去重合并落宿主；草稿端本地）
client.chatwidth.js         聊天宽度模块：模式表 + API + 官方槽位组件（自包含）
client.quickswitch.js       Ctrl+Tab 快速切换器模块：面板 UI、键盘导航与实时过滤
client.chatfold.js          问答折叠模块：轮次概览（每轮收成「收起为预览」卡）+ 一键全部折叠/展开（内存态）
client.transcript.js        转录采集引擎：官方聊天 DOM → 规范化行 → 按轮分组（大纲/导出/复制/问答折叠共用）
client.serverswitch.js      服务器切换模块：❤️ 按钮、面板（清单/预检徽标/key 补录/导入导出）、返回胶囊
client.pinyin.js            拼音数据模块：Ctrl+Tab 快速切换器全拼/首字母匹配
client.gestures.js          移动端边缘滑动手势：左右缘滑动开合侧栏 + 中部快甩直开（仅触屏窄屏）
client.modulesdiag.js       客户端模块诊断：设置中心「诊断」页签（失败模块 + 一键重试），手机长按输入药丸 / #dsh-ctb-diag / 设置抽屉
client.wsfold.js            工作区折叠按钮：左栏「工作区」标题行搜索钮左侧注入「折叠」钮，一键收起全部分组 / 再点恢复（VS Code 式）
test/forwarder.mjs          转发器/解析策略独立测试（node 直接运行，npm test 一并执行）
test/settings.mjs           设置模块独立测试（默认值/持久化/广播/迁移/级联/reset，npm test 一并执行）
test/serverswitch.mjs       服务器切换宿主半独立测试（token 提取/条目规范化/预检分类/清单读写，npm test 一并执行）
test/modulesdiag.mjs        模块诊断纯函数测试（摘要/去重/importError 补齐/容错/诊断文本，npm test 一并执行）
qrcode-vendor.cjs           本地 vendor 的 qrcode-generator（MIT）
icon.svg                    插件图标
locale/{en,zh}.json         中英文国际化文案
.github/workflows/ci.yml    GitHub Actions 语法检查工作流
```

模块经官方 chunk 通道装载（`await require.async('./client.xxx.js')`），
文件名受加载器 `CLIENT_CHUNK` 约束：扁平、包根目录、`client.*.js` 命名。
同步 `require('./x')` 不支持相对路径——这是平台约束，不是风格选择。

## 浏览器 / PWA 模式（v1.2.0+）

- **普通浏览器**（宽 >700px、非触屏）：插件给 `<html>` 补上
  `data-windows-titlebar` 语义并发布 40px 高度——官方布局自动让出顶带、
  侧栏开关上移入顶带，控件条 / Tab 条 / 工作区按钮 / 通知中心 / 监控
  面板 / 命令面板全部落位，与桌面版同构；
- **快捷键**：浏览器把 Ctrl+Tab 留给切标签页，快速切换器用 `Ctrl+`` `
  唤出（桌面壳仍为 Ctrl+Tab）；面板内 Tab/↑↓/Enter/Esc 导航一致；
- **通知**：浏览器内点击通知只做页内切会话（`dsh://open` 唤窗仅桌面）；
  首次打开 ☰ 菜单时顺手申请通知权限（浏览器要求用户手势）；
- **安装成 PWA**：浏览器地址栏「安装应用 / 创建快捷方式 → 作为窗口打开」。
  客户端半已动态注入 manifest（`display_override` 优先
  window-controls-overlay，宿主半 `/titlebar-tools/manifest.webmanifest`
  提供），安装出的 PWA 窗口把标题栏区域交给页面——控件条与标签条直接
  落在 PWA 标题栏上，空白处可拖拽移动窗口；
- **F11 全屏**：自建顶带随官方全屏语义一起隐藏。

## 已知限制

- 桌面版 WCO 标题栏对齐为 Windows 专属；macOS 桌面壳不支持（布局自成
  一体）。窄窗口（≤700px）与触屏设备不接管顶带：控件条与 Tab 条自动
  隐藏，手机继续走移动沉浸阅读。
- 移动端边缘滑动与系统手势共存：屏幕最外沿约 18px 留给鸿蒙 / 安卓的
  边缘返回与浏览器历史侧滑（从最外沿起滑不会开关侧栏），18–88px 内
  起手才触发；平板（宽 >768px）与非触屏不启用。
- PWA 冷启动的直达性受宿主认证影响：manifest 的 `start_url` 已注入安装
  时的站内路径，但会话 cookie 过期后需重新从宿主获取带 token 的地址
  打开一次。
- 宿主半改动（index.js）不热更：改完 touch profile 的 `cordis.patch.yml`
  触发 Loader 重载；client.js 热更约 0.5-1s。
- 服务器切换的桌面壳内嵌走 webview 租约分区（官方 `DesktopBrowserGuests`）：
  分区拒绝全部权限请求并取消下载——内嵌中的远程实例无系统通知、下载被
  拦截（与官方侧栏浏览器同等限制）；远程实例的账号登录等弹窗流程如受限，
  点「返回本机」后在系统浏览器打开该实例操作。
- 手机访问的地址由适配器跟踪 + 类别探测自动维护（结果写回
  `titlebar-tools-web.json`）；适配器整体更名/更换时才需要手工改一次
  `ifname`（或删掉该字段走自动探测）。

## 版本

变更记录见 [CHANGELOG.md](CHANGELOG.md)。

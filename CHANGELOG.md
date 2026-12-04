# Changelog

本项目所有重要变更记录于此。格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [1.4.0] - 2026-12-04

### 新增

- **设置中心功能开关**：⚙ 设置中心升级为两区——上半「功能开关」逐项启停
  插件全部功能，自由组合工作台形态；下半保留标题栏控件显隐 + 排序。
  可开关功能按三组登记：界面（标题栏控件条 / 会话 Tab 条 / 工作区按钮 /
  对话轮次大纲 / 侧栏状态圈行尾化 / 窗口标题同步 / 标签工作区色标）、
  交互（Ctrl+Tab 快速切换器 / Prompt 片段库 / 输入历史与草稿）、
  功能（聊天宽度 / 通知中心 / 会话快照导出 / 移动端沉浸阅读）。
  - 新增设置模块 `client.settings.js`：功能注册表 + localStorage 持久化
    （`dsh-ctb-features`，只存关闭集，未知 id 前向兼容）+ 订阅广播；
  - **绝大多数开关即时生效**：client.js 中央应用器联动 DOM 显隐、菜单 /
    命令面板 / 热键入口过滤，chunk 模块守卫（快速切换器唤出键、输入
    历史翻页、聊天宽度覆盖、监控面板收起）；唯一例外「移动端沉浸阅读」
    启动期判定，面板标注「刷新生效」，改动后标签变「点击刷新」；
  - 聊天宽度关闭 = 撤销宽度覆盖回原生行为，存储档位保留，重开即恢复；
  - 旧散键 `dsh-ctb-notify` / `dsh-ctb-wscolor` 一次性迁移收编，
    ☰ 菜单与命令面板的对应开关项改走设置模块；
  - 防锁死：命令面板（Ctrl+Shift+P）与设置中心本身不进开关列表
    （常驻兜底），存储损坏时回退全默认；工作区按钮依赖 Tab 条级联；
  - 新增 `test/settings.mjs` 独立测试（默认值 / 持久化 / 广播 / 脏数据
    回退 / 旧键迁移 / requires 级联 / reset），`npm test` 一并执行。

## [1.3.0] - 2026-12-04

### 新增

- **设置中心（标题栏控件显隐 / 排序）**：控件条右端新增 ⚙ 按钮，弹层里逐项
  勾选哪些控件显示在标题栏（侧栏 / 手机访问 / 主题 / 菜单 / 通知 / 设置本身
  都可选），↑↓ 调整顺序，「恢复默认」一键还原；配置存 localStorage
  （`dsh-ctb-strip`），跨会话生效。☰ 菜单「导航」节与 Ctrl+Shift+P 命令面板
  同步注册入口——把 ⚙ / ☰ 全隐藏了也能从命令面板找回；配置无效时回退全量
  默认，控件条不会被锁死。
- **Ctrl+`（反引号）升级为全模式快速切换器等效键**：原先仅浏览器 / PWA 响应，
  现在桌面壳同样生效——web 与 desktop 混用时只记一把键；☰ 菜单「导航」与
  Ctrl+Shift+P 命令面板新增「快速切换器」入口（浏览器把 Ctrl+Tab 留给切
  标签页时也能发现并唤起），切换器状态行按当前模式提示正确按键。
- **标签右键存档会话**：右键标签新增「存档会话」，走官方 workspaces 服务
  （`archiveSession`）；运行中的会话额外提供「停止运行并存档」，普通存档被
  官方以 `workspace/session-active` 拒绝时给出提示；存档后标签自动消失
  （标签条本就过滤归档会话，当前会话例外），恢复走官方侧栏的存档区。

## [1.2.0] - 2026-12-04

### 新增

- **浏览器 / PWA 接入（原先仅 Windows 桌面版）**：运行模式三级判定
  `desktop / wco / web`（`html[data-ctb-mode]` 落标，`window.__dshCtbMode`
  全局可读）：
  - **web（普通浏览器）**：识别到没有桌面壳标记时，给 `<html>` 补上
    `data-windows-titlebar` 语义并发布 40px 高度变量——官方布局自动让出
    顶带、侧栏开关上移入顶带，极客台控件条 / 会话 Tab 条 / 工作区按钮 /
    通知中心 / 监控面板 / 命令面板等全部功能在浏览器里原样落位
    （顶部自建 title 栏）；
  - **wco（PWA 桌面窗口）**：检测 `navigator.windowControlsOverlay` 与
    `(display-mode: window-controls-overlay)`，控件条与标签条按
    `env(titlebar-area-*)` 定位进 PWA 标题栏区域，空白处可拖拽移动窗口；
  - **PWA 安装通路**：宿主半新增 `GET /titlebar-tools/manifest.webmanifest`
    （`display_override` 优先 window-controls-overlay，`?start=` 注入站内
    起始路径）与 `GET /titlebar-tools/icon.svg`；客户端半在浏览器/PWA
    模式动态注入 `<link rel="manifest">`，浏览器「安装应用」即得 WCO 窗口；
  - **快捷键适配**：普通浏览器把 Ctrl+Tab 留给切标签页（页面收不到
    keydown），快速切换器补 `Ctrl+`` ` 等效唤出键（面板内 Tab/↑↓/Enter/Esc
    导航不变）；
  - **通知适配**：浏览器内通知点击只做页内切会话 + `window.focus`
    （`dsh://open` 唤窗仅桌面模式触发，不抢桌面窗口焦点）；首次打开 ☰
    菜单时顺手申请通知权限（浏览器要求用户手势，桌面无感）；
  - **Tab 条浏览器锚定**：无官方 Windows 菜单锚点时，左缘贴主内容区
    （侧栏展开 +16px 越过卡片圆角 / 收起贴 `--dsh-windows-menu-start`），
    右缘由 CSS 按模式预留（web 252px / wco 跟随 titlebar 区域）；
  - **F11 全屏**：自建顶带随官方全屏语义一起隐藏（沉浸阅读）；
  - **不接管范围**：macOS 桌面壳（`data-platform=darwin`）、窄屏
    （≤700px）与触屏设备维持原状——手机继续走移动沉浸阅读，不抢顶带。

### 变更

- `client.js` 主 `ctx.effect` 的 `data-windows-titlebar` 硬守卫升级为
  三级模式判定：桌面路径行为不变（守卫、布局、锚点、`dsh://` 全一致），
  HMR/卸载时还原自建语义，避免热重载残留。

## [1.1.0] - 2026-12-03

### 变更

- **手机访问 IP 全自动解析，网络变化零维护**：网络清单
  `~/.dsh/titlebar-tools-web.json` 每项的 `ip` 变为提示值，新增 `ifname`
  （适配器名）跟踪，解析顺序：① 适配器当前地址（换 IP 不换适配器直接命中）；
  ② 配置 `ip` 仍在本机；③ 按条目类别探测（key/label 含 pgy/vpn/蒲公英或
  历史 `ip` 落在 172.16/12 → VPN 类，优先同 /24 子网；其余 → LAN 类，
  排除 VPN / 链路本地 / CGNAT / TUN fake-ip 段）。解析结果自动写回配置
  文件；适配器断开时页签提示稍后自动恢复，不再要求手工改配置。
- **内建转发由裸 TCP 管道升级为 HTTP 反向代理**：把手机拨打的
  `Host`/`Origin` 头（仅当等于本转发器自己的地址）规范为回环授权，
  connection 的 Host 栅栏与 cookie audience 均以 Host 为准，两侧一致即
  天然可信——profile 的 `trustedHosts` 不再需要随 IP 变化维护。外来
  Host/Origin 原样透传交给宿主栅栏拒绝（403），防 DNS rebinding 语义
  不变；WebSocket 等升级请求改写请求头后按原始字节双向转接。

### 新增

- `test/forwarder.mjs`：转发器（GET / POST 大 body 流式 / WebSocket
  升级 / 外来 Host 透传）与网络解析策略的独立测试，`npm test` 一并执行。

### 修复

- **移动端沉浸阅读的顶栏从未隐藏**：顶栏锚定误用 `scrollBody.previousElementSibling`，
  而真实 DOM 里 scrollBody 与 header 之间隔着两层布局隐形包裹——hero.frame 占位
  输出（brand-official PixelWhale）和插槽运行时（dsh-client-ui-renderer）为每个
  插槽输出包的 `div[data-slot=<name>]`（ANCHOR_STYLE = display:contents，DevTools
  里极难察觉）——active 阶段取到 null，顶栏从未 overlay 化、从未滑走。改为沿
  `[data-conversation-content]` 逐级上爬（≤3 层），优先取
  `[data-slot=conversation.header]` 包裹层内的 header，回退只认本体是 HEADER 的
  前置兄弟（绝不误中 whale canvas 与右栏/侧栏里的无关 header），并用
  ResizeObserver 跟踪顶栏高度（标签换行 / 会话打开时同步让位量）。
- **沉浸时真正腾出空间**：顶栏滑走的同时 scrollBody 的 padding-top 沿同一曲线
  收到 0，正文与顶栏同步上移补位（此前 padding 常驻，顶栏藏了也只剩空白带）。
- **换挡回摆与回底按钮错位**：padding 收放引发的 scrollTop 钳制不再回灌方向
  判定（换挡后 280ms 抑制窗口）；输入卡收起期间回底按钮改让位 44px 药丸
  （临时压低 `--dsh-composer-height`，恢复时按座位实测高度回写）。

## [1.0.1] - 2026-12-02

### 变更

- **移除标题栏 32 ↔ 44px 高度切换**（回归原生 40px，功能已删）；
- **手机访问改为同宿主直连**：📶 / 🌼 不再拉起独立的 `dsh --profile web`
  子进程（避免与桌面宿主抢会话单写者锁），改为对桌面宿主自身签发带
  token 的 URL（`connection.authenticatedUrl`）。配套：profile 固定
  webserver 端口 + `trustedHosts` 放行；**内建用户态 TCP 转发**（监听
  配置网络地址 → 宿主回环监听，替代需要管理员的 netsh portproxy）；
  面板打开时自检转发监听，「停止服务」按钮改为「关闭」；标题栏只保留一个
  📶 按钮（去掉 🌼），网络（WiFi / 蒲公英 / …）在面板顶部以页签切换，
  键名不再限于 lan/pgy。

### 新增

- **工作区按钮（标签条最前）**：常显当前工作区名（侧栏隐藏时的定位锚），
  点击下拉切换会话（✓ 当前、🔵 运行中、🟢 未读）；下拉重做为**双列级联**——
  左列工作区列表、右列选中区的会话，打开时双双勾选当前区；按钮固定宽 +
  四格图标，区名长短绝不挤压后面的标签；空白会话不再列出；
- **输入历史（↑↓ 翻页）**
  - ↑↓ 默认移动光标（视觉行，折行正确）；到第一行再 ↑ = 召回上一条已发
    消息（光标落行首），到最后一行再 ↓ = 下一条（落行尾），↓ 到底还原草稿；
  - 事后验证法：不拦截官方移动，光标没动才翻页——与官方行为零冲突；
  - 修改召回内容即刻脱钩为新草稿（↑↓ 只暂存不覆盖），原样重发不产生重复条目；
  - 每会话 localStorage 保存 50 条，重启存活；
- **Ctrl+Tab 快速切换器（浏览器式）**
  - 弹出会话列表：三区序（运行区 → 完成区 → 已读区 新→老 → 折叠在列）、
    状态图标（运行 / 子代理运行 / 未读）、工作区后缀；
  - 高亮停在当前会话；松开 Ctrl：动过 → 切走，没动过 → 列表留驻继续浏览
    （绝不误切）；
  - Tab（Shift 反向）/ ↑↓ 移动（无需按住 Ctrl）；
  - **打字即模糊过滤**：拼音全拼 / 首字母 / 原文，一词四路
    （`zj` / `zongjie` / `总结` / `总下` 皆命中），Backspace 删词，
    🔍 唤出输入框可 IME 中文；
  - 面板顶部常显当前工作区名（侧栏隐藏时定位）；
  - 键盘唤出时光标隐身，动鼠标才现身；浅色 / 暗色主题自适应；
  - 新增 `client.pinyin.js` 纯数据块（CJK 20992 字 + 410 音节，base36 压缩
    64.8 KB，缺库自动降级为仅原文匹配）。

### 修复

- 切换器打字漏进聊天输入框（中文 IME 组合输入绕过 ASCII 捕获）——查询
  输入框改为常驻 + 打开即自动聚焦（IME 原生组合），关闭时焦点还给聊天框；
- 空输入框无法 ↑ 翻历史（无文本节点时视为光标在首行）；
- 开场 Tab 长按的键盘自动重复导致高亮自行漂移（首次松开 Tab 前的重复一律忽略）；
- 插件热重载后的幽灵双实例监听（实例去重旗）。

## [1.0.0] - 2026-11-30

首个公开版。

- 标题栏高度压缩：32px ↔ 44px 两档（原版固定 40px）；
- 右侧控件条（SVG 面板图标、右栏 = Ctrl+Alt+B 路径）+ ☰ 菜单；
- 聊天宽度调节（吸收自 dsh-chat-width）；
- 会话 Tab 条：三区模型 v4（运行 / 完成 / 已读 新→老 + ⋯ 折叠），全区模型
  （跨工作区会话入列），运行 / 未读 / 子代理虚线 spinner，▸ 子代理树、
  子代理真名解析，右键重命名；
- ⋯ 全量下拉（当前 ✓、运行中 / 未读排前 + 子代理树）；
- 侧栏状态圈行尾化；
- 任务完成通知 + 监控面板；
- 手机访问 QR（局域网 / 蒲公英，网络配置化 + 自动探测）；
- 模块化架构（`client.styles.js` / `client.chatwidth.js` 按需加载）；
- MIT 开源。

[1.0.1]: https://github.com/heartacker/dsh-geek-workbench-ui/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/heartacker/dsh-geek-workbench-ui/releases/tag/v1.0.0

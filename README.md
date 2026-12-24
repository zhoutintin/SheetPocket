# SheetPocket

**表格，就在手边。** 一个极简、干净、完全在本机运行的 Windows Excel 工作区。

![SheetPocket 工作区](docs/screenshots/workspace-overview.png)

## 安装

Windows 10 / 11 x64 安装包：

**[SheetPocket-Setup-1.0.0.exe](release-final/SheetPocket-Setup-1.0.0.exe)**

双击即可安装（当前用户，不需要管理员权限），完成后可直接启动。安装目录默认是
`%LOCALAPPDATA%\Programs\SheetPocket`，并提供开始菜单和桌面快捷方式。卸载请使用 Windows
“已安装的应用”或安装目录里的 `Uninstall SheetPocket.exe`。

安装包当前**未做代码签名**，Windows SmartScreen 可能提示“未知发布者”。校验值见
[SHA256SUMS.txt](release-final/SHA256SUMS.txt)。

## 示例数据

想直接体验递归加载与搜索，可以在应用里选择
[sample-data/10个多表工作簿](sample-data/10个多表工作簿/)：

- 10 个 Excel 工作簿，每个包含 `销售明细`、`回款明细`、`库存明细` 三张子表；
- 每张子表 20 列，含表头平均 2,000 行（合计 30 张子表、60,000 行、1,200,000 个单元格）；
- 含冻结表头、筛选、金额/日期/百分比格式，以及销售额、毛利、未回款、净回款等公式。

整包下载：[SheetPocket-10个多表Excel-示例数据.zip](sample-data/SheetPocket-10个多表Excel-示例数据.zip) ·
[详细统计](sample-data/示例数据说明.md)

## 能做什么

### 1. 选一个目录，递归收齐所有 Excel

- 支持 `.xlsx`、`.xlsm`、`.xlsb`、`.xls`，不区分扩展名大小写。
- 从所选目录开始递归所有真实子目录，保留普通隐藏目录里的 Excel。
- 跳过 `.git`、`.svn` 元数据、Excel 临时锁文件 `~$*`、符号链接/目录联接，避免重复和目录环。
- 损坏、加密或不可读的单个工作簿只在列表中标为“无法读取”，不会拖垮其它文件。
- 选择、切换或更新目录后会自动刷新；外部保存 Excel 后也会自动发现（监听不可用时退化为手动刷新）。

### 2. 先看全貌，再看内容

- 点开任意工作簿，先进入**子表概览**：按原始顺序列出所有子表，包括隐藏、深度隐藏、空白和图表子表。
- 卡片上显示行数、列数、首段内容和状态标记；隐藏子表不会被悄悄省略。
- 顶部始终保留“概览 + 全部子表”的标签条。选择子表后出现只读表格预览，带行列标题、数字右对齐和公式 `ƒ` 标记。
- 预览按窗口加载（每窗 200 行 × 80 列，按需翻页），大表不会一次性渲染全部单元格。
- 不修改、不回写工作簿；不需要安装 Excel。

### 3. 一个搜索框，搜遍所有子表内容

- 在顶部搜索框输入内容后，约 0.3 秒内搜索当前目录递归范围内所有已索引工作簿。
- 匹配所有子表（包括隐藏子表）的单元格显示值和公式文本；中文、英文大小写、全半角均可检索。
- 结果是字面文本匹配，不解释正则、通配符或模糊语法，结果可预期。
- 结果按工作簿分组，显示 `工作簿 › 子表 › 单元格` 与高亮片段。
- 点击或回车打开结果，直接跳到对应子表、滚动到对应位置并高亮单元格。
- 还在建立索引时也会显示进度，已就绪的部分可以先搜；完成索引后结果自动补齐。
- 数字按显示文本搜索；公式文本的支持取决于格式，`.xlsx` / `.xlsm` 支持最完整。

![搜索并跳转到单元格](docs/screenshots/search-hit.png)

### 4. 一键更新当前 Git / SVN 工作区

右上角自动识别当前目录所属的版本库，显示“Git 更新”或“SVN 更新”，点击即开始：

- **Git**：先 `fetch --prune`，比较本地与上游；只有严格落后时执行 `merge --ff-only`。
  已是最新、本地领先、分叉、无上游、分离 HEAD 或未提交修改会被覆盖时都会停下并说明原因。不会强制重置、rebase、自动 stash 或自动合并提交。
- **SVN**：对工作副本根执行非交互式 `svn update --accept postpone`。有冲突时保留冲突文件并列出，不在应用内自动解决。
- 所选目录在仓库子目录时，会先确认“要更新整个仓库根”，不会静默扩大更新范围。
- 同时存在 Git 和 SVN 时由你选择更新哪一种；不会自动更新嵌套的其他仓库。
- 更新结束后自动重新加载工作簿列表、子表与搜索索引。
- 安装包已自带便携 Git 与 SVN 运行时，不需要用户另装或配置 PATH。

更新前提是：目录已经 **clone / checkout** 好，Git 当前分支已设置上游，网络和本机已有凭据可用。
应用不会收集或保存密码；如果认证失败，会提示先用原 Git / TortoiseSVN 客户端完成登录。
应用不提供 clone、提交、推送或冲突解决。

## 操作方式

| 操作 | 方法 |
| --- | --- |
| 选择目录 | 欢迎页的“选择表格文件夹”，或工作区左上角的文件夹图标 |
| 搜索 | 顶部搜索框；`Ctrl+K` 聚焦，`Esc` 清空搜索 |
| 切换工作簿 | 左侧列表（按目录分组） |
| 查看全部子表 | 工作簿默认的“概览”标签 |
| 查看子表 | 点击概览卡片或子表标签；行、列窗口用左右/上下翻页按钮移动 |
| 刷新 | 左上角刷新图标 |
| 在资源管理器中定位 | 工作簿标题右侧的“在资源管理器中显示” |
| 更新版本库 | 右上角“更新”/“Git 更新”/“SVN 更新” |

主界面是一屏一个主动作，不设注册、设置页、教程弹窗或账号系统。错误会说明发生了什么以及下一步怎么做；
技术细节折叠在“技术详情”里，方便排查但不会先吓到人。

## 隐私与本地数据

- 不上传文件、不发送遥测、不需要登录。除 Git/SVN 更新外，不发起网络请求。
- 选择文件夹只读浏览，不会向被浏览目录写任何东西（Git/SVN 更新由对应官方客户端完成的操作除外）。
- 上次工作区、窗口位置保存在 `%APPDATA%\SheetPocket\settings.json`。
- 搜索索引缓存保存在 `%APPDATA%\SheetPocket\workspace-cache.json.gz`。缓存包含当前工作区的单元格文本，
  用于下次启动快速搜索；切换工作区会使其失效。要清空本地痕迹，退出应用后删除该文件即可。
- Rust 解析、预览和搜索都在本机进程内完成，没有远程服务。

## 设计

- 纸白背景、纯白面板、细描边、单一翡翠绿强调色和大量留白；不堆叠装饰。
- 字体使用 Segoe UI / 微软雅黑 UI；图标为细线图标（lucide）。
- 应用图标是绿色圆角方块、一页纸折入口袋，仅一个简洁图形；同一 SVG 母版生成 PNG 和 ICO。
- 只提供浅色主题，避免无谓的主题/设置层级。
- “微信式简单”落实为一个窗口、一屏一个主动作、说人话的错误和始终可取消的更新。

## 技术架构

```text
React 19 + TypeScript（Electron 渲染进程）
                 │  受类型约束的 contextBridge IPC
                 ▼
Electron 主进程（Node.js）
  ├─ 递归扫描 / 文件监听 / 工作区快照 / 本地缓存
  ├─ worker_threads 调度
  │     ├─ 2 × Excel 解析 worker
  │     ├─ 1 × 搜索索引 worker
  │     └─ 1 × 只读预览 worker
  │            └─ Rust N-API 原生模块（calamine 0.40 + 自研倒排索引）
  └─ VCS 服务 → 内置便携 Git 2.56 / SVN 1.15 命令行
```

- **解析和索引确实在 Rust 里**：`native/` 用 calamine 读取工作簿、子表元数据、显示值、公式和缓存值；
  `SearchIndex` 在 Rust 中维护 Unicode 规范化、单字/二元组倒排表、子串校验和原文片段映射。
  JavaScript 只做文件系统、Worker 调度、缓存与 UI，不使用 JS Excel 解析器。
- Electron 渲染进程启用 `contextIsolation`、沙箱并关闭 `nodeIntegration`；所有文件访问都经主进程白名单 IPC。
- 预览与解析相互隔离：解析大文件时 UI 和搜索索引 worker 保持响应。
- 依赖与许可说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)；Git/SVN 运行时说明见
  [resources/vcs/README.txt](resources/vcs/README.txt)。

## 开发

环境：Windows 10/11 x64、Node.js ≥ 22.12、pnpm。本次验证环境为 Node 24.22.3、pnpm 11.28.5、
Electron 45.8.2、Rust 1.100.1；已预编译的 `resources/native/sheetpocket_native.node` 随仓库提供。

```powershell
pnpm install

# 若 node_modules/electron/dist 不存在，再下载 Electron 二进制：
node node_modules/electron/install.js

pnpm run build       # 构建主进程、preload、worker 和 React 页面到 out/
pnpm run dev         # 开发模式
pnpm test            # 构建后运行单元 / 集成 / 组件 / 性能测试
pnpm test:e2e        # 构建后运行 Playwright Electron 端到端测试
pnpm package         # 生成 release-final/SheetPocket-Setup-1.0.0.exe
```

在中国网络下，可先设置镜像再安装/打包：

```powershell
$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
```

原生模块：

```powershell
pnpm native:build
```

这个命令用 `cargo build --release` 重新编译 `native/` 并覆盖
`resources/native/sheetpocket_native.node`。普通 MSVC Rust 工具链可直接构建；本次工作区的 GNU
工具链构建所需的本机辅助工具（`.tools/`）由脚本自动发现，不随安装包分发。

目录速览：

```text
native/             Rust 原生核心（calamine 解析、预览窗口、SearchIndex）
src/main/           Electron 主进程：AppController、WorkspaceService、VcsService、IPC、缓存
src/main/workers/   worker_threads RPC 与 Rust N-API 加载
src/preload/        contextBridge 白名单 API
src/renderer/       React 界面、搜索、概览、表格预览、更新对话框、样式
src/shared/         主/渲染/worker 共享类型与 IPC 契约
resources/native/   已构建的 N-API .node 模块
resources/vcs/      便携 Git / SVN 与许可文件
tests/              Vitest 单元/集成/组件/性能测试 + Playwright E2E
scripts/            图标、夹具、原生模块重建脚本
```

## 测试与验收

本次已运行并通过：

- Rust 原生核心单元测试 8 项（Unicode 规范化、倒排索引、WorkbookPreview 等）；
- Vitest 单元/集成/组件/性能测试 **22 项**：递归扫描、四种 Excel 格式、隐藏/深度隐藏/空子表、损坏文件、搜索跳转、缓存重建、文件监听、Git/SVN 各种安全状态、组件交互；
- Playwright Electron 端到端 **2 项**：欢迎页 → 递归工作区 → 子表概览 → 搜索跳转 → 重启恢复；以及从真实 Git 远程更新后列表刷新 → 再次更新提示已最新；
- 解包版与 NSIS 静默安装后的真实 `SheetPocket.exe` 均完成启动、加载夹具、搜索的烟测；
- 解包版与安装版资源路径（`resources/native`、`resources/vcs`）检查通过。

性能基线（本机，测试脚本生成）：100 个工作簿 / 200 张子表 / 50,500 条搜索文档，首次完整索引约 0.2 秒，
热搜索 p95 约 0.3 毫秒；目标为 p95 < 150 毫秒。

复现：

```powershell
pnpm test
pnpm test:e2e
```

## 已知边界

- 首版只提供 Windows x64 安装包与浅色界面；一次只打开一个工作区。
- 预览是只读的值视图：不还原字体、颜色、行高、图表图片等 Excel 版式，也不重新计算公式。公式单元格显示文件缓存的计算值，公式本身以 `ƒ` 标记。
- 受密码保护、损坏或不受支持的工作簿会明确显示无法读取，不做密码破解。
- `.xls` / `.xlsb` 的公式文本取决于 calamine 是否暴露；其缓存显示值仍会参与搜索。
- 搜索是单个搜索串的字面子串匹配，不支持正则、通配符或字段过滤。
- 更新不克隆仓库、不提交、不推送，不自动解决 Git 合并或 SVN 冲突；认证依赖本机已有凭据。
- 安装包未签名；Windows 可能显示 SmartScreen 提示。正式分发前应使用受信任的代码签名证书签名。
- 网络共享目录的文件监听可能被系统禁用；此时界面会提示自动刷新不可用，可点击刷新。

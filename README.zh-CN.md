# Grape for Orca (`grape-orca`)

[English](README.md) | 简体中文

面向 Orca 桌面端的多 Agent DevOps 工作台插件，参考 [`grape-dsh`](https://gitcode.com/grape-dev/grape-dsh) 设计，并深度融合 Orca 原生 Worktree、终端、Agent 启动器、加密密钥库与 MCP 生态。

## 核心能力

- **实时监控（`实时`）**
  - 跨仓库 Pin 最多 10 个需求，支持 20 秒自动轮询与底部状态栏（`statusBarItems`）实时汇总。
  - 按场景（Scene）渲染流水线节点链路，展示节点耗时、重试次数、执行者与「场景外」兜底节点。
  - 支持对失败/取消事件一键重新派发（`POST /api/events/{seq}/redispatch`），内置活跃接管冲突保护。
  - 完整云端-本地**接管（Takeover）**闭环（`start` / `progress` / `request-finish` / `finish` / `abort` / `release`）：自动创建隔离 Orca Worktree 或使用本地工作区、写入 `0700/0600` 接管脚本、物化附件资源、自动拉起 Orca 编码 Agent，并支持 Git 产物交接。
  - 需求快捷操作：一键进入需求对话、确认完成（`done`）、移交至其他流水线，或复制需求到指定流水线执行。

- **仓库与需求浏览（`浏览`）**
  - 按平台（`gitcode`、`github` 等）分组展示托管仓库，支持关键词过滤与分组折叠。
  - 空态诊断面板展示 `total`、`org_id`、账号/组织权限与脱敏可复制诊断信息。
  - 可折叠仓库概览仪表盘（30 天指标、Issue 统计、PR 合并率、近期运行情况）。
  - 支持 Issue 搜索、状态筛选芯片、时间排序分页、内联**创建需求** / **创建并接管**，以及带分页事件时间线（`50/页`，上限 `200`）的需求详情页。

- **AI 对话（`对话`）**
  - 支持新建通用或仓库级对话（`+ 新建对话`，`POST /api/chat/conversations`）以及需求绑定对话（`ensure-issue`）。
  - 支持 SSE 流式响应、停止生成、Markdown 与 `[chat_img:...]` 图片渲染、图片上传/粘贴（`≤ 2 MB`）、消息撤回、代码块一键复制与会话删除。
  - 支持引擎在线/健康状态探测与一键切换可用引擎，内置 GenUI 快捷提示词与 `#123` 需求一键 Pin 芯片。

- **本机 Worker 运维（`本机`）**
  - 12 种本机 + 服务端混合状态探测（`online`、`not-installed`、`installed-stopped`、`started-waiting-heartbeat`、`identity-mismatch`、`server-online-no-local-process`、`credential-inactive`、`autostart-blocked`、`autostart-throttled`、`read-error`、`probe-failed`、`server-online-probe-failed`）。
  - `grape` CLI 检测与一键 Python 虚拟环境安装。
  - 原子化本机接入事务（签发 `rta_` → 执行安装脚本 → 校验在线状态 → 失败自动 `DELETE` 回滚），支持流式安装日志。
  - 支持 Worker 启动、重启、注销本机、脱敏诊断复制，以及带节流护栏的保活自启。

- **Orca 原生派发与凭据闭环**
  - 支持将单个需求直接派发至当前 Orca 工作区，或从同一仓库批量派发最多 `maxBatch`（1–8）个需求到独立 Git Worktree。
  - 可选开启 `agent.status.changed`（`done`）自动回写 Grape（`POST /api/issues/{id}/status` + `clarify`），保证仅回写一次。
  - `agent.launch.before` Hook 在本地工作区启动 Agent 时自动注入 `GRAPE_BASE_URL`、`GRAPE_SERVER_URL` 与 `0700/0600` 权限的 `GRAPE_AUTH_FILE`（绝不注入 SSH/WSL，绝不覆盖已有任务级 `GRAPE_SESSION_TOKEN` 或 `GRAPE_AUTH_FILE`）。
  - 零依赖 stdio MCP 服务（`./mcp/grape-mcp.mjs`，提供 46 个 `grape_*` 工具），支持环境变量、`~/.grape/config.json` 与 Orca Worker IPC 凭据桥（`secrets:own`）。

- **版本门禁与反馈**
  - 非阻断式 `GET /api/version-gate` 检查：推荐升级支持 12 小时忽略，低于 `required_min_version` 时给出升级提示。
  - 内置反馈弹窗（`POST /api/feedback` + `GET /api/feedback/mine`），自动附带插件版本、Orca 版本、操作系统与北京时间。

## 架构说明

- 清单文件：`orca-plugin.json`（`manifestVersion: 2`，`execution: "trusted-worker"`，`pluginApi: 1`，`engines.orca >= 1.4.291`）
- Worker 后端：`src/worker.ts` 及 `src/` 下领域模块（零运行时 npm 依赖，直接运行于 Orca 内置 Node 22+）
- 面板前端：`src/panel.ts`、`src/panel-views.ts`、`src/panel-styles.ts`（`"ui": "html"`，`"whenHidden": "keep"`，全面复用 `--orca-*` 浅/深色主题变量）
- MCP 服务：`mcp/grape-mcp.mjs`（`contributes.mcpServers`）

## 本地开发与验证

使用 Orca CLI（macOS 默认路径 `/Applications/Orca.app/Contents/Resources/bin/orca`）：

```bash
orca plugin validate ./grape-orca --json
orca plugin check ./grape-orca --json
orca plugin test ./grape-orca --json
orca plugin inspect ./grape-orca --json
```

注意：请勿在 `grape-orca` 目录内放置 `node_modules/` 或符号链接（Orca 插件校验器会拒绝包含符号链接的插件）。

本地加载并交互调试（Orca 会展示所需权限并提示 `--approve <fingerprint>` 确认）：

```bash
orca plugin dev load ./grape-orca --json
```

## 开源协议

MIT

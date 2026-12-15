# 康伴 · 老年人健康智能助手

面向老年人的健康管理助手，提供 AI 健康问答、用药安全、饮食与运动管理、健康宣教和知识审核治理。项目采用 React + Vite 前端、Node.js + Express 后端，MongoDB 可选：未连接数据库时自动进入本地演示模式，三层知识检索仍可使用。

> 最近更新：2026-12-15。工程机制已经过测试，但医学内容审核、真实老年用户验证和真实方言／噪声语音测评仍需外部条件，详见[已知限制](#已知限制与证据边界)。

## 当前能力

- **AI 健康问答**：Index 索引 → LLM Wiki 专题 → RAG 原文的三层级联；支持多轮对话、来源展示、触发式下钻和本地降级。
- **高风险安全链路**：先做三级风险分流和安全审核，再持久化、返回和语音播报；紧急问题、心理危机和高风险用药有独立处理路径。
- **心理危机承接**：识别显式与部分间接危机表达；同一会话后续轮次保持危机分流，并提供 120／110 和国家统一心理援助热线 12356。
- **语音交互**：可接入腾讯云一句话识别（官方平台，支持多方言引擎）；未配置密钥或识别失败时按“官方识别 → 浏览器语音识别 → 文字输入”降级。播报优先使用自然语音，失败时切换系统语音。
- **知识治理**：草稿、双人复核、发布、停用、版本链、审计；新增来源分层、发布机构、来源发布日期、适用范围和下次复审日期校验。
- **适老化**：游客模式、大字模式、减少动态效果、三维宣教降级、移动端布局和语音识别结果确认后才发送。
- **工程保障**：Vite 构建、自动化单元测试、Playwright 交互校验、错误上报（不发送健康正文）、预览进程有限自动恢复。

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | React 18、Vite 8、Ant Design 5、React Router 7、Recharts、Three.js、Vitest |
| 后端 | Node.js 22.12+（推荐 24 LTS）、Express 4.22、Mongoose 9、JWT、helmet、express-rate-limit |
| 数据 | MongoDB 可选；本地演示模式无需数据库；可选本地 BGE 嵌入服务 |
| 语音 | 腾讯云一句话识别（可选，官方接口）；`msedge-tts` 为过渡性自然语音合成，失败时系统语音兜底 |
| 测试与验证 | Node 内置测试运行器、Vitest、Playwright（Windows 默认使用本机 Edge） |

## 目录

```text
elderly-health-assistant/
├── client/                 React + Vite 前端（源码在 src/，JSX 文件使用 .jsx）
├── server/                 Express API、知识检索、安全审核、语音识别适配
├── docs/                   当前说明、验证报告、历史设计与周报材料
├── deploy/                 Nginx、PM2、部署脚本与环境模板
├── verification/           本机运行产物（默认不进入版本库）
├── quick-start.js          兼容入口，等价于 npm run dev
└── package.json            统一启动、构建和测试入口
```

## 快速开始

环境要求：Node.js **22.12+**（推荐 24 LTS）。仓库提供 `.nvmrc`，可使用 `nvm use`。

```bash
# 1. 安装依赖（项目根目录没有锁文件，分别安装）
npm ci --prefix client
npm ci --prefix server

# 2. 可选：复制环境变量模板并填写
#    Windows PowerShell: Copy-Item server/.env.example server/.env
#    macOS/Linux:       cp server/.env.example server/.env

# 3. 一条命令启动前端、后端并检测本机 MongoDB
npm run dev
```

默认地址：

- 前端：<http://localhost:3000>
- 后端（仅本机）：<http://127.0.0.1:5000>
- 健康检查：<http://127.0.0.1:5000/api/health>

未安装 MongoDB 时，后端会进入本地演示模式。需要局域网访问时显式开启：

```bash
node client/scripts/dev.js --host 0.0.0.0
```

生产构建：

```bash
npm run build                    # 输出到 client/dist
npm --prefix client run preview  # Vite 预览，默认 4173，/api 仍代理到后端
```

`client/scripts/dev.js` 默认只监听 `127.0.0.1`，会复用已运行的后端并对其不做管理；后端或前端异常退出时最多自动重启 3 次（60 秒窗口内），详见 [部署说明](deploy/部署指南.md)。

## 环境变量

完整模板见 [server/.env.example](server/.env.example) 和 [client/.env.example](client/.env.example)。常见配置：

| 变量 | 说明 |
|---|---|
| `PORT` | 后端端口，默认 5000 |
| `HOST` | 后端监听地址，默认 `127.0.0.1`；Nginx/Vite 代理即可，确需远程直连 API 时才设 `0.0.0.0` |
| `MONGODB_URI` | MongoDB 地址；未启动/未安装时使用本地演示模式 |
| `JWT_SECRET` | 生产环境必须提供不少于 16 位的随机密钥 |
| `DEEPSEEK_API_KEY` | AI 问答可选；未配置时使用本地检索降级 |
| `EMBEDDING_SERVICE_URL` | 本地 BGE 嵌入服务地址（向量检索需要） |
| `TENCENTCLOUD_SECRET_ID` / `TENCENTCLOUD_SECRET_KEY` | 可选，腾讯云官方语音识别密钥；只在服务端读取 |
| `TENCENT_ASR_ENGINE` | 可选，`16k_zh_dialect`（默认，多方言）、`16k_zh_medical`、`16k_zh`、`16k_yue`、`16k_zh-PY` |
| `HIGH_RISK_REQUIRE_APPROVED` | `true` 时高风险问答只允许双人复核通过的权威来源；当前未完成医学复核期间默认 `false` |
| `CORS_ORIGIN` | 跨域白名单，逗号分隔；开发预览由启动脚本自动配置 |

`client/.env` 只需要在前后端不同源部署时设置 `VITE_API_URL`；默认同源或通过 Vite 代理访问 `/api`。

## 语音识别与方言

官方平台接入说明与测试结果见 [语音识别与测试报告](docs/语音识别与测试报告.md)。

- 后端新增 `GET /api/speech/capabilities`（需登录）和 `POST /api/speech/recognize`（需登录、限流，最大约 60 秒 WAV）。
- 前端把浏览器录音转成 16k 单声道 16 位 WAV 后上传，不在前端暴露密钥。
- 多方言能力使用平台引擎，不在项目内自建方言模型；热词表用于血压、血糖、常用药名等健康术语。
- 未配置密钥时，界面自动使用浏览器语音识别；浏览器也不支持时保留文字输入。

## 知识质量治理

- 来源分层包括：官网/官方机构、指南/共识、同行评议研究、药品说明书、开放数据集、社区问答、自定义资料。
- 知识审核通过和发布前，服务端要求来源、发布机构、来源发布日期、适用范围和下次复审日期完整；官方/指南/同行评议还要求可核验的 http(s) 链接。
- 高风险与紧急问答默认只允许权威来源层，排除社区问答、开放数据集和自定义资料；没有合格来源时返回保守安全回复，而不是让模型自由补全。
- 可通过 `HIGH_RISK_REQUIRE_APPROVED=true` 进一步限定为“已双人审核通过”。存量医学复核尚未完成，默认未开启此更严格模式。
- `sourceType` 仍保留兼容值，页面与校验使用同一套分层常量。存量 CMedQA 数据识别脚本见 [migrateKnowledgeSourceQuality.js](server/scripts/migrateKnowledgeSourceQuality.js)（默认演练）。

## 测试与验证

```bash
npm test                              # 后端 Node 测试 + 前端 Vitest
npm --prefix server run test          # 仅后端单元测试
npm --prefix client test              # 仅前端单元测试
npm --prefix client run build         # Vite 生产构建
```

需要真实 MongoDB 的集成测试（建议使用独立测试库）：

```bash
# 例：MONGODB_URI=mongodb://127.0.0.1:27018/elderly_health_test
node server/scripts/testKnowledgeAccessControl.js
node server/scripts/testKnowledgeGovernance.js   # 需要嵌入服务或测试桩
node server/scripts/testHighRiskRetrieval.js
```

浏览器验证脚本会读取 `PREVIEW_URL`、`PLAYWRIGHT_BROWSER_PATH`；UI 流程的登录验证还需要 `PREVIEW_USERNAME`、`PREVIEW_PASSWORD`，游客流程不需要账号：

```bash
PREVIEW_URL=http://localhost:3000 PREVIEW_USERNAME=demo PREVIEW_PASSWORD=123456 npm --prefix client run test:ui  # 本地演示模式默认账号
PREVIEW_URL=http://localhost:3000 npm --prefix client run test:guest
PREVIEW_URL=http://localhost:3000 npm --prefix client run test:speech
PREVIEW_URL=http://localhost:3000 npm --prefix client run test:speech:official
PREVIEW_URL=http://localhost:3000 npm --prefix client run test:errors
```

先启动预览并设置账号后，也可一次运行全部浏览器验证（仍需要预览服务处于运行状态）：

```bash
PREVIEW_URL=http://localhost:3000 PREVIEW_USERNAME=demo PREVIEW_PASSWORD=123456 npm run test:browser
```

Windows PowerShell 请先用 `$env:PREVIEW_URL`、`$env:PREVIEW_USERNAME`、`$env:PREVIEW_PASSWORD` 设置变量，再执行 `npm run test:browser`。

测试结果默认写到 `verification/`（已忽略），测试脚本不再默认覆盖 `docs/` 下的正式报告；需要更新正式报告时显式加 `--update-docs`。2026-12-15 的回归结果、依赖审计和验证边界汇总在 [结题证据总表](docs/结题证据总表.md)。

## 最近一次验证快照

| 检查 | 结果 |
|---|---|
| 前端依赖审计（`npm audit`） | 0 vulnerabilities |
| 后端依赖审计（`npm audit`） | 0 vulnerabilities |
| 后端单元/回归测试 | 55 项通过（Node 内置测试运行器） |
| 前端单元测试 | 1 项通过（Vitest） |
| Vite 生产构建 | 通过；提示部分分块 >500 kB 及第三方 `lottie-web` 内部 `eval` |
| UI 与游客 Playwright 流程 | 26/26、20/20 通过 |
| 官方语音前端链路 | 模拟平台 + 浏览器真实录音、WAV 上传、转写回填通过 |
| 客户端错误上报 | 只发送分组元数据，不含错误正文/问题/健康记录 |

以上为工程验证，不替代医学审核或真实老年用户研究。

## 已知限制与证据边界

- **医学复核未完成**：存量知识及高风险规则的标签是项目工程标注，不能表述成临床验证或外部盲测。
- **真实方言/噪声识别未测**：当前没有真实平台账号与真实老年语音样本；已有合成音频和接口桩验证，真实识别质量仍需采集样本后测量。
- **高风险严格审核默认未开启**：存量缺乏双人复核通过的内容；开启 `HIGH_RISK_REQUIRE_APPROVED=true` 后高风险回答覆盖率会下降，这是有意的安全取舍。
- **健康档案尚未接入业务**：适用范围目前用于审核、检索约束和展示，不会根据个人慢病自动筛选。
- **TTS 为过渡实现**：`msedge-tts` 不是微软官方 Azure Speech SDK，长期应替换为官方语音合成或明确其供应商风险。
- **前端构建告警**：Three.js 场景和部分 Ant Design 依赖使若干分块较大；`lottie-web` 内部存在 `eval`，后续可考虑替换或限制加载。
- **验证材料归属**：`verification/` 默认不纳入版本库；结题提交前请同时保留或归档其中的报告与截图。

## 文档导航

**当前维护**

- [项目启动指南](docs/项目启动指南.md)
- [最后一周实施计划单](docs/最后一周实施计划单.md)
- [结题证据总表](docs/结题证据总表.md)
- [语音识别与测试报告](docs/语音识别与测试报告.md)
- [依赖安全与 Vite 迁移报告](docs/依赖安全与Vite迁移报告.md)
- [高风险知识回归报告](docs/高风险知识回归报告.md)
- [最后一周演示脚本](docs/最后一周演示脚本.md)
- [证据归档目录](docs/evidence/)

**历史设计、旧周报与模块报告**

- `docs/后续升级计划.md`、`docs/文档与代码对照总结.md`、`docs/QUICK_TEST_CHECKLIST.md`
- `docs/系统演示视频录制指南.md`（旧版录制流程）
- `TESTING_GUIDE.md`、`ACCEPTANCE_CHECKLIST.md`、`MEDICATION_IMPLEMENTATION_REPORT.md`、`DIET_IMPLEMENTATION_REPORT.md`、`BUG_FIX_REPORT.md`
- `docs/100题评测报告.md`、`docs/同语料受控评测报告.md`、`docs/端到端时延与安全门评测.md` 等早期评测报告
- `docs/weekly-report/` 中的历次周报

这些材料记录了项目演进过程；其中的端口、依赖、启动方式和完成度描述可能早于 2026-12-15 的现状，请优先以本 README 和当前维护文档为准。

## 安全说明

- 仓库不包含任何真实密钥；不要提交 `server/.env`、`client/.env` 或带密钥的截图。
- 依赖审计、构建和实际部署命令见当前维护文档；生产环境必须配置强 `JWT_SECRET`。
- 客户端错误上报接口只接收错误来源、类型、指纹、路径和版本等最小元数据，不接收问题、回答、音频或健康记录。

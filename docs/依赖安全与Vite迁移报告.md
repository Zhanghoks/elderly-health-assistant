# 依赖安全与 Vite 迁移报告

> 验证日期：2026-12-15 ｜ 分支：`final-week-update` ｜ 基线提交：`8f30913`（tag `final-week-baseline`）

## 1. 起点与结果

计划实施前的锁文件审计（2026-12-15）：

| 范围 | critical | high | moderate | low | 合计 |
|---|---:|---:|---:|---:|---:|
| 前端（含构建依赖） | 4 | 38 | 53 | 5 | 100 |
| 后端 | 3 | 7 | 3 | 0 | 13 |

完成后在项目当前锁文件上执行：

```text
npm --prefix client audit  ->  total 0
npm --prefix server audit  ->  total 0
```

客户端、服务端均记录为 **0 vulnerabilities**（2026-12-15）；这是对 `npm audit` 当时结果的记录，不是“以后永远安全”的承诺，也不等于完成了安全渗透测试。

## 2. 依赖变更

### 后端

- `axios` 升级到 **1.22.0**；
- `express` 升级到 **4.22.3**；
- `mongoose` 升级到 **9.13.5**，移除 mongoose 7 时代的连接参数写法；
- 移除未使用的 `redis` 依赖和相应配置；
- 通过 `overrides.proxy-addr` 固定到 **2.0.8**；
- Node 引擎提升为 **>=22.12**；
- Mongoose 9 兼容性：异步 `pre('save')` 写法、`findByIdAndUpdate` 的 `returnDocument: 'after'`、重复索引告警清理。2026-12-15 晚首次接入真实 MongoDB 时又发现 `Conversation`、`DietPlan`、`ExercisePlan` 的回调式 `pre('save', next)` 会报 `next is not a function`；已改为无回调同步钩子，并通过真实后端 AI 请求与三个模型的临时数据库保存验证。

### 前端

- 升级 `axios` 到 **1.22.0**、`react-router-dom` 到 **7.18.7**；
- 移除 `react-scripts`、`cross-env`、`http-proxy-middleware`、`@lucasmarkes/hairline`、`gsap` 等旧工具或未使用依赖；
- 新增 Vite 工具链：
  - `vite` **8.4.3**
  - `@vitejs/plugin-react` **6.3.1**
  - `vitest` **5.1.2**
- 通过 `overrides` 固定 `cross-spawn` **7.1.2**、`lodash` **4.18.1**；
- 未为了修依赖同步升级 React、Ant Design 等主版本，保持改动范围可控。

## 3. Vite 迁移内容

### 3.1 入口与构建

- `client/index.html` 移到 Vite 约定的项目根；移除 `client/public/index.html`；
- 33 个含 JSX 的 `.js` 文件重命名为 `.jsx`（包括 `App`、入口、组件、`useSpeechAssistant`）；
- `client/vite.config.mjs`：开发代理默认指向 `http://127.0.0.1:5000`，构建输出 `dist`；
- `client/vitest.config.mjs`：Node 环境的单元测试；
- `client/scripts/dev.js` 改为启动 Vite CLI；默认监听 `127.0.0.1`，并负责启动/重试后端；
- 默认端口统一为前端 `3000`、后端 `5000`（生产仍是 5000）。

### 3.2 环境变量与静态资源

- `process.env.REACT_APP_API_URL` 改为 `import.meta.env.VITE_API_URL`；
- 视频、图标等静态资源使用 `import.meta.env.BASE_URL` 或 Vite public 规则；
- `client/.env.example` 和 `client/.env.production` 改为 `VITE_API_URL=`；
- 生产托管路径统一为 `client/dist`：
  - `deploy/nginx.conf` 的 `root` 改为 `client/dist`；
  - Express 静态目录改为 `client/dist`，且仅在构建产物存在时注册 SPA 回退；
  - `deploy/setup.sh` 使用 `npm ci` 并构建 Vite 产物；
  - `deploy/ecosystem.config.js` 指定服务端 `cwd` 和 `env_file`；
  - 部署脚本中的 Node 从 16 更新为 24 LTS。

### 3.3 兼容入口与文档

- `quick-start.js` 改为兼容包装器，真实逻辑统一到 `client/scripts/dev.js`；
- README、项目启动指南、部署指南中的启动方式和端口已对齐当前版本，详见 [项目启动指南](项目启动指南.md)。

### 3.4 错误与恢复

- 前端根节点增加 `ErrorBoundary`，并注册 `error`、`unhandledrejection`、`vite:preloadError`；
- 懒加载分块失败时，同一会话 30 秒冷却内自动刷新一次，避免无限刷新；
- 后端/前端进程退出时 `dev.js` 自动重启（最多 3 次／60 秒窗口）；
- 已验证手动终止后端后，预览重新变为健康。

## 4. 构建与测试验证

- `npm --prefix client run build`：通过，生成 `client/dist`。
- 构建提示：
  - 多个分块大于 500 kB（例如入口约 1.44 MB、三维医学场景约 875 kB、图表包约 591 kB）；
  - 第三方 `lottie-web` 内部的直接 `eval` 告警，属于依赖代码，不是本次新增代码。
- 依赖安装提示：`three-mesh-bvh@0.7.8` 被 npm 标记为与当前 three.js 版本不兼容的弃用版本（来自 `@react-three/drei@9.122.0` 的传递依赖）；三维场景在本机 Edge 中实际加载和旋转测试通过，但长期需要评估升级。
- `npm test`：后端 **55** 项、前端 **1** 项通过。
- Playwright：UI 26 项、游客 20 项、语音回退 6 项、官方语音前端 1 条完整链路、错误上报 1 项，全部通过。
- 清洁副本复现：在不复制 `node_modules`、`dist`、`verification`、`.env` 的目录中执行 `npm ci --prefix client`、`npm ci --prefix server`、`npm test`、`npm run build` 均退出码 0；启动预览后 `npm run test:browser` 54 个 PASS、0 个 FAIL。
- `npm audit`：前后端均为 0（见上）。

## 5. 尚未验证和残余风险

- 没有在全新虚拟机执行一次完整的 `npm ci` + 构建 + Nginx/PM2 部署；当前“可复现”的证据是本机 Windows 上的清洁副本安装、测试、构建、预览和浏览器验证通过。
- 没有配置 CI（例如 GitHub Actions）自动重跑依赖审计和构建。
- Nginx 配置更新过但本机没有启动 Nginx 做代理验证；本机用 Vite 开发和 Express 静态托管验证。
- 大分块与 `lottie-web` 的 `eval` 只是告警，未影响当前构建和功能；后续可在不破坏演示的前提下做按需加载、替换或安全说明。
- `npm audit` 的 0 不覆盖业务逻辑漏洞、配置错误、密钥泄露或医疗内容风险。

## 6. 相关文件

- [README](../README.md)
- [项目启动指南](项目启动指南.md)
- [结题证据总表](结题证据总表.md)
- `server/scripts/testKnowledgeAccessControl.js`
- `server/scripts/testKnowledgeGovernance.js`
- `server/scripts/testHighRiskRetrieval.js`

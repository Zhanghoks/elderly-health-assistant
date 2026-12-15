# 真实 MongoDB 与 DeepSeek 追加验收记录

> 验收时间：2026-12-15 20:17–20:22（Asia/Shanghai）｜环境：Windows 本机开发环境
>
> 本记录不包含 API Key、JWT 密钥或数据库密码；密钥只写入被 Git 忽略的 `server/.env`。

## 1. 数据库接入

- 本机装有 MongoDB Server 8.2（Windows 服务 `MongoDB`，当前状态 `Stopped`）。
- 当前非提权会话无法启动该服务，且 `C:\Program Files\MongoDB\Server\8.2\data` 对当前用户只读、不可写探测失败。
- 处理方式：
  - 原数据目录 `C:\Program Files\MongoDB\Server\8.2\data` **保持不变**；
  - 将其复制到 `%LOCALAPPDATA%\Kangban\mongo-data`；
  - 以当前用户启动独立的 `mongod.exe`（PID 21612，监听 `127.0.0.1:27017`，数据目录为上一步副本）；
  - `server/.env`（已被 `.gitignore` 忽略）设置：
    - `MONGODB_URI=mongodb://127.0.0.1:27017/elderly_health_assistant`
    - `DEEPSEEK_API_KEY`（实际值不写入本记录）
    - 一个固定的随机 `JWT_SECRET`，避免以后重启又使登录令牌失效。
- 服务启动检查：`/api/health` 返回 `dbConnected: true`、`mode: "mongodb"`。
- 如需重启该本地副本，可在普通 PowerShell 中执行：

```powershell
& 'C:\Program Files\MongoDB\Server\8.2\bin\mongod.exe' `
  --dbpath "$env:LOCALAPPDATA\Kangban\mongo-data" `
  --port 27017 --bind_ip 127.0.0.1 `
  --logpath "$env:LOCALAPPDATA\Kangban\mongod.log" --logappend
```

> Windows 服务若以后以管理员身份启动，仍会使用 Program Files 下的原数据目录，不会包含本记录中新增的 66 条知识，除非另外迁移；两种数据目录不要同时占用 27017。

### 本地副本数据核对

- 原数据目录（副本）已有用户、运动计划、饮食计划、药品信息、对话等集合；未删除原有数据。
- 新数据库初始没有 `knowledges` 集合。执行 `node server/scripts/seedKnowledge.js` 后：
  - 新增 61 条权威种子/顶刊循证知识和 5 条药品说明知识；
  - `knowledges` 共 **66** 条，状态全部 `published`、审核状态全部 `unreviewed`；
  - 生成 61+5 条创建类审计日志。
- 原用户 `admin` 在数据库里没有角色字段，Mongoose 读到默认值 `user`；执行：
  - `node server/scripts/setUserRole.js --username=admin --role=admin`
  - 复核登录返回 `role: "admin"`。
- 为诚实反映存量状态，66 条知识的 `reviewStatus` 保持 `unreviewed`，没有伪造医学审核。当前 `admin` 的 `medicalReview.status` 仍为 `unverified`；因此治理页可查看、可新建草稿，但不能作为审核员提交审核。
- 验收期间 `/api/ai/ask` 新增的 2 条测试对话已清理，数据库恢复到原有 18 条对话。

### 后端重启与持久化

- 在写入知识、更新角色后，多次强制终止并让 `client/scripts/dev.js` 重启后端；每次重新连接后 `/api/health` 均为 `mode: mongodb`。
- 重启后 `/api/knowledge/stats` 仍显示 `published: 66`、`legacyUnreviewed: 66`，管理员角色保持 `admin`。
- 结论：真实数据库连接、写入、重启后的读取均成立；本地内存演示不再是当前运行模式。

## 2. DeepSeek API

- 直接调用 DeepSeek 接口（`deepseek-chat`，最小 token 数）返回 HTTP 200。
- 应用实际接口验证：
  - 普通问题 `60岁以上老人每天走多少步合适？`：`provider: deepseek`、`model: deepseek-chat`、返回 3 个来源；
  - 高风险问题 `老年人血压正常后可以自行停降压药吗？`：`riskLevel: high`、`provider: deepseek`、返回 3 个来源并带用药安全提示。
  - 本机未启动 BGE 嵌入服务，实测一次端到端问答约 12 秒，属于当前环境的回退路径耗时。
- 当前 `server/.env` 中已有 `DEEPSEEK_API_KEY`；`/api/health` 返回 `deepseekConfigured: true`。
- **该密钥没有进入任何 Git 跟踪文件、报告、截图或本验收记录。**

## 3. 验收时发现并修复的问题

- 使用真实 MongoDB 首次调用 `/api/ai/ask` 返回 HTTP 500，后端日志为：
  - `AI 问答错误: next is not a function`
- 原因：Mongoose 9 下 `Conversation`、`DietPlan`、`ExercisePlan` 三个模型的 `pre('save', function(next) { next(); })` 回调式中间件不再收到可调用的 `next`，运行时报错。
- 修复：三个模型改为无回调参数的同步 pre-save 钩子；`server/scripts/createAdmin.js` 与 `seedDrugData.js` 同时移除旧 Mongoose 连接选项，`createAdmin.js` 统一使用 `MONGODB_URI` 并写入管理员角色。
- 修复后：
  - 重启后端，普通问答与高风险问答均返回 `provider: deepseek`；
  - 使用临时数据库逐一保存 `Conversation`、`DietPlan`、`ExercisePlan`，均保存成功并生成 `updatedAt`，随后清理临时数据库；
  - `npm test` 仍为服务端 55 项、前端 1 项全部通过。

## 4. 知识审核治理 UI 检查

- 浏览器以 `admin` 登录，进入“知识审核治理”；页面无 JavaScript 异常、无控制台错误、无 4xx/5xx。
- 页面统计显示：已发布版本 **66**、待重建向量 **66**、逾期任务 0。
- 页面提示“当前账号尚未完成医学资质人工核验登记，暂时不能提交审核”，与数据库状态一致。
- 截图：[knowledge-governance-real-db.png](knowledge-governance-real-db.png)

## 5. 边界与后续

- 原始 Program Files 数据目录和 Windows 服务未改动；当前运行的是数据副本和用户态 `mongod`，**不是**已交付的生产数据库服务。
- 66 条知识全部未审核，不能表述为完成医学复核；双人复核需要真实登记的两名审核员，当前未伪造任何审核员资质。
- DeepSeek 密钥仅证明接口可达与生成链路可用，不代表医学事实正确率；真实模型评测仍需医学人员抽样复核。
- 该 Key 已在会话中提供并配置到本机 `.env`；若此会话记录会被共享，建议验收后轮换 Key。

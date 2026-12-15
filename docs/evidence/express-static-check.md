# Express 托管 Vite 构建产物检查

- 时间：2026-12-15
- 方式：停止 Vite 开发服务器后，直接以 `node server.js` 启动后端（`PORT=5003`），验证 `client/dist` 的生产托管路径。
- 检查：
  - `GET /api/health` 返回成功；
  - `GET /` 返回 200，页面包含 `<div id="root">`；
  - `GET /governance` 返回 200，并回退到同一个 SPA `index.html`；
  - `GET /assets/index-BBBMuW4-.js` 返回 200，正文大小 1,440,062 字节。

结论：Express 静态目录与 SPA 回退均指向 Vite 的 `client/dist`；未在本机启动 Nginx 代替 Vite 的测试链路，Nginx 仍需在部署服务器上验证。

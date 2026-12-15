const fs = require('fs');
const path = require('path');

// 测试脚本默认写入独立验证目录；只有显式 --update-docs 才覆盖正式文档。
function resolveTestReportPath(scriptDir, fileName) {
  const updateDocs = process.argv.includes('--update-docs');
  const targetDir = updateDocs
    ? path.resolve(scriptDir, '../../docs')
    : path.resolve(scriptDir, '../../verification/reports');
  fs.mkdirSync(targetDir, { recursive: true });
  return path.join(targetDir, fileName);
}

module.exports = { resolveTestReportPath };

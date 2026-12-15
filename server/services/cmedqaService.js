// CMedQA2 原始 CSV 读取：按 question_id 配对，每个问题只采用首条回答。
// 数据集仅允许非商业研究使用；入库时仍需经过项目的风险过滤。

const fs = require('fs');
const path = require('path');
const readline = require('readline');

// 支持双引号包裹、逗号和双引号转义。原始文件已确认每条记录占一行。
function parseCsvLine(line) {
  const fields = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      fields.push(field);
      field = '';
    } else {
      field += char;
    }
  }
  fields.push(field);
  return fields;
}

async function loadQuestions(filePath) {
  const questions = new Map();
  const input = fs.createReadStream(filePath, { encoding: 'utf8' });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let lineNumber = 0;

  for await (const line of lines) {
    lineNumber++;
    if (lineNumber === 1) continue;
    const [questionId, content] = parseCsvLine(line);
    if (questionId && content && content.trim()) {
      questions.set(questionId.replace(/^\uFEFF/, ''), content.trim());
    }
  }
  return questions;
}

async function* readCMedQAPairs(dirPath, { limit = Infinity } = {}) {
  const questionPath = path.join(dirPath, 'question.csv');
  const answerPath = path.join(dirPath, 'answer.csv');
  if (!fs.existsSync(questionPath) || !fs.existsSync(answerPath)) {
    throw new Error('完整 CMedQA2 目录必须同时包含 question.csv 和 answer.csv');
  }

  const questions = await loadQuestions(questionPath);
  const answered = new Set();
  const input = fs.createReadStream(answerPath, { encoding: 'utf8' });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  let lineNumber = 0;
  let yielded = 0;

  for await (const line of lines) {
    lineNumber++;
    if (lineNumber === 1) continue;
    const [, questionId, answer] = parseCsvLine(line);
    const question = questions.get(questionId);
    if (!question || !answer || !answer.trim() || answered.has(questionId)) continue;

    answered.add(questionId);
    const cleanAnswer = answer.trim();
    yield {
      questionId,
      title: question.slice(0, 40),
      content: `问：${question} 答：${cleanAnswer}`
    };
    yielded++;
    if (yielded >= limit) return;
  }
}

module.exports = { parseCsvLine, readCMedQAPairs };

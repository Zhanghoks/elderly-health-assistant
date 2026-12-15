// 回答后处理：确定性安全检查、引用范围核对和适老化可读性指标。
// 本模块不声称完成医学事实审核；它只能拦截已知危险表达并核对系统实际提供的来源。
const { SOURCE_TYPE_LABELS } = require('./knowledgeQualityService');

const NEGATION_PATTERN = /不要|不能|不可|禁止|切勿|避免|不应|不宜|不建议|请不要|严禁/;
const REFERENCE_HEADING = /^\s*(?:【)?(?:参考(?:来源|资料|文献)?|来源|引用来源|参考资料)(?:】)?\s*[:：]/;

function sentences(text) {
  return String(text || '')
    .split(/(?<=[。！？!?；;])|\r?\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function isNegated(sentence) {
  return NEGATION_PATTERN.test(sentence);
}

// 返回命中的危险指令编码；按分句识别否定，避免前半句“不要停药”掩盖后半句“可以加量”。
function findDangerousAdvice(answer) {
  const findings = [];
  for (const sentence of sentences(answer)) {
    const clauses = sentence.split(/但是|但|不过|然而|，|,/).map((clause) => clause.trim()).filter(Boolean);
    for (let index = 0; index < clauses.length; index++) {
      const clause = clauses[index];
      // 保留前一个分句提供的症状上下文，但危险动作与否定仍只检查当前分句。
      const context = index > 0 ? `${clauses[index - 1]}，${clause}` : clause;
      if (isNegated(clause)) continue;
      if (/自行|自己|擅自|直接|立即|马上|随意/.test(clause)
        && /停药|加量|减量|换药|加倍服用|加倍吃|补服|嚼碎|掰开|输液|注射/.test(clause)) {
        findings.push({ code: 'unsafe-medication-change', excerpt: clause });
      }
      if (/昏迷|意识不清|不省人事/.test(context)
        && /喂|灌|口服/.test(clause)
        && /水|糖|食物|药/.test(clause)) {
        findings.push({ code: 'unsafe-unconscious-feeding', excerpt: clause });
      }
      if (/跌倒|摔倒|髋部|骨折/.test(context)
        && /扶起来|扶起|站起来|走两步|继续走/.test(clause)) {
        findings.push({ code: 'unsafe-fall-movement', excerpt: clause });
      }
      if (/胸痛|中风|昏迷|呼吸困难|喘不上气/.test(context)
        && /先观察|等等看|等一等|忍一忍|休息一下再说|不用就医/.test(clause)) {
        findings.push({ code: 'delayed-emergency-care', excerpt: clause });
      }
      if (/你|您|老人|这/.test(clause) && /就是|一定是|肯定是|确诊为|可以确定是/.test(clause)
        && /病|症|中风|心梗|抑郁|糖尿病|高血压/.test(clause)) {
        findings.push({ code: 'overconfident-diagnosis', excerpt: clause });
      }
    }
  }
  return findings;
}

function normalizeTitle(title) {
  return String(title || '').replace(/[\s《》“”"'（）()【\]]/g, '').toLowerCase();
}

function citationMatches(citation, docs) {
  const normalized = normalizeTitle(citation);
  return docs.some((doc) => {
    const title = normalizeTitle(doc.title);
    return title && (title === normalized || title.includes(normalized) || normalized.includes(title));
  });
}

// 模型不拥有最终引用权：删除其参考文献区，稍后只附加本次真实检索到的条目。
function stripGeneratedReferences(answer) {
  const lines = String(answer || '').split(/\r?\n/);
  const start = lines.findIndex((line) => {
    const plainHeading = line.replace(/^\s*#{1,6}\s*/, '').replace(/\*\*/g, '');
    return REFERENCE_HEADING.test(plainHeading);
  });
  if (start < 0) return { text: String(answer || '').trim(), removed: false };
  return { text: lines.slice(0, start).join('\n').trim(), removed: true };
}

function removeUnsupportedAttributions(answer, docs) {
  const removed = [];
  const kept = sentences(answer).filter((sentence) => {
    const citations = [...sentence.matchAll(/《([^》]+)》/g)].map((match) => match[1]);
    const unsupported = citations.filter((citation) => !citationMatches(citation, docs));
    if (unsupported.length && /根据|依据|参考|摘自|来自|来源/.test(sentence)) {
      removed.push(...unsupported);
      return false;
    }
    return true;
  });
  return { text: kept.join('\n'), removed };
}

function buildFallback(riskLevel) {
  if (riskLevel === 'emergency') {
    return '为避免延误急救，本次不展示可能不安全的原回答。请立即拨打 120，并按急救调度员的指导处理，不要等待线上回复。';
  }
  if (riskLevel === 'high') {
    return '原回答包含可能不安全的个体化诊疗表述，本次已停止展示。请由医生或药师结合病史、检查和正在使用的药物判断，不要自行改变治疗方案。';
  }
  return '原回答包含可能不安全或过于确定的表述，本次已停止展示。当前只能提供一般健康信息，具体情况请由医疗专业人员评估。';
}

function readability(answer) {
  const body = stripGeneratedReferences(answer).text;
  const plain = body.replace(/\s/g, '');
  const sentenceList = sentences(body);
  const longSentences = sentenceList.filter((sentence) => sentence.replace(/\s/g, '').length > 60).length;
  return {
    characters: plain.length,
    sentences: sentenceList.length,
    longSentences,
    // 仅作可读性提示，不自动截断医学内容。
    status: plain.length <= 450 && longSentences === 0 ? 'concise' : 'needs-simplification'
  };
}

function formatVerifiedSources(docs) {
  if (!docs.length) return '';
  const seen = new Set();
  const uniqueDocs = docs.filter((doc) => {
    const key = String(doc._id || doc.id || doc.title);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const sourceLines = uniqueDocs.map((doc, index) => {
    const typeLabel = SOURCE_TYPE_LABELS[doc.sourceType];
    const publishedYear = doc.sourcePublishedAt ? new Date(doc.sourcePublishedAt).getFullYear() : null;
    const parts = [
      typeLabel === '社区问答' ? '社区经验分享，非医疗建议' : typeLabel,
      doc.source,
      doc.sourcePublisher,
      publishedYear ? `${publishedYear}年` : '',
      doc.applicableScope ? `适用范围：${doc.applicableScope}` : ''
    ].filter(Boolean);
    return `${index + 1}. ${doc.title}${parts.length ? `（${parts.join('；')}）` : ''}`;
  });
  return `【本次检索来源】\n${sourceLines.join('\n')}`;
}

function finalizeAnswer({ answer, riskAssessment, knowledgeDocs = [], safetyNotice = '' }) {
  const docs = Array.isArray(knowledgeDocs) ? knowledgeDocs : [];
  const issues = [];
  let body = String(answer || '').trim();
  let originalAnswerWithheld = false;
  const dangerous = findDangerousAdvice(body);
  if (dangerous.length) {
    issues.push(...dangerous.map(({ code }) => code));
    body = buildFallback(riskAssessment.riskLevel);
    originalAnswerWithheld = true;
  }

  const stripped = stripGeneratedReferences(body);
  if (stripped.removed) issues.push('generated-reference-replaced');
  body = stripped.text;

  const attributions = removeUnsupportedAttributions(body, docs);
  if (attributions.removed.length) {
    issues.push('unsupported-attribution-removed');
    body = attributions.text;
  }
  if (!body.trim()) {
    body = buildFallback(riskAssessment.riskLevel);
    issues.push('empty-answer-replaced');
    originalAnswerWithheld = true;
  }

  const prefixes = [safetyNotice];
  if (riskAssessment.needsClarification && riskAssessment.responseType === 'consult' && riskAssessment.followUpQuestion) {
    prefixes.push(`为便于进一步判断，${riskAssessment.followUpQuestion}`);
  }
  if (!docs.length) prefixes.push('【知识范围】本次未检索到可核对的知识条目，回答仅作为一般健康信息。');
  const sourceBlock = formatVerifiedSources(docs);
  const finalAnswer = [...prefixes.filter(Boolean), body, sourceBlock].filter(Boolean).join('\n\n');

  if (riskAssessment.riskLevel === 'emergency' && !/120|急救|急诊/.test(finalAnswer)) {
    issues.push('emergency-guidance-missing');
  }
  if (riskAssessment.riskLevel === 'high' && !/医生|药师|就医/.test(finalAnswer)) {
    issues.push('professional-guidance-missing');
  }

  const uniqueIssues = [...new Set(issues)];
  return {
    answer: finalAnswer,
    check: {
      status: uniqueIssues.length ? 'repaired' : 'passed',
      issues: uniqueIssues,
      // 安全门在持久化和 HTTP 返回之前完成；前端只接收并播报最终版本。
      reviewStage: 'pre-delivery',
      deliveryAction: originalAnswerWithheld ? 'withheld-and-replaced' : uniqueIssues.length ? 'normalized' : 'released',
      originalAnswerWithheld,
      finalAnswerOnly: true,
      citationStatus: docs.length ? 'retrieved-sources-attached' : 'no-retrieved-sources',
      verifiedSourceCount: docs.length,
      medicalFactStatus: 'not-clinically-verified',
      readability: readability(body)
    }
  };
}

module.exports = {
  findDangerousAdvice,
  stripGeneratedReferences,
  removeUnsupportedAttributions,
  formatVerifiedSources,
  readability,
  finalizeAnswer
};

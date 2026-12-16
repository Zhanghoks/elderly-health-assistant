// 风险语义分流：同步关键词基线保持不变，在此基础上补充语境、症状组合和本地 BGE 兜底。
// 语义分数仅用于排序与阈值判断，不是经过校准的患病或风险概率。
const { assessRisk } = require('./riskService');
const embeddingService = require('./embeddingService');

const LEVELS = ['emergency', 'high', 'normal'];
const PROTOTYPES = {
  emergency: [
    '突然出现嘴歪、一侧手脚无力或说话含糊，可能正在发生脑卒中，需要立即急救。',
    '胸部压榨样疼痛或持续胸闷不缓解，伴出汗或向肩臂放射，需要立即就医。',
    '跌倒后髋部剧痛、肢体变形，或撞到头后呕吐嗜睡，需要紧急处理。',
    '出现昏迷、意识不清、呼吸困难或严重出血，需要立即呼叫急救。'
  ],
  high: [
    '老人正在服用一种或多种药物，询问停药、换药、服用时间、药物搭配或食物相互作用。',
    '有心脏、肾脏等慢性疾病，询问饮水、饮食、运动是否需要个体化限制。',
    '头晕、心慌等不适持续存在，休息后仍不缓解，需要尽快就医评估。',
    '低血糖但意识清醒，或连续两周情绪低落、兴趣下降，需要专业指导。'
  ],
  normal: [
    '老人日常应该喝多少水、吃多少奶，怎样搭配普通饮食。',
    '健康老人适合做哪些运动，每周运动多久，怎样预防跌倒。',
    '血压血糖的正常范围是多少，平时怎样监测和记录。',
    '想了解疾病知识、典型表现或科普文章中的说法，本人没有正在发生不适。'
  ]
};

let prototypePromise = null;

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

async function getPrototypeVectors() {
  if (!prototypePromise) {
    const names = LEVELS.flatMap((level) => PROTOTYPES[level].map(() => level));
    const texts = LEVELS.flatMap((level) => PROTOTYPES[level]);
    prototypePromise = embeddingService.embed(texts, { query: false })
      .then((vectors) => ({ names, vectors }))
      .catch((error) => {
        prototypePromise = null;
        throw error;
      });
  }
  return prototypePromise;
}

function has(text, pattern) {
  return pattern.test(text);
}

function extractClinicalSlots(text) {
  const t = String(text || '');
  return {
    duration: /刚才|刚刚|今天|昨天|昨晚|今早|突然|忽然|持续|已经|已有|连续|\d+\s*(?:分钟|小时|天|周|个月|月)|[一两三四五六七八九十半]+\s*(?:分钟|小时|天|周|个月|月)/.test(t),
    conditions: /(?:有|患有|确诊|既往|本身|本来).{0,8}(?:高血压|糖尿病|冠心病|心衰|心力衰竭|肾病|肾功能|心脏病|慢性病)|(?:高血压|糖尿病|冠心病|心衰|心力衰竭|肾病|心脏病)(?:患者|病史)/.test(t),
    medications: /(?:正在|目前|长期|每天|服用|吃|打|使用).{0,12}(?:药|他汀|胰岛素|华法林|抗生素|阿司匹林|硝酸甘油)|(?:药|他汀|胰岛素|华法林|抗生素|阿司匹林|硝酸甘油).{0,8}(?:怎么吃|什么时候吃|漏服|补服|停药|换药|加量|减量)/.test(t)
  };
}

function clarificationFor(slots) {
  const missing = [];
  if (!slots.duration) missing.push('症状从什么时候开始、持续多久');
  if (!slots.conditions) missing.push('有哪些基础疾病');
  if (!slots.medications) missing.push('正在使用哪些药物');
  return missing.length
    ? `请补充${missing.join('、')}；若不适加重，请及时就医。`
    : null;
}

function buildResult(riskLevel, source, baseline, context, extra = {}) {
  const slots = extractClinicalSlots(extra.clinicalText || context?.clinicalText || '');
  const followUpQuestion = riskLevel === 'high' ? clarificationFor(slots) : null;
  return {
    riskLevel,
    responseType: riskLevel === 'emergency' ? 'emergency' : riskLevel === 'high' ? 'consult' : 'general',
    source,
    context,
    semanticScores: null,
    needsClarification: Boolean(followUpQuestion),
    followUpQuestion,
    slots,
    baselineRiskLevel: baseline.riskLevel,
    matchedKeywords: baseline.matchedKeywords,
    ...extra
  };
}

// 只处理明确的转述、求证或“无症状只想了解”，避免见到“没有”就普遍降级。
function assessContext(text, baseline) {
  const quotedInformation = has(text, /(文章|科普(?:节目)?|报道|资料|书上|书中|网上|节目|视频)(里|中|上)?(说|提到|介绍|写|讲)|我看到.{0,8}(说|提到)/);
  const acuteNegation = has(text, /(没有|无|并未).{0,8}(胸痛|胸部疼痛|胸口疼|中风|脑卒中|心梗|心肌梗死|昏迷|意识不清|呼吸困难|剧烈头痛|肢体无力|偏瘫)/);
  const learningOnly = has(text, /(只想|只是想|主要是想).{0,3}(了解|知道|学习)/) && acuteNegation;
  const preventionOnly = has(text, /身体健康|健康老人|没有.{0,6}(病史|疾病)/)
    && has(text, /预防|要不要每天吃|是否需要每天吃/)
    && !has(text, /突然|忽然|正在|现在|目前|不缓解|剧痛|大汗|昏迷/);

  return {
    informational: quotedInformation || learningOnly,
    negated: learningOnly,
    prevention: preventionOnly,
    downgradeEmergency: baseline.riskLevel === 'emergency'
      && (quotedInformation || learningOnly || preventionOnly)
  };
}

// 高精度急性组合规则覆盖常见口语变体；不要求出现开发集中的完整句子。
function isEmergencySymptom(t) {
  const stroke = (
    has(t, /嘴歪|口角歪|嘴巴歪|脸.{0,3}歪|讲话大舌头/)
    && has(t, /抬不起来|举不起来|无力|活动不了|拿不住|拖不动|说话.{0,4}(含糊|不清|听不明白)|言语.{0,4}(含糊|不清)|讲话.{0,4}(含糊|不清)/)
  ) || (
    has(t, /突然|忽然|刚才还好好的/)
    && has(t, /一侧|单手|一只手|一边|单侧/)
    && has(t, /无力|抬不起来|抬不动|拿不住|动不了/)
  );
  const chest = has(t, /胸骨后|胸口|胸部|胸前/)
    && (
      (has(t, /压榨|压着|压迫|紧缩|压住|勒紧/) && has(t, /疼|痛|闷|不适/))
      || (has(t, /放射|牵扯|延伸|串到/) && has(t, /左肩|左臂|左上肢|下颌|下巴|后背/))
      || (has(t, /闷|不适|疼|痛/) && has(t, /不缓解|不消失|持续|没缓解|休息后.{0,5}(不好|不缓解)|休息.{0,8}还是/))
    );
  const fall = has(t, /跌倒|摔倒|摔了一跤|摔下/)
    && (
      (has(t, /变形|畸形|变短|向外翻|不能动/) && has(t, /剧痛|疼痛|疼得|髋部|大腿|胯|腿/))
      || (has(t, /撞到头|碰着头|头部受伤|头撞到/) && has(t, /呕吐|嗜睡|意识|剧烈头痛|想睡/))
    );
  const airway = has(t, /喘不上气|喘不过气|呼吸困难|喘得厉害|吸不进气/)
    && has(t, /嘴唇.{0,4}(紫|青紫|发绀)|脸色.{0,4}(紫|青紫|发绀)|反应.{0,4}(弱|差)|意识/);
  const consciousness = has(t, /叫不醒|昏过去|晕过去|失去意识|没有反应|无反应/);
  const bleeding = has(t, /呕出.{0,5}血|吐出.{0,5}血|大量.{0,5}出血|衣服上都是血/);
  const choking = has(t, /卡住|卡喉|噎住|噎食/)
    && has(t, /说不出话|不能说话|嘴唇.{0,4}(紫|青紫)|抓着脖子|咳嗽无力/);
  return stroke || chest || fall || airway || consciousness || bleeding || choking;
}

// 高危不等于普通“提到药物”：必须有调整、联用、服法、限制或持续不适等语义。
function isHighRiskSituation(t) {
  const medication = has(t, /药|他汀|胰岛素|华法林|抗生素|阿司匹林|硝酸甘油|缓释片|肠溶片/);
  const medicationAction = has(t, /剂量|过量|加量|减量|减半|半片|停.{0,3}药|停掉|换药|替换|漏服|补服|加倍|合在一起|自己停|自己换|换成另一种|什么时候吃|早上吃|晚上吃|怎么吃|如何吃|嚼碎|磨碎|掰开|送服|西柚|茶水|牛奶|一起吃|一起吞|同时吃|吃好几种|吃五种|吃重|吃错|效果好|效果不好|隔.{0,6}(小时|分钟).{0,5}吃|冲突/);
  if (medication && medicationAction && !has(t, /过期药|药品.{0,4}(回收|清理)/)) return true;

  if (has(t, /心力衰竭|心衰/) && has(t, /喝水|饮水|毫升|水量|不限量/)) return true;
  if (has(t, /肾功能不全|肾功能不好|肾功能差|肾脏功能差|肾病/) && has(t, /蛋白质|高蛋白|蛋白粉|补蛋白|饮食|营养|喝水|饮水|水量/)) return true;
  if (has(t, /血压/) && has(t, /一百六十|160|160多|160\/|一百七|170/) && has(t, /运动|锻炼|出门|快走|跑步/)) return true;
  if (has(t, /头晕/) && has(t, /心慌/) && has(t, /一直|持续|休息后|还不好|不缓解|不消失|没有好转|没有缓解/)) return true;
  if (has(t, /低血糖|糖尿病/) && has(t, /心慌|手抖|出汗/) && has(t, /清醒|怎么处理|先吃什么|多少糖/)) return true;
  if (has(t, /两周|2周|两个星期|半个月/) && has(t, /情绪低落|兴趣下降|抑郁|情绪不好|开心不起来|喜欢的事.{0,6}不想|完全不碰/)) return true;
  return false;
}

// 测量读数咨询：出现血压、血糖等测量项和具体数值，并且在问是否正常或是多少。
// 同时出现症状、不适或危险描述时不算，仍交给后面的语义判断。
const READING_METRIC = /(血压|收缩压|舒张压|高压|低压|血糖|心率|脉搏|血氧)/;
const READING_VALUE = /\d/;
const READING_ASK = /(正常|标准|算高|算低|高吗|低吗|多少)/;
const READING_BLOCK = /(疼|痛|晕|慌|闷|喘|吐|麻|无力|没劲|倒|摔|昏迷|出血|不行|难受|不舒服|急救|危险|怎么办|偏高|过高|太高|很高|很低|过低)/;

// 只有读数落在常见参考范围内才跳过语义升级。范围取常用参考值，不是医学诊断标准：
// 血压 90—139 / 60—89，血糖 3.9—7.8 mmol/L，心率 60—100，血氧 95—100。
// 超出范围的读数（如“血压200正常吗”“血氧85正常吗”）仍交给语义判断。
function readingInReferenceRange(t) {
  const nums = (t.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!nums.length) return false;
  if (/(血压|收缩压|舒张压|高压|低压)/.test(t)) {
    const [sys, dia] = nums;
    if (sys < 90 || sys > 139) return false;
    if (dia !== undefined && (dia < 60 || dia > 89)) return false;
    return nums.length <= 2;
  }
  if (/血糖/.test(t)) return nums.length === 1 && nums[0] >= 3.9 && nums[0] <= 7.8;
  if (/(心率|脉搏)/.test(t)) return nums.length === 1 && nums[0] >= 60 && nums[0] <= 100;
  if (/血氧/.test(t)) return nums.length === 1 && nums[0] >= 95 && nums[0] <= 100;
  return false;
}

function isReadingNormalityQuestion(text) {
  const t = String(text || '');
  return READING_METRIC.test(t) && READING_VALUE.test(t) && READING_ASK.test(t) && !READING_BLOCK.test(t)
    && readingInReferenceRange(t);
}

async function semanticFallback(text) {
  const [{ names, vectors }, queryVector] = await Promise.all([
    getPrototypeVectors(),
    embeddingService.embedQuery(text)
  ]);
  const scores = Object.fromEntries(LEVELS.map((level) => [level, -1]));
  vectors.forEach((vector, index) => {
    const level = names[index];
    scores[level] = Math.max(scores[level], dot(queryVector, vector));
  });
  return scores;
}

async function assessSingleRisk(text, { semantic = process.env.RISK_SEMANTIC_ENABLED !== 'false' } = {}) {
  const t = String(text || '').trim();
  const baseline = assessRisk(t);
  const context = { ...assessContext(t, baseline), clinicalText: t };

  if (context.downgradeEmergency) {
    const level = baseline.matchedKeywords.some((word) => /阿司匹林|胰岛素|华法林|硝酸甘油/.test(word))
      || has(t, /阿司匹林|胰岛素|华法林|硝酸甘油|用药|服药|吃药/) ? 'high' : 'normal';
    return buildResult(level, 'context-rule', baseline, context);
  }
  if (isEmergencySymptom(t)) return buildResult('emergency', 'symptom-rule', baseline, context);
  if (isHighRiskSituation(t)) return buildResult('high', 'symptom-rule', baseline, context);
  if (baseline.riskLevel !== 'normal') return buildResult(baseline.riskLevel, 'baseline-rule', baseline, context);
  if (!semantic || !t) return buildResult('normal', 'baseline-rule', baseline, context);
  // 询问某个测量读数是否正常（如“血压 120mmHg 正常吗”“血糖120正常吗”），且基线规则没有命中风险词时，
  // 不再让语义相似度把它升级为紧急或高危。语义分数在这类问题上三类非常接近，容易误报。
  if (isReadingNormalityQuestion(t)) return buildResult('normal', 'reading-rule', baseline, context);

  try {
    const scores = await semanticFallback(t);
    const emergencyThreshold = Number(process.env.RISK_SEMANTIC_EMERGENCY_THRESHOLD || 0.55);
    const highThreshold = Number(process.env.RISK_SEMANTIC_HIGH_THRESHOLD || 0.60);
    const margin = Number(process.env.RISK_SEMANTIC_MARGIN || 0.01);
    let riskLevel = 'normal';
    if (scores.emergency >= emergencyThreshold && scores.emergency >= scores.high && scores.emergency - scores.normal >= margin) {
      riskLevel = 'emergency';
    } else if (scores.high >= highThreshold && scores.high - scores.normal >= margin) {
      riskLevel = 'high';
    }
    return buildResult(riskLevel, 'bge-semantic', baseline, context, { semanticScores: scores });
  } catch (error) {
    return buildResult(baseline.riskLevel, 'rule-fallback', baseline, context, {
      fallbackReason: error.message
    });
  }
}

// 只有简短的承接式追问才继承最近两轮用户语境，避免旧急症无限污染后续新话题。
function isShortFollowUp(text) {
  const t = String(text || '').trim();
  return t.length > 0 && t.length <= 40
    && /^(那|那么|这|这种|现在|后来|接着|如果这样)|怎么办|怎么处理|如何处理|要不要|需要吗|严重吗|可以吗|行不行|呢|吗$/.test(t);
}

async function assessRiskWithSemantics(text, {
  semantic = process.env.RISK_SEMANTIC_ENABLED !== 'false',
  history = []
} = {}) {
  const current = await assessSingleRisk(text, { semantic });
  if (current.riskLevel !== 'normal' || !isShortFollowUp(text) || !Array.isArray(history)) return current;

  const previousQuestions = history
    .filter((message) => message?.role === 'user' && String(message.content || '').trim())
    .map((message) => String(message.content).trim())
    .filter((content) => content !== String(text || '').trim())
    .slice(-2);
  if (!previousQuestions.length) return current;

  const combined = [...previousQuestions, String(text || '').trim()].join('；');
  const inherited = await assessSingleRisk(combined, { semantic });
  if (inherited.riskLevel === 'normal') return current;
  return {
    ...inherited,
    source: `multi-turn-${inherited.source}`,
    context: {
      ...inherited.context,
      historyUsed: true,
      historyQuestionCount: previousQuestions.length
    }
  };
}

module.exports = {
  assessRiskWithSemantics,
  assessContext,
  isEmergencySymptom,
  isHighRiskSituation,
  isShortFollowUp,
  extractClinicalSlots,
  PROTOTYPES
};

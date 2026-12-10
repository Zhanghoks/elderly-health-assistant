const fs = require('fs');
const path = require('path');
const axios = require('axios');
const mongoose = require('mongoose');
const knowledgeSeed = require('../data/knowledgeSeed');
const journalEvidenceSeed = require('../data/journalEvidenceSeed');
const { assessRisk } = require('./riskService');
const deepseekConfig = require('../config/deepseek');

const WIKI_DIR = path.join(__dirname, '../data/wiki');
const PAGES_DIR = path.join(WIKI_DIR, 'pages');
const INDEX_JSON_PATH = path.join(WIKI_DIR, 'index.json');
const INDEX_MD_PATH = path.join(WIKI_DIR, 'index.md');
const LOG_MD_PATH = path.join(WIKI_DIR, 'log.md');

// 20 个核心老年健康百科专题蓝图，完整覆盖基础权威指南、药品安全及《柳叶刀》《自然》《细胞》循证文献。
const TOPIC_BLUEPRINTS = [
  {
    slug: 'hypertension-management',
    title: '高血压管理与血压分级',
    category: '慢病管理',
    riskLevel: 'normal',
    aliases: ['高血压', '血压高', '血压正常值', '收缩压', '舒张压', '高压低压', '控盐', '低盐饮食'],
    keywords: ['高血压', '血压', '120/80', '140/90', '135/85', '食盐', '5克', '限盐勺', '监测', 'ESPRIT', 'CRHCP'],
    symptoms: ['头晕', '头痛', '血压波动'],
    drugs: ['降压药'],
    sourceTitles: [
      '高血压的日常管理要点',
      '血压的正常值与分级',
      '控盐减盐的实用技巧',
      '《柳叶刀》2024 ESPRIT研究：高心血管风险人群强化降压获益与安全',
      '《柳叶刀》2023 CRHCP研究：中国基层规范降压显著降低心血管事件',
      '《柳叶刀》2021 BPLTTC荟萃分析：高龄老人规范降压同样获益',
      '《自然·医学》2025 CRHCP随访：控制高血压可显著降低全因痴呆风险'
    ],
    related: ['antihypertensive-medication', 'salt-substitute-vascular-health', 'cardiovascular-afib-heart-failure', 'stroke-emergency'],
    summary: '正常血压为收缩压 <120 且舒张压 <80mmHg；140/90mmHg 及以上可诊断高血压。结合《柳叶刀》ESPRIT、CRHCP 及高龄荟萃研究证实，老年人坚持低盐（每日 ≤5g）、早晚监测并遵医嘱平稳降压可同时保护心脑血管并降低痴呆风险。',
    seekDoctor: '家庭自测多次 ≥140/90mmHg、血压骤升超过 180/120mmHg 或伴剧烈头痛、胸痛、肢体麻木时，请立即就医。'
  },
  {
    slug: 'diabetes-management',
    title: '糖尿病饮食、水果与血糖目标',
    category: '慢病管理',
    riskLevel: 'normal',
    aliases: ['糖尿病', '高血糖', '空腹血糖', '餐后血糖', '糖化血红蛋白', '糖尿病吃水果', '低GI食物'],
    keywords: ['糖尿病', '血糖', '空腹', '4.4', '7.0', '10.0', '水果', '苹果', '柚子', '粗细搭配'],
    symptoms: ['口渴', '多饮', '多尿', '心慌', '手抖'],
    drugs: ['二甲双胍', '胰岛素'],
    sourceTitles: [
      '糖尿病患者的饮食原则',
      '血糖监测的目标值',
      '糖尿病老人能吃水果吗',
      '《柳叶刀》2022：2型糖尿病的现代综合管理与老年防低血糖策略'
    ],
    related: ['aspirin-insulin-safety', 'hypoglycemia-choking-fall-aid', 'ckd-gout-metabolic-care', 'elderly-exercise-guide'],
    summary: '老年糖尿病患者空腹血糖一般放宽至 7.0-8.0mmol/L、糖化血红蛋白约 7.5% 以防低血糖；血糖平稳时可在两餐之间适量吃低升糖水果（≤200g/天），避免果汁，并注重心肾综合保护。',
    seekDoctor: '血糖持续高于 13.9mmol/L、反复出现心慌手抖等低血糖反应，或足部出现破溃感染时，请及时就医。'
  },
  {
    slug: 'dyslipidemia-chd',
    title: '高血脂与冠心病日常管理',
    category: '慢病管理',
    riskLevel: 'high',
    aliases: ['高血脂', '血脂高', '胆固醇', '甘油三酯', '冠心病', '心绞痛', '心脏病'],
    keywords: ['高血脂', '血脂', '胆固醇', '冠心病', '心绞痛', '他汀', '抗血小板', '硝酸甘油', '饱和脂肪'],
    symptoms: ['胸闷', '心绞痛', '气短'],
    drugs: ['他汀类', '阿司匹林', '硝酸甘油'],
    sourceTitles: ['高血脂患者的饮食与生活方式', '冠心病患者的日常注意事项'],
    related: ['heart-attack-emergency', 'aspirin-insulin-safety', 'cardiovascular-afib-heart-failure', 'elderly-polypharmacy'],
    summary: '高血脂与冠心病患者应少吃动物内脏与油炸食品，多吃深海鱼与膳食纤维，规律服用他汀类及抗血小板药，并随身携带硝酸甘油。',
    seekDoctor: '心绞痛发作含服硝酸甘油 5 分钟不缓解或胸痛持续超过 15 分钟，请立即拨打 120。'
  },
  {
    slug: 'elderly-polypharmacy',
    title: '老年多重用药与服药安全',
    category: '用药安全',
    riskLevel: 'high',
    aliases: ['多重用药', '吃好几种药', '服药时间', '用药误区', '药物相互作用', '空腹吃药', '饭后吃药', '西柚', '茶水送服'],
    keywords: ['多重用药', '相互作用', '服药时间', '缓释片', '肠溶片', '掰开', '嚼碎', '西柚', '茶水', '饮酒'],
    symptoms: ['头晕', '胃部不适', '药物不良反应'],
    drugs: ['阿司匹林', '他汀类', '二甲双胍', '华法林', '阿仑膦酸钠'],
    sourceTitles: ['老年人多重用药的安全原则', '服药时间的正确选择', '常见的用药误区', '药物与食物的相互作用'],
    related: ['antihypertensive-medication', 'aspirin-insulin-safety', 'copd-respiratory-care', 'hypertension-management'],
    summary: '同时服用 5 种及以上药物易发生相互作用。切忌症状好转就停药、切忌掰开缓释/肠溶片或用茶水/牛奶/果汁送服，服他汀避免大量西柚，服药期间严禁饮酒。',
    seekDoctor: '服药后出现皮疹、黑便、明显头晕、肌肉酸痛或新发不适时，请携全部药品清单及时就诊。'
  },
  {
    slug: 'antihypertensive-medication',
    title: '降压药规范服用、漏服与停药风险',
    category: '用药安全',
    riskLevel: 'high',
    aliases: ['降压药', '漏服降压药', '忘吃降压药', '停降压药', '血压正常了能不能停药', '加倍补服'],
    keywords: ['降压药', '漏服', '补服', '加倍', '停药', '反弹', '脑卒中', '晨起'],
    symptoms: ['血压反弹', '头晕'],
    drugs: ['降压药', '氨氯地平'],
    sourceTitles: ['降压药的正确服用方式'],
    related: ['hypertension-management', 'salt-substitute-vascular-health', 'stroke-emergency'],
    summary: '血压正常是药物控制的结果而非治愈，擅自停药易致血压反弹甚至诱发脑卒中；漏服长效降压药若已接近下次服药时间则跳过，绝不可加倍补服。',
    seekDoctor: '血压波动明显、漏服后血压显著升高或需要调整降压方案时，请咨询医生，勿自行加减药。'
  },
  {
    slug: 'aspirin-insulin-safety',
    title: '阿司匹林、胰岛素与家庭药箱管理',
    category: '用药安全',
    riskLevel: 'high',
    aliases: ['阿司匹林', '胰岛素', '打胰岛素', '胰岛素保存', '过期药', '家庭药箱', '药品储存'],
    keywords: ['阿司匹林', '肠溶片', '黑便', '胰岛素', '冷藏', '25度', '注射部位', '过期药'],
    symptoms: ['胃部不适', '黑便', '注射硬结'],
    drugs: ['阿司匹林', '胰岛素'],
    sourceTitles: ['阿司匹林的用药注意事项', '胰岛素的正确使用与保存', '家庭药品的储存与清理'],
    related: ['elderly-polypharmacy', 'diabetes-management', 'dyslipidemia-chd'],
    summary: '小剂量阿司匹林肠溶片须空腹整片吞服，健康老人不宜自行服用预防；未开封胰岛素 2-8℃ 冷藏禁冷冻，开封后室温 ≤25℃ 可存 4 周，注射需轮换部位；每 3-6 个月清理过期药。',
    seekDoctor: '服用阿司匹林期间出现黑便、呕血或牙龈出血不止，或胰岛素注射后血糖剧烈波动，请立即就医。'
  },
  {
    slug: 'elderly-nutrition-hydration',
    title: '老年人膳食平衡、蛋白摄入与饮水指南',
    category: '饮食营养',
    riskLevel: 'normal',
    aliases: ['老年人饮食', '膳食指南', '喝多少水', '饮水', '蛋白质', '肌少症', '吃饭营养'],
    keywords: ['膳食', '12种', '25种', '蔬菜', '蛋白质', '1.0-1.2', '鸡蛋', '牛奶', '饮水', '1500-1700'],
    symptoms: ['口渴减弱', '乏力', '肌肉减少'],
    drugs: [],
    sourceTitles: [
      '老年人膳食的核心推荐',
      '老年人的蛋白质摄入建议',
      '老年人饮水指南',
      '《自然·医学》2025：促进健康老龄化的最佳膳食模式',
      '《自然·医学》2023：预防主要慢性病的健康饮食模式对比研究'
    ],
    related: ['aging-biology-gut-longevity', 'sarcopenia-frailty-management', 'calcium-osteoporosis'],
    summary: '建议每日食物 12 种以上，奶类 ≥300ml，优质蛋白按 1.0-1.2g/kg 体重平均分配到三餐；主动少量多次饮温白开水，每日 1500-1700ml（心衰、肾病老人需遵医嘱限水）。',
    seekDoctor: '有心力衰竭或肾功能不全需调整饮水与蛋白摄入量，或短期内体重明显下降时，请咨询医生或营养师。'
  },
  {
    slug: 'calcium-osteoporosis',
    title: '补钙、维生素D与骨质疏松预防',
    category: '骨骼健康',
    riskLevel: 'normal',
    aliases: ['补钙', '骨质疏松', '维生素D', '晒太阳', '骨密度', '吃什么补钙'],
    keywords: ['钙', '1000毫克', '维生素D', '400-600', '牛奶', '晒太阳', '骨质疏松', '骨密度'],
    symptoms: ['腰背酸痛', '身高变矮', '易骨折'],
    drugs: ['钙剂', '维生素D', '阿仑膦酸钠'],
    sourceTitles: [
      '老年人补钙与维生素D',
      '骨质疏松的预防要点',
      '《柳叶刀》2019：骨质疏松症的骨折风险评估与长期规范防治'
    ],
    related: ['sarcopenia-frailty-management', 'fall-prevention-home-safety', 'elderly-exercise-guide'],
    summary: '50 岁以上每日推荐钙 1000mg（优先 300-500ml 奶制品、豆制品、绿叶菜）和维生素 D 400-600IU（每日温和晒太阳 15-30 分钟）；女性 ≥65 岁、男性 ≥70 岁应定期查骨密度。',
    seekDoctor: '已确诊骨质疏松或发生轻微外力即骨折时，需就医评估并规范使用抗骨质疏松药物，不可仅靠补钙。'
  },
  {
    slug: 'elderly-exercise-guide',
    title: '老年人运动推荐、强度判断与慢病运动注意',
    category: '运动指导',
    riskLevel: 'normal',
    aliases: ['老年运动', '适合什么运动', '散步', '太极拳', '八段锦', '游泳', '运动心率', '慢病运动'],
    keywords: ['运动', '快走', '太极拳', '八段锦', '游泳', '150-300', '谈话测试', '170-年龄', '160/100'],
    symptoms: ['胸闷', '头晕', '心慌', '关节疼痛'],
    drugs: [],
    sourceTitles: [
      '老年人运动锻炼的总体建议',
      '适合老年人的运动项目',
      '运动强度的自我判断方法',
      '慢性病患者运动的注意事项',
      '《自然·医学》2022：日常零散高强度微活动（VILPA）降低心血管死亡风险',
      '《细胞·代谢》2024：个体化运动处方与中老年运动适应差异'
    ],
    related: ['daily-steps-sleep-rhythm', 'fall-prevention-home-safety', 'sarcopenia-frailty-management', 'copd-respiratory-care'],
    summary: '推荐快走（30-45 分钟/天）、太极拳、八段锦及水中运动，每周累计中等强度有氧 150-300 分钟；用“能说话不能唱歌”及心率约（170-年龄）把控强度，血压 >160/100mmHg 暂缓运动。',
    seekDoctor: '运动中若出现胸痛、头晕、心慌或呼吸困难，应立即停止并休息；症状不缓解请及时就医。'
  },
  {
    slug: 'fall-prevention-home-safety',
    title: '预防跌倒平衡训练与居家适老改造',
    category: '预防保健',
    riskLevel: 'normal',
    aliases: ['预防跌倒', '防摔倒', '平衡训练', '居家改造', '扶手', '防滑垫', '小夜灯'],
    keywords: ['跌倒', '平衡', '单腿站立', '直线行走', '坐立转换', '扶手', '防滑', '小夜灯'],
    symptoms: ['步态不稳', '平衡下降'],
    drugs: [],
    sourceTitles: ['平衡能力训练预防跌倒', '老年人居家安全环境改造'],
    related: ['hypoglycemia-choking-fall-aid', 'calcium-osteoporosis', 'elderly-exercise-guide', 'parkinson-sensory-prostate-care'],
    summary: '每周至少 3 次扶椅背单腿站立、坐立转换及太极拳训练；家中卫生间装扶手与防滑垫、卧室至卫生间配小夜灯、清除地毯与电线障碍物，可大幅降低跌倒骨折风险。',
    seekDoctor: '近期反复跌倒或出现明显步态不稳、头晕黑朦时，应前往医院排查神经、心血管及用药因素。'
  },
  {
    slug: 'stroke-emergency',
    title: '脑卒中（中风）快速识别与急救',
    category: '急救常识',
    riskLevel: 'emergency',
    aliases: ['中风', '脑卒中', '脑梗', '脑出血', '口角歪斜', '嘴歪', '说话含糊', '单侧无力', '偏瘫'],
    keywords: ['中风', '脑卒中', '120', '口角歪斜', '单侧无力', '含糊不清', '4.5小时', '头偏向一侧'],
    symptoms: ['口角歪斜', '一侧肢体无力', '言语含糊不清'],
    drugs: [],
    sourceTitles: [
      '脑卒中（中风）的快速识别与急救',
      '《柳叶刀·神经病学》2024 GBD研究：脑卒中的主要可干预代谢与环境风险',
      '《柳叶刀·神经病学》2023 WSO委员会：脑卒中一级预防与康复路径'
    ],
    related: ['hypertension-management', 'antihypertensive-medication', 'heart-attack-emergency'],
    summary: '牢记“中风 120”：1 看脸不对称口角歪、2 查双臂单侧无力下垂、0 听说话含糊。任一异常立即拨打 120（溶栓黄金窗 4.5 小时）；等待时平卧头偏一侧，禁喂水喂药。',
    seekDoctor: '属于最高紧急程度！出现任何疑似中风征兆请立即拨打 120，切勿等待观察或自行服药。'
  },
  {
    slug: 'heart-attack-emergency',
    title: '心肌梗死与剧烈胸痛急救',
    category: '急救常识',
    riskLevel: 'emergency',
    aliases: ['心肌梗死', '心梗', '胸痛', '胸口剧痛', '胸骨后疼痛', '大汗', '濒死感'],
    keywords: ['心肌梗死', '心梗', '胸骨后', '压榨性疼痛', '大汗', '15分钟', '120', '硝酸甘油', '静坐'],
    symptoms: ['胸骨后压榨性疼痛', '左肩下颌放射痛', '大汗', '濒死感'],
    drugs: ['硝酸甘油'],
    sourceTitles: ['心肌梗死发作的急救措施'],
    related: ['dyslipidemia-chd', 'stroke-emergency', 'elderly-exercise-guide'],
    summary: '胸骨后压榨痛、放射至左肩背下颌伴大汗且持续 >15 分钟，高度警惕心梗：立即停止活动就地静坐/半卧、拨打 120（禁自行前往医院），有医嘱可舌下含服硝酸甘油（最多 3 次）。',
    seekDoctor: '属于最高紧急程度！立即拨打 120 急救电话，解开领口保持镇静等待救护车。'
  },
  {
    slug: 'hypoglycemia-choking-fall-aid',
    title: '低血糖、噎食卡喉与跌倒后应急处理',
    category: '急救常识',
    riskLevel: 'emergency',
    aliases: ['低血糖急救', '噎食', '异物卡喉', '海姆立克', '跌倒后怎么办', '摔倒后怎么起', '髋部骨折'],
    keywords: ['低血糖', '3.9', '方糖', '果汁', '昏迷禁喂', '噎食', '海姆立克', '跌倒', '不要急于起身', '48小时'],
    symptoms: ['心慌手抖出冷汗', '不能说话面色青紫', '跌倒剧痛畸形'],
    drugs: [],
    sourceTitles: ['低血糖发作的识别与处理', '老人噎食（异物卡喉）的急救', '老年人跌倒后的正确处理'],
    related: ['diabetes-management', 'fall-prevention-home-safety', 'stroke-emergency'],
    summary: '血糖 <3.9 且清醒者立即吃 15-20g 快速升糖食物，昏迷者禁喂食并拨打 120；噎食清醒用海姆立克冲击法；跌倒怀疑骨折勿强行扶起搬动，观察 48 小时防颅内出血。',
    seekDoctor: '意识不清、气道梗阻、怀疑髋部骨折或跌倒后出现头痛呕吐嗜睡，必须立即拨打 120 就医。'
  },
  {
    slug: 'preventive-care-vaccines',
    title: '老年疫苗接种、定期体检与四季防护',
    category: '预防保健',
    riskLevel: 'normal',
    aliases: ['打疫苗', '流感疫苗', '肺炎疫苗', '带状疱疹疫苗', '体检项目', '换季防护', '防中暑防寒'],
    keywords: ['流感疫苗', '23价肺炎', '带状疱疹', '体检', '骨密度', '眼底', '冬季保暖', '空调26度'],
    symptoms: [],
    drugs: [],
    sourceTitles: [
      '老年人建议接种的疫苗',
      '老年人定期体检的重点项目',
      '四季健康防护要点',
      '《自然》2025 威尔士自然实验：带状疱疹疫苗接种与降低痴呆风险'
    ],
    related: ['dementia-prevention-14-factors', 'hypertension-management', 'mental-sleep-cognition'],
    summary: '建议稳定期老人每年秋季接种流感疫苗、接种 23 价肺炎疫苗及带状疱疹疫苗；每年至少一次重点体检；冬季防寒慢起、夏季空调 ≥26℃、换季勤测血压。',
    seekDoctor: '慢性病急性发作期接种疫苗前需咨询门诊医生；体检发现异常指标请及时专科复查。'
  },
  {
    slug: 'mental-sleep-cognition',
    title: '心理健康、睡眠卫生与认知障碍识别',
    category: '心理健康',
    riskLevel: 'normal',
    aliases: ['失眠', '睡眠不好', '睡不着', '老年痴呆', '认知障碍', '记性差', '抑郁', '情绪低落'],
    keywords: ['睡眠', '6-8小时', '午睡30分钟', '安眠药', '认知障碍', '记忆', '迷路', '抑郁', '两周'],
    symptoms: ['失眠', '记忆力减退', '情绪低落两周以上', '熟悉地方迷路'],
    drugs: ['安眠药'],
    sourceTitles: ['老年人心理健康的维护', '老年人的睡眠卫生建议', '认知功能下降的早期信号'],
    related: ['dementia-prevention-14-factors', 'daily-steps-sleep-rhythm', 'elderly-exercise-guide'],
    summary: '每日睡眠 6-8 小时、午睡 ≤30 分钟，勿自行长期服安眠药；区分正常健忘与认知障碍早期信号（反复提问、迷路、理财变难）；情绪低落超两周应警惕老年抑郁并就诊。',
    seekDoctor: '长期失眠、出现认知功能明显退化信号或持续两周情绪低落兴趣减退时，请到记忆门诊/睡眠门诊/精神心理科就诊。'
  },

  // ========== 新增 5 篇国际顶刊循证专题 ==========
  {
    slug: 'dementia-prevention-14-factors',
    title: '《柳叶刀》痴呆预防14项可控因素与脑健康保护',
    category: '心理健康',
    riskLevel: 'normal',
    aliases: ['预防痴呆', '14项风险因素', '柳叶刀痴呆报告', '带状疱疹疫苗预防痴呆', '听力损失与痴呆', '视力与痴呆'],
    keywords: ['柳叶刀', 'Lancet', 'Nature', '14项风险因素', '45%', 'LDL胆固醇', '视力障碍', '听力损失', '带状疱疹疫苗', '血压控制'],
    symptoms: ['记忆力减退', '听力下降', '视物模糊', '社交孤立'],
    drugs: ['带状疱疹疫苗', '降压药', '他汀类'],
    sourceTitles: [
      '《柳叶刀》2024：预防痴呆的14项可控风险因素',
      '《自然》2025 威尔士自然实验：带状疱疹疫苗接种与降低痴呆风险',
      '《自然·医学》2025 CRHCP随访：控制高血压可显著降低全因痴呆风险',
      '认知功能下降的早期信号'
    ],
    related: ['mental-sleep-cognition', 'daily-steps-sleep-rhythm', 'preventive-care-vaccines'],
    summary: '2024年《柳叶刀》报告明确14项可干预风险因素（新增高LDL胆固醇与未矫正视力障碍），充分控制可延缓或预防约45%的痴呆；《自然》及《自然·医学》2025年研究进一步证实接种带状疱疹疫苗与长期稳住血压有助于保护晚年认知。',
    seekDoctor: '出现明显听力/视力下降应及时验配助听器或诊治眼疾；如反复询问同一问题、熟悉场所迷路，请尽早前往记忆门诊评估。'
  },
  {
    slug: 'sarcopenia-frailty-management',
    title: '《柳叶刀》老年肌少症与衰弱综合征防治',
    category: '骨骼健康',
    riskLevel: 'normal',
    aliases: ['肌少症', '肌肉流失', '老年衰弱', '衰弱综合征', '握力下降', '起身困难', '抗阻训练'],
    keywords: ['柳叶刀', 'Lancet', '肌少症', '老年衰弱', '抗阻运动', '弹力带', '蛋白质', '步速', '多重用药审查'],
    symptoms: ['握力下降', '步速变慢', '起身费力', '体重不明下降', '易疲劳'],
    drugs: ['多重用药审查'],
    sourceTitles: [
      '《柳叶刀》2019：老年肌少症的识别与抗阻运动营养干预',
      '《柳叶刀》2019：老年衰弱综合征的筛查、多组分运动与多重用药审查',
      '老年人的蛋白质摄入建议'
    ],
    related: ['calcium-osteoporosis', 'elderly-nutrition-hydration', 'aging-biology-gut-longevity'],
    summary: '《柳叶刀》综述指出，握力减弱、椅坐起立费力、步速 ≤0.8m/s 是肌少症与衰弱的重要信号；最核心的逆转手段是渐进式抗阻力量训练（弹力带、坐姿抬腿）+ 三餐足量优质蛋白 + 定期精简多重用药。',
    seekDoctor: '老人半年内非刻意减重超过 5%、频繁跌倒或独立完成起坐穿衣明显困难时，请到老年医学科做衰弱与肌少症评估。'
  },
  {
    slug: 'aging-biology-gut-longevity',
    title: '《细胞》与《自然》衰老标志、肠道菌群与长寿营养',
    category: '饮食营养',
    riskLevel: 'normal',
    aliases: ['衰老标志', '十二大衰老标志', '肠道菌群', '肠道微生态', '长寿营养', '65岁以上蛋白质', '健康老龄化'],
    keywords: ['细胞', 'Cell', '自然', 'Nature', '衰老标志', '慢性炎症', '肠道菌群', '膳食纤维', '65岁以上蛋白质', '自噬'],
    symptoms: ['消化吸收减弱', '排便规律改变', '慢性炎症'],
    drugs: [],
    sourceTitles: [
      '《细胞》2023：衰老的十二大生物学标志与慢病炎症干预启示',
      '《细胞》2022：营养与长寿综述——65岁以上老人需适度提高优质蛋白防衰弱',
      '《自然·代谢》2021：健康老龄化与肠道菌群多样性及膳食纤维关联',
      '《自然·医学》2025：促进健康老龄化的最佳膳食模式'
    ],
    related: ['elderly-nutrition-hydration', 'sarcopenia-frailty-management', 'preventive-care-vaccines'],
    summary: '《细胞》综述揭示慢性炎症、细胞自噬减弱与肠道菌群失调是可调节的核心衰老标志，65岁以上老人需适当提高优质蛋白比例而切忌极端节食；《自然·代谢》证实多样化膳食纤维与有益菌群特征与更长健康寿命相关。',
    seekDoctor: '伴有慢性肾病需控制蛋白总量，或出现持续腹泻、黑便及不明原因消瘦时，请咨询临床营养师或消化科医生。'
  },
  {
    slug: 'salt-substitute-vascular-health',
    title: '《自然·医学》低钠富钾代盐与高龄降压循证',
    category: '慢病管理',
    riskLevel: 'high',
    aliases: ['低钠盐', '代盐', '富钾盐', 'DECIDE-Salt', '高龄降压', '75岁以上降压'],
    keywords: ['自然', 'Nature', '柳叶刀', 'Lancet', '低钠盐', '代盐', 'DECIDE-Salt', '高钾血症', 'BPLTTC', '肾功能'],
    symptoms: ['血压偏高', '钾代谢异常风险'],
    drugs: ['厄贝沙坦', '螺内酯', '降压药'],
    sourceTitles: [
      '《自然·医学》2023 DECIDE-Salt试验：低钠富钾代盐降压与肾病禁忌',
      '《柳叶刀》2021 BPLTTC荟萃分析：高龄老人规范降压同样获益',
      '控盐减盐的实用技巧'
    ],
    related: ['hypertension-management', 'antihypertensive-medication', 'elderly-polypharmacy'],
    summary: '《自然·医学》DECIDE-Salt 试验表明老年人群使用低钠富钾代盐可显著降压并减少心血管事件；《柳叶刀》BPLTTC 也证实75岁以上老人规范降压同样受益。但严重肾病或服保钾药物者用低钠代盐前须经医生评估防高钾血症。',
    seekDoctor: '肾功能不全、高钾血症或正在服用普利/沙坦/螺内酯类药物的老人，更换低钠富钾代盐前请先咨询医生并复查血钾。'
  },
  {
    slug: 'daily-steps-sleep-rhythm',
    title: '《柳叶刀》每日最佳步数与《自然》黄金7小时睡眠',
    category: '运动指导',
    riskLevel: 'normal',
    aliases: ['每日步数', '每天走多少步', '6000步', '8000步', '7小时睡眠', '睡多久最好', '微活动VILPA'],
    keywords: ['柳叶刀', 'Lancet', '自然', 'Nature', '6000-8000步', '7小时睡眠', 'VILPA', '6小时', '昼夜节律'],
    symptoms: ['失眠早醒', '白天嗜睡', '久坐乏力'],
    drugs: [],
    sourceTitles: [
      '《柳叶刀·公共卫生》2022：60岁以上老人每日6000-8000步死亡风险最低',
      '《自然·衰老》2022：中老年人每晚约7小时规律睡眠最利于认知与心理健康',
      '《自然·通讯》2021：中老年长期睡眠不足（≤6小时）增加痴呆风险',
      '《自然·医学》2022：日常零散高强度微活动（VILPA）降低心血管死亡风险'
    ],
    related: ['elderly-exercise-guide', 'mental-sleep-cognition', 'dementia-prevention-14-factors', 'ckd-gout-metabolic-care'],
    summary: '《柳叶刀·公共卫生》证实60岁以上老人每日走 6000–8000 步即可获得最佳长寿收益，无需硬冲一万步；《自然·衰老》与《自然·通讯》显示每晚保持约 7 小时规律睡眠最利于护脑防痴呆，长期 ≤6 小时则显著增险。',
    seekDoctor: '步行时出现膝踝剧痛、胸闷气短，或长期夜间打鼾憋醒、失眠持续数月者，应及时到心内科、骨科或睡眠门诊评估。'
  },
  {
    slug: 'cardiovascular-afib-heart-failure',
    title: '老年冠心病、房颤抗凝与心力衰竭管理',
    category: '慢病管理',
    riskLevel: 'high',
    aliases: ['房颤', '心房颤动', '心力衰竭', '心衰', '心律失常', '新型口服抗凝药', '利伐沙班', '阿哌沙班', '达格列净'],
    keywords: ['房颤', '心衰', '心力衰竭', '冠心病', '抗凝', '利伐沙班', '阿哌沙班', '华法林', '达格列净', '恩格列净', '心率', '下肢水肿', 'atrial fibrillation', 'heart failure'],
    symptoms: ['心悸', '气短喘憋', '夜间阵发性呼吸困难', '下肢浮肿'],
    drugs: ['利伐沙班', '阿哌沙班', '华法林', '美托洛尔', '达格列净', '恩格列净', '缬沙坦'],
    sourceTitles: [
      '冠心病患者的日常注意事项',
      '药品说明：利伐沙班',
      '药品说明：阿哌沙班',
      '药品说明：达格列净',
      '药品说明：美托洛尔',
      '药品说明：华法林'
    ],
    related: ['hypertension-management', 'heart-attack-emergency', 'salt-substitute-vascular-health'],
    summary: '老年房颤预防脑卒中需评估抗凝指征，规范使用利伐沙班、阿哌沙班或华法林切勿自行停药；心力衰竭老人需每日清晨测体重（3天内骤增 >2kg 警惕水钠潴留），并结合 SGLT2 抑制剂与心率血压控制长期随访。',
    seekDoctor: '出现夜间憋醒不能平卧、双下肢明显浮肿、黑便牙龈出血或心率过快/过慢伴晕厥时，请立即就医。'
  },
  {
    slug: 'copd-respiratory-care',
    title: '老年慢阻肺、老慢支与呼吸康复防护',
    category: '慢病管理',
    riskLevel: 'high',
    aliases: ['慢阻肺', 'COPD', '老慢支', '慢性支气管炎', '肺气肿', '吸入剂', '缩唇呼吸', '腹式呼吸', '噻托溴铵'],
    keywords: ['慢阻肺', 'COPD', '支气管炎', '肺气肿', '噻托溴铵', '吸入剂', '缩唇呼吸', '腹式呼吸', '流感疫苗', '肺炎疫苗', '血氧'],
    symptoms: ['慢性咳嗽', '咳痰', '活动后气短', '胸闷喘息'],
    drugs: ['噻托溴铵'],
    sourceTitles: [
      '药品说明：噻托溴铵',
      '老年人建议接种的疫苗',
      '慢性病患者运动的注意事项'
    ],
    related: ['preventive-care-vaccines', 'elderly-exercise-guide', 'elderly-polypharmacy'],
    summary: '老年慢阻肺与老慢支核心在严格戒烟、远离油烟粉尘并规范长效吸入制剂（如噻托溴铵）；配合每日缩唇呼气与腹式呼吸训练、接种流感及肺炎疫苗，可显著减少冬季急性加重住院风险。',
    seekDoctor: '若痰量骤增变黄绿浓痰、静息状态下也喘憋明显、口唇发绀或指夹血氧饱和度持续低于 90%，需立即就医急诊。'
  },
  {
    slug: 'ckd-gout-metabolic-care',
    title: '老年慢性肾病、高尿酸与痛风护肾方案',
    category: '慢病管理',
    riskLevel: 'high',
    aliases: ['慢性肾病', '肾功能不全', '血肌酐', '痛风', '高尿酸', '高尿酸血症', '别嘌醇', '非布司他', '护肾'],
    keywords: ['慢性肾病', '肾功能', '肌酐', '痛风', '高尿酸', '别嘌醇', '非布司他', '低嘌呤', '360', '高钾', '止痛药伤肾', 'kidney', 'gout'],
    symptoms: ['关节红肿剧痛', '夜尿增多', '泡沫尿', '下肢轻度浮肿'],
    drugs: ['别嘌醇', '非布司他', '达格列净', '缬沙坦'],
    sourceTitles: [
      '药品说明：别嘌醇',
      '药品说明：非布司他',
      '药品说明：达格列净',
      '《自然·医学》2023 DECIDE-Salt试验：低钠富钾代盐降压与肾病禁忌'
    ],
    related: ['salt-substitute-vascular-health', 'diabetes-management', 'elderly-nutrition-hydration'],
    summary: '老年人肾功能随增龄有所减退，应避免盲目长期服用止痛药或成分不明偏方护肾；痛风与高尿酸缓解期须在医生指导下小剂量起步长期达标降尿酸（血尿酸多控制 <360 μmol/L），注意低嘌呤饮食与足量饮水（合并严重心肾水肿者需遵医嘱限水）。',
    seekDoctor: '出现突发少尿/无尿、持续泡沫尿、严重水肿，或服别嘌醇等药物后出现皮疹瘙痒发热，必须立即停药就医。'
  },
  {
    slug: 'parkinson-sensory-prostate-care',
    title: '帕金森照护、老年视听衰退与前列腺管理',
    category: '预防保健',
    riskLevel: 'normal',
    aliases: ['帕金森', '帕金森病', '手抖', '动作变慢', '白内障', '青光眼', '听力下降', '前列腺增生', '夜尿多', '坦索罗辛'],
    keywords: ['帕金森', '左旋多巴', '震颤', '白内障', '青光眼', '听力', '助听器', '前列腺增生', '坦索罗辛', '非那雄胺', '夜尿', 'parkinson', 'cataract'],
    symptoms: ['静止性手抖', '步态僵硬', '视物模糊', '听不清对话', '夜尿频繁', '排尿费力'],
    drugs: ['左旋多巴卡比多巴', '坦索罗辛', '非那雄胺'],
    sourceTitles: [
      '药品说明：左旋多巴卡比多巴',
      '药品说明：坦索罗辛',
      '药品说明：非那雄胺',
      '《柳叶刀》2024：预防痴呆的14项可控风险因素'
    ],
    related: ['fall-prevention-home-safety', 'dementia-prevention-14-factors', 'elderly-polypharmacy'],
    summary: '帕金森病患者按固定生物钟服药（避免与高蛋白餐同服干扰吸收）并注重防跌倒；及时矫治白内障与选配助听器不仅改善生活质量，也能降低《柳叶刀》提示的晚年痴呆与跌倒风险；老年男性夜尿排尿困难宜规范评估良性前列腺增生。',
    seekDoctor: '突然出现排尿完全解不出（急性尿潴留）、突发单眼剧痛视力骤降（警惕青光眼），或帕金森患者擅自停药导致僵直高热时，请立即急诊。'
  }
];

let wikiCache = { index: null, pages: new Map(), loadedAt: 0 };

function ensureDirs() {
  fs.mkdirSync(WIKI_DIR, { recursive: true });
  fs.mkdirSync(PAGES_DIR, { recursive: true });
}

function invalidateWikiCache() {
  wikiCache = { index: null, pages: new Map(), loadedAt: 0 };
}

// 从正文中提取分条核心要点（按句号/分号拆解，过滤过短片段）
function extractBulletPoints(docs) {
  const points = [];
  const seen = new Set();
  for (const doc of docs) {
    const sentences = String(doc.content || '')
      .split(/(?<=[。；！？])/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 8);
    for (const s of sentences) {
      const clean = s.replace(/\s+/g, ' ');
      if (seen.has(clean)) continue;
      seen.add(clean);
      points.push({ text: clean, source: doc.title, origin: doc.source || '权威健康知识库' });
    }
  }
  return points;
}

// 提取常见关键数字阈值（如 140/90mmHg、1500-1700毫升、4.5小时 等）
function extractKeyMetrics(docs) {
  const metrics = [];
  const seen = new Set();
  const metricRegex = /[^，。；：]*(?:\d+(?:[-–~./]\d+)?\s*(?:mmHg|mmol\/L|g|克|毫克|mg|毫升|ml|分钟|小时|天|次|%|岁|度|℃|国际单位|IU))[^，。；]*/gi;
  for (const doc of docs) {
    const matches = String(doc.content || '').match(metricRegex) || [];
    for (const raw of matches) {
      const item = raw.trim();
      if (item.length < 5 || item.length > 75 || seen.has(item)) continue;
      seen.add(item);
      metrics.push(item);
      if (metrics.length >= 6) return metrics;
    }
  }
  return metrics;
}

function splitActionAndWarning(points) {
  const actions = [];
  const warnings = [];
  for (const pt of points) {
    if (/不要|不能|不可|禁止|切勿|避免|不宜|严禁|警惕|禁忌|禁用|慎用|误区|急救|120/.test(pt.text)) {
      warnings.push(pt);
    } else {
      actions.push(pt);
    }
  }
  return {
    actions: actions.slice(0, 6),
    warnings: warnings.slice(0, 5)
  };
}

async function synthesizeWithLLM(blueprint, docs) {
  if (!deepseekConfig.apiKey) return null;
  const rawMaterial = docs
    .map((d, idx) => `[${idx + 1}] 《${d.title}》（${d.source || '知识库'}）：${d.content}`)
    .join('\n');

  const prompt = `请把下面关于“${blueprint.title}”的权威老年健康资料，提炼为一篇面向老年人及其家属的百科综述。
严格要求：
1. 必须完全忠于给定资料，不得编造任何数字、药物或结论。
2. 输出严格 JSON（不要 markdown 代码块）：
{
  "summary": "60-100字核心结论",
  "actions": ["日常操作要点1", "要点2", "要点3", "要点4"],
  "metrics": ["关键数值指标1", "指标2"],
  "warnings": ["安全禁忌或风险提醒1", "提醒2"],
  "seekDoctor": "40-80字就医指征"
}

原始资料：
${rawMaterial}`;

  try {
    const res = await axios.post(
      deepseekConfig.chatCompletionsUrl,
      {
        model: deepseekConfig.model,
        messages: [
          { role: 'system', content: '你是严谨的老年健康百科编审，只输出合法 JSON，不虚构任何医学数据。' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.2,
        max_tokens: 700
      },
      {
        headers: { Authorization: `Bearer ${deepseekConfig.apiKey}`, 'Content-Type': 'application/json' },
        timeout: 20000
      }
    );
    const raw = res.data?.choices?.[0]?.message?.content || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]);
    if (!parsed.summary || !Array.isArray(parsed.actions)) return null;
    return parsed;
  } catch (err) {
    console.warn(`Wiki LLM 提炼降级为确定性编译 (${blueprint.slug}):`, err.message);
    return null;
  }
}

function buildWikiPageMarkdown(pageData, titleBySlug) {
  const frontmatter = [
    '---',
    `slug: ${pageData.slug}`,
    `title: ${pageData.title}`,
    `category: ${pageData.category}`,
    `riskLevel: ${pageData.riskLevel}`,
    `authority: ${pageData.authority}`,
    `updatedAt: ${pageData.updatedAt}`,
    `sourcesCount: ${pageData.sources.length}`,
    '---'
  ].join('\n');

  const relatedLinks = (pageData.related || [])
    .map((relSlug) => `- [[${relSlug}|${titleBySlug.get(relSlug) || relSlug}]]`)
    .join('\n');

  const sourceLines = pageData.sources
    .map((s, idx) => `${idx + 1}. 《${s.title}》${s.source ? ` — ${s.source}` : ''}${s.sourceUrl ? ` | ${s.sourceUrl}` : ''}`)
    .join('\n');

  return `${frontmatter}

# ${pageData.title}

## 核心结论
${pageData.summary}

## 日常操作要点
${pageData.actions.map((item) => `- ${item}`).join('\n')}

## 关键指标与阈值
${pageData.metrics.length ? pageData.metrics.map((m) => `- ${m}`).join('\n') : '- 各项控制目标因基础疾病存在差异，请由主治医生个体化设定。'}

## 安全禁忌与注意事项
${pageData.warnings.length ? pageData.warnings.map((w) => `- ${w}`).join('\n') : '- 涉及用药调整或身体不适时，切勿自行更改治疗方案。'}

## 何时必须就医
${pageData.seekDoctor}

## 关联百科
${relatedLinks || '- 暂无关联词条'}

## 原始权威依据
${sourceLines}
`;
}

function parseMarkdownPage(rawMarkdown, slug) {
  const fmMatch = rawMarkdown.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const meta = { slug };
  let body = rawMarkdown;
  if (fmMatch) {
    body = fmMatch[2].trim();
    for (const line of fmMatch[1].split('\n')) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        const val = line.slice(idx + 1).trim();
        meta[key] = key === 'authority' || key === 'sourcesCount' ? Number(val) : val;
      }
    }
  }

  const sections = {};
  const sectionRegex = /^##\s+(.+)\n([\s\S]*?)(?=^##\s+|(?![\s\S]))/gm;
  let match;
  while ((match = sectionRegex.exec(body)) !== null) {
    sections[match[1].trim()] = match[2].trim();
  }

  const toLines = (text) => String(text || '')
    .split('\n')
    .map((line) => line.replace(/^[-*\d.]+\s*/, '').trim())
    .filter(Boolean);

  const relatedLinks = [];
  const wikiLinkRegex = /\[\[([^|\]]+)\|?([^\]]*)\]\]/g;
  const relText = sections['关联百科'] || '';
  let linkMatch;
  while ((linkMatch = wikiLinkRegex.exec(relText)) !== null) {
    relatedLinks.push({ slug: linkMatch[1].trim(), title: (linkMatch[2] || linkMatch[1]).trim() });
  }

  const rawSourceLines = toLines(sections['原始权威依据']);
  const rawSourceItems = rawSourceLines.map((line) => {
    const [labelPart, urlPart] = line.split(/\s*\|\s*(?=https?:\/\/)/);
    return {
      text: labelPart ? labelPart.trim() : line,
      url: urlPart ? urlPart.trim() : ''
    };
  });

  return {
    ...meta,
    summary: sections['核心结论'] || '',
    actions: toLines(sections['日常操作要点']),
    metrics: toLines(sections['关键指标与阈值']),
    warnings: toLines(sections['安全禁忌与注意事项']),
    seekDoctor: sections['何时必须就医'] || '',
    relatedLinks,
    rawSources: rawSourceItems.map((item) => item.text),
    rawSourceItems,
    markdown: rawMarkdown
  };
}

function buildIndexMarkdown(indexData) {
  const lines = [
    '# 康伴老年健康百科总目录（Layer 1 Index）',
    '',
    `> 更新时间：${indexData.updatedAt} ｜ 收录专题：${indexData.pages.length} 篇 ｜ 底层知识依据：${indexData.totalSourceDocs} 条`,
    ''
  ];
  const byCategory = new Map();
  for (const page of indexData.pages) {
    if (!byCategory.has(page.category)) byCategory.set(page.category, []);
    byCategory.get(page.category).push(page);
  }
  for (const [category, pages] of byCategory.entries()) {
    lines.push(`## ${category}`);
    for (const p of pages) {
      const riskLabel = p.riskLevel === 'emergency' ? ' [急症急救]' : p.riskLevel === 'high' ? ' [高危谨慎]' : '';
      lines.push(`- **[[${p.slug}|${p.title}]]**${riskLabel} — ${p.summary}（依据 ${p.sourceCount} 条）`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

async function loadSourceDocuments(overrideDocs = null) {
  if (Array.isArray(overrideDocs) && overrideDocs.length) return overrideDocs;
  if (mongoose.connection.readyState === 1) {
    const Knowledge = require('../models/Knowledge');
    const dbDocs = await Knowledge.find({ status: 'published' }).lean();
    if (dbDocs.length) return dbDocs;
  }
  return [...knowledgeSeed, ...journalEvidenceSeed].map((doc, index) => ({
    _id: `seed-${index + 1}`,
    ...doc,
    riskLevel: doc.riskLevel || assessRisk(`${doc.title} ${doc.content}`).riskLevel,
    status: 'published'
  }));
}

function computeSourceBreakdown(sourceDocs) {
  const bySourceType = {};
  for (const doc of sourceDocs) {
    const key = doc.sourceType || 'unknown';
    bySourceType[key] = (bySourceType[key] || 0) + 1;
  }
  return {
    totalDocs: sourceDocs.length,
    bySourceType,
    byPlatform: {
      journals: sourceDocs.filter((d) => d.sourceType === 'guideline' && /doi\.org/i.test(d.sourceUrl || '')).length,
      zenodo: sourceDocs.filter((d) => /^Zenodo/i.test(d.source || '')).length,
      githubKg: sourceDocs.filter((d) => /QASystemOnMedicalKG/i.test(d.source || '')).length,
      githubQa: sourceDocs.filter((d) => /cMedQA2/i.test(d.source || '')).length,
      official: sourceDocs.filter((d) => d.sourceType === 'official').length,
      drugs: sourceDocs.filter((d) => d.sourceType === 'drug').length
    }
  };
}

function pickSupplementaryExternalDocs(bp, sourceDocs, excludedTitles, limit = 3) {
  const matchTerms = [...(bp.keywords || []), ...(bp.aliases || []), ...(bp.drugs || [])]
    .map((t) => String(t || '').trim().toLowerCase())
    .filter((t) => t.length >= 2);

  return sourceDocs
    .filter((doc) => !excludedTitles.has(doc.title) && (doc.authority || 1) >= 2)
    .map((doc) => {
      const hay = `${doc.title} ${(doc.tags || []).join(' ')} ${doc.source || ''}`.toLowerCase();
      let score = 0;
      for (const term of matchTerms) {
        if (hay.includes(term)) score += 2;
      }
      if (doc.category === bp.category) score += 1.5;
      if (doc.sourceUrl) score += 1.5;
      if (/doi\.org|zenodo\.org/i.test(doc.sourceUrl || '')) score += 1.5;
      if (/QASystemOnMedicalKG/i.test(doc.source || '')) score += 1;
      return { doc, score };
    })
    .filter((item) => item.score >= 3.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.doc);
}

async function compileWiki({ docs = null, useLLM = false, reason = '全量编译三层知识百科' } = {}) {
  ensureDirs();
  const sourceDocs = await loadSourceDocuments(docs);
  const corpusBreakdown = computeSourceBreakdown(sourceDocs);
  const docByTitle = new Map();
  sourceDocs.forEach((doc) => {
    if (!docByTitle.has(doc.title)) docByTitle.set(doc.title, doc);
  });

  const titleBySlug = new Map(TOPIC_BLUEPRINTS.map((bp) => [bp.slug, bp.title]));
  const updatedAt = new Date().toISOString();
  const compiledPages = [];

  for (const bp of TOPIC_BLUEPRINTS) {
    const matchedDocs = bp.sourceTitles
      .map((title) => docByTitle.get(title))
      .filter(Boolean);

    // 优先使用专题显式绑定的权威中文依据（保持核心摘要稳定），同时补充高权威顶刊 / Zenodo / GitHub 依据供溯源
    const bulletDocs = matchedDocs.length
      ? matchedDocs
      : sourceDocs.filter((d) => d.category === bp.category && (d.authority || 1) >= 2).slice(0, 3);

    const excludedTitles = new Set(bulletDocs.map((d) => d.title));
    const supplementLimit = Math.max(0, Math.min(3, 9 - bulletDocs.length));
    const supplementaryDocs = supplementLimit > 0
      ? pickSupplementaryExternalDocs(bp, sourceDocs, excludedTitles, supplementLimit)
      : [];

    // 若专题非药物类且仅有少量核心中文指南/药品说明，吸收一条中文医学图谱条目丰富要点
    const nonDrugBulletsCount = bulletDocs.filter((d) => d.sourceType !== 'drug').length;
    const kgBullets = nonDrugBulletsCount === 0
      ? supplementaryDocs.filter((d) => /QASystemOnMedicalKG/i.test(d.source || '')).slice(0, 1)
      : [];

    const fallbackCategoryDocs = [...bulletDocs, ...kgBullets];
    const allSourceDocsForLinks = [...bulletDocs, ...supplementaryDocs];

    const points = extractBulletPoints(fallbackCategoryDocs);
    const { actions, warnings } = splitActionAndWarning(points);
    const metrics = extractKeyMetrics(fallbackCategoryDocs);
    const llmSynthesis = useLLM ? await synthesizeWithLLM(bp, fallbackCategoryDocs) : null;

    const maxAuthority = allSourceDocsForLinks.reduce((max, d) => Math.max(max, d.authority || 1), 1);
    const derivedRisk = bp.riskLevel || (allSourceDocsForLinks.some((d) => d.riskLevel === 'emergency')
      ? 'emergency'
      : allSourceDocsForLinks.some((d) => d.riskLevel === 'high') ? 'high' : 'normal');

    const pageData = {
      slug: bp.slug,
      title: bp.title,
      category: bp.category,
      riskLevel: derivedRisk,
      authority: maxAuthority,
      updatedAt,
      summary: llmSynthesis?.summary || bp.summary,
      actions: llmSynthesis?.actions?.length ? llmSynthesis.actions : (actions.length ? actions.map((a) => a.text) : points.slice(0, 4).map((p) => p.text)),
      metrics: llmSynthesis?.metrics?.length ? llmSynthesis.metrics : metrics,
      warnings: llmSynthesis?.warnings?.length ? llmSynthesis.warnings : warnings.map((w) => w.text),
      seekDoctor: llmSynthesis?.seekDoctor || bp.seekDoctor,
      related: bp.related,
      sources: allSourceDocsForLinks.map((d) => ({
        id: String(d._id || ''),
        title: d.title,
        source: d.source || '',
        sourceUrl: d.sourceUrl || '',
        authority: d.authority || 1,
        riskLevel: d.riskLevel || 'normal'
      }))
    };

    const markdown = buildWikiPageMarkdown(pageData, titleBySlug);
    fs.writeFileSync(path.join(PAGES_DIR, `${bp.slug}.md`), markdown, 'utf8');

    compiledPages.push({
      slug: bp.slug,
      title: bp.title,
      category: bp.category,
      summary: pageData.summary,
      aliases: bp.aliases,
      keywords: bp.keywords,
      symptoms: bp.symptoms,
      drugs: bp.drugs,
      riskLevel: pageData.riskLevel,
      authority: pageData.authority,
      related: bp.related,
      sourceTitles: pageData.sources.map((s) => s.title),
      sourceCount: pageData.sources.length,
      updatedAt
    });
  }

  const categories = [...new Set(compiledPages.map((p) => p.category))];
  const indexData = {
    version: '1.0.0',
    architecture: '3-layer-index-wiki-rag',
    updatedAt,
    totalPages: compiledPages.length,
    totalSourceDocs: sourceDocs.length,
    corpusBreakdown,
    categories,
    pages: compiledPages
  };

  fs.writeFileSync(INDEX_JSON_PATH, `${JSON.stringify(indexData, null, 2)}\n`, 'utf8');
  fs.writeFileSync(INDEX_MD_PATH, buildIndexMarkdown(indexData), 'utf8');

  const logEntry = `## [${updatedAt.slice(0, 19).replace('T', ' ')}] compile | ${reason}\n- 模式：${useLLM && deepseekConfig.apiKey ? 'DeepSeek LLM 综合提炼' : '确定性结构化编译'}\n- 专题百科：${compiledPages.length} 篇 ｜ 覆盖原始知识：${sourceDocs.length} 条\n\n`;
  if (!fs.existsSync(LOG_MD_PATH)) {
    fs.writeFileSync(LOG_MD_PATH, `# 康伴 LLM Wiki 维护日志\n\n${logEntry}`, 'utf8');
  } else {
    fs.appendFileSync(LOG_MD_PATH, logEntry, 'utf8');
  }

  invalidateWikiCache();
  const lint = lintWiki();
  return { index: indexData, lint };
}

function loadWikiIndex() {
  if (wikiCache.index) return wikiCache.index;
  if (!fs.existsSync(INDEX_JSON_PATH)) return null;
  const parsed = JSON.parse(fs.readFileSync(INDEX_JSON_PATH, 'utf8'));
  wikiCache.index = parsed;
  wikiCache.loadedAt = Date.now();
  return parsed;
}

function getWikiPage(slug) {
  if (!slug || !/^[a-z0-9-]+$/i.test(slug)) return null;
  if (wikiCache.pages.has(slug)) return wikiCache.pages.get(slug);
  const filePath = path.join(PAGES_DIR, `${slug}.md`);
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = parseMarkdownPage(raw, slug);
  const index = loadWikiIndex();
  const indexMeta = index?.pages?.find((p) => p.slug === slug);
  const enriched = {
    ...parsed,
    aliases: indexMeta?.aliases || [],
    keywords: indexMeta?.keywords || [],
    symptoms: indexMeta?.symptoms || [],
    drugs: indexMeta?.drugs || [],
    sourceTitles: indexMeta?.sourceTitles || [],
    _normalizedCorpus: [
      parsed.title,
      parsed.summary,
      ...(parsed.actions || []),
      ...(parsed.metrics || []),
      ...(parsed.warnings || []),
      parsed.seekDoctor,
      ...(indexMeta?.keywords || []),
      ...(indexMeta?.aliases || [])
    ].join(' ').toLowerCase(),
    relatedPages: (parsed.relatedLinks || []).map((rel) => {
      const meta = index?.pages?.find((p) => p.slug === rel.slug);
      return {
        slug: rel.slug,
        title: meta?.title || rel.title,
        category: meta?.category || '',
        summary: meta?.summary || ''
      };
    })
  };
  wikiCache.pages.set(slug, enriched);
  return enriched;
}

function getWikiLog() {
  if (!fs.existsSync(LOG_MD_PATH)) return '';
  return fs.readFileSync(LOG_MD_PATH, 'utf8');
}

function lintWiki() {
  const index = loadWikiIndex();
  if (!index) return { healthy: false, issues: ['index.json 尚未编译生成'], stats: { pages: 0 } };
  const slugSet = new Set(index.pages.map((p) => p.slug));
  const brokenLinks = [];
  const missingSources = [];
  const inboundCount = new Map(index.pages.map((p) => [p.slug, 0]));

  for (const pageMeta of index.pages) {
    const page = getWikiPage(pageMeta.slug);
    if (!page) {
      brokenLinks.push(`${pageMeta.slug} 缺少 Markdown 文件`);
      continue;
    }
    if (!pageMeta.sourceCount) {
      missingSources.push(pageMeta.slug);
    }
    for (const rel of page.relatedLinks || []) {
      if (!slugSet.has(rel.slug)) {
        brokenLinks.push(`${pageMeta.slug} -> [[${rel.slug}]] 断链`);
      } else {
        inboundCount.set(rel.slug, (inboundCount.get(rel.slug) || 0) + 1);
      }
    }
  }

  const orphanPages = [...inboundCount.entries()]
    .filter(([, count]) => count === 0)
    .map(([slug]) => slug);

  return {
    healthy: brokenLinks.length === 0 && missingSources.length === 0,
    stats: {
      pages: index.pages.length,
      categories: index.categories.length,
      totalSourceDocs: index.totalSourceDocs,
      brokenLinksCount: brokenLinks.length,
      missingSourcesCount: missingSources.length,
      orphanPagesCount: orphanPages.length
    },
    brokenLinks,
    missingSources,
    orphanPages
  };
}

// 启动或首次读取时若尚未编译，自动确保 Wiki 就绪
async function ensureWikiReady() {
  const existing = loadWikiIndex();
  if (existing && existing.pages?.length) return existing;
  const { index } = await compileWiki({ useLLM: false, reason: '首次初始化自动编译' });
  return index;
}

module.exports = {
  TOPIC_BLUEPRINTS,
  compileWiki,
  loadWikiIndex,
  getWikiPage,
  getWikiLog,
  lintWiki,
  ensureWikiReady,
  invalidateWikiCache,
  loadSourceDocuments
};

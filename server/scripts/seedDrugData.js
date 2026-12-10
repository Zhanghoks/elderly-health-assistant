// 数据库初始化脚本 - 添加常见老年慢性病与基础用药信息（16 种）
const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const DrugInfo = require('../models/DrugInfo');

const drugDataList = [
  {
    drugName: '阿司匹林',
    category: '抗血栓药',
    activeIngredient: '乙酰水杨酸',
    description: '阿司匹林是一种常见的解热镇痛药，小剂量（75-100mg）广泛用于心脑血管疾病的抗血小板聚集预防。',
    indications: '用于已确诊冠心病、缺血性脑卒中、外周动脉疾病患者的二级预防（需医生评估）；高龄健康老人不建议自行服用预防。',
    dosageInfo: '心脑血管预防小剂量一般为 75-100mg，每日 1 次；肠溶片建议空腹整片吞服，不可嚼碎或掰开。',
    sideEffects: '常见胃部不适、反酸；严重不良反应为消化道出血（表现为黑便、呕血）或皮肤瘀斑。',
    contraindications: '对乙酰水杨酸过敏、活动性消化性溃疡、严重出血倾向或血友病患者禁用。',
    interactions: '与华法林、氯吡格雷等其他抗凝/抗血小板药或糖皮质激素联用会明显增加出血风险。',
    storageConditions: '密封保存，避免高温和潮湿环境。',
    manufacturer: '拜耳 / 国产多品牌'
  },
  {
    drugName: '降压灵',
    category: '降压药',
    activeIngredient: '复方降压成分',
    description: '用于辅助降低血压的常用中成药制剂。',
    indications: '用于轻中度原发性高血压的辅助调理与血压控制。',
    dosageInfo: '一般为 1-2 粒，每日 2-3 次，饭后温水送服，具体遵医嘱。',
    sideEffects: '可能出现轻度头晕、疲劳或胃部不适。',
    contraindications: '对其成分过敏者及低血压患者禁用。',
    interactions: '与其他西药降压药联用时需监测血压，避免血压过低。',
    storageConditions: '密封保存，避免高温和潮湿环境。',
    manufacturer: '中医药品生产企业'
  },
  {
    drugName: '氨氯地平',
    category: '降压药（钙通道阻滞剂）',
    activeIngredient: '苯磺酸氨氯地平',
    description: '长效二氢吡啶类钙通道阻滞剂，降压作用平稳持久（维持 24 小时），是老年高血压的一线常用药物。',
    indications: '用于原发性高血压及慢性稳定性心绞痛、血管痉挛性心绞痛。',
    dosageInfo: '通常起始 5mg，每日 1 次，晨起固定时间服用；漏服若已接近下次服药时间则跳过，绝不可加倍补服。',
    sideEffects: '常见下肢/脚踝轻度水肿、面部潮红、头晕或心悸。',
    contraindications: '对二氢吡啶类过敏、严重低血压、休克或重度主动脉瓣狭窄患者禁用。',
    interactions: '合用强效 CYP3A4 抑制剂可能升高血药浓度；服药期间避免同时大量饮用西柚汁或酒精。',
    storageConditions: '遮光、密封保存。',
    manufacturer: '辉瑞 / 华润双鹤等多品牌'
  },
  {
    drugName: '厄贝沙坦',
    category: '降压药（ARB类）',
    activeIngredient: '厄贝沙坦',
    description: '血管紧张素 II 受体拮抗剂（ARB），降压平稳且兼具保护肾脏及心脏功能，干咳副作用少见。',
    indications: '用于原发性高血压，尤其适用于合并 2 型糖尿病肾病或蛋白尿的高血压患者。',
    dosageInfo: '一般起始 150mg，每日 1 次，可随餐或空腹整片服用；高龄或血容量不足者可由医生从 75mg 起始。',
    sideEffects: '偶见头晕、直立性低血压、血钾升高或轻度肾功能指标波动。',
    contraindications: '对本品过敏、双侧肾动脉狭窄、高钾血症及妊娠期禁用。',
    interactions: '与保钾利尿剂、钾补充剂或低钠富钾代盐同用可能引起高钾血症；勿与普利类降压药联用。',
    storageConditions: '密闭、干燥处保存。',
    manufacturer: '赛诺菲 / 恒瑞等多品牌'
  },
  {
    drugName: '美托洛尔',
    category: '降压与护心药（β受体阻滞剂）',
    activeIngredient: '酒石酸美托洛尔 / 琥珀酸美托洛尔',
    description: '选择性 β1 受体阻滞剂，可减慢心率、降低心肌耗氧量并平稳降压。',
    indications: '用于高血压、冠心病心绞痛、慢性心力衰竭及快速性心律失常。',
    dosageInfo: '琥珀酸美托洛尔缓释片每日 1 次，晨起可掰开半片但绝不可嚼碎或压碎；酒石酸普通片一般每日 2 次。',
    sideEffects: '常见心率偏慢、乏力、手脚发凉或轻度头晕。',
    contraindications: '严重心动过缓（心率 <50 次/分）、重度房室传导阻滞、支气管哮喘急性期禁用。',
    interactions: '切勿突然自行停药（易诱发反跳性心绞痛或血压骤升）；与维拉帕米合用易致重度心动过缓。',
    storageConditions: '密闭、避光保存。',
    manufacturer: '阿斯利康等多品牌'
  },
  {
    drugName: '二甲双胍',
    category: '降糖药',
    activeIngredient: '盐酸二甲双胍',
    description: '2 型糖尿病一线基础口服降糖药，主要通过改善胰岛素敏感性降糖，单用极少引起低血糖。',
    indications: '用于单纯饮食与运动控制不佳的 2 型糖尿病患者，尤其超重或老年初治患者。',
    dosageInfo: '普通片一般 500mg 随餐或餐后服用以减轻胃部不适；缓释片需整片吞服，不可嚼碎或掰开。',
    sideEffects: '初期可见恶心、腹胀、轻度腹泻；长期服用（超过数年）建议定期监测血清维生素 B12 水平。',
    contraindications: '严重肾功能不全（eGFR <30）、重度肝功能障碍、急慢性代谢性酸中毒或严重缺氧状态禁用。',
    interactions: '接受含碘造影剂影像检查前后需遵医嘱暂停服用；服药期间避免大量饮酒以防乳酸酸中毒。',
    storageConditions: '密闭、干燥处保存。',
    manufacturer: '中美上海施贵宝等多品牌'
  },
  {
    drugName: '阿托伐他汀',
    category: '调脂药（他汀类）',
    activeIngredient: '阿托伐他汀钙',
    description: '强效降低低密度脂蛋白胆固醇（LDL-C）并稳定动脉粥样硬化斑块的他汀类药物。',
    indications: '用于高胆固醇血症、混合型高脂血症及冠心病、缺血性脑卒中的一级和二级预防。',
    dosageInfo: '常规每日 1 次、每次 10-20mg，晚间或每日固定时间服用；血脂达标后仍需遵医嘱维持，不可擅自停药。',
    sideEffects: '偶见转氨酶轻度升高、肌肉酸痛或乏力；如出现明显对称性肌肉疼痛或茶色尿应立即停药并就医查肌酸激酶。',
    contraindications: '活动性肝病、原因不明的血清转氨酶持续升高超正常上限 3 倍者禁用。',
    interactions: '不宜大量食用西柚（葡萄柚）；与克拉霉素、伊曲康唑或环孢素合用可能增加肌病风险。',
    storageConditions: '密闭保存，避光防潮。',
    manufacturer: '辉瑞 / 嘉林药业等多品牌'
  },
  {
    drugName: '硝酸甘油',
    category: '急救抗心绞痛药',
    activeIngredient: '硝酸甘油',
    description: '快速扩张冠状动脉与外周血管的速效急救药，冠心病患者应随身携带。',
    indications: '用于冠心病心绞痛急性发作的紧急缓解。',
    dosageInfo: '发作时立即坐下或半卧（切勿站立含服以防晕倒），舌下含服 1 片（0.5mg），5 分钟不缓解可再含 1 片，最多连续 3 次；若仍不缓解请立即拨打 120。',
    sideEffects: '搏动性头痛、面部潮红、心慌及体位性低血压。',
    contraindications: '严重低血压、肥厚型梗阻性心肌病、颅内压增高者禁用；严禁与西地那非等 PDE5 抑制剂同服。',
    interactions: '与降压药、酒精联用可加重低血压反应。',
    storageConditions: '原装棕色避光玻璃瓶密封保存，不可分装到透明塑料盒；开启后一般 3-6 个月效价下降应定期更换。',
    manufacturer: '北京益民等多品牌'
  },
  {
    drugName: '氯吡格雷',
    category: '抗血小板药',
    activeIngredient: '硫酸氢氯吡格雷',
    description: '腺苷二磷酸（ADP）受体拮抗剂，用于预防动脉血栓形成，心脏支架术后患者常与阿司匹林联用。',
    indications: '用于近期心肌梗死、缺血性卒中、外周动脉疾病及急性冠脉综合征的血栓预防。',
    dosageInfo: '常规维持剂量 75mg，每日 1 次，可随餐或空腹服用；支架术后切忌擅自停药。',
    sideEffects: '主要为出血倾向（牙龈出血、皮下瘀斑、鼻出血或消化道出血）。',
    contraindications: '严重肝功能损害及活动性病理性出血（如消化性溃疡出血、颅内出血）患者禁用。',
    interactions: '避免与奥美拉唑同服（会明显减弱氯吡格雷药效，护胃可由医生改用泮托拉唑或雷贝拉唑）。',
    storageConditions: '密封、干燥处保存。',
    manufacturer: '赛诺菲 / 信立泰等多品牌'
  },
  {
    drugName: '华法林',
    category: '口服抗凝药',
    activeIngredient: '华法林钠',
    description: '维生素 K 拮抗剂抗凝药，需定期抽血复查国际标准化比值（INR）来调整维持剂量。',
    indications: '用于心房颤动防卒中、人工心脏瓣膜置换术后及深静脉血栓/肺栓塞的防治。',
    dosageInfo: '每日 1 次固定时间服用，剂量完全依据医生根据近期 INR 结果开具；严禁自行增减片数。',
    sideEffects: '出血风险（牙龈/鼻腔出血、血尿、黑便、皮肤大片瘀斑），出现异常出血应立即就医。',
    contraindications: '严重出血倾向、近期颅脑/眼科大手术、未控制的严重高血压患者禁用。',
    interactions: '受饮食中维生素 K（菠菜、西兰花、猪肝等绿叶菜）波动及人参、当归、阿司匹林、多种抗生素影响极大，需保持绿叶菜摄入量相对稳定。',
    storageConditions: '遮光、密封保存。',
    manufacturer: '齐鲁制药 / 国药等多品牌'
  },
  {
    drugName: '阿仑膦酸钠',
    category: '抗骨质疏松药（双膦酸盐）',
    activeIngredient: '阿仑膦酸钠',
    description: '抑制破骨细胞骨吸收的经典抗骨质疏松药物，可降低椎体与髋部骨折风险。',
    indications: '用于绝经后女性骨质疏松症及老年男性骨质疏松症的规范治疗。',
    dosageInfo: '常见周制剂 70mg 每周固定 1 天、晨起空腹用足量（约 200ml）白开水整片送服，服药后保持上身直立至少 30 分钟且暂不进食、不躺下，以免食管刺激。',
    sideEffects: '偶见上腹部不适、反流或食管炎；极少数长期使用者需注意口腔颌骨健康及非典型股骨痛。',
    contraindications: '食管狭窄或弛缓不能等排空延迟者、无法保持直立 30 分钟者、低钙血症及严重肾功能不全者禁用。',
    interactions: '钙剂、牛奶、果汁、咖啡及抗酸药会严重阻碍其吸收，必须至少间隔 30 分钟至 2 小时服用。',
    storageConditions: '密封、室温干燥处保存。',
    manufacturer: '默沙东 / 石药欧意等多品牌'
  },
  {
    drugName: '奥美拉唑',
    category: '抑酸护胃药（PPI）',
    activeIngredient: '奥美拉唑',
    description: '质子泵抑制剂，强效抑制胃酸分泌，常用于胃食管反流病、消化性溃疡及保护胃黏膜。',
    indications: '用于胃十二指肠溃疡、反流性食管炎及部分解热镇痛药相关性胃黏膜损伤的预防。',
    dosageInfo: '一般每日 1 次（20mg），建议早餐前 30 分钟整粒吞服肠溶胶囊，不可咬碎或打开胶囊微丸。',
    sideEffects: '短期耐受好，长期（超数月）大剂量使用可能影响镁、钙及维生素 B12 吸收，增加骨质疏松风险。',
    contraindications: '对本品及苯并咪唑类过敏者禁用。',
    interactions: '可显著降低氯吡格雷抗血小板活化效果，同时服用氯吡格雷的老人应遵医嘱替换其他护胃药。',
    storageConditions: '遮光、密封、干燥处保存。',
    manufacturer: '阿斯利康 / 常州四药等多品牌'
  },
  {
    drugName: '钙补充剂',
    category: '矿物质类（碳酸钙 D3）',
    activeIngredient: '碳酸钙 + 维生素 D3',
    description: '老年人常用的钙与维生素 D 联合补充剂，有助于维持骨量并配合抗骨质疏松治疗。',
    indications: '用于老年钙缺乏、膳食钙摄入不足及骨质疏松的基础补充。',
    dosageInfo: '一般每次元素钙 500-600mg，碳酸钙制剂建议随餐或餐后服用以利胃酸解离吸收（咀嚼片应嚼碎）。',
    sideEffects: '部分老年人可能出现轻度便秘或腹胀，多饮水、适当增加膳食纤维有助于缓解。',
    contraindications: '高钙血症、高尿钙症及含钙泌尿系结石患者禁用或慎用。',
    interactions: '不宜与铁剂、左甲状腺素、四环素类抗生素或阿仑膦酸钠同时服用，需间隔 2 小时以上。',
    storageConditions: '密封保存，避免高温和潮湿环境。',
    manufacturer: '惠氏 / 朗迪等多品牌'
  },
  {
    drugName: '维生素D3',
    category: '维生素与骨骼健康类',
    activeIngredient: '胆钙化醇（维生素 D3）',
    description: '促进肠道钙吸收、维持肌肉力量与骨骼健康的关键脂溶性维生素。',
    indications: '用于老年维生素 D 缺乏症的预防与骨质疏松辅助治疗，减少跌倒与骨折风险。',
    dosageInfo: '老年人日常维持量一般为 400-800 国际单位（IU）/天，随餐服用吸收更佳；大剂量冲击需遵医嘱查血 25(OH)D。',
    sideEffects: '常规剂量极安全；长期超量盲目服用可导致高钙血症与肾脏钙化。',
    contraindications: '高钙血症、维生素 D 中毒症患者禁用。',
    interactions: '与噻嗪类利尿剂合用时注意定期监测血钙水平。',
    storageConditions: '遮光、阴凉干燥处密封保存。',
    manufacturer: '国药星鲨 / 悦而等多品牌'
  },
  {
    drugName: '复合维生素B',
    category: '维生素类',
    activeIngredient: '维生素 B1、B2、B6、B12 等',
    description: '复合维生素 B 是一种补充水溶性 B 族维生素的营养补充剂，支持能量代谢与周围神经健康。',
    indications: '用于预防和治疗 B 族维生素缺乏引起的食欲减退、营养不良及口角炎（长期服二甲双胍者亦可遵医嘱评估 B12）。',
    dosageInfo: '一般为 1-2 片，每日 1 次，饭后温水送服。',
    sideEffects: '常规剂量安全性高，服药后尿液呈亮黄色属维生素 B2 正常代谢现象。',
    contraindications: '对本品成分过敏者禁用。',
    interactions: '大剂量维生素 B6 可能减弱帕金森用药左旋多巴的疗效（不含卡比多巴的制剂尤为明显），需咨询医生。',
    storageConditions: '遮光、密封保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '人参',
    category: '滋补品',
    activeIngredient: '人参皂苷等有效成分',
    description: '传统补气滋补药材，老年人进补前需结合血压、睡眠及在服慢病药物综合评估。',
    indications: '用于气虚乏力、体弱倦怠的体质调理。',
    dosageInfo: '一般为 3-6 克，每日 1-2 次，用热水浸泡或煎服，不宜长期过量盲目服用。',
    sideEffects: '敏感体质或过量服用可能出现失眠、烦躁、血压升高或鼻出血。',
    contraindications: '血压未控制平稳的高血压患者、实热证或发热感染期患者慎用或禁用。',
    interactions: '可能干扰华法林抗凝效果或影响降糖药血糖稳定，在服抗凝药、降糖药或降压药者请先咨询医生。',
    storageConditions: '阴凉干燥、防蛀密封保存。',
    manufacturer: '天然采集或规范炮制'
  },
  {
    drugName: '达格列净',
    category: '降糖与心肾保护药（SGLT2抑制剂）',
    activeIngredient: '达格列净',
    description: '钠-葡萄糖协同转运蛋白2（SGLT2）抑制剂，经肾脏排糖降糖，并具有明确的心力衰竭和慢性肾病保护循证证据。',
    indications: '用于2型糖尿病成人患者血糖控制，以及射血分数降低或保留的心力衰竭、慢性肾脏病（CKD）患者的心肾保护。',
    dosageInfo: '常规每日 1 次，每次 10 毫克，晨服为宜，可与食物同服或空腹服用；具体依肾功能遵医嘱。',
    sideEffects: '常见泌尿生殖道感染、尿量增多、口渴或体位性低血压；老年人注意预防脱水。',
    contraindications: '1型糖尿病、糖尿病酮症酸中毒、重度肾功能损害或透析患者禁用（按最新说明书及肾内科医嘱）。',
    interactions: '与袢利尿剂或噻嗪类利尿剂联用可能增加血容量不足与低血压风险；与胰岛素或磺脲类联用需防低血糖。',
    storageConditions: '常温密闭干燥保存。',
    manufacturer: '原研及多家合规药企生产'
  },
  {
    drugName: '恩格列净',
    category: '降糖与心衰护肾药（SGLT2抑制剂）',
    activeIngredient: '恩格列净',
    description: '高选择性 SGLT2 抑制剂，可改善 2 型糖尿病患者血糖并显著降低心血管死亡、心衰住院及肾病进展风险。',
    indications: '用于2型糖尿病、慢性心力衰竭及伴有高心血管风险老年患者的综合管理。',
    dosageInfo: '常从每日 1 次、每次 10 毫克起始，晨起服药并注意适度饮水，保持外阴清洁。',
    sideEffects: '可能引起真菌性尿路/生殖道感染、多尿、轻度血压下降及极罕见正常血糖性酮症酸中毒。',
    contraindications: '严重过敏者、1型糖尿病及急性感染/大手术围术期应遵医嘱暂停。',
    interactions: '合用降压药或利尿剂时注意监测血压、血肌酐与电解质平衡。',
    storageConditions: '室温密闭保存。',
    manufacturer: '多家合规药企生产'
  },
  {
    drugName: '瑞舒伐他汀',
    category: '调脂药（强效他汀类）',
    activeIngredient: '瑞舒伐他汀钙',
    description: '水溶性选择性 HMG-CoA 还原酶抑制剂，强效降低 LDL-C 胆固醇，减少老年冠心病与缺血性卒中复发风险。',
    indications: '用于高胆固醇血症、动脉粥样硬化斑块稳定及心脑血管疾病一、二级预防。',
    dosageInfo: '一般每日 1 次，每次 5-10 毫克（亚裔老年人群常从 5mg 起始），一天内任意固定时间服用均可。',
    sideEffects: '少数患者出现肌肉酸痛、肌酸激酶轻度升高或转氨酶波动；如出现明显乏力深色尿及时就医。',
    contraindications: '活动性肝病患者或对本品过敏者禁用。',
    interactions: '避免与环孢素联用；合用吉非贝齐、强效抗真菌药或大量酒精会增加肌病风险。',
    storageConditions: '遮光、密封保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '缬沙坦',
    category: '降压与护心药（ARB类）',
    activeIngredient: '缬沙坦',
    description: '血管紧张素 II 受体拮抗剂，平稳长效降压，不易引起干咳，常用于老年高血压合并心衰或蛋白尿患者。',
    indications: '用于原发性高血压、慢性心力衰竭以及心肌梗死后左室功能不全保护。',
    dosageInfo: '常用起始剂量 80 毫克每日 1 次，固定早间服用，降压不足可在医生指导下调整，不可突然停药。',
    sideEffects: '偶见头晕、高血钾或血肌酐轻度升高；起身时宜动作缓慢防直立性低血压。',
    contraindications: '高钾血症、双侧肾动脉狭窄、重度肝硬化或胆道梗阻者禁用；不得与沙库巴曲缬沙坦重复同服。',
    interactions: '与保钾利尿剂、补钾剂或低钠富钾代盐合用需严密复查血钾；与非甾体抗炎药同服可能减弱降压并伤肾。',
    storageConditions: '干燥、密封于 30℃ 以下保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '利伐沙班',
    category: '新型口服抗凝药（Xa因子抑制剂）',
    activeIngredient: '利伐沙班',
    description: '直接 Xa 因子抑制剂，预防老年非瓣膜性心房颤动引起的脑卒中和体循环栓塞，通常无需像华法林频繁抽血测 INR。',
    indications: '用于非瓣膜性房颤卒中预防，以及深静脉血栓形成（DVT）与肺栓塞的防治。',
    dosageInfo: '房颤常规 20 毫克或 15 毫克（肾功能减退者减量）每日 1 次；15mg/20mg 规格必须随餐整片吞服以保证吸收。',
    sideEffects: '主要不良反应为牙龈出血、皮肤瘀斑、消化道出血等出血倾向。',
    contraindications: '活动性临床显著出血、重度肝病伴凝血障碍、重度肾衰（CrCl < 15 mL/min）及对本品过敏者禁用。',
    interactions: '勿与阿司匹林、氯吡格雷或布洛芬等抗炎止痛药自行叠加，勿与强效 CYP3A4/P-gp 抑制剂（如酮康唑、利托那韦）合用。',
    storageConditions: '常温密闭保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '阿哌沙班',
    category: '新型口服抗凝药（Xa因子抑制剂）',
    activeIngredient: '阿哌沙班',
    description: '口服直接 Xa 因子抑制剂，老年房颤患者中出血风险相对较低，受饮食影响小。',
    indications: '用于非瓣膜性心房颤动成年患者预防脑卒中和全身性栓塞。',
    dosageInfo: '常规每次 5 毫克，每日 2 次（早晚间隔约 12 小时）；高龄（≥80岁）、低体重（≤60kg）或高肌酐符合减量标准者每次 2.5 毫克每日 2 次。',
    sideEffects: '常见鼻衄、皮下瘀斑或尿血便血等出血体征，漏服不可擅自双倍补服。',
    contraindications: '活动性大出血、显著凝血功能异常肝病或过敏者禁用。',
    interactions: '与抗血小板药、NSAIDs 止痛药或其他抗凝药合用显著增加出血风险；避免合用圣约翰草、利福平等强诱导剂。',
    storageConditions: '常温干燥保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '多奈哌齐',
    category: '认知障碍与痴呆治疗药',
    activeIngredient: '盐酸多奈哌齐',
    description: '可逆性乙酰胆碱酯酶抑制剂，通过提高脑内乙酰胆碱水平延缓轻中重度阿尔茨海默病认知与日常生活能力下降。',
    indications: '用于轻度、中度及重度阿尔茨海默病性痴呆的症状改善。',
    dosageInfo: '起始通常 5 毫克每日 1 次，睡前口服；连续稳定至少 4-6 周后由神经/记忆门诊医生评估是否调至 10 毫克。',
    sideEffects: '早期常见恶心、腹泻、食欲减退、多梦或轻微心动过缓，多可在 1-3 周内逐步耐受。',
    contraindications: '严重病态窦房结综合征或显著心动过缓者慎用；对哌啶衍生物过敏者禁用。',
    interactions: '与抗胆碱药（如苯海索、部分老式胃肠解痉药或强效抗过敏药）药效拮抗，老年人应尽量避免同时服用抗胆碱药。',
    storageConditions: '室温密闭保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '美金刚',
    category: '中重度痴呆治疗药（NMDA受体拮抗剂）',
    activeIngredient: '盐酸美金刚',
    description: '非竞争性 NMDA 受体拮抗剂，减少谷氨酸兴奋性神经毒性，保护老年痴呆患者认知并减少激越行为。',
    indications: '用于中度至重度阿尔茨海默病痴呆，可单用或与多奈哌齐联用。',
    dosageInfo: '必须每周缓慢加量：第一周 5mg/日，逐步每周递增 5mg 至维持量 20mg/日，具体遵循记忆门诊医嘱。',
    sideEffects: '偶见头晕、头痛、便秘、嗜睡或一过性血压升高。',
    contraindications: '对美金刚过敏者禁用；严重肾功能不全者须按医嘱减半剂量。',
    interactions: '避免与金刚烷胺、右美沙芬同服，以防中枢神经不良反应叠加；明显碱化尿液食物或药物可能延缓其排泄。',
    storageConditions: '常温干燥保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '左旋多巴卡比多巴',
    category: '抗帕金森病核心药物',
    activeIngredient: '左旋多巴 / 卡比多巴（复方制剂）',
    description: '治疗帕金森病的核心标准药物，卡比多巴可减少左旋多巴在外周降解，减轻恶心并让更多有效成分进入大脑补充多巴胺。',
    indications: '用于原发性帕金森病及帕金森综合征改善运动迟缓、肌强直和静止性震颤。',
    dosageInfo: '严格固定服药时间，建议空腹或餐前 30-60 分钟温水送服（高蛋白饮食会竞争吸收）；切勿自行突然停药以免诱发恶性撤药综合征。',
    sideEffects: '常见恶心、直立性低血压（起身头晕）、嗜睡，长期用药可能出现异动症或剂末现象。',
    contraindications: '闭角型青光眼、正在使用非选择性 MAO 抑制剂者禁用。',
    interactions: '大剂量高蛋白餐会降低药效，宜将主要蛋白质安排在晚餐；避免与利血平或部分精神科多巴胺拮抗剂同服。',
    storageConditions: '遮光、密闭干燥保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '噻托溴铵',
    category: '慢阻肺长效支气管扩张吸入剂（LAMA）',
    activeIngredient: '噻托溴铵',
    description: '长效抗胆碱能支气管舒张剂，每日吸入一次持续扩管 24 小时，显著减少老年慢阻肺（COPD）急性加重与憋喘住院。',
    indications: '用于慢性阻塞性肺疾病（COPD，含慢性支气管炎与肺气肿）的长期维持治疗。',
    dosageInfo: '每日固定时间吸入 1 吸；吸入胶囊严禁口服吞下，须使用配套吸入装置刺破吸气并学会深慢吸气与屏气 10 秒。',
    sideEffects: '常见口干，偶见排尿困难（前列腺增生老人留意）或视物模糊（避免药粉误入眼睛）。',
    contraindications: '窄角型青光眼、严重前列腺增生尿潴留风险者慎用，对阿托品衍生物过敏者禁用。',
    interactions: '不宜与其他吸入长效抗胆碱能药物重复联用；急性喘息发作仍需按医嘱使用短效急救吸入剂。',
    storageConditions: '25℃以下干燥保存，胶囊不可提前拆出铝箔。',
    manufacturer: '原研及多家合规药企生产'
  },
  {
    drugName: '别嘌醇',
    category: '降尿酸与痛风长期预防药',
    activeIngredient: '别嘌醇',
    description: '经典黄嘌呤氧化酶抑制剂，抑制尿酸合成，是老年痛风伴慢性肾病或尿酸结石患者的一线长期降尿酸基础药。',
    indications: '用于原发性和继发性高尿酸血症、反复痛风发作及尿酸结石的长期达标治疗。',
    dosageInfo: '痛风急性发作期不可新加量！缓解期小剂量起始（如 50-100mg/日），逐渐滴定；亚裔人群初次用药强烈建议查 HLA-B*5801 基因。',
    sideEffects: '需高度警惕药物超敏反应与严重皮疹（一旦出现皮肤红疹、发热、口腔破溃立即停药并急诊）。',
    contraindications: 'HLA-B*5801 阳性者禁用；重度肾功能不全须严格减量。',
    interactions: '严禁与硫唑嘌呤或巯嘌呤合用（可引发严重骨髓抑制）；与华法林合用可能增强抗凝作用。',
    storageConditions: '遮光、密封保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '非布司他',
    category: '选择性降尿酸药',
    activeIngredient: '非布司他',
    description: '高选择性非嘌呤类黄嘌呤氧化酶抑制剂，主要经肝脏双通道代谢，轻中度肾功能不全的老年痛风患者通常无需大幅减量。',
    indications: '用于痛风患者高尿酸血症的长期慢性管理（使血尿酸长期达标 < 360 μmol/L）。',
    dosageInfo: '通常从 20 毫克每日 1 次起始，2-4 周后复查尿酸再由风湿或全科医生决定是否调至 40mg；每日饮水 ≥2000mL（非水肿/心衰限水者）。',
    sideEffects: '用药初期因血尿酸快速下降可能短暂诱发痛风发作，可配合医生预防方案；偶见肝酶升高，合并严重冠心病者须经心血管评估。',
    contraindications: '正在服用硫唑嘌呤或巯嘌呤者禁用；不推荐无症状单纯轻度高尿酸患者盲目服药。',
    interactions: '禁与硫唑嘌呤联用；合并严重缺血性心脏病史的老人需权衡风险或优先评估别嘌醇。',
    storageConditions: '遮光、密闭干燥保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '坦索罗辛',
    category: '良性前列腺增生排尿改善药（α1受体阻滞剂）',
    activeIngredient: '盐酸坦索罗辛',
    description: '高选择性 α1A 肾上腺素能受体阻滞剂，松弛前列腺与膀胱颈平滑肌，快速缓解老年男性夜尿多、尿频、尿线细和排尿费力。',
    indications: '用于良性前列腺增生症（BPH）引起的下尿路排尿梗阻症状。',
    dosageInfo: '常规 0.2 毫克每日 1 次，晚饭后整粒吞服（不可掰开或嚼碎缓释胶囊），固定时间服用减少夜间起身头晕。',
    sideEffects: '部分老人可能出现体位性低血压（半夜起床蹲起时眼花）、鼻塞或射精改变。',
    contraindications: '严重体位性低血压史或重度肝肾功能不全者慎用或禁用。',
    interactions: '与降压药或其他 α 受体阻滞剂（如特拉唑嗪）联用增加跌倒低血压风险；计划做白内障手术前必须主动告知眼科医生自己在服此药（防术中虹膜松弛综合征）。',
    storageConditions: '室温密闭保存。',
    manufacturer: '多个品牌生产'
  },
  {
    drugName: '非那雄胺',
    category: '前列腺体积缩小药（5α-还原酶抑制剂）',
    activeIngredient: '非那雄胺',
    description: '抑制睾酮向双氢睾酮转化，长期服用可逐渐缩小增生的前列腺体积约 20%，显著降低老年男性急性尿潴留和手术风险。',
    indications: '用于伴有前列腺体积明显增大的良性前列腺增生长期治疗，常与坦索罗辛联合。',
    dosageInfo: '每日 1 次，每次 5 毫克，需要连续规律服用 3-6 个月以上才会逐步体现体积缩小效果，切勿吃几周见效慢就停药。',
    sideEffects: '少数患者出现性欲减退、轻度头晕或乳房轻度压痛。',
    contraindications: '绝对禁止孕妇或育龄期女性接触破碎药片（可导致男性胎儿发育畸形）；前列腺癌筛查需结合医生解读 PSA 数值。',
    interactions: '长期服用会使血清 PSA 检测值降低约一半，复查体检肿瘤标志物时应提醒医生正在服用非那雄胺。',
    storageConditions: '遮光、密闭保存于 30℃ 以下。',
    manufacturer: '多个品牌生产'
  }
];

async function seedDatabase() {
  try {
    const mongoUrl = process.env.MONGODB_URI || 'mongodb://localhost:27017/elderly_health_assistant';
    await mongoose.connect(mongoUrl, {
      useNewUrlParser: true,
      useUnifiedTopology: true
    });

    console.log('MongoDB连接成功');
    await DrugInfo.deleteMany({});
    console.log('已清空现有药物数据');

    const result = await DrugInfo.insertMany(drugDataList);
    console.log(`成功添加 ${result.length} 条药物信息`);

    const allDrugs = await DrugInfo.find({});
    console.log('\n已添加的药物列表:');
    allDrugs.forEach((drug, index) => {
      console.log(`${index + 1}. ${drug.drugName}（${drug.category}）`);
    });

    await mongoose.connection.close();
    console.log('\nMongoDB连接已断开');
  } catch (error) {
    console.error('初始化数据库错误:', error);
    process.exit(1);
  }
}

seedDatabase();

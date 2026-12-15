const Medication = require('../models/Medication');
const DrugInfo = require('../models/DrugInfo');
const demoStore = require('../services/localDemoStore');

function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 设置用药提醒
exports.setReminder = async (req, res) => {
  try {
    const { medicationName, dosage, frequency, startTime, endTime, reminderTimes, instructions } = req.body;
    const userId = req.user.userId;

    if (demoStore.isDemoFallbackActive()) {
      const item = {
        _id: demoStore.nextId('rem'),
        userId,
        medicationName,
        dosage,
        frequency,
        startTime: new Date(startTime),
        endTime: endTime ? new Date(endTime) : null,
        reminderTimes: Array.isArray(reminderTimes) ? reminderTimes : [],
        instructions: instructions || '',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date()
      };
      demoStore.reminders.unshift(item);
      return res.status(201).json({ success: true, message: '用药提醒设置成功', data: item });
    }

    const newReminder = new Medication({
      userId,
      medicationName,
      dosage,
      frequency,
      startTime,
      endTime,
      reminderTimes,
      instructions
    });

    await newReminder.save();
    res.status(201).json({ success: true, message: '用药提醒设置成功', data: newReminder });
  } catch (error) {
    res.status(500).json({ success: false, message: '设置用药提醒失败', error: error.message });
  }
};

// 获取用药提醒列表
exports.getReminders = async (req, res) => {
  try {
    const userId = req.user.userId;
    if (demoStore.isDemoFallbackActive()) {
      const list = demoStore.reminders
        .filter((r) => String(r.userId) === String(userId) && r.isActive !== false)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return res.json({ success: true, data: list });
    }
    const reminders = await Medication.find({ userId, isActive: true }).sort({ createdAt: -1 });
    res.json({ success: true, data: reminders });
  } catch (error) {
    res.status(500).json({ success: false, message: '获取用药提醒列表失败', error: error.message });
  }
};

// 更新用药提醒
exports.updateReminder = async (req, res) => {
  try {
    const { id } = req.params;
    const { medicationName, dosage, frequency, startTime, endTime, reminderTimes, instructions } = req.body;
    const updatedData = { medicationName, dosage, frequency, startTime, endTime, reminderTimes, instructions };
    Object.keys(updatedData).forEach((key) => updatedData[key] === undefined && delete updatedData[key]);

    if (demoStore.isDemoFallbackActive()) {
      const idx = demoStore.reminders.findIndex((r) => String(r._id) === String(id) && String(r.userId) === String(req.user.userId));
      if (idx < 0) return res.status(404).json({ success: false, message: '未找到该用药提醒' });
      demoStore.reminders[idx] = { ...demoStore.reminders[idx], ...updatedData, updatedAt: new Date() };
      return res.json({ success: true, message: '更新成功', data: demoStore.reminders[idx] });
    }

    const reminder = await Medication.findOneAndUpdate(
      { _id: id, userId: req.user.userId },
      updatedData,
      { returnDocument: 'after' }
    );
    if (!reminder) return res.status(404).json({ success: false, message: '未找到该用药提醒' });
    res.json({ success: true, message: '更新成功', data: reminder });
  } catch (error) {
    res.status(500).json({ success: false, message: '更新用药提醒失败', error: error.message });
  }
};

// 删除用药提醒
exports.deleteReminder = async (req, res) => {
  try {
    const { id } = req.params;
    if (demoStore.isDemoFallbackActive()) {
      const idx = demoStore.reminders.findIndex((r) => String(r._id) === String(id) && String(r.userId) === String(req.user.userId));
      if (idx < 0) return res.status(404).json({ success: false, message: '未找到该用药提醒' });
      demoStore.reminders[idx].isActive = false;
      return res.json({ success: true, message: '删除成功' });
    }
    const reminder = await Medication.findOneAndUpdate(
      { _id: id, userId: req.user.userId },
      { isActive: false },
      { returnDocument: 'after' }
    );
    if (!reminder) return res.status(404).json({ success: false, message: '未找到该用药提醒' });
    res.json({ success: true, message: '删除成功' });
  } catch (error) {
    res.status(500).json({ success: false, message: '删除用药提醒失败', error: error.message });
  }
};

// 记录用药情况
exports.recordMedication = async (req, res) => {
  try {
    res.json({ success: true, message: '用药记录已保存' });
  } catch (error) {
    res.status(500).json({ success: false, message: '记录失败', error: error.message });
  }
};

// 获取用药记录
exports.getRecords = async (req, res) => {
  try {
    res.json({ success: true, data: [] });
  } catch (error) {
    res.status(500).json({ success: false, message: '获取失败', error: error.message });
  }
};

// 获取常用药物列表（供前端快捷选药展示）
exports.getDrugCatalog = async (req, res) => {
  try {
    if (demoStore.isDemoFallbackActive()) {
      return res.json({
        success: true,
        data: demoStore.drugs.map((d) => ({ _id: d._id, drugName: d.drugName, category: d.category }))
      });
    }
    const list = await DrugInfo.find({}).select('drugName category').limit(30).lean();
    res.json({ success: true, data: list.length ? list : demoStore.drugs.map((d) => ({ _id: d._id, drugName: d.drugName, category: d.category })) });
  } catch (error) {
    res.status(500).json({ success: false, message: '获取常用药物列表失败' });
  }
};

// 获取药物信息
exports.getDrugInfo = async (req, res) => {
  try {
    const { drugName } = req.query;
    const keyword = String(drugName || '').trim().slice(0, 60);
    if (!keyword) {
      return res.status(400).json({ success: false, message: '请输入药物名称' });
    }
    const safeRegex = new RegExp(escapeRegExp(keyword), 'i');

    if (demoStore.isDemoFallbackActive()) {
      const drug = demoStore.drugs.find((d) => safeRegex.test(d.drugName) || safeRegex.test(d.activeIngredient || ''));
      if (!drug) return res.status(404).json({ success: false, message: '未找到该药物信息' });
      return res.json({ success: true, data: drug });
    }

    let drug = await DrugInfo.findOne({ drugName: safeRegex });
    if (!drug) {
      // 若数据库尚未运行 seedDrugData，兜底查询内置公共药物词典
      drug = demoStore.drugs.find((d) => safeRegex.test(d.drugName) || safeRegex.test(d.activeIngredient || '')) || null;
    }
    if (!drug) return res.status(404).json({ success: false, message: '未找到该药物信息' });
    res.json({ success: true, data: drug });
  } catch (error) {
    res.status(500).json({ success: false, message: '查询失败', error: error.message });
  }
};

const express = require('express');
const router = express.Router();
const medicationController = require('../controllers/medicationController');
const { auth } = require('../middleware/auth');

// 公共药物科普查询，不读取或保存任何个人健康记录，游客也可使用
router.get('/drugs', medicationController.getDrugCatalog);
router.get('/drug-info', medicationController.getDrugInfo);

// 个人提醒与用药记录都需要认证
router.use(auth);

router.post('/reminders', medicationController.setReminder);
router.get('/reminders', medicationController.getReminders);
router.put('/reminders/:id', medicationController.updateReminder);
router.delete('/reminders/:id', medicationController.deleteReminder);

router.post('/records', medicationController.recordMedication);
router.get('/records', medicationController.getRecords);

router.get('/drug-info', medicationController.getDrugInfo);

module.exports = router;

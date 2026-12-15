const ExercisePlan = require('../models/ExercisePlan');
const demoStore = require('../services/localDemoStore');

// 创建运动计划
exports.createPlan = async (req, res) => {
  try {
    const { planDate, activityType, duration, distance, intensity, notes } = req.body;
    const userId = req.user.userId;

    // 验证必需字段
    if (!planDate || !activityType || !duration) {
      return res.status(400).json({
        success: false,
        message: '缺少必要参数: planDate, activityType, duration',
        error_code: 'MISSING_REQUIRED_FIELDS'
      });
    }

    // 确保日期格式正确
    const dateObj = new Date(planDate);
    if (isNaN(dateObj.getTime())) {
      return res.status(400).json({
        success: false,
        message: '日期格式不正确',
        error_code: 'INVALID_DATE'
      });
    }

    // 根据强度计算消耗的热量
    const intensityMap = { '低': 4, '中': 6, '高': 8 };
    const dur = parseInt(duration);
    const caloriesBurned = Math.round(dur * (intensityMap[intensity] || 6));

    if (demoStore.isDemoFallbackActive()) {
      const item = {
        _id: demoStore.nextId('ex'),
        userId,
        planDate: dateObj,
        activityType,
        duration: dur,
        distance: distance ? parseFloat(distance) : 0,
        intensity: intensity || '中',
        caloriesBurned,
        completed: false,
        notes: notes || '',
        createdAt: new Date(),
        updatedAt: new Date()
      };
      demoStore.exercisePlans.unshift(item);
      return res.status(201).json({ success: true, message: '运动计划创建成功', data: item });
    }

    const plan = new ExercisePlan({
      userId,
      planDate: dateObj,
      activityType,
      duration: dur,
      distance: distance ? parseFloat(distance) : 0,
      intensity: intensity || '中',
      caloriesBurned,
      notes: notes || ''
    });

    const savedPlan = await plan.save();

    res.status(201).json({
      success: true,
      message: '运动计划创建成功',
      data: savedPlan
    });
  } catch (error) {
    console.error('创建运动计划错误详情:', error);
    res.status(500).json({
      success: false,
      message: '创建运动计划失败',
      error_code: 'INTERNAL_SERVER_ERROR'
    });
  }
};

// 获取运动计划列表
exports.getPlans = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const userId = req.user.userId;

    if (demoStore.isDemoFallbackActive()) {
      let list = demoStore.exercisePlans.filter((p) => String(p.userId) === String(userId));
      if (startDate && endDate) {
        const s = new Date(startDate).getTime();
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        const e = end.getTime();
        list = list.filter((p) => {
          const t = new Date(p.planDate).getTime();
          return t >= s && t <= e;
        });
      }
      list.sort((a, b) => new Date(b.planDate) - new Date(a.planDate));
      return res.status(200).json({ success: true, message: '获取运动计划成功', data: list });
    }

    let query = { userId: userId };
    if (startDate && endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      query.planDate = {
        $gte: new Date(startDate),
        $lte: end
      };
    }

    const plans = await ExercisePlan.find(query).sort({ planDate: -1 }).maxTimeMS(5000);

    res.status(200).json({
      success: true,
      message: '获取运动计划成功',
      data: plans
    });
  } catch (error) {
    console.error('获取运动计划错误详情:', error);
    res.status(500).json({
      success: false,
      message: '获取运动计划失败',
      error_code: 'GET_PLANS_ERROR'
    });
  }
};

// 更新运动计划
exports.updatePlan = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;
    const { activityType, duration, distance, intensity, completed, notes } = req.body;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: '缺少计划 ID',
        error_code: 'MISSING_PLAN_ID'
      });
    }

    const intensityMap = { '低': 4, '中': 6, '高': 8 };

    if (demoStore.isDemoFallbackActive()) {
      const idx = demoStore.exercisePlans.findIndex((p) => String(p._id) === String(id));
      if (idx < 0) return res.status(404).json({ success: false, message: '运动计划不存在', error_code: 'PLAN_NOT_FOUND' });
      const plan = demoStore.exercisePlans[idx];
      if (String(plan.userId) !== String(userId)) {
        return res.status(403).json({ success: false, message: '无权限修改其他用户的运动计划', error_code: 'PERMISSION_DENIED' });
      }
      const nextDuration = duration ? parseInt(duration) : plan.duration;
      const nextIntensity = intensity || plan.intensity;
      demoStore.exercisePlans[idx] = {
        ...plan,
        ...(activityType !== undefined ? { activityType } : {}),
        ...(duration !== undefined ? { duration: nextDuration } : {}),
        ...(distance !== undefined ? { distance: parseFloat(distance) } : {}),
        ...(intensity !== undefined ? { intensity: nextIntensity } : {}),
        ...(completed !== undefined ? { completed } : {}),
        ...(notes !== undefined ? { notes } : {}),
        caloriesBurned: Math.round(nextDuration * (intensityMap[nextIntensity] || 6)),
        updatedAt: new Date()
      };
      return res.status(200).json({ success: true, message: '运动计划更新成功', data: demoStore.exercisePlans[idx] });
    }

    // 首先检查该计划是否属于当前用户
    const plan = await ExercisePlan.findById(id);
    if (!plan) {
      return res.status(404).json({
        success: false,
        message: '运动计划不存在',
        error_code: 'PLAN_NOT_FOUND'
      });
    }

    // 验证用户权限
    if (plan.userId.toString() !== userId.toString()) {
      return res.status(403).json({
        success: false,
        message: '无权限修改其他用户的运动计划',
        error_code: 'PERMISSION_DENIED'
      });
    }

    const updatedData = {
      activityType,
      duration: duration ? parseInt(duration) : undefined,
      distance: distance ? parseFloat(distance) : undefined,
      intensity,
      completed: completed !== undefined ? completed : undefined,
      notes
    };

    // 去除 undefined 值
    Object.keys(updatedData).forEach(key => updatedData[key] === undefined && delete updatedData[key]);

    // 如果更新了 duration 或 intensity，重新计算热量
    if (updatedData.duration || updatedData.intensity) {
      const d = updatedData.duration || plan.duration;
      const i = updatedData.intensity || plan.intensity;
      updatedData.caloriesBurned = Math.round(d * (intensityMap[i] || 6));
    }

    const updatedPlan = await ExercisePlan.findByIdAndUpdate(id, updatedData, { returnDocument: 'after' });

    res.status(200).json({
      success: true,
      message: '运动计划更新成功',
      data: updatedPlan
    });
  } catch (error) {
    console.error('更新运动计划错误:', error);
    res.status(500).json({
      success: false,
      message: '更新运动计划失败',
      error_code: 'UPDATE_PLAN_ERROR'
    });
  }
};

// 删除运动计划
exports.deletePlan = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.userId;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: '缺少计划 ID',
        error_code: 'MISSING_PLAN_ID'
      });
    }

    if (demoStore.isDemoFallbackActive()) {
      const idx = demoStore.exercisePlans.findIndex((p) => String(p._id) === String(id));
      if (idx < 0) return res.status(404).json({ success: false, message: '运动计划不存在', error_code: 'PLAN_NOT_FOUND' });
      if (String(demoStore.exercisePlans[idx].userId) !== String(userId)) {
        return res.status(403).json({ success: false, message: '无权限删除其他用户的运动计划', error_code: 'PERMISSION_DENIED' });
      }
      demoStore.exercisePlans.splice(idx, 1);
      return res.status(200).json({ success: true, message: '运动计划删除成功' });
    }

    const plan = await ExercisePlan.findById(id);
    if (!plan) {
      return res.status(404).json({
        success: false,
        message: '运动计划不存在',
        error_code: 'PLAN_NOT_FOUND'
      });
    }

    if (plan.userId.toString() !== userId.toString()) {
      return res.status(403).json({
        success: false,
        message: '无权限删除其他用户的运动计划',
        error_code: 'PERMISSION_DENIED'
      });
    }

    await ExercisePlan.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: '运动计划删除成功'
    });
  } catch (error) {
    console.error('删除运动计划错误:', error);
    res.status(500).json({
      success: false,
      message: '删除运动计划失败',
      error_code: 'DELETE_PLAN_ERROR'
    });
  }
};

// 获取运动统计
exports.getExerciseStats = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const userId = req.user.userId; // 从认证中间件获取 userId

    let plans;
    if (demoStore.isDemoFallbackActive()) {
      plans = demoStore.exercisePlans.filter((p) => String(p.userId) === String(userId));
      if (startDate && endDate) {
        const s = new Date(startDate).getTime();
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        const e = end.getTime();
        plans = plans.filter((p) => {
          const t = new Date(p.planDate).getTime();
          return t >= s && t <= e;
        });
      }
    } else {
      let query = { userId: userId };
      if (startDate && endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        query.planDate = {
          $gte: new Date(startDate),
          $lte: end
        };
      }

      plans = await ExercisePlan.find(query).maxTimeMS(5000);
    }

    // 计算统计数据
    const totalPlans = plans.length;
    const completedPlans = plans.filter(p => p.completed).length;
    const totalCalories = plans.reduce((sum, p) => sum + (p.caloriesBurned || 0), 0);
    const totalDuration = plans.reduce((sum, p) => sum + (p.duration || 0), 0);
    const totalDistance = plans.reduce((sum, p) => sum + (p.distance || 0), 0);

    // 按活动类型统计
    const activityStats = {};
    plans.forEach(plan => {
      if (!activityStats[plan.activityType]) {
        activityStats[plan.activityType] = { count: 0, calories: 0, duration: 0 };
      }
      activityStats[plan.activityType].count += 1;
      activityStats[plan.activityType].calories += plan.caloriesBurned || 0;
      activityStats[plan.activityType].duration += plan.duration || 0;
    });

    const stats = {
      totalPlans,
      completedPlans,
      completionRate: totalPlans > 0 ? Math.round((completedPlans / totalPlans) * 100) : 0,
      totalCalories: Math.round(totalCalories),
      totalDuration,
      totalDistance: Math.round(totalDistance * 10) / 10,
      avgCalories: totalPlans > 0 ? Math.round(totalCalories / totalPlans) : 0,
      avgDuration: totalPlans > 0 ? Math.round(totalDuration / totalPlans) : 0,
      activityStats
    };

    res.status(200).json({
      success: true,
      message: '获取运动统计成功',
      data: stats
    });
  } catch (error) {
    console.error('获取运动统计错误:', error);
    res.status(500).json({
      success: false,
      message: '获取运动统计失败',
      error_code: 'INTERNAL_SERVER_ERROR'
    });
  }
};

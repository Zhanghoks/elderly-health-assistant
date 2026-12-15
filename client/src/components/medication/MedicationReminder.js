import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, DatePicker, Empty, Form, Input, Modal, Popconfirm, Spin, Tag, message } from 'antd';
import {
  CalendarOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  MedicineBoxOutlined,
  PlusOutlined,
  SearchOutlined
} from '@ant-design/icons';
import request from '../../api/request';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import './MedicationReminder.css';

const MEDICATION_DATE_KEY = 'kangban_selected_medication_date';

dayjs.locale('zh-cn');

const getInitialSelectedDate = () => {
  try {
    const value = window.sessionStorage.getItem(MEDICATION_DATE_KEY) || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
    const parsed = dayjs(value);
    return parsed.isValid() && parsed.format('YYYY-MM-DD') === value ? value : '';
  } catch (error) {
    return '';
  }
};

const MedicationReminder = () => {
  const navigate = useNavigate();
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingReminder, setEditingReminder] = useState(null);
  const [selectedDate, setSelectedDate] = useState(getInitialSelectedDate);
  const [form] = Form.useForm();

  const fetchReminders = async () => {
    setLoading(true);
    try {
      const response = await request.get('/api/medication/reminders');
      if (response.data.success) {
        setReminders(response.data.data || []);
      }
    } catch (error) {
      message.error('获取用药提醒失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReminders();
  }, []);

  const visibleReminders = useMemo(() => {
    if (!selectedDate) return reminders;
    const selectedDay = dayjs(selectedDate).startOf('day');
    return reminders.filter((reminder) => {
      if (reminder.isActive === false) return false;
      const start = dayjs(reminder.startTime).startOf('day');
      if (!start.isValid() || start.isAfter(selectedDay, 'day')) return false;
      return !reminder.endTime || !dayjs(reminder.endTime).endOf('day').isBefore(selectedDay);
    });
  }, [reminders, selectedDate]);

  const clearDateFilter = () => {
    setSelectedDate('');
    try {
      window.sessionStorage.removeItem(MEDICATION_DATE_KEY);
    } catch (error) {
      // 忽略会话存储不可用
    }
  };

  const handleAdd = () => {
    setEditingReminder(null);
    form.resetFields();
    if (selectedDate) form.setFieldsValue({ startTime: dayjs(selectedDate) });
    setIsModalVisible(true);
  };

  const handleEdit = (record) => {
    setEditingReminder(record);
    form.setFieldsValue({
      ...record,
      startTime: dayjs(record.startTime),
      endTime: record.endTime ? dayjs(record.endTime) : null,
      reminderTimesText: Array.isArray(record.reminderTimes) ? record.reminderTimes.join('、') : ''
    });
    setIsModalVisible(true);
  };

  const handleDelete = async (id) => {
    try {
      const response = await request.delete(`/api/medication/reminders/${id}`);
      if (response.data.success) {
        message.success('删除成功');
        fetchReminders();
      }
    } catch (error) {
      message.error('删除失败');
    }
  };

  const handleOk = async () => {
    try {
      const values = await form.validateFields();
      const times = String(values.reminderTimesText || '')
        .split(/[、,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const payload = {
        medicationName: values.medicationName,
        dosage: values.dosage,
        frequency: values.frequency,
        startTime: values.startTime.format('YYYY-MM-DD'),
        endTime: values.endTime ? values.endTime.format('YYYY-MM-DD') : null,
        reminderTimes: times.length ? times : undefined,
        instructions: values.instructions
      };

      if (editingReminder) {
        await request.put(`/api/medication/reminders/${editingReminder._id}`, payload);
        message.success('更新成功');
      } else {
        await request.post('/api/medication/reminders', payload);
        message.success('添加成功');
      }
      setIsModalVisible(false);
      fetchReminders();
    } catch (error) {
      if (error?.errorFields) return;
      message.error('保存失败');
    }
  };

  return (
    <div className="medication-reminder">
      <header className="module-header">
        <div className="module-header__main">
          <span className="module-header__kicker"><MedicineBoxOutlined /> 用药提醒</span>
          <h2>按时按量服药，减少漏服与错服</h2>
          <p>当前共 <strong className="tabular-num">{reminders.length}</strong> 条有效用药计划。点击卡片可随时调整剂量或查看药物说明。</p>
        </div>
        <div className="module-header__actions">
          <Button size="large" icon={<SearchOutlined />} onClick={() => navigate('/drugs')}>
            查药品说明
          </Button>
          <Button type="primary" size="large" icon={<PlusOutlined />} onClick={handleAdd}>
            添加用药提醒
          </Button>
        </div>
      </header>

      {selectedDate && (
        <div className="medication-date-banner" role="status">
          <CalendarOutlined />
          <div>
            <strong>{dayjs(selectedDate).format('YYYY年M月D日')}用药计划</strong>
            <span>按开始、结束日期筛选，共 {visibleReminders.length} 项；仅显示当天有效的提醒。</span>
          </div>
          <Button size="large" onClick={clearDateFilter}>查看全部</Button>
        </div>
      )}

      <Spin spinning={loading}>
        {visibleReminders.length === 0 ? (
          <Card className="surface-card">
            <Empty description={selectedDate ? '这一天没有有效的用药计划，可点击“添加用药提醒”新建。' : '暂无用药提醒，点击右上角添加第一条计划'} />
          </Card>
        ) : (
          <div className="med-card-grid">
            {visibleReminders.map((item) => (
              <Card key={item._id} className="surface-card med-card">
                <div className="med-card__top">
                  <div className="med-card__title">
                    <span className="med-card__icon"><MedicineBoxOutlined /></span>
                    <div>
                      <h3>{item.medicationName}</h3>
                      <div className="med-card__tags">
                        <Tag color="green">{item.dosage}</Tag>
                        <Tag color="blue">{item.frequency}</Tag>
                      </div>
                    </div>
                  </div>
                </div>

                {Array.isArray(item.reminderTimes) && item.reminderTimes.length > 0 && (
                  <div className="med-card__times">
                    <ClockCircleOutlined />
                    <span>服药时段：</span>
                    {item.reminderTimes.map((t) => (
                      <span key={t} className="med-time-pill tabular-num">{t}</span>
                    ))}
                  </div>
                )}

                <div className="med-card__dates tabular-num">
                  <span>开始：{dayjs(item.startTime).format('YYYY-MM-DD')}</span>
                  <span>结束：{item.endTime ? dayjs(item.endTime).format('YYYY-MM-DD') : '长期服用'}</span>
                </div>

                {item.instructions && (
                  <p className="med-card__note">{item.instructions}</p>
                )}

                <div className="med-card__actions">
                  <Button icon={<EditOutlined />} onClick={() => handleEdit(item)}>编辑</Button>
                  <Popconfirm title="确定删除这条用药提醒吗？" onConfirm={() => handleDelete(item._id)} okText="删除" cancelText="取消">
                    <Button icon={<DeleteOutlined />} danger>删除</Button>
                  </Popconfirm>
                </div>
              </Card>
            ))}
          </div>
        )}
      </Spin>

      <Modal
        title={editingReminder ? '编辑用药提醒' : '添加用药提醒'}
        open={isModalVisible}
        onOk={handleOk}
        onCancel={() => setIsModalVisible(false)}
        okText="保存"
        cancelText="取消"
      >
        <Form form={form} layout="vertical">
          <Form.Item name="medicationName" label="药物名称" rules={[{ required: true, message: '请输入药物名称' }]}>
            <Input placeholder="如：苯磺酸氨氯地平片" size="large" />
          </Form.Item>
          <Form.Item name="dosage" label="每次剂量" rules={[{ required: true, message: '请输入剂量' }]}>
            <Input placeholder="如：1片 (5mg)" size="large" />
          </Form.Item>
          <Form.Item name="frequency" label="服药频次" rules={[{ required: true, message: '请输入频次' }]}>
            <Input placeholder="如：每日1次" size="large" />
          </Form.Item>
          <Form.Item name="reminderTimesText" label="提醒时间点（多个时间用顿号或逗号分隔）">
            <Input placeholder="如：07:30、19:30" size="large" />
          </Form.Item>
          <Form.Item name="startTime" label="开始日期" rules={[{ required: true, message: '请选择开始日期' }]}>
            <DatePicker style={{ width: '100%' }} size="large" placeholder="请选择日期" format="YYYY年MM月DD日" />
          </Form.Item>
          <Form.Item name="endTime" label="结束日期（长期服药可留空）">
            <DatePicker style={{ width: '100%' }} size="large" placeholder="请选择日期" format="YYYY年MM月DD日" />
          </Form.Item>
          <Form.Item name="instructions" label="医嘱说明与注意事项">
            <Input.TextArea rows={2} placeholder="如：晨起温白开水整片吞服" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default MedicationReminder;

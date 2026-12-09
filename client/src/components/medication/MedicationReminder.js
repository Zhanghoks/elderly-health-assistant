import React, { useEffect, useMemo, useState } from 'react';
import { Table, Button, Modal, Form, Input, DatePicker, message, Space, Popconfirm } from 'antd';
import { CalendarOutlined, PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons';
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
        setReminders(response.data.data);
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
      // 会话存储不可用时，本地筛选仍可正常清除。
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
      const payload = {
        ...values,
        startTime: values.startTime.format('YYYY-MM-DD'),
        endTime: values.endTime ? values.endTime.format('YYYY-MM-DD') : null,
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

  const columns = [
    { title: '药物名称', dataIndex: 'medicationName', key: 'medicationName' },
    { title: '剂量', dataIndex: 'dosage', key: 'dosage' },
    { title: '频次', dataIndex: 'frequency', key: 'frequency' },
    { title: '开始时间', dataIndex: 'startTime', key: 'startTime', render: (text) => dayjs(text).format('YYYY-MM-DD') },
    { title: '结束时间', dataIndex: 'endTime', key: 'endTime', render: (text) => text ? dayjs(text).format('YYYY-MM-DD') : '长期' },
    {
      title: '操作',
      key: 'action',
      render: (_, record) => (
        <Space size="middle">
          <Button icon={<EditOutlined />} onClick={() => handleEdit(record)}>编辑</Button>
          <Popconfirm title="确定删除吗？" onConfirm={() => handleDelete(record._id)}>
            <Button icon={<DeleteOutlined />} danger>删除</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="medication-reminder">
      <div className="medication-reminder__header">
        <h2>我的用药计划</h2>
        <Button type="primary" size="large" icon={<PlusOutlined />} onClick={handleAdd}>添加用药提醒</Button>
      </div>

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

      <Table
        columns={columns}
        dataSource={visibleReminders}
        rowKey="_id"
        loading={loading}
        scroll={{ x: 760 }}
        locale={{ emptyText: selectedDate ? '这一天没有有效的用药计划，可点击“添加用药提醒”新建。' : '暂无用药提醒' }}
      />

      <Modal
        title={editingReminder ? '编辑用药提醒' : '添加用药提醒'}
        open={isModalVisible}
        onOk={handleOk}
        onCancel={() => setIsModalVisible(false)}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="medicationName" label="药物名称" rules={[{ required: true, message: '请输入药物名称' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="dosage" label="剂量 (如: 100mg)" rules={[{ required: true, message: '请输入剂量' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="frequency" label="频次 (如: 每日三次)" rules={[{ required: true, message: '请输入频次' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="startTime" label="开始日期" rules={[{ required: true, message: '请选择开始日期' }]}>
            <DatePicker style={{ width: '100%' }} placeholder="请选择日期" format="YYYY年MM月DD日" />
          </Form.Item>
          <Form.Item name="endTime" label="结束日期">
            <DatePicker style={{ width: '100%' }} placeholder="请选择日期" format="YYYY年MM月DD日" />
          </Form.Item>
          <Form.Item name="instructions" label="备注说明">
            <Input.TextArea />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

export default MedicationReminder;

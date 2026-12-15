import React, { Suspense, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Html, OrbitControls, RoundedBox } from '@react-three/drei';
import { CalendarOutlined, PauseOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { MathUtils } from 'three';
import dayjs from 'dayjs';

const DAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const PILL_COLORS = ['#e7b66b', '#87bda9', '#d99886', '#8caec7'];
const PILL_POSITIONS = [
  [-0.19, 0.34, -0.25], [0.18, 0.34, -0.08],
  [-0.16, 0.34, 0.16], [0.19, 0.34, 0.29],
];

const DayCompartment = ({ day, index, exploded, reduceMotion, onSelectDate }) => {
  const lid = useRef(null);

  useFrame((_, delta) => {
    if (!lid.current) return;
    const target = exploded ? -1.08 : 0;
    lid.current.rotation.x = reduceMotion
      ? target
      : MathUtils.damp(lid.current.rotation.x, target, 7, Math.min(delta, 0.05));
  });

  return (
    <group position={[(index - 3) * 0.98, 0, 0]}>
      <RoundedBox args={[0.9, 0.34, 1.28]} radius={0.09} smoothness={4} position={[0, 0.04, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={index % 2 ? '#a9cfbd' : '#bfdccd'} roughness={0.58} />
      </RoundedBox>
      <RoundedBox args={[0.74, 0.06, 1.08]} radius={0.05} smoothness={3} position={[0, 0.23, 0]} receiveShadow>
        <meshStandardMaterial color="#edf5ef" roughness={0.8} />
      </RoundedBox>

      {[-0.39, 0.39].map((x) => (
        <RoundedBox key={x} args={[0.055, 0.18, 1.12]} radius={0.02} smoothness={2} position={[x, 0.3, 0]}>
          <meshStandardMaterial color="#d8e9df" roughness={0.65} />
        </RoundedBox>
      ))}
      {[-0.55, 0.55].map((z) => (
        <RoundedBox key={z} args={[0.76, 0.18, 0.055]} radius={0.02} smoothness={2} position={[0, 0.3, z]}>
          <meshStandardMaterial color="#d8e9df" roughness={0.65} />
        </RoundedBox>
      ))}

      {PILL_POSITIONS.map((position, pillIndex) => (
        <mesh key={position.join('-')} position={position} rotation={[0, (pillIndex % 2) * 0.55, Math.PI / 2]} castShadow>
          <capsuleGeometry args={[0.065, 0.19, 5, 10]} />
          <meshStandardMaterial color={PILL_COLORS[(index + pillIndex) % PILL_COLORS.length]} roughness={0.42} />
        </mesh>
      ))}

      <mesh position={[0, 0.47, -0.64]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.07, 0.07, 0.7, 18]} />
        <meshStandardMaterial color="#6c9e88" roughness={0.5} />
      </mesh>
      <RoundedBox args={[0.28, 0.13, 0.1]} radius={0.025} smoothness={3} position={[0, 0.43, 0.65]} castShadow>
        <meshStandardMaterial color="#5e927b" roughness={0.45} />
      </RoundedBox>

      <group ref={lid} position={[0, 0.5, -0.62]} rotation={[exploded ? -1.08 : 0, 0, 0]}>
        <RoundedBox args={[0.91, 0.1, 1.27]} radius={0.055} smoothness={4} position={[0, 0, 0.62]} castShadow>
          <meshStandardMaterial color="#e7f2eb" transparent opacity={0.8} roughness={0.3} metalness={0.02} />
        </RoundedBox>
        <RoundedBox args={[0.3, 0.08, 0.12]} radius={0.025} smoothness={3} position={[0, 0.015, 1.28]}>
          <meshStandardMaterial color="#4f826d" roughness={0.45} />
        </RoundedBox>
        <Html
          position={[0, -0.065, 0.62]}
          center
          zIndexRange={[20, 0]}
          style={{ pointerEvents: 'auto' }}
        >
          <button
            type="button"
            className="scene-day-button"
            data-date={day.date}
            aria-label={`查看${day.date}的用药计划`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onSelectDate(day.date);
            }}
          >
            <strong>{day.name}</strong>
            <span>{day.shortDate}</span>
          </button>
        </Html>
      </group>
    </group>
  );
};

const OrganizerModel = ({ days, exploded, reduceMotion, onSelectDate }) => (
  <group position={[0, -0.28, 0]} rotation={[0.04, 0, 0]}>
    <RoundedBox args={[7.18, 0.16, 1.62]} radius={0.12} smoothness={4} position={[0, -0.2, 0]} receiveShadow>
      <meshStandardMaterial color="#d5e5dc" roughness={0.86} />
    </RoundedBox>
    {days.map((day, index) => (
      <DayCompartment
        key={day.date}
        day={day}
        index={index}
        exploded={exploded}
        reduceMotion={reduceMotion}
        onSelectDate={onSelectDate}
      />
    ))}
  </group>
);

const MedicineScene = ({ reduceMotion, onSelectDate }) => {
  const [exploded, setExploded] = useState(true);
  const [autoRotate, setAutoRotate] = useState(!reduceMotion);
  const [ready, setReady] = useState(false);
  const days = useMemo(() => {
    const today = dayjs();
    const monday = today.subtract((today.day() + 6) % 7, 'day');
    return DAY_NAMES.map((name, index) => {
      const date = monday.add(index, 'day');
      return {
        name,
        date: date.format('YYYY-MM-DD'),
        shortDate: date.format('MM/DD'),
        longDate: date.format('M月D日'),
        isToday: date.isSame(today, 'day'),
      };
    });
  }, []);

  return (
    <div className="medicine-scene">
      <div className="scene-toolbar">
        <button className="button button--secondary" type="button" onClick={() => setExploded((value) => !value)} aria-pressed={exploded}>
          {exploded ? <PlayCircleOutlined /> : <PauseOutlined />}{exploded ? '合上全部盒盖' : '打开全部盒盖'}
        </button>
        <button className="button button--quiet" type="button" onClick={() => setAutoRotate((value) => !value)} aria-pressed={autoRotate}>
          {autoRotate ? '停止旋转' : '自动旋转'}
        </button>
        <span>拖动可旋转 · 滚轮可缩放 · 点击盒盖日期查看用药</span>
      </div>
      <div className="scene-canvas-wrap">
        {!ready && <div className="scene-loading" role="status">正在准备七天药盒…</div>}
        <Canvas
          shadows
          dpr={[1, 1.5]}
          camera={{ position: [5.8, 5.5, 8.2], fov: 40 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={() => setReady(true)}
          fallback={<div className="scene-fallback"><p>当前浏览器不支持三维显示，请使用下方日期按钮。</p></div>}
          aria-label="可打开盒盖并选择日期的七天药物分装盒"
        >
          <color attach="background" args={['#e8f0eb']} />
          <ambientLight intensity={1.35} />
          <directionalLight position={[4, 7, 5]} intensity={2.2} color="#fff5df" castShadow shadow-mapSize={[1024, 1024]} />
          <directionalLight position={[-5, 3, -3]} intensity={0.75} color="#b8dfcc" />
          <Suspense fallback={null}>
            <OrganizerModel days={days} exploded={exploded} reduceMotion={reduceMotion} onSelectDate={onSelectDate} />
            <ContactShadows position={[0, -0.53, 0]} opacity={0.3} scale={12} blur={2.4} far={5} />
          </Suspense>
          <OrbitControls
            makeDefault
            enablePan={false}
            minDistance={7}
            maxDistance={14}
            minPolarAngle={0.35}
            maxPolarAngle={Math.PI / 2.08}
            autoRotate={autoRotate && !reduceMotion}
            autoRotateSpeed={0.4}
          />
        </Canvas>
      </div>
      <div className="medicine-date-shortcuts" aria-label="按日期查看用药计划">
        <div className="medicine-date-shortcuts__title">
          <CalendarOutlined />
          <span><strong>选择日期查看用药</strong><small>登录后仅显示当天有效的用药计划</small></span>
        </div>
        <div className="medicine-date-shortcuts__grid">
          {days.map((day) => (
            <button
              key={day.date}
              type="button"
              data-date={day.date}
              className={day.isToday ? 'is-today' : ''}
              aria-label={`查看${day.date}的用药计划`}
              onClick={() => onSelectDate(day.date)}
            >
              <strong>{day.name}</strong>
              <span>{day.longDate}</span>
              {day.isToday && <small>今天</small>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default MedicineScene;

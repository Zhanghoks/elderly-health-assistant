import React from 'react';
import { LottieSvg as Lottie } from 'lottie-react';

const animationData = {
  v: '5.9.0', fr: 30, ip: 0, op: 45, w: 200, h: 200, nm: '完成', ddd: 0, assets: [],
  layers: [{
    ddd: 0, ind: 1, ty: 4, nm: '对勾', sr: 1,
    ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, p: { a: 0, k: [100, 100, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } },
    ao: 0,
    shapes: [{
      ty: 'gr', nm: '对勾', it: [
        { ty: 'sh', ind: 0, ks: { a: 0, k: { c: false, v: [[-42, 0], [-12, 30], [48, -38]], i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]] } } },
        { ty: 'tm', nm: '描绘', s: { a: 0, k: 0 }, e: { a: 1, k: [{ t: 0, s: [0] }, { t: 30, s: [100] }] }, o: { a: 0, k: 0 }, m: 1 },
        { ty: 'st', nm: '描边', c: { a: 0, k: [0.055, 0.45, 0.36, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 14 }, lc: 2, lj: 2 },
        { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } }
      ]
    }],
    ip: 0, op: 45, st: 0, bm: 0
  }]
};

const SuccessAnimation = ({ size = 72 }) => (
  <Lottie
    src={animationData}
    loop={false}
    autoplay
    aria-label="已完成"
    style={{ width: size, height: size, margin: '0 auto' }}
  />
);

export default SuccessAnimation;

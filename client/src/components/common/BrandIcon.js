import React, { useId } from 'react';

export default function BrandIcon({ size = 44, variant = 'default', className = '' }) {
  const uid = useId().replace(/:/g, '');
  const bgId = `kb-bg-${uid}`;
  const sunId = `kb-sun-${uid}`;
  const isGlass = variant === 'glass';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="8" y1="6" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={isGlass ? '#ffffff' : '#1F6A59'} stopOpacity={isGlass ? 0.18 : 1} />
          <stop offset="100%" stopColor={isGlass ? '#ffffff' : '#123E34'} stopOpacity={isGlass ? 0.08 : 1} />
        </linearGradient>
        <linearGradient id={sunId} x1="25" y1="13" x2="39" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F7C98E" />
          <stop offset="100%" stopColor="#DF8438" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill={`url(#${bgId})`} />
      <rect
        x="1.25"
        y="1.25"
        width="61.5"
        height="61.5"
        rx="16.75"
        stroke="#ffffff"
        strokeOpacity={isGlass ? 0.28 : 0.15}
        strokeWidth="1.5"
      />
      <circle cx="32" cy="19.5" r="6.5" fill={`url(#${sunId})`} />
      <path
        d="M32 49.5C21.8 43.4 14.5 36.1 14.5 27.6C14.5 21.8 18.8 18.2 23.4 19.3C27.2 20.2 30.1 24.4 31.6 31.8C32.2 35.1 32.3 41.8 32 49.5Z"
        fill="#FAF7F0"
      />
      <path
        d="M32 49.5C42.2 43.4 49.5 36.1 49.5 27.6C49.5 21.8 45.2 18.2 40.6 19.3C36.8 20.2 33.9 24.4 32.4 31.8C31.8 35.1 31.7 41.8 32 49.5Z"
        fill="#CBE8DC"
      />
      <path
        d="M25.5 37.2C27.6 39.1 29.8 40.3 32 41.2C34.2 40.3 36.4 39.1 38.5 37.2"
        stroke={isGlass ? '#164B3F' : '#1B5E4F'}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

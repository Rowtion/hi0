import type { CSSProperties } from 'react';

export interface Hi0MarkProps {
  className?: string;
  style?: CSSProperties;
  height?: number;
}

export function Hi0Mark({ className, style, height = 26 }: Hi0MarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="44 26 239 134"
      fill="none"
      role="img"
      aria-label="Hi0"
      className={className}
      style={{ height, width: 'auto', display: 'block', ...style }}
    >
      <g fill="currentColor">
        <path d="M 52 50 A 12 12 0 0 1 76 50 L 76 73 Q 76 82 85 82 L 111 82 Q 120 82 120 73 L 120 50 A 12 12 0 0 1 144 50 L 144 136 A 12 12 0 0 1 120 136 L 120 113 Q 120 104 111 104 L 85 104 Q 76 104 76 113 L 76 136 A 12 12 0 0 1 52 136 Z" />
        <rect x="160" y="72" width="24" height="76" rx="12" />
        <circle cx="172" cy="48.5" r="13.5" />
        <path
          fillRule="evenodd"
          d="M 200 71.8 A 36.2 36.2 0 0 1 236.2 35.6 L 238.8 35.6 A 36.2 36.2 0 0 1 275 71.8 L 275 114.2 A 36.2 36.2 0 0 1 238.8 150.4 L 236.2 150.4 A 36.2 36.2 0 0 1 200 114.2 Z M 223.2 73.1 A 14.3 14.3 0 0 1 251.8 73.1 L 251.8 112.9 A 14.3 14.3 0 0 1 223.2 112.9 Z"
        />
      </g>
    </svg>
  );
}

import { Bot } from 'lucide-react';
import { useEffect, useId, useState } from 'react';

export function AgentAvatar({
  src,
  shape = 'circle',
}: {
  src: string | null;
  shape?: 'circle' | 'square';
}) {
  const clip = useId();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const radius = shape === 'circle' ? 50 : 14;

  useEffect(() => {
    setFailedSrc(null);
  }, [src]);

  const showImg = Boolean(src) && failedSrc !== src;

  return (
    <span className="agent-avatar" aria-hidden="true">
      <svg viewBox="0 0 100 100" focusable="false">
        <defs>
          <clipPath id={clip}>
            <rect width="100" height="100" rx={radius} />
          </clipPath>
        </defs>
        <rect width="100" height="100" rx={radius} fill="var(--surface-sunken)" />
        {showImg && src ? (
          <image
            href={src}
            width="100"
            height="100"
            preserveAspectRatio="xMidYMid slice"
            clipPath={`url(#${clip})`}
            onError={() => setFailedSrc(src)}
          />
        ) : (
          <Bot x={28} y={28} width={44} height={44} strokeWidth={1.65} />
        )}
      </svg>
    </span>
  );
}

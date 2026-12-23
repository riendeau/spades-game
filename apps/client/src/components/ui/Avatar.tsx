import type React from 'react';
import { useState } from 'react';

interface AvatarProps {
  url: string | null | undefined;
  size: number;
  style?: React.CSSProperties;
}

/** A round Google profile picture. Renders nothing without a loadable one. */
export function Avatar({ url, size, style }: AvatarProps) {
  // The URL rather than a boolean, so a replaced player's picture gets a try
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (!url || url === failedUrl) return null;

  return (
    <img
      data-testid="player-avatar"
      src={url}
      alt=""
      // Google's image host rejects some requests that carry a referrer
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url)}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '50%',
        objectFit: 'cover',
        flexShrink: 0,
        ...style,
      }}
    />
  );
}

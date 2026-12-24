import { useState, type ImgHTMLAttributes, type ReactNode } from 'react';

type ImageWithFallbackProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'onError'> & {
  fallback?: ReactNode;
};

export default function ImageWithFallback({ src, fallback = null, ...props }: ImageWithFallbackProps) {
  const [failedSource, setFailedSource] = useState<string>();

  if (!src || failedSource === src) return fallback;

  return <img {...props} src={src} onError={() => setFailedSource(src)} />;
}

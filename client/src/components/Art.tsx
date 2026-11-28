import { useEffect, useState } from 'react';
import type { ImgHTMLAttributes, ReactNode } from 'react';

/**
 * 一张装饰画。
 *
 * 为什么不让各页面直接写 <img>：这些图是"装饰"，不是内容。图丢了应该安静地消失，
 * 而不是在页面上留一个破图标。商店、空状态、论坛与首页的小图标都走这里，
 * 统一降级，不用每处各写一遍 onError。
 *
 * 失败只影响这一张图，不影响它所在的卡片、按钮和文字。
 */
type ArtProps = {
  src: string;
  fallback?: ReactNode;
} & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'>;

export function Art({ src, fallback = null, alt = '', onError, ...imgProps }: ArtProps) {
  const [failed, setFailed] = useState(false);

  // 换了 src 就把失败状态清掉，免得一张图坏过之后整块内容再也不显示。
  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed) return <>{fallback}</>;

  return (
    <img
      {...imgProps}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={(event) => {
        onError?.(event);
        setFailed(true);
      }}
    />
  );
}

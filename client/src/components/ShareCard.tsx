import { useState } from 'react';
import { Check, Copy, Download, Loader2, Share2 } from 'lucide-react';
import { useLang } from '../i18n';
import { useToast } from './UI';

/**
 * 分享卡。
 *
 * 服务端只出 SVG；PNG 在这里用 canvas 现画。
 * 理由写在 server/card.js 顶部：光栅化需要字体引擎或 Chromium，
 * 搬进服务端就多一个必须常驻的重依赖，而浏览器本来就有最好的那个。
 *
 * 已知限制：SVG 里只嵌了拉丁子集字体。中文用户名在浏览器里能正常回退，
 * 但导出 PNG 时用的是同一份 SVG，所以也会回退到系统字体 —— 结果可用但不一定
 * 和站内一致。这一条写进 ROADMAP，不假装支持。
 */

const VARIANTS = [
  { key: 'wide', labelKey: 'share.wide', w: 1200, h: 630 },
  { key: 'square', labelKey: 'share.square', w: 1080, h: 1080 }
] as const;

type VariantKey = (typeof VARIANTS)[number]['key'];

const cardUrl = (username: string, shape: VariantKey) =>
  `/api/tourney/card/${encodeURIComponent(username)}?shape=${shape}`;

/**
 * 把一张 SVG 画进 canvas 并导出 PNG。
 *
 * 两个坑：
 * 1. SVG 里内嵌了 data: URI 的字体和头像。把 SVG 当 <img> 加载时，现代浏览器
 *    会正常解析内嵌 data URI，不需要额外的 crossOrigin。
 * 2. canvas 被污染会抛错，所以只画同源 SVG（我们的接口），不画用户的任意 URL。
 */
export async function svgToPngBlob(url: string, width: number, height: number, scale = 2): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`card fetch failed: ${res.status}`);
  const svgText = await res.text();

  const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('card render failed'));
      img.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('png encode failed');
    return blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function ShareCardButton({ username }: { username: string }) {
  const { t } = useLang();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<VariantKey | null>(null);
  const [copied, setCopied] = useState(false);

  const copyLink = async (shape: VariantKey) => {
    const absolute = new URL(cardUrl(username, shape), window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(absolute);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      toast(t('share.copied'));
    } catch {
      toast(t('share.copyFailed'), 'error');
    }
  };

  const download = async (shape: VariantKey) => {
    const variant = VARIANTS.find((v) => v.key === shape)!;
    setBusy(shape);
    try {
      const blob = await svgToPngBlob(cardUrl(username, shape), variant.w, variant.h);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${username}-${shape}.png`;
      link.click();
      // 下载完成后再撤销，否则 Safari 会拿到空 blob
      window.setTimeout(() => URL.revokeObjectURL(link.href), 4000);
      toast(t('share.downloaded'));
    } catch {
      toast(t('share.failed'), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="share-wrap">
      <button type="button" className="btn btn-sm btn-ghost profile-share" onClick={() => setOpen((v) => !v)}>
        <Share2 size={14} /> {t('share.button')}
      </button>

      {open ? (
        <>
          <button type="button" className="share-backdrop" aria-label={t('common.close')} onClick={() => setOpen(false)} />
          <div className="share-panel" role="dialog" aria-modal="true">
          {VARIANTS.map((variant) => (
            <div key={variant.key} className="share-row">
              <div className="share-row-label">
                <span className="share-row-title">{t(variant.labelKey)}</span>
                <span className="share-row-size mono">
                  {variant.w} × {variant.h}
                </span>
              </div>
              <div className="share-row-actions">
                <button type="button" className="share-action" onClick={() => copyLink(variant.key)}>
                  {copied ? <Check size={13} /> : <Copy size={13} />} {t('share.copyLink')}
                </button>
                <button
                  type="button"
                  className="share-action"
                  disabled={busy === variant.key}
                  onClick={() => download(variant.key)}
                >
                  {busy === variant.key ? <Loader2 size={13} className="spin" /> : <Download size={13} />}
                  {t('share.downloadPng')}
                </button>
              </div>
            </div>
          ))}
            <p className="share-note">{t('share.note')}</p>
            <button type="button" className="share-close" onClick={() => setOpen(false)}>
              {t('common.close')}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

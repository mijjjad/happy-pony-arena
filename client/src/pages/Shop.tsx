import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Lock, Sparkles } from 'lucide-react';
import { api, useApi } from '../api';
import { useAuth } from '../auth';
import { useLang } from '../i18n';
import { Skeleton, useToast } from '../components/UI';
import { cosmeticArt } from '../components/Cosmetics';

/**
 * Pony Shop。
 *
 * 规则写在页面上、也写在服务端：小马币只换装饰，不换战力。
 * 买与佩戴都走服务端校验，前端不做任何"乐观扣款"——
 * 只有服务端返回成功，余额才更新。
 */

type CatalogItem = {
  key: string;
  kind: 'avatar_frame' | 'title' | 'background' | 'glow';
  name: string;
  blurb: string | null;
  price: number;
  rarity: string;
  preview: string | null;
};

type Catalog = { slots: string[]; items: CatalogItem[] };

type ShopMe = {
  coins: number;
  owned: Array<{ key: string; price_paid: number; acquired_at: string; kind: string; name: string; rarity: string }>;
  worn: Record<string, string | null>;
};

const SLOT_ORDER: Array<CatalogItem['kind']> = ['avatar_frame', 'title', 'background', 'glow'];

export function Shop() {
  const { t } = useLang();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const catalog = useApi<Catalog>('/api/shop/catalog');
  const me = useApi<ShopMe>(user ? '/api/shop/me' : null);
  const [busy, setBusy] = useState<string | null>(null);

  const coins = me.data?.coins ?? 0;
  const ownedKeys = new Set((me.data?.owned || []).map((item) => item.key));
  const worn = me.data?.worn || {};

  const buy = async (item: CatalogItem) => {
    if (!user) {
      navigate('/login');
      return;
    }
    setBusy(item.key);
    try {
      await api.post(`/api/shop/buy/${item.key}`);
      toast(t('shop.bought', { name: item.name }));
      me.reload();
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const wear = async (item: CatalogItem, on: boolean) => {
    setBusy(item.key);
    try {
      await api.post('/api/shop/wear', { slot: item.kind, key: on ? item.key : null });
      me.reload();
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const items = catalog.data?.items || [];

  return (
    <>
      <section className="page-head shop-head">
        <div className="wrap">
          <div className="eyebrow">{t('shop.eyebrow')}</div>
          <h1 className="page-title">{t('shop.title')}</h1>
          <p className="page-lede">{t('shop.lede')}</p>

          <div className="shop-balance">
            <span className="shop-balance-label mono">{t('shop.balance')}</span>
            <span className="shop-balance-value mono">{user ? coins.toLocaleString('en-US') : '—'}</span>
            <span className="shop-balance-unit">{t('shop.coinUnit')}</span>
            <span className="shop-rule mono">
              <Sparkles size={13} /> {t('shop.noPower')}
            </span>
          </div>
        </div>
      </section>

      <section className="section section-tight">
        <div className="wrap">
          {catalog.loading || (user && me.loading) ? (
            <div className="shop-grid">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} height={196} />
              ))}
            </div>
          ) : (
            SLOT_ORDER.map((slot) => {
              const slotItems = items.filter((item) => item.kind === slot);
              if (!slotItems.length) return null;
              return (
                <div className="shop-slot" key={slot}>
                  <div className="shop-slot-head">
                    <h2>{t(`shop.slot.${slot}`)}</h2>
                    <span className="mono shop-slot-hint">
                      {worn[slot] ? t('shop.wearing') : t('shop.empty')}
                    </span>
                  </div>

                  <div className="shop-grid">
                    {slotItems.map((item) => {
                      const owned = ownedKeys.has(item.key);
                      const isWorn = worn[slot] === item.key;
                      const affordable = coins >= item.price;
                      return (
                        <article
                          key={item.key}
                          className={`shop-card rarity-${item.rarity} ${owned ? 'is-owned' : ''} ${isWorn ? 'is-worn' : ''}`}
                        >
                          <div className="shop-swatch" aria-hidden="true">
                            {cosmeticArt(item.key) && item.kind === 'avatar_frame' ? (
                              <span className="shop-frame-stage" style={{ color: item.preview ?? undefined }}>
                                <span className="shop-frame-portrait">P</span>
                                <img
                                  className="shop-frame-art"
                                  src={cosmeticArt(item.key)!}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                />
                              </span>
                            ) : cosmeticArt(item.key) && item.kind === 'background' ? (
                              <span
                                className="shop-preview shop-preview-background has-art"
                                style={{ backgroundImage: `url(${cosmeticArt(item.key)})` }}
                              />
                            ) : (
                              <span
                                className={`shop-preview shop-preview-${item.kind}`}
                                style={
                                  item.kind === 'title'
                                    ? undefined
                                    : item.kind === 'background'
                                      ? { backgroundImage: item.preview ?? undefined }
                                      : { borderColor: item.preview ?? undefined, color: item.preview ?? undefined }
                                }
                              >
                                {item.kind === 'title' ? (
                                  <span className="shop-swatch-title">{item.name}</span>
                                ) : item.kind === 'avatar_frame' ? (
                                  <span className="shop-preview-avatar">P</span>
                                ) : item.kind === 'glow' ? (
                                  <span className="shop-preview-name">PonyRider</span>
                                ) : null}
                              </span>
                            )}
                          </div>

                          <div className="shop-card-body">
                            <div className="shop-card-top">
                              <h3>{item.name}</h3>
                              <span className={`rarity-tag rarity-${item.rarity}`}>{t(`shop.rarity.${item.rarity}`)}</span>
                            </div>
                            <div className="shop-price mono">
                              {owned
                                ? t('shop.owned')
                                : `${item.price.toLocaleString('en-US')} ${t('shop.coinUnit')}`}
                            </div>
                            <p>{item.blurb}</p>

                            <div className="shop-card-actions">
                              {owned ? (
                                <button
                                  type="button"
                                  className={`btn btn-sm ${isWorn ? 'btn-ghost' : 'btn-primary'}`}
                                  disabled={busy === item.key}
                                  onClick={() => wear(item, !isWorn)}
                                >
                                  {isWorn ? <Check size={13} /> : null}
                                  {isWorn ? t('shop.worn') : t('shop.wear')}
                                </button>
                              ) : !user ? (
                                <button type="button" className="btn btn-sm btn-ghost" onClick={() => navigate('/login')}>
                                  <Lock size={13} /> {t('shop.signInToBuy')}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-gold"
                                  disabled={!affordable || busy === item.key}
                                  onClick={() => buy(item)}
                                  title={affordable ? undefined : t('shop.notEnough')}
                                >
                                  {item.price.toLocaleString('en-US')} {t('shop.coinUnit')}
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </>
  );
}

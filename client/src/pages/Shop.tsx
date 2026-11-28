import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Lock, Sparkles } from 'lucide-react';
import { api, useApi } from '../api';
import { useAuth } from '../auth';
import { useLang } from '../i18n';
import { Skeleton, useToast } from '../components/UI';
import { cosmeticArt } from '../components/Cosmetics';
import { Art } from '../components/Art';

/**
 * Pony Shop。
 *
 * 规则写在页面上、也写在服务端：小马币只换装饰，不换战力。
 * 买与佩戴都走服务端校验，前端不做任何"乐观扣款"——
 * 只有服务端返回成功，余额才更新。
 */

type CatalogItem = {
  key: string;
  kind: 'avatar_frame' | 'title' | 'background' | 'glow' | 'consumable';
  name: string;
  blurb: string | null;
  price: number;
  rarity: string;
  preview: string | null;
};

type Catalog = { slots: string[]; items: CatalogItem[]; consumableMax?: number };

type ShopMe = {
  coins: number;
  owned: Array<{
    key: string;
    price_paid: number;
    acquired_at: string;
    kind: string;
    name: string;
    rarity: string;
    preview: string | null;
  }>;
  worn: Record<string, string | null>;
  consumables?: Array<{ key: string; quantity: number; armed?: number; name: string; rarity: string; preview: string | null }>;
  consumableMax?: number;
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

  // 已拥有的装饰和商店卡片不是同一个类型（前者没有 price 字段），
  // 但佩戴只需要 key 和槽位，所以收窄成最小接口。
  const wear = async (item: { key: string; kind: string }, on: boolean) => {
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

  // 福利送的卡不会自动排队，给她一个手动入口，否则那几张卡永远用不掉。
  const arm = async (item: CatalogItem) => {
    if (!user) {
      navigate('/login');
      return;
    }
    setBusy(`arm:${item.key}`);
    try {
      await api.post(`/api/shop/arm/${item.key}`);
      toast(t('shop.armedToast'));
      me.reload();
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const items = catalog.data?.items || [];
  const consumableItems = items.filter((item) => item.kind === 'consumable');
  const heldCount = new Map((me.data?.consumables || []).map((c) => [c.key, c.quantity]));
  const armedKeys = new Set(
    (me.data?.consumables || []).filter((c) => Number(c.armed) > 0).map((c) => c.key)
  );
  // 福利发的、或不再出售的装饰只存在于 owned 里，目录里没有它们，
  // 所以单独列一块，否则玩家拿到了却找不到佩戴入口。
  const ownedList = me.data?.owned || [];
  const ownedOnly = ownedList.filter((o) => !items.some((i) => i.key === o.key));
  const consumableMax = me.data?.consumableMax ?? catalog.data?.consumableMax ?? 5;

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
            <>
              {SLOT_ORDER.map((slot) => {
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
                                  <Art
                                    className="shop-frame-art"
                                    src={cosmeticArt(item.key)!}
                                    fallback={<span className="shop-preview-avatar">P</span>}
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
              })}

              {consumableItems.length ? (
                <div className="shop-slot" key="consumable">
                  <div className="shop-slot-head">
                    <h2>{t('shop.slot.consumable')}</h2>
                    <span className="mono shop-slot-hint">{t('shop.consumableHint')}</span>
                  </div>

                  <div className="shop-grid">
                    {consumableItems.map((item) => {
                      const quantity = heldCount.get(item.key) ?? 0;
                      const capped = quantity >= consumableMax;
                      const affordable = coins >= item.price;
                      return (
                        <article
                          key={item.key}
                          className={`shop-card shop-card-consumable rarity-${item.rarity} ${quantity > 0 ? 'is-owned' : ''}`}
                        >
                          <div className="shop-swatch" aria-hidden="true">
                            <span
                              className="shop-preview shop-preview-consumable"
                              style={{
                                borderColor: item.preview ?? undefined,
                                color: item.preview ?? undefined
                              }}
                            >
                              <span className="shop-consumable-glyph" />
                              {quantity > 0 ? <span className="shop-consumable-count mono">x{quantity}</span> : null}
                            </span>
                          </div>

                          <div className="shop-card-body">
                            <div className="shop-card-top">
                              <h3>{item.name}</h3>
                              <span className={`rarity-tag rarity-${item.rarity}`}>{t(`shop.rarity.${item.rarity}`)}</span>
                            </div>
                            <div className="shop-price mono">
                              {quantity > 0
                                ? `${t('shop.held')} ${quantity} / ${consumableMax}`
                                : `${item.price.toLocaleString('en-US')} ${t('shop.coinUnit')}`}
                            </div>
                            <p>{item.blurb}</p>
                            {armedKeys.has(item.key) ? (
                              <span className="shop-armed mono">{t('shop.armed')}</span>
                            ) : null}

                            <div className="shop-card-actions">
                              {!user ? (
                                <button type="button" className="btn btn-sm btn-ghost" onClick={() => navigate('/login')}>
                                  <Lock size={13} /> {t('shop.signInToBuy')}
                                </button>
                              ) : (
                                <>
                                  {quantity > 0 && !armedKeys.has(item.key) ? (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-ghost"
                                      disabled={busy === `arm:${item.key}`}
                                      onClick={() => arm(item)}
                                    >
                                      {t('shop.arm')}
                                    </button>
                                  ) : null}
                                  {capped ? (
                                    <button type="button" className="btn btn-sm btn-ghost" disabled>
                                      <Check size={13} /> {t('shop.capped')}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-gold"
                                      disabled={!affordable || busy === item.key}
                                      onClick={() => buy(item)}
                                      title={affordable ? undefined : t('shop.notEnough')}
                                    >
                                      {t('shop.buyOne')} · {item.price.toLocaleString('en-US')} {t('shop.coinUnit')}
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {ownedOnly.length ? (
                <div className="shop-slot" key="owned">
                  <div className="shop-slot-head">
                    <h2>{t('shop.slot.owned')}</h2>
                    <span className="mono shop-slot-hint">{t('shop.ownedHint')}</span>
                  </div>

                  <div className="shop-grid">
                    {ownedOnly.map((item) => {
                      const isWorn = worn[item.kind] === item.key;
                      return (
                        <article
                          key={item.key}
                          className={`shop-card rarity-${item.rarity} is-owned ${isWorn ? 'is-worn' : ''}`}
                        >
                          <div className="shop-swatch" aria-hidden="true">
                            {cosmeticArt(item.key) && item.kind === 'avatar_frame' ? (
                              <span className="shop-frame-stage" style={{ color: item.preview ?? undefined }}>
                                <span className="shop-frame-portrait">P</span>
                                <Art
                                  className="shop-frame-art"
                                  src={cosmeticArt(item.key)!}
                                  fallback={<span className="shop-preview-avatar">P</span>}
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
                              {item.price_paid > 0
                                ? `${item.price_paid.toLocaleString('en-US')} ${t('shop.coinUnit')}`
                                : t('shop.founderOnly')}
                            </div>

                            <div className="shop-card-actions">
                              <button
                                type="button"
                                className={`btn btn-sm ${isWorn ? 'btn-ghost' : 'btn-primary'}`}
                                disabled={busy === item.key}
                                onClick={() => wear(item, !isWorn)}
                              >
                                {isWorn ? <Check size={13} /> : null}
                                {isWorn ? t('shop.worn') : t('shop.wear')}
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      </section>
    </>
  );
}

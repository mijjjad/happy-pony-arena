import { Check, Circle, Dot } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLang } from '../i18n';

/**
 * 第一次记录之前看到的三步。
 *
 * 为什么要有它：新人打开 Arena 只看到「0 / 5」和一个大按钮，看不出这和"我在游戏里
 * 打的那局"有什么关系。三步要回答的就是这一点 —— 绑定、打一局、点一下，完了。
 *
 * 状态来自真实数据（是否已绑定、是否已有比赛记录），不是装饰性的对勾。
 */
export function FirstRun({
  linked,
  matches,
  desktop,
  onStart,
  busy
}: {
  linked: boolean;
  matches: number;
  desktop: boolean;
  onStart: () => void;
  busy: boolean;
}) {
  const { t } = useLang();
  const played = matches > 0;

  const steps = [
    {
      key: 'link',
      done: linked,
      title: t('first.linkTitle'),
      text: linked ? t('first.linkDone') : t('first.linkText')
    },
    {
      key: 'play',
      done: played,
      title: t('first.playTitle'),
      text: played ? t('first.playDone', { n: matches }) : t('first.playText')
    },
    {
      key: 'score',
      done: played,
      title: t('first.scoreTitle'),
      text: t('first.scoreText')
    }
  ];

  return (
    <div className="first-run">
      <div className="first-run-head">
        <span className="panel-label">{t('first.title')}</span>
        <span className="mono first-run-hint">{t('first.hint')}</span>
      </div>

      <ol className="first-run-steps">
        {steps.map((step, index) => (
          <li key={step.key} className={`first-run-step ${step.done ? 'is-done' : ''}`}>
            <span className="first-run-mark" aria-hidden="true">
              {step.done ? <Check size={13} /> : <Circle size={13} />}
            </span>
            <span className="first-run-index mono">0{index + 1}</span>
            <div className="first-run-body">
              <span className="first-run-title">{step.title}</span>
              <span className="first-run-text">{step.text}</span>
            </div>
          </li>
        ))}
      </ol>

      <div className="first-run-foot">
        {desktop ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={onStart} disabled={busy}>
            {busy ? <Dot size={14} className="spin" /> : null}
            {busy ? t('arena.reading') : t('first.cta')}
          </button>
        ) : (
          <Link className="btn btn-primary btn-sm" to="/client">
            {t('first.ctaDesktop')}
          </Link>
        )}
        <span className="first-run-foot-note">{t('first.footNote')}</span>
      </div>
    </div>
  );
}

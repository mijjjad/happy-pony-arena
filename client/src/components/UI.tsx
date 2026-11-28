import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState
} from 'react';
import { Art } from './Art';
import type { CSSProperties, ReactNode } from 'react';
import { X } from 'lucide-react';
import { countdown } from '../format';

type ToastKind = 'ok' | 'error';
type ToastItem = { id: number; message: string; kind: ToastKind };

const ToastContext = createContext<(message: string, kind?: ToastKind) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);

  const push = useCallback((message: string, kind: ToastKind = 'ok') => {
    counter.current += 1;
    const id = counter.current;
    setItems((current) => [...current, { id, message, kind }]);
    window.setTimeout(() => {
      setItems((current) => current.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast toast-${item.kind}`}>
            <span className="toast-bar" />
            <span>{item.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

export function Reveal({
  children,
  delay = 0,
  className = ''
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }

    // Anything already inside the viewport at mount must not start hidden:
    // a threshold of 0.12 can fail to fire for short cards near the fold, and
    // the section then looks empty. Check the rect first, observe only the rest.
    const rect = element.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.92 && rect.bottom > 0) {
      setShown(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setShown(true);
            observer.disconnect();
          }
        });
      },
      { threshold: 0.05, rootMargin: '0px 0px -6% 0px' }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={`reveal ${shown ? 'is-in' : ''} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

export function CountUp({ value, className = '' }: { value: number; className?: string }) {
  const [display, setDisplay] = useState(value);
  const previous = useRef(value);

  useEffect(() => {
    const from = previous.current;
    previous.current = value;
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(value);
      return;
    }
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / 620);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return <span className={className}>{display.toLocaleString('en-US')}</span>;
}

export function SectionHead({
  kicker,
  title,
  aside
}: {
  kicker: string;
  title: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="section-head">
      <div>
        <div className="kicker">{kicker}</div>
        <h2>{title}</h2>
      </div>
      {aside ? <div className="section-aside">{aside}</div> : null}
    </div>
  );
}

export function StatCard({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat-card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub ? <div className="stat-sub">{sub}</div> : null}
    </div>
  );
}

export function SeasonCountdown({ endAt }: { endAt: string | null }) {
  const [parts, setParts] = useState(() => countdown(endAt));

  useEffect(() => {
    setParts(countdown(endAt));
    const timer = window.setInterval(() => setParts(countdown(endAt)), 30000);
    return () => window.clearInterval(timer);
  }, [endAt]);

  if (parts.ended) return <span className="mono countdown-ended">CLOSED</span>;

  return (
    <span className="countdown mono" aria-label="Time left in the season">
      <span>{parts.days}<em>D</em></span>
      <span>{parts.hours}<em>H</em></span>
      <span>{parts.minutes}<em>M</em></span>
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const label = status === 'verified' ? 'Verified' : status === 'pending' ? 'Awaiting confirm' : 'Rejected';
  return <span className={`status status-${status}`}>{label}</span>;
}

export function EmptyState({
  title,
  text,
  art,
  action
}: {
  title: string;
  text?: ReactNode;
  art?: string;
  /** 可选的下一步。空状态最容易变成死胡同，能给出"那就现在开始"的就给。 */
  action?: ReactNode;
}) {
  // The scene name drives which (if any) idle animation the picture gets, so the
  // fire can flicker without every illustration moving for no reason.
  const scene = art ? art.split('/').pop()?.replace(/\.\w+$/, '') : undefined;
  return (
    <div className={`empty-state ${art ? 'has-art' : ''}`}>
      {art ? (
        <Art className="empty-art" data-scene={scene} src={art} fallback={<div className="empty-mark" />} />
      ) : (
        <div className="empty-mark" />
      )}
      <div className="empty-title">{title}</div>
      {text ? <p>{text}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <div className="error-state">
      <span className="error-label">Request failed</span>
      <p>{message}</p>
    </div>
  );
}

export function Skeleton({ height = 20, width = '100%' }: { height?: number; width?: string }) {
  return <div className="skeleton" style={{ height, width }} />;
}

export function Modal({
  open,
  title,
  children,
  onClose
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Tag({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'signal' | 'cool' | 'good' | 'bad' }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

export function styleVars(vars: Record<string, string | number>): CSSProperties {
  return vars as CSSProperties;
}

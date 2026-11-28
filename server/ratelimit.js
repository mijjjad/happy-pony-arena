/**
 * 极简限速器（进程内存）。
 *
 * 为什么不用 Redis / 不引第三方：这是一个单进程的站点，数据库是本地 SQLite。
 * 多引一个依赖换来的只是"多机部署时也能用"，而现在没有第二台机器。
 *
 * 明确的能力边界（写在这里，免得以后误以为它更聪明）：
 *   - 重启即清零。这是有意的：重启后短时间放行几次，比把人锁在门外好。
 *   - 只按 key 计数，不做分布式。要多机部署时，把 buckets 换成共享存储即可，
 *     接口（attempt / reset）不用变。
 *   - 它挡的是"猜密码的脚本"和"刷接口的手"，不是分布式攻击。
 *     真正的防线是密码强度、JWT 密钥不落库、以及后面那些上报校验。
 */

/** key -> { count, resetAt, blockedUntil } */
const buckets = new Map();

const SWEEP_AT = 5_000;

function sweep(now) {
  if (buckets.size < SWEEP_AT) return;
  for (const [key, bucket] of buckets) {
    const expired = bucket.blockedUntil ? bucket.blockedUntil < now : bucket.resetAt < now;
    if (expired) buckets.delete(key);
  }
}

export function createLimiter({ label, windowMs, max, blockMs = 0 }) {
  return {
    label,
    /**
     * 记一次尝试。
     * @returns {{ok: true, remaining: number} | {ok: false, retryAfter: number}}
     */
    attempt(key, now = Date.now()) {
      sweep(now);
      const id = `${label}:${key}`;
      let bucket = buckets.get(id);

      if (bucket?.blockedUntil && now < bucket.blockedUntil) {
        return { ok: false, retryAfter: Math.ceil((bucket.blockedUntil - now) / 1000) };
      }
      if (!bucket || now >= bucket.resetAt) {
        bucket = { count: 0, resetAt: now + windowMs, blockedUntil: 0 };
        buckets.set(id, bucket);
      }

      bucket.count += 1;
      if (bucket.count > max) {
        if (blockMs) bucket.blockedUntil = now + blockMs;
        const until = bucket.blockedUntil || bucket.resetAt;
        return { ok: false, retryAfter: Math.max(1, Math.ceil((until - now) / 1000)) };
      }
      return { ok: true, remaining: max - bucket.count };
    },
    /** 成功之后把计数清掉：登录成功不该继续占用额度。 */
    reset(key) {
      buckets.delete(`${label}:${key}`);
    },
    clear() {
      for (const key of [...buckets.keys()]) if (key.startsWith(`${label}:`)) buckets.delete(key);
    }
  };
}

/** 客户端 IP。trust proxy 已开着，这里拿到的就是反代后的真实来源。 */
export function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || 'unknown');
}

/**
 * Express 中间件。keyFn 决定"按什么计数"—— 登录要按 IP + 账号，
 * 接口要按用户，不能一概而论。
 */
export function rateLimit(limiter, keyFn, message) {
  return (req, res, next) => {
    const result = limiter.attempt(keyFn(req));
    if (!result.ok) {
      res.setHeader('Retry-After', String(result.retryAfter));
      return res.status(429).json({ error: message, retryAfter: result.retryAfter });
    }
    next();
  };
}

/* ---------- 站点用到的三个额度 ---------- */

/** 登录：同一个 IP + 同一个账号，10 分钟内 8 次。 */
export const loginLimiter = createLimiter({ label: 'login', windowMs: 10 * 60_000, max: 8 });

/** 登录：同一个 IP 总共 40 次，防止换着用户名扫。 */
export const loginIpLimiter = createLimiter({ label: 'login-ip', windowMs: 10 * 60_000, max: 40 });

/** 注册：同一个 IP 一小时 5 个账号。 */
export const registerLimiter = createLimiter({ label: 'register', windowMs: 60 * 60_000, max: 5 });

/** 上报：同一个人 10 分钟 30 次。正常节奏一场一次，远远够用。 */
export const ingestLimiter = createLimiter({ label: 'ingest', windowMs: 10 * 60_000, max: 30 });

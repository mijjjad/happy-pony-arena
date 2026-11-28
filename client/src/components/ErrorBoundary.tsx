import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

/**
 * 最后一道防线。
 *
 * 桌面客户端加载的就是这个站点：任何一个页面在渲染时抛异常，如果没有边界，
 * 用户看到的是整块白屏——他会合理地判断"这软件坏了"，而我们连哪一页坏了都不知道。
 *
 * 这里只在客户端兜底，不吞错误：异常照样打到 console，页面显示可读的说明、
 * 刷新按钮和这次构建的版本，方便对照是不是旧包。
 */

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // 保留原始堆栈，出问题时能在客户端 devtools 里直接看到。
    console.error('[hpa] render error', error, info.componentStack);
  }

  private reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="crash-screen">
        <div className="crash-card">
          <div className="crash-eyebrow mono">HAPPY PONY ARENA</div>
          <h1>This screen hit an error.</h1>
          <p>
            The rest of the site is fine — this page just could not draw itself. Reloading usually fixes it.
            If it keeps happening, copy the message below.
          </p>
          <pre className="crash-detail mono">{error.message || String(error)}</pre>
          <div className="crash-actions">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
            <button type="button" className="btn btn-ghost" onClick={this.reset}>
              Try again
            </button>
            <a className="btn btn-ghost" href="/">
              Home
            </a>
          </div>
          <div className="crash-build mono">
            v{__HPA_VERSION__} · {new Date(__HPA_BUILT_AT__).toISOString().slice(0, 16).replace('T', ' ')} UTC
          </div>
        </div>
      </div>
    );
  }
}

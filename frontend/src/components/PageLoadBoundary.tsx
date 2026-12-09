import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from './ui/button';

export class PageLoadBoundary extends Component<{ children: ReactNode; returnTo?: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Page failed to load', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <section role="alert" className="mx-auto flex max-w-[420px] flex-col items-start gap-3 py-16">
      <h2 className="text-lg font-semibold">页面暂时无法打开</h2>
      <p className="text-sm text-muted-foreground">请检查网络后重新加载，或返回对话继续使用。</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => window.location.reload()}>重新加载</Button>
        {this.props.returnTo && <Button asChild variant="outline"><Link to={this.props.returnTo}>返回助手</Link></Button>}
      </div>
    </section>;
  }
}

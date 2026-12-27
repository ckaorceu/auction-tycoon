import { Component, type ErrorInfo, type ReactNode } from 'react';
import { mpController } from '../online/mpController';
import { useGameStore } from '../store/gameStore';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** 全局渲染异常兜底：避免单个组件异常导致整页白屏，同时保留恢复与回大厅入口 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[拍卖大亨] 界面渲染异常：', error, info.componentStack);
  }

  private retry = (): void => {
    this.setState({ error: null });
  };

  private backToMenu = (): void => {
    void mpController.leaveCurrentRoom();
    useGameStore.setState({ phase: 'MENU', onlineActive: false, onlineMeta: null, game: null, modal: null });
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="ic-error-boundary" role="alert">
          <div className="ic-error-card">
            <span className="ic-error-mark">!</span>
            <h2>拍卖行临时故障</h2>
            <p>界面遇到了意外错误，自动存档与已有进度不会删除。可尝试继续本局，或安全返回大厅。</p>
            <pre>{this.state.error.message}</pre>
            <div className="ic-error-actions">
              <button type="button" className="ic-pill-btn lime" onClick={this.retry}>继续本局</button>
              <button type="button" className="ic-pill-btn" onClick={this.backToMenu}>返回大厅</button>
              <button type="button" className="ic-pill-btn" onClick={() => window.location.reload()}>重新加载</button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

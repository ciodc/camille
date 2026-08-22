import { Component, type ErrorInfo, type ReactNode } from "react";

export interface SubAppErrorBoundaryProps {
  /** Identifies the failing region in the fallback and in the reported diagnostic. */
  appId: string;
  children: ReactNode;
  onError?: (appId: string, error: Error, componentStack: string | undefined) => void;
  fallback?: (appId: string, error: Error, retry: () => void) => ReactNode;
}

interface SubAppErrorBoundaryState { error?: Error }

/**
 * Contains a render-time failure to the sub-app that caused it.
 *
 * Promise rejections from navigation already surface through the shell's error state, but a throw
 * during React reconciliation unmounts the whole tree. For a platform whose premise is failure
 * isolation between applications, the boundary is what makes that premise true in the host.
 */
export class SubAppErrorBoundary extends Component<SubAppErrorBoundaryProps, SubAppErrorBoundaryState> {
  state: SubAppErrorBoundaryState = {};

  static getDerivedStateFromError(error: Error): SubAppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(this.props.appId, error, info.componentStack ?? undefined);
  }

  private readonly retry = () => this.setState({ error: undefined });

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(this.props.appId, error, this.retry);
    return (
      <section className="subapp-failure" role="alert">
        <h2>{this.props.appId} could not be displayed</h2>
        <p>{error.message}</p>
        <button type="button" onClick={this.retry}>Try again</button>
      </section>
    );
  }
}

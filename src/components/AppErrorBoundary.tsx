import React from 'react';
import { GlobalErrorFallback } from './GlobalErrorFallback';

// Top-level safety net: if any render error escapes the rest of the app,
// show the friendly fallback card instead of a blank white screen.
// (Replaces the Sentry ErrorBoundary that used to sit here.)

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
}

export class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('Uncaught error:', error, info.componentStack);
  }

  resetError = () => this.setState({ hasError: false });

  render() {
    if (this.state.hasError) {
      return <GlobalErrorFallback resetError={this.resetError} />;
    }
    return this.props.children;
  }
}

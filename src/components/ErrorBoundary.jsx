import React from 'react';
import { isFirestoreAssertionError } from '../firebase';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.retry = this.retry.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Uncaught application render error', error, info);
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  retry() {
    this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const cacheFailure = isFirestoreAssertionError(error);
    const message = cacheFailure
      ? 'The live data connection was interrupted. Retry to reconnect; your saved store data is unchanged.'
      : 'Your data is still protected. Retry this screen, or reload the app if the issue continues.';

    if (this.props.variant === 'section') {
      return (
        <section role="alert" className="mx-auto w-full max-w-xl rounded-2xl border border-white/10 bg-ink-900 p-6">
          <h2 className="text-lg font-bold text-white">This section couldn&apos;t load</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">{message}</p>
          <details className="mt-4 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-400">
            <summary className="cursor-pointer font-semibold text-slate-300">Error details</summary>
            <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono">{String(error?.message || error || 'Unknown screen error')}</pre>
          </details>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" onClick={this.retry} className="min-h-11 rounded-lg bg-brand-gradient px-4 py-2.5 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky/60">Retry</button>
            <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-lg border border-white/15 px-4 py-2.5 text-sm font-semibold text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky/60">Reload app</button>
          </div>
        </section>
      );
    }

    return (
      <main className="min-h-dvh grid place-items-center bg-ink-950 p-6">
        <section role="alert" className="w-full max-w-xl rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-2xl">
          <h1 className="text-xl font-bold text-white">This screen couldn&apos;t load</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">{message}</p>
          <details className="mt-4 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-400">
            <summary className="cursor-pointer font-semibold text-slate-300">Error details</summary>
            <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono">{String(error?.message || error || 'Unknown screen error')}</pre>
          </details>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" onClick={this.retry} className="min-h-11 rounded-lg bg-brand-gradient px-4 py-2.5 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky/60">Retry</button>
            <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-lg border border-white/15 px-4 py-2.5 text-sm font-semibold text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky/60">Reload</button>
            <button type="button" onClick={() => { window.location.assign('/'); }} className="min-h-11 rounded-lg border border-white/15 px-4 py-2.5 text-sm font-semibold text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky/60">Back to Dashboard</button>
          </div>
        </section>
      </main>
    );
  }
}

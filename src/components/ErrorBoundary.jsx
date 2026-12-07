import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Uncaught application render error', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <main className="min-h-dvh grid place-items-center bg-ink-950 p-6">
          <section role="alert" className="w-full max-w-xl rounded-2xl border border-white/10 bg-ink-900 p-6 shadow-2xl">
            <h1 className="text-xl font-bold text-white">This screen couldn&apos;t load</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">Your data is still protected. Reload the app to safely restore the screen. If the issue continues, contact your store administrator.</p>
            <details className="mt-4 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-400">
              <summary className="cursor-pointer font-semibold text-slate-300">Error details</summary>
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono">{String(this.state.error?.message || this.state.error || 'Unknown screen error')}</pre>
            </details>
            <div className="mt-5 flex flex-wrap gap-3">
              <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-lg bg-brand-gradient px-4 py-2.5 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky/60">Reload</button>
              <button type="button" onClick={() => { window.location.assign('/'); }} className="min-h-11 rounded-lg border border-white/15 px-4 py-2.5 text-sm font-semibold text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-sky/60">Back to Dashboard</button>
            </div>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}

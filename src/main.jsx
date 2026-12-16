import React from 'react'
import ReactDOM from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
import '@fontsource-variable/inter'
import './index.css'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { isFirestoreAssertionError } from './firebase.jsx'

window.addEventListener('unhandledrejection', (event) => {
  if (isFirestoreAssertionError(event.reason)) {
    event.preventDefault()
    console.warn('Recovered from a Firestore listener assertion:', event.reason?.message)
  }
})

if (!Capacitor.isNativePlatform() && import.meta.env.PROD && 'serviceWorker' in navigator) {
  const hadServiceWorkerController = Boolean(navigator.serviceWorker.controller);
  const reloadFlag = 'mediveu:sw-reloaded';
  let reloadedForServiceWorkerUpdate = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadServiceWorkerController || reloadedForServiceWorkerUpdate) return;
    try {
      if (sessionStorage.getItem(reloadFlag)) return;
      sessionStorage.setItem(reloadFlag, '1');
    } catch {
      // sessionStorage unavailable: the in-memory flag still prevents a loop within this page load.
    }
    reloadedForServiceWorkerUpdate = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    try { sessionStorage.removeItem(reloadFlag); } catch { /* ignore */ }
  }, { once: true });
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('Web offline support could not be enabled:', error))
  }, { once: true })
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)

import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import ErrorBoundary from './components/common/ErrorBoundary';
import { recoverFromChunkLoadError, reportClientError } from './utils/errorReporting';

window.addEventListener('error', (event) => {
  if (event.error) {
    reportClientError({ source: 'window-error', error: event.error, route: window.location.pathname });
  }
});

window.addEventListener('unhandledrejection', (event) => {
  reportClientError({ source: 'unhandled-rejection', error: event.reason, route: window.location.pathname });
});

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  if (!recoverFromChunkLoadError()) {
    reportClientError({
      source: 'window-error',
      error: new Error('Failed to fetch dynamically imported module'),
      route: window.location.pathname
    });
  }
});

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

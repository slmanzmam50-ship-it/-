import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

// Clean up legacy caches silently without forcing an immediate page reload flash
const CACHE_CLEANUP_VERSION = 'v3.1.0';
if (localStorage.getItem('pwa_cache_ver') !== CACHE_CLEANUP_VERSION) {
  localStorage.setItem('pwa_cache_ver', CACHE_CLEANUP_VERSION);
  if ('caches' in window) {
    caches.keys().then((names) => {
      for (const name of names) {
        if (name !== 'zamam-khaldy-v3.1') {
          caches.delete(name);
        }
      }
    });
  }
}

// Register Service Worker for PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        if (reg.waiting) {
          window.dispatchEvent(new CustomEvent('swUpdateAvailable', { detail: reg }));
        }
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (newWorker) {
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                window.dispatchEvent(new CustomEvent('swUpdateAvailable', { detail: reg }));
              }
            });
          }
        });
      })
      .catch((err) => console.log('SW registration failed', err));
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AssetsProvider } from './lib/assets';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AssetsProvider>
      <App />
    </AssetsProvider>
  </StrictMode>,
);

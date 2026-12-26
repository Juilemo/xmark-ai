import React from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/index.css';
import { SidePanelApp } from './SidePanelApp.tsx';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SidePanelApp />
  </React.StrictMode>,
);

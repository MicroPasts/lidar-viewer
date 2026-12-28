import React from 'react';
import { createRoot } from 'react-dom/client';
import '@micropasts/lidar-viewer';
import './index.css';
import App from './App';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

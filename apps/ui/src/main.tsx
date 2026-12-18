import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { applyAppearance } from './theme';

applyAppearance();

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);

import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/dm-sans/400.css';
import '@fontsource/dm-sans/500.css';
import '@fontsource/dm-sans/600.css';
import './styles.css';
import { App } from './App.jsx';
import { Prototype } from './prototype/Prototype.jsx';

const Inventory = import.meta.env.VITE_APP_MODE === 'prototype' ? Prototype : App;
createRoot(document.getElementById('root')).render(<BrowserRouter><Inventory /></BrowserRouter>);

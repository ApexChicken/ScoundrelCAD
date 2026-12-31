import '@fontsource/barlow/latin-400.css'; import '@fontsource/barlow/latin-500.css'; import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-500.css';
import './ui/style.css';
import { render } from 'preact';
import { App } from './ui/app';
import { Shell } from './ui/shell';
import { paint } from './ui/settings';
paint(); const app = new App(); (window as any).cad = app;
render(<Shell app={app} />, document.getElementById('app')!);

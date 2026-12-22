import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans/standard.css'
import '@fontsource/dm-serif-display/400.css'
import './styles.css'
import { App } from './app'
import { StoreProvider } from './store'

document.documentElement.dataset.theme = localStorage.getItem('theme') ?? 'light'

// ?reset on the address puts the sample data back, so a demo can be shown again from the start.
if (import.meta.env.VITE_DEMO === '1' && new URLSearchParams(location.search).has('reset'))
  void import('./fake').then(f => f.reset()).then(() => location.replace(location.pathname))
else
  createRoot(document.getElementById('root')!).render(<StoreProvider><App app={document.documentElement.dataset.app === 'web' ? 'web' : 'mobile'} /></StoreProvider>)

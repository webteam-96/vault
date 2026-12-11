import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans/standard.css'
import '@fontsource/dm-serif-display/400.css'
import './styles.css'
import { App } from './app'
import { StoreProvider } from './store'

document.documentElement.dataset.theme = localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

createRoot(document.getElementById('root')!).render(<StoreProvider><App app={document.documentElement.dataset.app === 'web' ? 'web' : 'mobile'} /></StoreProvider>)

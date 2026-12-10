import { createRoot } from 'react-dom/client'
import '@fontsource-variable/anek-latin/standard.css'
import './styles.css'
import { App } from './app'
import { StoreProvider } from './store'

createRoot(document.getElementById('root')!).render(<StoreProvider><App /></StoreProvider>)

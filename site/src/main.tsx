import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './fonts.css'
import App from './App.tsx'
import { listenForInstall } from './offline/install'
import { registerServiceWorker } from './offline/register'
import { applyTheme, initialTheme } from './theme'

// Тема ставиться до першого малювання, щоб вночі не блимало білим.
applyTheme(initialTheme())
// Сайт можна встановити на телефон і відкривати без інтернету (src/offline/).
registerServiceWorker()
listenForInstall()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

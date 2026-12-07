import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n'
import App from './App.tsx'
import { DialogProvider } from './ui/Dialogs.tsx'
import { watchSystemTheme } from './lib/theme'
import { installPreloadReload } from './lib/preloadReload'

installPreloadReload()
watchSystemTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DialogProvider>
      <App />
    </DialogProvider>
  </StrictMode>,
)

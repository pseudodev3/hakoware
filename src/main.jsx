import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuthProvider } from './contexts/AuthContext'
import { LanguageProvider } from './i18n/LanguageContext'
import App from './App.jsx'
import './index.css'
import './shared/components/Button.css'
import { installInputModality } from './lib/inputModality'
import { initChatSize } from './lib/chatSize'
import { registerPushServiceWorker } from './lib/webPushClient'

installInputModality()
initChatSize()
void registerPushServiceWorker()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LanguageProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </LanguageProvider>
  </StrictMode>,
)

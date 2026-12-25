import { createRoot } from 'react-dom/client'
import App from './App'
import { applyDocumentLocale, setLocale } from './i18n'
import { readCachedPreferences, setThemeState } from './theme'
import './styles.css'

const cached = readCachedPreferences()
setLocale(cached.locale)
setThemeState(cached.theme)
applyDocumentLocale(cached.locale)

createRoot(document.getElementById('root')!).render(<App />)

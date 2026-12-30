import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import App from './ui/App'
import AppErrorBoundary from './ui/AppErrorBoundary'
import './ui/styles.css'
import { applyDocumentLocale, t } from './i18n/index'
import type { ServerConfig } from './services/server-config'

// OLIMPO-112: filled in by vite.config.ts. In the demo it is null and the build drops the import below.
declare const __OLIMPO_SERVER__: ServerConfig | null
const PilotApp = __OLIMPO_SERVER__ ? lazy(() => import('./ui/PilotApp')) : null

applyDocumentLocale()
document.title = t('OLIMPO — Cidade das Ideias')

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><AppErrorBoundary>{__OLIMPO_SERVER__ && PilotApp ? <Suspense fallback={null}><PilotApp server={__OLIMPO_SERVER__} /></Suspense> : <App />}</AppErrorBoundary></React.StrictMode>,
)

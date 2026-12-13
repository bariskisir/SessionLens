import './styles/global.css'

import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ThemeProvider } from './hooks/useTheme'
import { ToastProvider } from './ui/Toast'

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Renderer root element was not found.')

createRoot(rootElement).render(
  <ThemeProvider>
    <ToastProvider>
      <App />
    </ToastProvider>
  </ThemeProvider>,
)

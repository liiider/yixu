import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/base.css'
import './styles/today.css'
import './styles/pages.css'
import './styles/intake.css'
import './styles/looks.css'
import './styles/saved-looks.css'

const container = document.getElementById('root')
if (!container) throw new Error('应用挂载点缺失')
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

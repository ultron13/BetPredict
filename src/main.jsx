import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-semi-condensed/500.css'
import '@fontsource/barlow-semi-condensed/600.css'
import App from './App.jsx'
import './styles.css'
import { applyTheme, currentTheme } from './hooks/useTheme.js'
import { AgeGated } from './components/AgeGate.jsx'
import { watchInstall } from './lib/install.js'
import { watchClientErrors } from './lib/clientErrors.js'

applyTheme(currentTheme())
// Uncaught errors and rejections go to the server log too (src/lib/clientErrors.js).
watchClientErrors()
watchInstall()

const root = document.getElementById('root')
// index.html always has it; createRoot would throw on null anyway, this says why.
if (!root) throw new Error('index.html has no #root element')
ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <AgeGated>
      <App />
    </AgeGated>
  </React.StrictMode>,
)

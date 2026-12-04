import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-semi-condensed/500.css'
import '@fontsource/barlow-semi-condensed/600.css'
import App from './App.jsx'
import './styles.css'
import { applyTheme, storedTheme } from './hooks/useTheme.js'
import { AgeGated } from './components/AgeGate.jsx'

applyTheme(storedTheme())

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AgeGated>
      <App />
    </AgeGated>
  </React.StrictMode>,
)

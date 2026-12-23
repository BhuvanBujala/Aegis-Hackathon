import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/archivo/wdth.css'
import './style.css'
import { InvestigationPage } from './Investigation'

createRoot(document.getElementById('root')!).render(<StrictMode><InvestigationPage url="../report.json" /></StrictMode>)

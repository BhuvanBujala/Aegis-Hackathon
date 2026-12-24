import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './type/type.css'
import './style.css'
import { App } from './app/App'
import { keepInside } from './app/framed'

keepInside()

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

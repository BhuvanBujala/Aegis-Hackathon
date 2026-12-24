import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './type/type.css'
import './home.css'
import { Film } from './film/Film'
import { Cases } from './home/Cases'
import { Finish } from './home/Finish'
import { Game } from './home/Game'
import { Header } from './home/Header'
import { Pile } from './home/Pile'
import { Proof } from './home/Proof'
import { Questions } from './home/Questions'
import { Report } from './home/Report'
import { Threads } from './home/Threads'
import { useCalm } from './motion'

function Home() {
  const calm = useCalm()
  return (
    <div className={calm ? 'calm' : undefined}>
      <a className="skip" href="#main">Skip to content</a>
      <Header />
      <main>
        <Film />
        <Threads />
        <Proof />
        <Report />
        <Game />
        <Cases />
        <Pile />
        <Questions />
      </main>
      <Finish />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Home /></StrictMode>)

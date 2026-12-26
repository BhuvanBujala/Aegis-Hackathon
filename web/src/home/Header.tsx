import { Wordmark } from '../logo'

export function Header() {
  return (
    <header className="top">
      <a href="./" className="home"><Wordmark /></a>
      <nav aria-label="Main"><a href="#runs">Test runs</a><a href="#proof">Evidence</a><a href="#report">Report</a><a href="#questions">Questions</a></nav>
      <a href="./app/">Open the app</a>
    </header>
  )
}

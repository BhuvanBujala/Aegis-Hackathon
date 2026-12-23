import { useState } from 'react'

const QUESTIONS: { ask: string; word: string; text: string }[] = [
  { ask: 'Can you promise it’s safe?', word: 'No', text: 'Finding nothing only covers these runs. Code can wait, or notice it’s being tested.' },
  { ask: 'Is the new contributor up to something?', word: 'Can’t say', text: 'New people and big changes look unusual too. Contributor activity is context and never sets the verdict.' },
  { ask: 'Does an AI decide?', word: 'Never', text: 'Fixed rules decide from the recorded runs. AI can suggest an explanation. It’s labeled, and it can’t change the answer.' },
  { ask: 'Isn’t this a vulnerability scanner?', word: 'Not quite', text: 'A scanner looks for problems someone has already published. Aegis runs both versions to see if the update started doing something new.' },
  { ask: 'How do you know which lines did it?', word: 'Cut them', text: 'Take out the suspect lines, change nothing else and run it again. If the behavior stops, they caused it. If not, the cause is unknown.' },
  { ask: 'Do my real credentials go in?', word: 'Only fakes', text: 'The design runs each version in a sealed container, with fake credentials and a simulated network.' },
  { ask: 'Is any of this data real?', word: 'Not yet', text: 'Aegis is a hackathon prototype. Every investigation here is a labeled sample until its testing engine, Sleeper, is connected.' },
]
export function Ask() {
  const [now, setNow] = useState(0)
  return (
    <section className="ask full" id="limits">
      <div className="wrap ask-grid">
          <h2>Ask the hard questions</h2>
          <div className="asks" role="group" aria-label="Questions">
            {QUESTIONS.map((q, n) => <button key={q.ask} type="button" aria-pressed={n === now} onClick={() => setNow(n)}>{q.ask}</button>)}
          </div>
        <div className="reply" role="status">
          <div key={now}><strong>{QUESTIONS[now].word}.</strong> <p>{QUESTIONS[now].text}</p></div>
        </div>
      </div>
    </section>
  )
}

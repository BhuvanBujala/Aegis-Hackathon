import { repository } from './parts'

/** The real first step, on the page itself. It opens the app with this package filled in. */
export function Checker({ onName }: { onName?: (repository: string) => void }) {
  return (
    <form className="checker" action="./app/">
      <input type="hidden" name="page" value="new" />
      <label><span>Package on GitHub</span><input name="repository" defaultValue={repository} onChange={onName && ((e) => onName(e.target.value))} spellCheck={false} autoComplete="off" /></label>
      <button>Check it</button>
    </form>
  )
}

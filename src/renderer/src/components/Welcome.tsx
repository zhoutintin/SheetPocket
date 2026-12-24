import { ArrowRight, FolderOpen } from 'lucide-react'
import { BrandMark } from './BrandMark'

const TITLE = 'Spreadsheets at hand.'
const TITLE_CHARS = TITLE.split('')
const TITLE_MID = (TITLE_CHARS.length - 1) / 2

export function Welcome({
  onChoose
}: {
  onChoose: () => void
}): React.JSX.Element {
  return (
    <main className="welcome">
      <div className="welcome-field" aria-hidden="true">
        <span className="welcome-orb welcome-orb-a" />
        <span className="welcome-orb welcome-orb-b" />
        <span className="welcome-orb welcome-orb-c" />
      </div>
      <section className="welcome-inner" aria-labelledby="welcome-title">
        <div className="welcome-logo-wrap">
          <BrandMark size={84} title="SheetPocket" className="welcome-logo" />
        </div>
        <h1 id="welcome-title" aria-label={TITLE}>
          {TITLE_CHARS.map((character, index) => (
            <span
              key={`${character}-${index}`}
              className="welcome-letter"
              style={{ animationDelay: `${220 + Math.abs(index - TITLE_MID) * 42}ms` }}
              aria-hidden="true"
            >
              {character === ' ' ? '\u00A0' : character}
            </span>
          ))}
        </h1>
        <button type="button" className="welcome-cta" onClick={onChoose}>
          <FolderOpen size={19} aria-hidden="true" />
          Choose folder
          <ArrowRight className="welcome-cta-arrow" size={17} aria-hidden="true" />
        </button>
      </section>
    </main>
  )
}

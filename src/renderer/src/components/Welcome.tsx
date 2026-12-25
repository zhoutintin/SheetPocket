import { ArrowRight, FolderOpen } from 'lucide-react'
import { useI18n } from '../i18n'
import { BrandMark } from './BrandMark'

export function Welcome({
  onChoose
}: {
  onChoose: () => void
}): React.JSX.Element {
  const { t, locale } = useI18n()
  const title = t('welcomeTitle')
  const titleChars = title.split('')
  const titleMid = (titleChars.length - 1) / 2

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
        <h1 id="welcome-title" aria-label={title} data-locale={locale} key={locale}>
          {titleChars.map((character, index) => (
            <span
              key={`${character}-${index}`}
              className="welcome-letter"
              style={{ animationDelay: `${220 + Math.abs(index - titleMid) * 42}ms` }}
              aria-hidden="true"
            >
              {character === ' ' ? '\u00A0' : character}
            </span>
          ))}
        </h1>
        <button type="button" className="welcome-cta" onClick={onChoose}>
          <FolderOpen size={19} aria-hidden="true" />
          {t('chooseFolder')}
          <ArrowRight className="welcome-cta-arrow" size={17} aria-hidden="true" />
        </button>
      </section>
    </main>
  )
}

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SettingsPanel } from '../../src/renderer/src/components/SettingsPanel'
import { setLocale } from '../../src/renderer/src/i18n'
import { setThemeState } from '../../src/renderer/src/theme'

afterEach(() => {
  cleanup()
  setLocale('en')
  setThemeState('light')
})

describe('SettingsPanel', () => {
  it('switches theme and language with the Codex-style sliders', async () => {
    const user = userEvent.setup()
    const onThemeChange = vi.fn()
    const onLocaleChange = vi.fn()
    render(
      <SettingsPanel
        locale="en"
        onThemeChange={onThemeChange}
        onLocaleChange={onLocaleChange}
        onClose={() => undefined}
      />
    )

    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dark' }))
    expect(onThemeChange).toHaveBeenCalledWith('dark')
    await user.click(screen.getByRole('button', { name: '中文' }))
    expect(onLocaleChange).toHaveBeenCalledWith('zh')
  })
})

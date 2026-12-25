import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SettingsStore } from '../src/main/persistence'
import { localizeUserText, nativeDialogCopy } from '../src/shared/userMessages'

describe('SettingsStore preferences', () => {
  it('defaults missing theme and locale to light and English', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sheetpocket-settings-'))
    const file = join(dir, 'settings.json')
    await writeFile(
      file,
      JSON.stringify({ version: 1, lastWorkspace: 'D:\\\\sheets', windowBounds: null }, null, 2)
    )
    const store = new SettingsStore(file)
    await store.load()
    expect(store.preferences).toEqual({ theme: 'light', locale: 'en' })
  })

  it('persists theme and locale across reloads', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sheetpocket-settings-'))
    const file = join(dir, 'settings.json')
    const store = new SettingsStore(file)
    await store.load()
    store.setPreferences({ theme: 'dark', locale: 'zh' })
    await store.flush()

    const saved = JSON.parse(await readFile(file, 'utf8')) as {
      theme: string
      locale: string
    }
    expect(saved.theme).toBe('dark')
    expect(saved.locale).toBe('zh')

    const reloaded = new SettingsStore(file)
    await reloaded.load()
    expect(reloaded.preferences).toEqual({ theme: 'dark', locale: 'zh' })
  })
})

describe('user-facing message localization', () => {
  it('translates known English messages when locale is Chinese', () => {
    expect(localizeUserText('zh', 'Already up to date.')).toBe('已经是最新。')
    expect(localizeUserText('zh', 'This branch is 2 commits ahead of the remote. No update is needed.')).toBe(
      '当前分支比远程超前 2 个提交，无需更新。'
    )
    expect(localizeUserText('en', 'Already up to date.')).toBe('Already up to date.')
  })

  it('returns native dialog copy for the active locale', () => {
    expect(nativeDialogCopy('zh').chooseFolderTitle).toBe('选择 Excel 文件夹')
    expect(nativeDialogCopy('en').gotIt).toBe('Got it')
  })
})

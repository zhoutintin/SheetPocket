import type { Locale } from './prefs'

const EXACT_ZH: Record<string, string> = {
  'The request was invalid.': '请求无效。',
  'Something unexpected happened. Please try again.': '发生了意外错误，请重试。',
  'This workbook is password-protected and cannot be previewed or searched.':
    '此工作簿受密码保护，无法预览或搜索。',
  'This workbook could not be read. It may be damaged or use an unsupported format.':
    '无法读取此工作簿。文件可能已损坏，或使用了不支持的格式。',
  'This workbook could not be read.': '无法读取此工作簿。',
  'Auto-refresh is unavailable. Use Refresh to update manually.':
    '自动刷新不可用。请手动点击刷新。',
  'This folder could not be opened.': '无法打开此文件夹。',
  'Search indexing ran into a problem. Click Refresh to try again.':
    '搜索索引出现问题。请点击刷新重试。',
  'The workbook was read, but it could not be added to the search index. Click Refresh to try again.':
    '工作簿已读取，但未能加入搜索索引。请点击刷新重试。',
  'A subfolder could not be read and was skipped.': '有一个子文件夹无法读取，已跳过。',
  'An Excel file could not be inspected and was skipped.': '有一个 Excel 文件无法检查，已跳过。',
  'The update did not finish.': '更新没有完成。',
  'Could not reach the remote repository. Check the network or proxy settings and try again.':
    '无法连接远程仓库。请检查网络或代理设置后重试。',
  'Another Git operation is running. Wait for it to finish and try again.':
    '另一个 Git 操作正在进行。请等它结束后再试。',
  'The Git update did not finish. Open technical details for the reason.':
    'Git 更新没有完成。可打开技术详情查看原因。',
  'Could not reach the SVN server. Check the network or proxy settings and try again.':
    '无法连接 SVN 服务器。请检查网络或代理设置后重试。',
  'This SVN working copy is locked. Finish or clean up the unfinished operation in your SVN client, then try again.':
    '此 SVN 工作副本已锁定。请先在 SVN 客户端完成或清理未完成的操作，然后再试。',
  'The SVN update did not finish. Open technical details for the reason.':
    'SVN 更新没有完成。可打开技术详情查看原因。',
  'The remote repository requires sign-in, or the current credentials have expired. Sign in once with your Git client, then try again. SheetPocket never collects or stores passwords.':
    '远程仓库需要登录，或当前凭据已过期。请先用 Git 客户端登录一次，然后再试。SheetPocket 不会收集或保存密码。',
  'The remote SVN repository requires sign-in, or the current credentials have expired. Sign in once with your SVN client, then try again. SheetPocket never collects or stores passwords.':
    '远程 SVN 仓库需要登录，或当前凭据已过期。请先用 SVN 客户端登录一次，然后再试。SheetPocket 不会收集或保存密码。',
  'This Git workspace could not be recognized.': '无法识别此 Git 工作区。',
  'The Git repository location could not be determined.': '无法确定 Git 仓库位置。',
  'This SVN working copy could not be recognized.': '无法识别此 SVN 工作副本。',
  'The SVN working copy information is incomplete.': 'SVN 工作副本信息不完整。',
  'An update is already running. Please wait for it to finish.': '已有更新正在进行，请等待完成。',
  'Choose a folder first.': '请先选择文件夹。',
  'The update was cancelled. The workspace was not changed.': '更新已取消，工作区未被改动。',
  'The update conditions are not met.': '当前不满足更新条件。',
  'Confirm the update scope before continuing.': '继续前请确认更新范围。',
  'Connecting to the remote repository timed out. Check the network or proxy settings and try again.':
    '连接远程仓库超时。请检查网络或代理设置后重试。',
  'HEAD is detached, so there is no branch to update. Switch back to a branch in your Git client first.':
    '当前处于分离 HEAD，没有可更新的分支。请先在 Git 客户端切回某个分支。',
  'This branch has no upstream. Set an upstream in your Git client first, for example origin/main.':
    '当前分支没有上游。请先在 Git 客户端设置上游，例如 origin/main。',
  'Could not compare the local and remote branches.': '无法比较本地和远程分支。',
  'Git returned an unexpected comparison result.': 'Git 返回了意外的比较结果。',
  'Already up to date.': '已经是最新。',
  'The local and remote branches have diverged, so a safe fast-forward is not possible. Resolve the merge or rebase in your Git client first.':
    '本地和远程分支已经分叉，无法安全快进。请先在 Git 客户端处理合并或变基。',
  'The Git update timed out. Refresh later to check the workspace.':
    'Git 更新超时。请稍后刷新以检查工作区。',
  'The workspace has uncommitted changes. The update was paused and no local files were overwritten. Commit or stash those changes first.':
    '工作区有未提交的更改。更新已暂停，本地文件未被覆盖。请先提交或暂存这些更改。',
  'The SVN update timed out. Check the network and, if needed, inspect the working copy in your SVN client.':
    'SVN 更新超时。请检查网络，必要时在 SVN 客户端查看工作副本。',
  'The SVN updater could not start. Check that SVN is installed, then try again.':
    '无法启动 SVN 更新。请确认已安装 SVN 后重试。',
  'Updated to the latest version. The workbook list will refresh automatically.':
    '已更新到最新版本。工作簿列表会自动刷新。',
  'Checking the workspace and repository…': '正在检查工作区和仓库…',
  'Fetching the latest remote information…': '正在获取最新的远程信息…',
  'Comparing local and remote branches…': '正在比较本地和远程分支…',
  'Fetching SVN updates…': '正在获取 SVN 更新…',
  'Checking the update result…': '正在检查更新结果…',
  'Refreshing the workbook list…': '正在刷新工作簿列表…',
  'No Git workspace was found in this folder. It needs to be an existing Git clone, or a folder inside one.':
    '此文件夹中没有找到 Git 工作区。它需要是已有的 Git 克隆，或位于克隆内部。',
  'No SVN working copy was found in this folder. It needs to be an existing SVN checkout.':
    '此文件夹中没有找到 SVN 工作副本。它需要是已有的 SVN 检出。',
  'Git is not installed on this computer. Install Git, then try Update again.':
    '这台电脑没有安装 Git。请先安装 Git，然后再点更新。',
  'SVN is not installed on this computer. Install SVN, then try Update again.':
    '这台电脑没有安装 SVN。请先安装 SVN，然后再点更新。',
  'Wait for the update to finish before switching folders.': '请等更新完成后再切换文件夹。',
  'Git is not installed on this computer.': '这台电脑没有安装 Git。',
  'Search is unavailable. Please try again.': '搜索不可用，请重试。',
  'This sheet could not be searched. Please try again.': '无法搜索此工作表，请重试。',
  'This sheet could not be read. Please try again.': '无法读取此工作表，请重试。',
  'Refresh did not finish.': '刷新没有完成。',
  'This result is out of date. Please search again.': '这条结果已过期，请重新搜索。',
  'Unreadable': '无法读取'
}

const PATTERNS: Array<{
  test: RegExp
  zh: (match: RegExpMatchArray) => string
}> = [
  {
    test: /^This branch is (\d+) commits? ahead of the remote\. No update is needed\.$/,
    zh: (match) => `当前分支比远程超前 ${match[1]} 个提交，无需更新。`
  },
  {
    test: /^Fast-forwarding (\d+) commits?…$/,
    zh: (match) => `正在快进 ${match[1]} 个提交…`
  },
  {
    test: /^Found (\d+) conflicted files?\.$/,
    zh: (match) => `发现 ${match[1]} 个冲突文件。`
  },
  {
    test: /^Updated to the latest version\. (\d+) files? changed\. The workbook list will refresh automatically\.$/,
    zh: (match) => `已更新到最新版本。${match[1]} 个文件有变化。工作簿列表会自动刷新。`
  },
  {
    test: /^The SVN update finished, but (\d+) files? conflicted\. Resolve them in your SVN client\. SheetPocket left those conflicts unchanged\.$/,
    zh: (match) =>
      `SVN 更新已完成，但有 ${match[1]} 个文件冲突。请在 SVN 客户端解决。SheetPocket 未改动这些冲突。`
  },
  {
    test: /^The selected folder is inside the repository\. Continuing will update the entire (Git repository|SVN working copy)\.$/,
    zh: (match) =>
      `所选文件夹位于仓库内部。继续操作将更新整个${match[1] === 'Git repository' ? ' Git 仓库' : ' SVN 工作副本'}。`
  },
  {
    test: /^(Git|SVN) is not installed on this computer\. Install it, then try Update again\.$/,
    zh: (match) => `这台电脑没有安装 ${match[1]}。请先安装，然后再点更新。`
  }
]

export function localizeUserText(locale: Locale, text: string | null | undefined): string {
  if (!text) return ''
  if (locale !== 'zh') return text
  const exact = EXACT_ZH[text]
  if (exact) return exact
  for (const pattern of PATTERNS) {
    const match = text.match(pattern.test)
    if (match) return pattern.zh(match)
  }
  return text
}

export function nativeDialogCopy(locale: Locale): {
  chooseFolderTitle: string
  chooseFolderButton: string
  updateRunningTitle: string
  updateRunningMessage: string
  updateRunningDetail: string
  gotIt: string
} {
  if (locale === 'zh') {
    return {
      chooseFolderTitle: '选择 Excel 文件夹',
      chooseFolderButton: '打开文件夹',
      updateRunningTitle: '更新仍在进行',
      updateRunningMessage: '更新仍在进行。请等它完成后再关闭。',
      updateRunningDetail: '你可以回到窗口并取消远程拉取。',
      gotIt: '知道了'
    }
  }
  return {
    chooseFolderTitle: 'Choose an Excel folder',
    chooseFolderButton: 'Open folder',
    updateRunningTitle: 'Update still running',
    updateRunningMessage: 'An update is still running. Please wait for it to finish before closing.',
    updateRunningDetail: 'You can return to the window and cancel the remote fetch.',
    gotIt: 'Got it'
  }
}

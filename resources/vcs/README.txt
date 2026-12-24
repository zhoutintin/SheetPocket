SheetPocket bundled VCS runtimes
================================

git/
  Git for Windows MinGit 2.56.1.2 (64-bit)
  Upstream: https://github.com/git-for-windows/git/releases/tag/v2.56.1.windows.2
  Archive: MinGit-2.56.1.2-64-bit.zip
  License text: git/LICENSE.txt (plus component licenses in git/ucrt64 and git/mingw64)
  The binaries are bundled unmodified.

svn/
  Apache Subversion command-line tools 1.15.0 (x64)
  Upstream package: VisualSVN's redistributable Apache-Subversion-1.15.0-x64.zip
  https://www.visualsvn.com/downloads/
  License texts: svn/Licenses/
  The binaries are bundled unmodified.

SheetPocket invokes these command-line programs with an argument array and
never through a shell. They are used only for the explicit "Git / SVN update"
actions; browsing, parsing and search are local and do not start either tool.

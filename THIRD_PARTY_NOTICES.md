# Third-party notices

SheetPocket's original source is released under the MIT License (see
[LICENSE](LICENSE)).

This product includes or links against the following third-party software.
The full license texts that ship with the application are kept beside the
corresponding binaries and are not removed or modified.

| Component | Version | License / notice |
| --- | --- | --- |
| Electron / Chromium | 45.8.2 | MIT and Chromium's BSD-style licenses; `LICENSE.electron.txt` and `LICENSES.chromium.html` are present in the installed app directory. |
| React, React DOM, Scheduler | 19.3.1 | MIT |
| lucide-react | 1.96.0 | ISC |
| @tanstack/react-virtual | 3.15.4 | MIT |
| Zod | 4.6.7 | MIT |
| calamine | 0.40.0 | MIT |
| napi, napi-derive, napi-sys, napi-build | 3.x / 2.x | MIT |
| unicode-normalization | 0.1.x | MIT / Apache-2.0 |
| chrono | 0.4.x | MIT / Apache-2.0 |
| Rust `zip`, `quick-xml`, and other crates | pinned in `native/Cargo.lock` | Licenses are listed by each crate; see the lockfile and crates.io metadata. |
| Git for Windows (MinGit, 64-bit) | 2.56.1.windows.2 | GNU GPL v2 and component licenses. Unmodified binaries are bundled under `resources/vcs/git`; license text is in `resources/vcs/git/LICENSE.txt`. Source: <https://github.com/git-for-windows/git>. |
| Apache Subversion command-line tools | 1.15.0 (x64, VisualSVN distribution) | Apache-2.0 and dependency licenses. Unmodified binaries are bundled under `resources/vcs/svn`; license texts are in `resources/vcs/svn/Licenses`. Source: <https://subversion.apache.org/>. |
| SheetJS Community Edition (`xlsx`) | 0.20.3 | Apache-2.0. Used only in development/test fixture generation; it is not part of the parsing or indexing runtime. |

The Rust native core in `native/` is original SheetPocket code. Git and SVN
are invoked as unmodified external programs and are not linked into the
application's own process.

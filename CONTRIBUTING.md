# Contributing to Nectar

Thanks for wanting to help. Bug reports, ideas, translations and pull requests are all welcome.

## Before you start

- **Found a bug?** Open an [issue](https://github.com/sonder-studio/Nectar/issues/new/choose) with the bug form. The version, your Windows build, and **Copy Diagnostics** from Settings > Diagnostics make a big difference.
- **Have a question or an idea?** Start a [discussion](https://github.com/sonder-studio/Nectar/discussions) first, or a feature request if it is concrete.
- **Want to send a pull request for a new feature?** Please open an issue or discussion first so we can agree on it before you spend time on it. Bug fixes, translations and documentation fixes can go straight to a pull request.
- **Security problem?** Do not open an issue. Report it privately in the [Security tab](https://github.com/sonder-studio/Nectar?tab=security-ov-file#).

## Setting up

You need [Rust](https://rustup.rs/) and [Bun](https://bun.sh/), on Windows.

```bash
git clone https://github.com/sonder-studio/Nectar.git
cd Nectar
bun install
bun run tauri dev
```

Useful checks before you push:

```bash
npx tsc --noEmit
bun scripts/check-locales.mjs
cd src-tauri && cargo test --bin nectar
```

To try a release build, run `bun run tauri build --no-bundle`. The exe is `src-tauri/target/release/nectar.exe`.

## Pull requests

- Keep one change per pull request. A small, focused change is reviewed much faster.
- Say what changed and why, and which Windows version and monitor setup you tested on.
- Test on a real build. Many things, like the dock, the taskbar and the tray flyout, behave differently in a dev server than in the real app.
- If you add or change a `nectar-*` setting, document it in [SETTINGS.md](SETTINGS.md) in the same pull request.
- User-facing text goes in `src/locales/en.json`. Add the same keys to the other languages if you can; missing keys fall back to English.
- Keep code comments to a minimum. Match the style of the code around your change.
- Do not commit generated files, build output or your own settings.
- Write the title as a [Conventional Commit](https://www.conventionalcommits.org/en/v1.0.0/): `fix(dock): keep the preview open while hovering`. The description starts lowercase and has no period at the end. The types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore` and `revert`.
- CI checks the title and the translations, then builds the frontend and lints and tests the Rust code on Windows. It runs by itself for people in [`.github/VOUCHED.td`](.github/VOUCHED.td), who have had a change merged. For anyone else it waits until a maintainer adds the `run-ci` label, and the pull request is marked `unverified` until it has been looked at.

## Translations

Translations live in `src/locales/<code>.json`. To add a language, add the file, list it in `src/i18n.ts`, and add it to `LOCALES` in `src-tauri/src/i18n.rs` so the tray menu is translated too. A partial translation is fine.

## License

Nectar is licensed under the [GPLv3](LICENSE). By sending a pull request you agree that your contribution is released under the same license. Nectar is a fork of [Bloom](https://github.com/SehajveerSingh2005/bloom) by Sehajveer Singh, and some code is adapted from it.

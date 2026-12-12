English | [한국어](CONTRIBUTING.ko.md)

# Contributing

Thank you for your interest. Issues and pull requests can be in English or Korean.

## Before you start

- For bugs and small fixes, you can open a pull request right away.
- For new features or larger changes, please open an issue first so we can agree on the direction before you spend time on it.
- For a new printer, use the "Printer support" issue form. We need the model, the resolution and how it connects.

## Setup

Follow "Run from source" in the [README](README.md), then:

```bash
npm install
npm run tauri dev
```

You do not need a printer. Use a fake printer on `127.0.0.1` for tests.

## Check before you open a pull request

```bash
npm test
npm run build                                              # type check and frontend build
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## Branches

- The default branch is `develop`. Create a `feature/short-name` branch and open your pull request against `develop`.
- `main` is for releases only.

## Please keep to these rules

- **Do not commit real data.** This includes printer IP addresses, device names, serial numbers, label designs from a company or customer, and secrets. Use documentation addresses such as `192.0.2.10` and made-up data.
- **The preview must match the print.** Printed output comes only from the bitmap the app draws. We do not accept code that relies on printer fonts or on the printer's own QR code or barcode commands.
- **Print only when the user asks.** Labels cost money. Do not add code or tests that send test prints by themselves.
- For changes that affect printing, write the printer model and label size you tested in the pull request. If you could not test on a real printer, say so.
- For changes users will notice, add a line in English under `Unreleased` in `CHANGELOG.md`.
- The app's interface is in Korean. If you do not write Korean, use English text in your pull request and say so. We will help with the wording.
- When you change README, CONTRIBUTING or SECURITY, update both the English and Korean versions. If you can only write one, say so in the pull request.

## License

Your contributions are released under this project's [MIT license](LICENSE). If you bring in code from another project, check that its license is compatible and keep the original copyright notice.

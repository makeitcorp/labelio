English | [한국어](platforms.ko.md)

# Platforms

The editor screens do not know what they run on. Everything they need from outside, such as files, printers, fonts and updates, goes through one interface: `Platform` in `src/platform/types.ts`.

## Where things stand

| Platform | File | Status |
|---|---|---|
| Desktop app (Tauri) | `src/platform/tauri.ts` | Complete. This is the app people install |
| Web browser | `src/platform/web.ts` | Skeleton. Not released |
| Mobile | None | Not started |
| Memory | `src/platform/memory.ts` | For tests only |

In a browser you can edit labels, open and download label files, and save a PNG. You can also paste or type a data table. Everything else is missing: the black and white print preview, printing, printer command files, opening CSV or Excel files, and the list of installed fonts. The PNG is the image before it is turned into black and white, so it is not exactly what a printer would print.

## Capabilities

Each platform says what it can do in `capabilities`. The screens hide a button or show a short explanation when a capability is `false`.

| Capability | When it is `false` |
|---|---|
| `monoPreview` | The preview shows an explanation. The PNG is saved before the black and white conversion |
| `printers` | The printer controls in the top bar are hidden |
| `commandFiles` | The button that saves printer commands is hidden |
| `tableFiles` | The button that opens a table file is hidden |
| `systemFonts` | The font list says it only has basic fonts |
| `updater` | The update menu item is hidden |
| `nativeFileDialogs` | "Save as" is hidden, and every save is a download |

Two rules keep this working:

- Import `@tauri-apps/*` only in `src/platform/tauri*.ts`. A test checks this.
- Do not check the platform in the screens. Use `platform.capabilities`, and add a new capability if none fits.

## Adding a platform

1. Create `src/platform/<name>.ts` and implement `Platform`. `web.ts` is the shortest example.
2. Set each capability honestly. If one is `false`, its methods must throw an error with a message for the user, in Korean like the rest of the app.
3. Choose it in `src/platform/index.ts`. This is the only file that looks at where the app is running.
4. Add tests like the ones in `src/platform/platform.test.ts`.

`onCloseRequest` protects unsaved work when the window or tab is closed. The desktop app asks with its own dialog, which offers to save first. A browser only allows its built-in warning.

Cancelling a file window is not an error. Return `null` or `false` as described in `types.ts`.

Do not rewrite the black and white conversion or the printer commands in TypeScript. They must be exactly the same on every platform, so the plan is to compile the Rust code to WebAssembly for the browser. That work has not been done.

## Building for the web

```bash
npm run build:web
```

The result goes to `dist/web` and contains no Tauri code. Open it through a web server, not as a file.

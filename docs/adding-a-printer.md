English | [한국어](adding-a-printer.ko.md)

# Adding a printer

In labelio, a printer is **a language x a connection x settings**. The three parts do not know about each other, so supporting a new printer usually means writing one file and registering it.

| Part | What it knows | Where (under `src-tauri/`) |
|---|---|---|
| Language | How to turn a bitmap into commands, how to ask for status | `crates/labelio-core/src/language/` |
| Connection | How to move bytes to and from the printer | `src/printer/transport/` |
| Settings | Resolution, media type, darkness, speed | stored in the printer profile |

The app draws the label, converts it to a 1-bit bitmap and hands that bitmap to the language. The `labelio-core` crate also has to compile for the web (wasm32), so it must not touch the network, files, threads or the system clock. Connections need those things, so they live in the app and only their traits are in `labelio-core`. Each trait below is in the core crate: `Language` in `language/mod.rs`, the connection traits in `transport/mod.rs`.

Do not use the printer's own fonts, barcode or QR commands: the preview must match the print.

Many printers already speak ZPL or TSPL. Try an existing language first.

## Add a language

Paths are relative to `src-tauri/crates/labelio-core/src/`.

1. Create `language/<id>.rs` and implement `Language`. `zpl.rs` and `tspl.rs` are complete examples.
2. In `language/mod.rs`, add `mod <id>;` and one line to `builtin()`.

You do not need to change `commands.rs` or any screen. The screens draw their forms from what the registry reports.

| Method | Notes |
|---|---|
| `id` | Saved in the user's printer list. Never change it after a release. |
| `name` | Shown in the app (Korean). |
| `capabilities` | What the printer can do. See below. |
| `options` | Extra settings only this language has. Optional. |
| `print` | Drives the connection itself. If the printer never answers while printing, call `send_each`. If it talks in packets, write and `read_until` as needed. Use `send_message` for errors so the user knows which page failed. |
| `status` | Called only when `capabilities().status` is true. Use `None` for anything the printer cannot tell you. Do not guess. The web app cannot wait inside this call, so it calls it again from the start each time more data arrives. Base every step only on what you read from the connection. |
| `encode` | The same bytes as `print`, for saving to a file. Leave it out if the printer needs a conversation. |

### The bitmap

`MonoBitmap` is packed 8 dots per byte, leftmost dot in the highest bit, **1 = black**. Each row starts on a new byte, and unused bits at the end of a row are 0. Some languages use 0 for black. TSPL does, so `tspl.rs` inverts the data.

### Capabilities

Requests outside the capabilities are rejected before they reach your code.

| Field | Meaning |
|---|---|
| `dpi` | Resolutions the user can choose. The first one is the default. |
| `status` | The printer can report its status. |
| `copies` | There is a command for printing the same label several times. If false, labelio repeats the page and every job arrives with `copies == 1`. |
| `media_kinds` | Media types you can set. Empty means the setting is hidden. |
| `gap_length` | The printer must be told the length of the gap or mark. |
| `density`, `speed` | Allowed range, or `None` if it cannot be set. Speed is in inches per second. |
| `export_extension` | File extension for saved commands. Set it only if you implement `encode`. |
| `experimental` | Keep this `true` until someone has printed on a real printer. |

If a setting is `None`, send nothing for it. The printer then keeps the value it already has.

## Add a connection

Paths are relative to `src-tauri/src/printer/`.

1. Create `transport/<id>.rs` and implement `TransportKind`, `Transport` and `Connection`. `tcp.rs` and `file.rs` are examples.
2. In `transport/mod.rs`, add `mod <id>;` and one line to `builtin()`.

| Item | Notes |
|---|---|
| `TransportKind::fields` | The inputs the user fills in. The screen draws them and the values are checked against them. Do not use the key `kind`. |
| `TransportKind::create` | Receives checked values. It also runs when a profile is saved, so do not connect here. Return an error for values that can never work. |
| `TransportKind::bidirectional` | False if you cannot read replies. Status is then turned off. |
| `Transport::open` | Connect. Must give up after a few seconds. The error is shown to the user. |
| `Connection::read` | Return what has arrived and subtract the time you waited from `left`. Return a timeout error if nothing arrives in time and 0 if the other side closed. |
| `Connection::close` | Make sure everything that was written really leaves before disconnecting. |

A field of kind `file` can only hold a path the user picked in the save dialog.

## Test without a printer

`labelio_core::transport::memory::Memory` is a fake printer for tests. It records what it receives, sends the replies you set up and can fail on purpose.

```rust
let mut printer = Memory::default().reply(b"\x1B!?", &[0x00]);
let status = Tspl.status(&mut printer);
assert!(status.ready);
assert_eq!(printer.written(), b"\x1B!?");
```

Please cover at least:

- The exact bytes for a small label whose width is not a multiple of 8
- More than one page, and more than one copy
- Each media setting, and that nothing is sent when it is not set
- Status: ready, each problem and no reply

Compare the bytes with the manufacturer's manual and name that manual in a comment at the top of the file.

```bash
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
rustup target add wasm32-unknown-unknown   # once
cargo check -p labelio-core --target wasm32-unknown-unknown
```

Tests must never contact a real printer. Use documentation addresses such as `192.0.2.10`.

To look at the commands, add a printer with the "파일로 저장" (save to file) connection, or save the command file from the preview.

## Test on a real printer

Start with one copy of a small label. A wrong command can feed a lot of media, so be ready to turn the printer off. Then check:

- Black and white are not swapped
- The label is not mirrored or upside down
- All four edges are there and the size in mm is right
- Two pages in a row start at the same position
- The number of copies is right
- Status shows an open head, missing media and pause
- Each media setting does what it says

In your pull request or a "Printer support" issue, write:

- Printer model and firmware version
- Resolution and connection
- Label size and media type
- Which of the checks above passed, failed or were not tried

Leave out IP addresses, serial numbers and real label content. When the checks pass, set `experimental` to `false` in the same pull request.

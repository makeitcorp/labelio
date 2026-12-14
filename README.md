English | [한국어](README.ko.md)

# Labelio

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A label editor that aims to work with every label printer. Printer languages and connections are separate, replaceable parts, and the preview shows the exact dots sent to the printer.

Today it can create ZPL and TSPL commands and send them over the network. Other printers are planned: see [Supported printers](#supported-printers).

Built with Tauri 2 (Rust), React and TypeScript.

## Status

**Early development.** Please read this before you rely on it:

- **Tested on one ZPL printer.** The current code has printed text, a QR code and a Code 128 barcode over the network on a Zebra ZT410 (203 dpi), and both codes could be read back. v0.1.0 was made before this test. TSPL has only been checked by automated tests.
- **Barcodes have only been read by software decoders**, not scanned from printed labels.
- **The web version is still being prepared.** Its printer connections have only been checked with fake devices.
- **The app has only been run on macOS.** Build settings for Windows and Linux exist, but nobody has checked them.
- **The app's interface is in Korean only.** There is no English interface.
- The file format and behavior may change.

## Features

**Label editor**

- Text, QR codes, barcodes, lines, rectangles and images
- Six barcode types: Code 128, EAN-13, EAN-8, UPC, Code 39 and ITF
- Move, resize, rotate in 90 degree steps, snap to guides, layers, undo and redo
- Text in any font installed on your computer. Text can shrink automatically to fit its box
- Label size in millimeters, at 200, 203, 300 or 600 dpi

**Data tables**

- Put variables such as `{{name}}` in text, QR codes and barcodes, then fill them from a table
- Open CSV, TSV, TXT and Excel files (xlsx, xls, xlsm, ods), paste cells, type values in, or fill in a range of numbers
- Text encoding is detected automatically, including the CP949 encoding common in Korean CSV files. You can also choose it yourself
- Link columns to variables, choose which rows to print, and take the number of copies for each row from a column
- Tables hold up to 5,000 rows. One print job can cover up to 500 rows

**Preview and print**

- What you see is what is sent. The whole label is drawn as a 1-bit (black and white) image, and the same conversion is used for the preview, for printing and for printer command files. Printer fonts and printer barcode commands are not used
- Adjustable black threshold, and optional dithering for photos
- Checks before printing: text that does not fit, invalid barcodes, QR content that is too long, wrong copy counts and empty values, listed by row number
- Print direction: rotate the output by 90, 180 or 270 degrees without changing your design
- Print over the network, or save the label as a printer command file or a PNG image
- Paper type, darkness and speed can be set for each printer. If you leave them empty, the printer keeps its own settings

**Updates**

- The app looks for a new version when it starts, and installs it only when you click

## Supported printers

A printer works when the app supports both its **language** and its **connection**. Most label printers accept one or two languages, which you can find in the printer's manual.

| Language | Network (TCP) | Command file | Bluetooth LE, USB |
|---|---|---|---|
| ZPL (Zebra and compatible) | Tested on a Zebra ZT410 | Available | Planned |
| TSPL (TSC and compatible) | Not tested on a real printer | Available | Planned |
| EPL | Planned | Planned | Planned |
| ESC/POS labels | Planned | Planned | Planned |
| Niimbot | Not available | Not available | Bluetooth LE, tested on a B21S only |
| Brother, DYMO | Planned | Planned | Planned |

"Planned" means there is no code for it yet. The default network port is 9100. The app can also read the printer's status and label length over the network, and the desktop app finds Zebra printers on this and nearby subnets. All of this was checked on the ZT410.

If you try a printer, please share the result with the "Printer support" issue form. To add one yourself, see [Adding a printer](docs/adding-a-printer.md).

## Install

Download the file for your system from the [latest release](https://github.com/makeitcorp/labelio/releases/latest).

| System | File |
|---|---|
| macOS, Apple silicon (M1 and later) | `.dmg` with `aarch64` in its name |
| macOS, Intel | `.dmg` with `x64` in its name |
| Windows (64-bit) | `.exe` installer, or `.msi` |
| Linux (64-bit, x86) | `.AppImage`, `.deb` or `.rpm` |

After that, the app tells you when a new version is available.

**Opening it for the first time on macOS.** The app is not signed with an Apple developer certificate or notarized yet, so macOS blocks it the first time:

1. Move the app to your Applications folder and open it. Close the warning.
2. Open **System Settings** → **Privacy & Security** and scroll down to the message about labelio.
3. Click **Open Anyway** and confirm.

Only do this for a file you downloaded from the release page above. The Windows installer is not signed either, so Windows may show a warning.

To build the app yourself, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Use it on the web

The web version runs in the browser without installing anything: <https://makeitcorp.github.io/labelio/>. It is still being prepared (see [Status](#status)).

| Browser | Edit and save files | Bluetooth LE | USB | Serial | Network printer |
|---|---|---|---|---|---|
| Chrome, Edge (desktop) | Yes | Yes | Yes, rarely on Windows | Yes | No |
| Chrome (Android) | Yes | Yes | Yes | Bluetooth only | No |
| Firefox (desktop) | Yes | No | No | 151 or later | No |
| Safari, and every browser on iPad and iPhone | Yes | No | No | No | No |

"Yes" means the browser allows the connection. None of them has been tested with a real printer. On Windows the system's printer driver usually holds a USB printer, so the browser cannot open it. Browsers cannot reach network printers on port 9100: use the desktop app for those.

## How to use it

The Korean names in parentheses are the ones you will see in the app.

1. **Design the label.** Set the label size in the top bar. Add items from the toolbar on the left and edit them in the panel on the right (속성).
2. **Connect data, if you need it.** Write `{{name}}` in a text, QR code or barcode. Open the data window (데이터), then open a file or paste a table. Columns with the same name as a variable are linked for you.
3. **Check the preview.** The preview at the bottom right shows the 1-bit result. Use the arrows to step through the rows.
4. **Print.** Add a printer (프린터 추가): choose its language and connection, and enter its address, for example `192.0.2.10`. Then press print (인쇄). The print window lists any problems and shows the total number of labels. Nothing is printed until you press the print button in that window.

## File format

Labels are saved as JSON files ending in `.labelio.json`. Images are stored inside the file.

The contents of your data table are **not** saved in the label file. Only the links between variables and columns are saved, so you can share a label without sharing the data. Text you type directly into the label is saved.

## Roadmap

- Test TSPL on a real printer, and ZPL on more models
- Check the app on Windows and Linux
- Signing and notarization for macOS
- More connections: Bluetooth LE and USB
- More languages: EPL, ESC/POS labels, Brother and DYMO

## Contributing

Bug reports and printer test results are welcome, in English or Korean. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. For security problems, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

[MIT](LICENSE). Copyright (c) 2026 MakeIT.

Zebra, ZPL, TSC, TSPL, Niimbot, Brother, DYMO and other product names belong to their owners. This project is not affiliated with them.

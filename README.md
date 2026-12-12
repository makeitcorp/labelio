English | [한국어](README.ko.md)

# Labelio

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A desktop app for designing labels and printing them on label printers, with a preview that shows the exact dots sent to the printer.

Built with Tauri 2 (Rust), React and TypeScript.

## Status

**Early development.** Please read this before you rely on it:

- **Not tested on a real printer yet.** So far, print jobs have only been sent to a fake TCP printer. The ZPL it received was turned back into an image and matched the preview.
- **Barcodes have only been read by software decoders**, not scanned from printed labels.
- **The app has only been run on macOS.** Build settings for Windows and Linux exist, but nobody has checked them.
- **The app's interface is in Korean only.** There is no English interface.
- There is no release yet. The file format and behavior may change.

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

- What you see is what is sent. The whole label is drawn as a 1-bit (black and white) image, and the same conversion is used for the preview, for printing and for ZPL files. Printer fonts and printer barcode commands are not used
- Adjustable black threshold, and optional dithering for photos
- Checks before printing: text that does not fit, invalid barcodes, QR content that is too long, wrong copy counts and empty values, listed by row number
- Print direction: rotate the output by 90, 180 or 270 degrees without changing your design
- Print over the network to ZPL printers, or save as ZPL or PNG

**Updates**

- The app looks for a new version when it starts, and installs it only when you click. There is no release yet, so there is nothing to update to

## Supported printers

| Printer | Connection | Status |
|---|---|---|
| Printers that accept ZPL | Network (TCP, port 9100 by default) | Implemented, not tested on a real printer |
| Niimbot and other Bluetooth printers | Bluetooth LE | Planned, not implemented |

USB printing is not supported. If you try a printer, please share the result with the "Printer support" issue form.

## Install

There are no downloads yet. For now, run the app from source.

When releases start, macOS builds will not be signed with an Apple developer certificate or notarized unless that is set up first. macOS may warn you when you open such an app.

## Run from source

You need:

- [Rust](https://www.rust-lang.org/tools/install) (stable)
- [Node.js](https://nodejs.org/) 22.12 or later in the 22 series, or 24
- The Tauri prerequisites for your system: <https://tauri.app/start/prerequisites/>

In the project folder:

```bash
npm install
npm run tauri dev
```

To build the app without the signed update files:

```bash
npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

## How to use it

The Korean names in parentheses are the ones you will see in the app.

1. **Design the label.** Set the label size in the top bar. Add items from the toolbar on the left and edit them in the panel on the right (속성).
2. **Connect data, if you need it.** Write `{{name}}` in a text, QR code or barcode. Open the data window (데이터), then open a file or paste a table. Columns with the same name as a variable are linked for you.
3. **Check the preview.** The preview at the bottom right shows the 1-bit result. Use the arrows to step through the rows.
4. **Print.** Add a printer (프린터 추가) with its address, for example `192.0.2.10`, and press print (인쇄). The print window lists any problems and shows the total number of labels. Nothing is printed until you press the print button in that window.

## File format

Labels are saved as JSON files ending in `.labelio.json`. Images are stored inside the file.

The contents of your data table are **not** saved in the label file. Only the links between variables and columns are saved, so you can share a label without sharing the data. Text you type directly into the label is saved.

## Roadmap

- Test with real ZPL printers and scan printed barcodes
- Check the app on Windows and Linux
- First release
- Signing and notarization for macOS
- Niimbot printers over Bluetooth LE

## Contributing

Bug reports and printer test results are welcome, in English or Korean. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. For security problems, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

[MIT](LICENSE). Copyright (c) 2026 MakeIT.

Zebra, ZPL and Niimbot are trademarks of their owners. This project is not affiliated with them.

# Changelog

Notable changes to this project are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-14

### Added

- A dashed guide on the canvas marks the 1 mm margin that can be cut off depending on the roll. Elements inside it get a warning that does not block printing
- Variables are shown on the canvas with a name tag, and the data window lists each variable with the column it reads from and the value going in now
- "Insert variable" works without a table and can create a new variable
- Niimbot (web): the loaded roll's size and remaining labels are shown, a changed roll is noticed by itself, and the app moves to a new label of that size after asking about unsaved changes. Roll size comes from Niimbot's server by the roll's barcode
- Niimbot (web): labels slightly wider than the print head (50 mm rolls) are trimmed evenly on both sides
- Niimbot in the desktop app over Bluetooth: find the printer once, and it reconnects by itself afterwards. Roll size, remaining labels and printing work as in the web version. Checked on macOS with a B21S (printing from the desktop app is not checked yet)
- Niimbot: a per-printer left/right print offset in dots
- The data window offers to use a column named like "quantity" as the copies column
- Network printers (desktop): Zebra printers on this and nearby subnets are found by themselves, and one click registers them. Found with a real ZT410 across subnets. Nothing is printed while searching
- Network printers: status and roll size are checked every 20 seconds, so a roll of a different length is noticed by itself
- ZPL: per-printer left/right and up/down print offsets in dots. Only the picture is moved, so other programs using the same printer are not affected

### Changed

- The data window now explains variables with a small example and can add a text with a variable in one click
- Unlinked variables suggest unused columns, and the copies column has its own section with a plain explanation
- Printing asks first when a variable would be printed as its name
- On the canvas a variable is shown as a name chip instead of `{{name}}`. The print preview still shows what will be printed
- Filling a column with a number range moved to the column header
- The data window and closing the app warn that a typed table is not saved
- The print window no longer shows the same printer message twice
- ZPL printing over the network is now tested on a real Zebra ZT410
- The printer name is optional. The model or address is used when it is empty
- Niimbot (web): the Bluetooth connection is kept open while in use and closed after 5 minutes idle
- The printer status icon turns green when ready, and clicking it opens the device chooser when the device must be picked again
- Filling a number range into a table with several rows adds blank rows instead of copying the last row
- Warnings that do not block printing are shown in amber, and a "Connect" button replaces the status icon while the printer is not connected
- The "roll changed" question closes by itself when a roll matching the current label is loaded again
- Pasted tables whose header differs from the variable names are still recognised as having a header

### Fixed

- A roll whose measured length is up to 0.5 mm off the label size is no longer taken for a different roll. ZPL printers report the length their sensor measured
- Niimbot B21S (C2B) printing stalled with the print method the library picks. Tested on a real B21S

## [0.1.0] - 2026-12-12

First release. Not tested on a real printer yet.

### Added

- Closing the window with unsaved changes now asks whether to save first
- The screens now reach files, printers, fonts and updates through one platform interface. The web version (preview, command files, tables, Bluetooth LE, serial, USB, Niimbot, offline use) is not released and its printer connections are not tested on real printers
- Printer languages and connections are now separate parts that can be combined. The app builds the printer form from what each part supports
- TSPL printers (not tested on a real printer yet)
- A connection that writes printer commands to a file
- Paper type, darkness and speed settings for each printer
- Automatic updates (a notice when a new version is available, installed only when you click) and a release workflow
- Data tables: open CSV and Excel files (with automatic encoding detection for Korean CSV files), paste, type in values, fill number ranges, link columns to variables, choose rows, and set copies per row
- Automatic text shrinking, and checks before printing (text that does not fit, empty values, wrong copy counts)
- Barcodes (Code 128, EAN-13, EAN-8, UPC, Code 39, ITF)
- Print direction (rotates only what is sent to the printer), swapping label width and height, a rotation handle for items, and the R shortcut
- Project base with Tauri 2, React and TypeScript
- Editing canvas: place text, QR codes, lines, rectangles and images. Select, move and resize, snap guides, zoom, and edit text in place
- Canvas panning limit: the label never leaves the visible area
- Properties and layers panels, label size presets and custom sizes, undo, and keyboard shortcuts
- 1-bit print preview (threshold, dithering), and saving as PNG or as a printer command file
- ZPL printers over TCP: add printers, check their status and print. Print many labels with `{{variables}}` and a list of values or a number range
- Saving and opening label files (`.labelio.json`)
- MIT license, README, contributing guide, security policy, and issue and pull request templates
- Verification workflow (format check, clippy, frontend build)
- Project documents in English and Korean

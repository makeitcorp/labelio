English | [한국어](SECURITY.ko.md)

# Security policy

## Supported versions

Security fixes are made for the latest release only. Please update before you report a problem.

## Report a vulnerability

**Please do not open a public issue.** Use GitHub's private vulnerability reporting instead:

**Security** tab of this repository → **Report a vulnerability**

Tell us how to reproduce the problem, what it affects and, if you can, how to fix it. English and Korean are both fine. We will publish the details after a fix is available.

## What to look for

- Ways to make the app send data to an address the user did not choose. The app sends print jobs over the network (TCP) to printers the user has added
- Problems when opening label files, images, CSV files or Excel files, such as crashes, code execution or access to other files
- Ways for the app's web view to call Rust commands, or to read and write files, beyond what is allowed
- Ways to make the app install an update that was not signed by this project

The connection to the printer is plain TCP with no encryption or sign-in. This is how ZPL printers usually work on port 9100, so use them on a network you trust.

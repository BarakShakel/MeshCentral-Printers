### 2. `CHANGELOG.md`

```markdown
# Changelog

All notable changes to the **MeshCentral Printer Manager** plugin are documented in this file.

## [1.0.8] - 2026-12-09
### Added
* **Default Printer Detection:** Added active user Registry (`HKU`) inspection to identify and display a `Default` badge next to the current default printer.
* **Set Default Printer:** Added a **Set Default** action button to change the logged-in user's default printer remotely.
* **Remove Printer:** Added a **Remove** action button with confirmation dialog supporting local printers, per-machine network printers, and per-user network connections.
* **Execution Safeguards:** Added controlled process timeouts (`WaitForExit` and execution watchdog timers) so background `rundll32.exe` driver installations never hang indefinitely.

### Changed
* **In-Memory PowerShell Engine:** Migrated agent PowerShell execution from `-EncodedCommand` to an in-memory `stdin` stream (`-Command -` wrapped in `& { ... }`) to eliminate Duktape Base64 encoding errors and command-line length limits without writing temporary `.ps1` files to disk.
* **Deduplicated Scope Mapping:** Improved printer enumeration by cross-referencing `Get-Printer` with `HKLM` and `HKU` Registry connection trees so printers appear once with their exact scope and full driver details.
* **Server-to-Browser Routing:** Replaced legacy session lookups with direct `pendingRequests` WebSocket routing (`client.ws.send`) for reliable UI status updates across all MeshCentral versions.

### Fixed
* Fixed scrollable view in the **Printers** tab (`overflow-y: auto` and dynamic `max-height`) so long printer lists can be scrolled without zooming out.
* Fixed status banner remaining stuck on *"Adding printer... Please wait"* after successful printer installation.
* Fixed JSON parsing errors caused by extraneous PowerShell `stdout` noise by wrapping structured output in `###JSON_START###` / `###JSON_END###` markers.

---

## [1.0.0] - Initial Release
### Added
* Initial MeshCentral **Printers** device tab with Light/Dark theme support.
* Basic printer listing and UNC network printer installation (`All Users` and `Current User`).

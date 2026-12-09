# MeshCentral Printer Manager Plugin

A lightweight, agent-native plugin for **MeshCentral** that enables administrators to view, add, remove, and manage default printers on Windows endpoints directly from the device's web interface—without interrupting the end user or requiring remote desktop sessions.

## ✨ Features

* **Comprehensive Printer Discovery:** Lists both local/per-machine (`All Users`) and per-user (`Current User`) network printers with accurate scope detection and deduplication.
* **Default Printer Management:** Automatically detects the active logged-in user's default printer (highlighted with a `Default` badge) and allows one-click switching via **Set Default**.
* **Flexible Network Printer Deployment:** Add UNC network printers (e.g., `\\print-srv\PrinterShare`) either globally for **All Users (Per-Machine)** or exclusively for the **Current Logged-in User**.
* **One-Click Printer Removal:** Cleanly removes local printers, global network printer connections, or user-specific mapped printers based on their scope.
* **100% In-Memory Execution:** Runs PowerShell commands directly in memory via `stdin` through the MeshAgent (Duktape) engine—no temporary `.ps1` files written to disk and no Base64 command-length limitations.
* **Responsive & Theme-Aware UI:** Adapts seamlessly to MeshCentral's Light and Dark modes with smooth vertical scrolling for endpoints with long printer lists.

---

## 📋 Requirements

* **MeshCentral Server** with plugins enabled (`"plugins": { "enabled": true }` in `meshcentral-data/config.json`).
* **Target Endpoints:** Windows OS (Windows 10 / 11 / Windows Server) running `MeshAgent`.
* **Network Access:** Target endpoints must have network/SMB access to the specified Print Server when adding UNC network printers.

---

## 🚀 Installation

### Option 1: Install via URL (GitHub)
1. In MeshCentral, navigate to **My Server** -> **Plugins**.
2. Click **Add Plugin** and paste your repository's `config.json` raw URL.
3. Restart the MeshCentral service:
   ```bash
   sudo systemctl restart meshcentral****

   Option 2: Manual Installation
Create a folder named printers inside your meshcentral-data/plugins/ directory.

Copy the plugin files using the following structure:

meshcentral-data/plugins/printers/
├── config.json
├── printers.js
├── README.md
├── CHANGELOG.md
└── modules_meshcore/
    └── printers.js


    Restart MeshCentral (sudo systemctl restart meshcentral).

Note after upgrading: If connected Windows agents do not immediately reflect agent-side updates, open the device's Console tab -> Agent Actions, run Clear the core, wait 3 seconds, and run Upload default server core.

🛠️ Usage
Select any online Windows device in MeshCentral.

Open the Printers tab.

View Installed Printers: The list loads automatically upon opening the tab (or click Refresh Printers). It displays the currently logged-in user, printer name, scope (All Users / Current User), port, driver, and Default status.

Add a Network Printer:

Enter the UNC path (e.g., \\srv-print\PR01).

Choose the target scope: All Users (Per-Machine) or Current Logged-in User Only.

Click Add Printer and wait for the driver installation confirmation.

Set Default / Remove:

Click Set Default next to any printer to assign it as the default printer for the currently logged-in user.

Click Remove to uninstall/unmap the printer from the endpoint.

⚙️ Technical Overview
Per-Machine Operations (All Users): Executed directly under SYSTEM via rundll32 printui.dll,PrintUIEntry (/ga, /gd) and Remove-Printer, followed by a Print Spooler refresh when required.

Per-User Operations (Current User & Set Default): Since MeshAgent runs as NT AUTHORITY\SYSTEM, user-context actions (/in, /dn, /y) are executed seamlessly in the active user's interactive session via an ephemeral Scheduled Task that self-deletes upon completion.

# MeshCentral Printer Manager Plugin

A real-time printer management plugin for MeshCentral that lets IT Administrators inspect installed printers and deploy network printers directly from a print server without interrupting the user.

## Features

* **Live Printer Inventory:** View all printers currently installed on a Windows endpoint.
* **Scope Detection:** Clearly distinguishes between **All Users (Per-Machine)** printers and **Current User (Per-User)** network connections.
* **Logged-in User Awareness:** Displays the currently active user on the endpoint.
* **One-Click Network Printer Deployment:** Enter a UNC path (e.g., `\\srv-print\PC10CMP1`) to install a printer and automatically pull its driver from the print server.
* **Flexible Deployment Scope:** Choose to install the printer for **All Users (Per-Machine)** or for the **Current Logged-in User Only**.
* **Dark Mode Support:** Fully adapts to MeshCentral's native Light and Dark themes.

## Requirements

* **MeshCentral Server:** Version 1.0.0 or higher.
* **Endpoints:**
  * Windows OS (Windows 10 / Windows 11 / Windows Server 2016+).
  * PowerShell 5.1 or newer.
  * Network access to the target Print Server.

## Installation

1. Log in to your MeshCentral server as an Administrator.
2. Navigate to **My Server** -> **Plugins**.
3. Click **Download Plugin**.
4. Paste the raw URL of the `config.json` file:

    https://raw.githubusercontent.com/BarakShakel/MeshCentral-Printers/main/config.json

5. Click **OK** to install and ensure the plugin is enabled.
6. Restart the MeshCentral service on your server:

    systemctl restart meshcentral

7. Perform a hard refresh (`Ctrl+F5`) in your browser.

## Usage

1. Open any online Windows device in MeshCentral.
2. Click on the **Printers** tab.
3. View installed printers and their scope (`All Users` vs `Current User`).
4. To add a network printer, enter the UNC path (e.g., `\\srv-print\PC10CMP1`), select the desired scope, and click **Add Printer**.

## Troubleshooting

* **Tab is missing:** Make sure you restarted the MeshCentral service (`systemctl restart meshcentral`) and cleared browser cache (`Ctrl+F5`).
* **Printers fail to load after an update:** Open the device's **Console** tab, run `clearcore`, wait for the agent to reconnect, and refresh the **Printers** tab.
* **Driver blocked for Per-User install:** Ensure Windows *Point and Print Restrictions* GPO allows non-admin users to install drivers from your print server.

## License

This project is licensed under the Apache License 2.0 - see the [LICENSE](LICENSE) file for details.

## Acknowledgements

Developed by Barak Shakel. Built upon the plugin architecture provided by the MeshCentral core team.

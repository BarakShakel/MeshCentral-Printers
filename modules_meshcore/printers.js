"use strict";

var mesh;
var child_process = require('child_process');

function consoleaction(args, rights, sessionid, parent) {
    mesh = parent;
    var reqId = args.reqId || '';

    if (process.platform !== 'win32') {
        var errAction = (args.method === 'getPrinters') ? 'printersResult' : 'actionResult';
        sendResponse(errAction, reqId, { error: 'Windows OS only.' });
        return;
    }

    if (args.method === 'getPrinters') {
        getPrinters(reqId);
    } else if (args.method === 'addPrinter') {
        addPrinter(args.uncPath, args.scope, reqId);
    } else if (args.method === 'removePrinter') {
        removePrinter(args.printerName, args.scope, reqId);
    } else if (args.method === 'setDefaultPrinter') {
        setDefaultPrinter(args.printerName, reqId);
    }
}

// Pure JS UTF-16LE to Base64 encoder (100% Duktape-safe, no Buffer dependency)
function toBase64Utf16LE(str) {
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var bytes = [];
    for (var i = 0; i < str.length; i++) {
        var code = str.charCodeAt(i);
        bytes.push(code & 0xff);
        bytes.push((code >> 8) & 0xff);
    }
    var out = '';
    for (var j = 0; j < bytes.length; j += 3) {
        var b1 = bytes[j];
        var b2 = (j + 1 < bytes.length) ? bytes[j + 1] : 0;
        var b3 = (j + 2 < bytes.length) ? bytes[j + 2] : 0;
        var triplet = (b1 << 16) | (b2 << 8) | b3;

        out += chars[(triplet >> 18) & 0x3f];
        out += chars[(triplet >> 12) & 0x3f];
        out += (j + 1 < bytes.length) ? chars[(triplet >> 6) & 0x3f] : '=';
        out += (j + 2 < bytes.length) ? chars[triplet & 0x3f] : '=';
    }
    return out;
}

function psEscape(str) {
    return String(str || '').replace(/'/g, "''");
}

function runPowerShell(psScript, callback) {
    try {
        var encoded = toBase64Utf16LE(psScript);
        var child = child_process.execFile(
            process.env['windir'] + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
            ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded]
        );

        var stdout = '';
        var stderr = '';
        child.stdout.on('data', function (chunk) { stdout += chunk.toString(); });
        child.stderr.on('data', function (chunk) { stderr += chunk.toString(); });
        child.on('exit', function () {
            callback(stdout.trim(), stderr.trim());
        });
        if (child.stdin && typeof child.stdin.end === 'function') {
            child.stdin.end();
        }
    } catch (e) {
        callback('', 'Exec error: ' + e.message);
    }
}

function getPrinters(reqId) {
    var ps = [
        "$ErrorActionPreference = 'SilentlyContinue'",
        "$results = @()",
        "$seen = @{}",
        "$loggedUser = (Get-CimInstance Win32_ComputerSystem).UserName",
        "$defaultPrinter = ''",
        "$sid = $null",
        "if ($loggedUser) {",
        "  try {",
        "    $nt = New-Object System.Security.Principal.NTAccount($loggedUser)",
        "    $sid = $nt.Translate([System.Security.Principal.SecurityIdentifier]).Value",
        "    $devVal = (Get-ItemProperty -Path ('Registry::HKEY_USERS\\' + $sid + '\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows') -Name 'Device').Device",
        "    if ($devVal) { $defaultPrinter = ($devVal -split ',')[0].Trim() }",
        "  } catch {}",
        "}",
        "Get-Printer | ForEach-Object {",
        "  $key = $_.Name.ToLower()",
        "  if (-not $seen.ContainsKey($key)) {",
        "    $seen[$key] = $true",
        "    $isDef = ($defaultPrinter -ne '' -and $_.Name.ToLower() -eq $defaultPrinter.ToLower())",
        "    $results += [PSCustomObject]@{ name = $_.Name; scope = 'All Users'; port = $_.PortName; driver = $_.DriverName; isDefault = $isDef }",
        "  }",
        "}",
        "$hklmPath = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Print\\Connections'",
        "if (Test-Path $hklmPath) {",
        "  Get-ChildItem $hklmPath | ForEach-Object {",
        "    $pName = $_.PSChildName -replace ',', '\\'",
        "    $key = $pName.ToLower()",
        "    if (-not $seen.ContainsKey($key)) {",
        "      $seen[$key] = $true",
        "      $isDef = ($defaultPrinter -ne '' -and $pName.ToLower() -eq $defaultPrinter.ToLower())",
        "      $results += [PSCustomObject]@{ name = $pName; scope = 'All Users'; port = 'Network (Per-Machine)'; driver = 'Print Server'; isDefault = $isDef }",
        "    }",
        "  }",
        "}",
        "if ($sid) {",
        "  $hkuPath = 'Registry::HKEY_USERS\\' + $sid + '\\Printers\\Connections'",
        "  if (Test-Path $hkuPath) {",
        "    Get-ChildItem $hkuPath | ForEach-Object {",
        "      $pName = $_.PSChildName -replace ',', '\\'",
        "      $isDef = ($defaultPrinter -ne '' -and $pName.ToLower() -eq $defaultPrinter.ToLower())",
        "      $results += [PSCustomObject]@{ name = $pName; scope = 'Current User'; port = 'Network (Per-User)'; driver = 'Print Server'; isDefault = $isDef }",
        "    }",
        "  }",
        "}",
        "$out = [PSCustomObject]@{ loggedInUser = $(if ($loggedUser) { $loggedUser } else { 'None' }); defaultPrinter = $defaultPrinter; printers = $results }",
        "$out | ConvertTo-Json -Depth 4 -Compress"
    ].join("\n");

    runPowerShell(ps, function (stdout, stderr) {
        try {
            var parsed = JSON.parse(stdout);
            if (parsed.printers && !Array.isArray(parsed.printers)) {
                parsed.printers = [parsed.printers];
            }
            sendResponse('printersResult', reqId, { data: parsed });
        } catch (e) {
            sendResponse('printersResult', reqId, { error: 'Failed to parse printer list. ' + (stderr || e.message) });
        }
    });
}

function addPrinter(uncPath, scope, reqId) {
    if (!uncPath || !/^\\\\[^\\/:*?"<>|]+\\[^\\/:*?"<>|]+$/.test(uncPath)) {
        sendResponse('actionResult', reqId, { error: 'Invalid UNC path format.' });
        return;
    }

    var safeUnc = psEscape(uncPath);
    var ps = '';
    if (scope === 'machine') {
        ps = [
            "$ErrorActionPreference = 'Stop'",
            "try {",
            "  $unc = '" + safeUnc + "'",
            "  $p = Start-Process -FilePath 'rundll32.exe' -ArgumentList ('printui.dll,PrintUIEntry /ga /n\"' + $unc + '\" /q') -PassThru",
            "  $p.WaitForExit(45000) | Out-Null",
            "  Restart-Service -Name Spooler -Force -ErrorAction SilentlyContinue",
            "  Write-Output ('OK:Printer ' + $unc + ' added for All Users (Per-Machine).')",
            "} catch {",
            "  Write-Output ('ERR:' + $_.Exception.Message)",
            "}"
        ].join("\n");
    } else {
        ps = [
            "$ErrorActionPreference = 'Stop'",
            "try {",
            "  $unc = '" + safeUnc + "'",
            "  $loggedUser = (Get-CimInstance Win32_ComputerSystem).UserName",
            "  if (-not $loggedUser) { throw 'No user is currently logged in.' }",
            "  $taskName = 'MeshAddPrinter_' + [guid]::NewGuid().ToString().Substring(0,8)",
            "  $action = New-ScheduledTaskAction -Execute 'rundll32.exe' -Argument ('printui.dll,PrintUIEntry /in /n\"' + $unc + '\" /q')",
            "  $principal = New-ScheduledTaskPrincipal -UserId $loggedUser -LogonType Interactive",
            "  Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Force | Out-Null",
            "  Start-ScheduledTask -TaskName $taskName",
            "  Start-Sleep -Seconds 6",
            "  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue",
            "  Write-Output ('OK:Printer ' + $unc + ' added for ' + $loggedUser + '.')",
            "} catch {",
            "  Write-Output ('ERR:' + $_.Exception.Message)",
            "}"
        ].join("\n");
    }

    runPowerShell(ps, function (stdout, stderr) {
        parseActionOutput(stdout, stderr, reqId);
    });
}

function removePrinter(printerName, scope, reqId) {
    if (!printerName) {
        sendResponse('actionResult', reqId, { error: 'Missing printer name.' });
        return;
    }

    var safeName = psEscape(printerName);
    var ps = '';
    if (scope === 'Current User') {
        ps = [
            "$ErrorActionPreference = 'Stop'",
            "try {",
            "  $pName = '" + safeName + "'",
            "  $loggedUser = (Get-CimInstance Win32_ComputerSystem).UserName",
            "  if (-not $loggedUser) { throw 'No user is currently logged in.' }",
            "  $taskName = 'MeshDelPrinter_' + [guid]::NewGuid().ToString().Substring(0,8)",
            "  $action = New-ScheduledTaskAction -Execute 'rundll32.exe' -Argument ('printui.dll,PrintUIEntry /dn /n\"' + $pName + '\" /q')",
            "  $principal = New-ScheduledTaskPrincipal -UserId $loggedUser -LogonType Interactive",
            "  Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Force | Out-Null",
            "  Start-ScheduledTask -TaskName $taskName",
            "  Start-Sleep -Seconds 4",
            "  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue",
            "  Write-Output ('OK:Removed printer ' + $pName + ' for ' + $loggedUser + '.')",
            "} catch {",
            "  Write-Output ('ERR:' + $_.Exception.Message)",
            "}"
        ].join("\n");
    } else {
        ps = [
            "$ErrorActionPreference = 'Stop'",
            "try {",
            "  $pName = '" + safeName + "'",
            "  if ($pName.StartsWith('\\\\')) {",
            "    $p = Start-Process -FilePath 'rundll32.exe' -ArgumentList ('printui.dll,PrintUIEntry /gd /n\"' + $pName + '\" /q') -PassThru",
            "    $p.WaitForExit(30000) | Out-Null",
            "    Restart-Service -Name Spooler -Force -ErrorAction SilentlyContinue",
            "  } else {",
            "    Remove-Printer -Name $pName -ErrorAction Stop",
            "  }",
            "  Write-Output ('OK:Removed printer ' + $pName + ' (All Users).')",
            "} catch {",
            "  Write-Output ('ERR:' + $_.Exception.Message)",
            "}"
        ].join("\n");
    }

    runPowerShell(ps, function (stdout, stderr) {
        parseActionOutput(stdout, stderr, reqId);
    });
}

function setDefaultPrinter(printerName, reqId) {
    if (!printerName) {
        sendResponse('actionResult', reqId, { error: 'Missing printer name.' });
        return;
    }

    var safeName = psEscape(printerName);
    var ps = [
        "$ErrorActionPreference = 'Stop'",
        "try {",
        "  $pName = '" + safeName + "'",
        "  $loggedUser = (Get-CimInstance Win32_ComputerSystem).UserName",
        "  if (-not $loggedUser) { throw 'No user is currently logged in. Default printer is per-user.' }",
        "  $taskName = 'MeshDefPrinter_' + [guid]::NewGuid().ToString().Substring(0,8)",
        "  $action = New-ScheduledTaskAction -Execute 'rundll32.exe' -Argument ('printui.dll,PrintUIEntry /y /n\"' + $pName + '\"')",
        "  $principal = New-ScheduledTaskPrincipal -UserId $loggedUser -LogonType Interactive",
        "  Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Force | Out-Null",
        "  Start-ScheduledTask -TaskName $taskName",
        "  Start-Sleep -Seconds 3",
        "  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue",
        "  Write-Output ('OK:Default printer set to ' + $pName + ' for ' + $loggedUser + '.')",
        "} catch {",
        "  Write-Output ('ERR:' + $_.Exception.Message)",
        "}"
    ].join("\n");

    runPowerShell(ps, function (stdout, stderr) {
        parseActionOutput(stdout, stderr, reqId);
    });
}

function parseActionOutput(stdout, stderr, reqId) {
    var okIdx = stdout.indexOf('OK:');
    var errIdx = stdout.indexOf('ERR:');
    if (okIdx !== -1) {
        sendResponse('actionResult', reqId, { message: stdout.substring(okIdx + 3).trim() });
    } else if (errIdx !== -1) {
        sendResponse('actionResult', reqId, { error: stdout.substring(errIdx + 4).trim() });
    } else {
        sendResponse('actionResult', reqId, { error: stderr || stdout || 'Unexpected error executing printer action.' });
    }
}

function sendResponse(actionName, reqId, payload) {
    payload.action = 'plugin';
    payload.plugin = 'printers';
    payload.pluginaction = actionName;
    payload.reqId = reqId;
    mesh.SendCommand(payload);
}

module.exports = { consoleaction: consoleaction };

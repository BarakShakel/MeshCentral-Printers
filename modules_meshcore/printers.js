"use strict";

var mesh;
var child_process = require('child_process');

function consoleaction(args, rights, sessionid, parent) {
    mesh = parent;
    var reqId = args.reqId || '';

    if (process.platform !== 'win32') {
        sendResponse(args.method === 'getPrinters' ? 'printersResult' : 'addPrinterResult', reqId, { error: 'Windows OS only.' });
        return;
    }

    if (args.method === 'getPrinters') {
        getPrinters(reqId);
    } else if (args.method === 'addPrinter') {
        addPrinter(args.uncPath, args.scope, reqId);
    }
}

// Duktape-safe UTF-16LE to Base64 encoder for PowerShell -EncodedCommand
function toBase64Utf16LE(str) {
    var buf = Buffer.alloc(str.length * 2);
    for (var i = 0; i < str.length; i++) {
        var code = str.charCodeAt(i);
        buf[i * 2] = code & 0xff;
        buf[i * 2 + 1] = (code >> 8) & 0xff;
    }
    return buf.toString('base64');
}

function runPowerShell(psScript, callback) {
    try {
        var encoded = toBase64Utf16LE(psScript);
        var child = child_process.execFile(
            process.env['windir'] + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
            ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded]
        );

        var stdout = '';
        var stderr = '';
        child.stdout.on('data', function (chunk) { stdout += chunk.toString(); });
        child.stderr.on('data', function (chunk) { stderr += chunk.toString(); });
        child.on('exit', function () {
            callback(stdout.trim(), stderr.trim());
        });
    } catch (e) {
        callback('', 'Exec error: ' + e.message);
    }
}

function getPrinters(reqId) {
    var ps = [
        "$ErrorActionPreference = 'SilentlyContinue'",
        "$results = @()",
        "$seen = @{}",
        "Get-Printer | ForEach-Object {",
        "  $key = $_.Name.ToLower()",
        "  if (-not $seen.ContainsKey($key)) {",
        "    $seen[$key] = $true",
        "    $results += [PSCustomObject]@{ name = $_.Name; scope = 'All Users'; port = $_.PortName; driver = $_.DriverName }",
        "  }",
        "}",
        "$hklmPath = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Print\\Connections'",
        "if (Test-Path $hklmPath) {",
        "  Get-ChildItem $hklmPath | ForEach-Object {",
        "    $pName = $_.PSChildName -replace ',', '\\'",
        "    $key = $pName.ToLower()",
        "    if (-not $seen.ContainsKey($key)) {",
        "      $seen[$key] = $true",
        "      $results += [PSCustomObject]@{ name = $pName; scope = 'All Users'; port = 'Network (Per-Machine)'; driver = 'Print Server' }",
        "    }",
        "  }",
        "}",
        "$loggedUser = (Get-CimInstance Win32_ComputerSystem).UserName",
        "if ($loggedUser) {",
        "  try {",
        "    $nt = New-Object System.Security.Principal.NTAccount($loggedUser)",
        "    $sid = $nt.Translate([System.Security.Principal.SecurityIdentifier]).Value",
        "    $hkuPath = 'Registry::HKEY_USERS\\' + $sid + '\\Printers\\Connections'",
        "    if (Test-Path $hkuPath) {",
        "      Get-ChildItem $hkuPath | ForEach-Object {",
        "        $pName = $_.PSChildName -replace ',', '\\'",
        "        $results += [PSCustomObject]@{ name = $pName; scope = 'Current User'; port = 'Network (Per-User)'; driver = 'Print Server' }",
        "      }",
        "    }",
        "  } catch {}",
        "}",
        "$out = [PSCustomObject]@{ loggedInUser = $(if ($loggedUser) { $loggedUser } else { 'None' }); printers = $results }",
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
        sendResponse('addPrinterResult', reqId, { error: 'Invalid UNC path format.' });
        return;
    }

    var ps = '';
    if (scope === 'machine') {
        ps = [
            "$ErrorActionPreference = 'Stop'",
            "try {",
            "  Start-Process -FilePath 'rundll32.exe' -ArgumentList 'printui.dll,PrintUIEntry /ga /n\"" + uncPath + "\" /q' -Wait -PassThru | Out-Null",
            "  Restart-Service -Name Spooler -Force",
            "  Write-Output 'OK:Printer added for All Users (Per-Machine).'",
            "} catch {",
            "  Write-Output ('ERR:' + $_.Exception.Message)",
            "}"
        ].join("\n");
    } else {
        ps = [
            "$ErrorActionPreference = 'Stop'",
            "try {",
            "  $loggedUser = (Get-CimInstance Win32_ComputerSystem).UserName",
            "  if (-not $loggedUser) { throw 'No user is currently logged in.' }",
            "  $taskName = 'MeshAddPrinter_' + [guid]::NewGuid().ToString().Substring(0,8)",
            "  $action = New-ScheduledTaskAction -Execute 'rundll32.exe' -Argument 'printui.dll,PrintUIEntry /in /n\"" + uncPath + "\" /q'",
            "  $principal = New-ScheduledTaskPrincipal -UserId $loggedUser -LogonType Interactive",
            "  Register-ScheduledTask -TaskName $taskName -Action $action -Principal $principal -Force | Out-Null",
            "  Start-ScheduledTask -TaskName $taskName",
            "  Start-Sleep -Seconds 5",
            "  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false",
            "  Write-Output ('OK:Printer installation triggered for ' + $loggedUser + '.')",
            "} catch {",
            "  Write-Output ('ERR:' + $_.Exception.Message)",
            "}"
        ].join("\n");
    }

    runPowerShell(ps, function (stdout, stderr) {
        if (stdout.indexOf('OK:') === 0) {
            sendResponse('addPrinterResult', reqId, { message: stdout.substring(3) });
        } else if (stdout.indexOf('ERR:') === 0) {
            sendResponse('addPrinterResult', reqId, { error: stdout.substring(4) });
        } else {
            sendResponse('addPrinterResult', reqId, { error: stderr || stdout || 'Unexpected error adding printer.' });
        }
    });
}

function sendResponse(actionName, reqId, payload) {
    payload.action = 'plugin';
    payload.plugin = 'printers';
    payload.pluginaction = actionName;
    payload.reqId = reqId;
    mesh.SendCommand(payload);
}

module.exports = { consoleaction: consoleaction };

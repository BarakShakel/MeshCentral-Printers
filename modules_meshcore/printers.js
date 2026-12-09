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

function psEscape(str) {
    return String(str || '').replace(/'/g, "''");
}

// Duktape-verified in-memory PowerShell runner via stdin
function runPowerShell(psScript, callback) {
    try {
        var psExe = process.env['windir'] + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
        var child = child_process.execFile(
            psExe,
            ['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '-']
        );

        var stdout = '';
        var stderr = '';
        var finished = false;

        var timer = setTimeout(function () {
            if (finished) return;
            finished = true;
            try { child.kill(); } catch (e) {}
            callback(stdout.trim(), 'PowerShell timeout. ' + stderr.trim());
        }, 55000);

        child.stdout.on('data', function (chunk) { stdout += chunk.toString(); });
        child.stderr.on('data', function (chunk) { stderr += chunk.toString(); });
        child.on('exit', function () {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            callback(stdout.trim(), stderr.trim());
        });

        // Wrap in & { ... } and terminate with double CRLF + exit so PS multi-line parser never hangs on '>>'
        var payload = '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\r\n& {\r\n' + psScript + '\r\n}\r\n\r\nexit\r\n';
        child.stdin.write(payload);
    } catch (e) {
        callback('', 'Exec error: ' + e.message);
    }
}

function getPrinters(reqId) {
    var ps = [
        "$ErrorActionPreference = 'SilentlyContinue'",
        "$results = @()",
        "$seen = @{}",
        "$userMap = @{}",
        "$machineMap = @{}",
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
        "$hklmPath = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Print\\Connections'",
        "if (Test-Path $hklmPath) {",
        "  Get-ChildItem $hklmPath | ForEach-Object {",
        "    $pName = $_.PSChildName -replace ',', '\\'",
        "    $machineMap[$pName.ToLower()] = $pName",
        "  }",
        "}",
        "if ($sid) {",
        "  $hkuPath = 'Registry::HKEY_USERS\\' + $sid + '\\Printers\\Connections'",
        "  if (Test-Path $hkuPath) {",
        "    Get-ChildItem $hkuPath | ForEach-Object {",
        "      $pName = $_.PSChildName -replace ',', '\\'",
        "      $userMap[$pName.ToLower()] = $pName",
        "    }",
        "  }",
        "}",
        "Get-Printer | ForEach-Object {",
        "  $key = $_.Name.ToLower()",
        "  if (-not $seen.ContainsKey($key)) {",
        "    $seen[$key] = $true",
        "    $scope = if ($userMap.ContainsKey($key) -and -not $machineMap.ContainsKey($key)) { 'Current User' } else { 'All Users' }",
        "    $isDef = ($defaultPrinter -ne '' -and $key -eq $defaultPrinter.ToLower())",
        "    $results += [PSCustomObject]@{ name = $_.Name; scope = $scope; port = $_.PortName; driver = $_.DriverName; isDefault = $isDef }",
        "  }",
        "}",
        "foreach ($key in $machineMap.Keys) {",
        "  if (-not $seen.ContainsKey($key)) {",
        "    $seen[$key] = $true",
        "    $pName = $machineMap[$key]",
        "    $isDef = ($defaultPrinter -ne '' -and $key -eq $defaultPrinter.ToLower())",
        "    $results += [PSCustomObject]@{ name = $pName; scope = 'All Users'; port = 'Network (Per-Machine)'; driver = 'Print Server'; isDefault = $isDef }",
        "  }",
        "}",
        "foreach ($key in $userMap.Keys) {",
        "  if (-not $seen.ContainsKey($key)) {",
        "    $seen[$key] = $true",
        "    $pName = $userMap[$key]",
        "    $isDef = ($defaultPrinter -ne '' -and $key -eq $defaultPrinter.ToLower())",
        "    $results += [PSCustomObject]@{ name = $pName; scope = 'Current User'; port = 'Network (Per-User)'; driver = 'Print Server'; isDefault = $isDef }",
        "  }",
        "}",
        "$out = [PSCustomObject]@{ loggedInUser = $(if ($loggedUser) { $loggedUser } else { 'None' }); defaultPrinter = $defaultPrinter; printers = $results }",
        "$json = $out | ConvertTo-Json -Depth 4 -Compress",
        "Write-Output ('###JSON_START###' + $json + '###JSON_END###')"
    ].join("\r\n");

    runPowerShell(ps, function (stdout, stderr) {
        var parsed = null;
        var parseErr = null;

        try {
            var startMarker = '###JSON_START###';
            var endMarker = '###JSON_END###';
            var sIdx = stdout.indexOf(startMarker);
            var eIdx = stdout.indexOf(endMarker);
            var jsonStr = (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx)
                ? stdout.substring(sIdx + startMarker.length, eIdx).trim()
                : stdout.trim();

            parsed = JSON.parse(jsonStr);
            if (parsed.printers && !Array.isArray(parsed.printers)) {
                parsed.printers = [parsed.printers];
            }
        } catch (e) {
            parseErr = e;
        }

        if (parseErr) {
            var preview = stdout ? stdout.substring(0, 180) : '(empty stdout)';
            sendResponse('printersResult', reqId, { error: 'Failed to parse printer list. ' + (stderr || parseErr.message) + ' | Out: ' + preview });
        } else {
            sendResponse('printersResult', reqId, { data: parsed });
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
        ].join("\r\n");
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
        ].join("\r\n");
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
        ].join("\r\n");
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
        ].join("\r\n");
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
    ].join("\r\n");

    runPowerShell(ps, function (stdout, stderr) {
        parseActionOutput(stdout, stderr, reqId);
    });
}

function parseActionOutput(stdout, stderr, reqId) {
    var okIdx = stdout.indexOf('OK:');
    var errIdx = stdout.indexOf('ERR:');
    if (okIdx !== -1) {
        sendResponse('actionResult', reqId, { message: stdout.substring(okIdx + 3).trim().split('\n')[0].trim() });
    } else if (errIdx !== -1) {
        sendResponse('actionResult', reqId, { error: stdout.substring(errIdx + 4).trim().split('\n')[0].trim() });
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

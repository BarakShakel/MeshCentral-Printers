"use strict";

module.exports.printers = function (parent) {
    var obj = {};
    obj.parent = parent;
    obj.meshServer = parent.parent;
    var pendingRequests = {};

    obj.exports = [
        'onDeviceRefreshEnd',
        'registerPluginTab',
        'refreshPrinters',
        'addPrinter',
        'removePrinter',
        'setDefaultPrinter',
        'onPrintersData',
        'onActionResult',
        'esc'
    ];

    obj.server_startup = function () {
        console.log('Printer Manager plugin loaded on server.');
    };

    // ==========================================
    // Part 1: Client-Side Code (Web UI)
    // ==========================================

    obj.registerPluginTab = function () {
        return {
            tabId: 'pluginPrinters',
            tabTitle: 'Printers'
        };
    };

    obj.onDeviceRefreshEnd = function () {
        if (typeof pluginHandler !== 'undefined' && pluginHandler.registerPluginTab) {
            pluginHandler.registerPluginTab({
                tabTitle: 'Printers',
                tabId: 'pluginPrinters'
            });
        }

        var container = document.getElementById('pluginPrinters');
        if (!container) return;

        // Ensure the tab container itself allows scrolling
        container.style.overflowY = 'auto';
        container.style.maxHeight = 'calc(100vh - 150px)';

        var nodeId = (typeof currentNode !== 'undefined' && currentNode) ? currentNode._id : '';
        if (document.getElementById('printerUncInput') && container.getAttribute('data-nodeid') === nodeId) {
            return;
        }
        container.setAttribute('data-nodeid', nodeId);

        var isDark = document.body.classList.contains('dark-mode');
        var cardBg = isDark ? 'rgba(255,255,255,0.05)' : '#f8f9fa';
        var borderColor = isDark ? '#444' : '#ddd';
        var inputBg = isDark ? '#2a2a2a' : '#ffffff';
        var textColor = isDark ? '#eee' : '#333';

        container.innerHTML =
            '<div style="padding:15px; padding-bottom:40px; font-family:Arial, sans-serif; color:' + textColor + '; box-sizing:border-box;">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:15px;">' +
                    '<h3 style="margin:0;">Printer Manager</h3>' +
                    '<button type="button" onclick="pluginHandler.printers.refreshPrinters()" style="background:#007bff; color:white; border:none; padding:8px 16px; border-radius:4px; cursor:pointer; font-weight:bold;">Refresh Printers</button>' +
                '</div>' +

                '<div style="background:' + cardBg + '; border:1px solid ' + borderColor + '; border-radius:6px; padding:15px; margin-bottom:20px;">' +
                    '<h4 style="margin-top:0; margin-bottom:10px;">Add Network Printer</h4>' +
                    '<div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">' +
                        '<input type="text" id="printerUncInput" placeholder="\\\\srv-print\\PC10CMP1" style="flex:1; min-width:240px; padding:8px 10px; border:1px solid ' + borderColor + '; border-radius:4px; background:' + inputBg + '; color:' + textColor + ';" onkeypress="event.stopPropagation();" onkeyup="event.stopPropagation();" onkeydown="event.stopPropagation();">' +
                        '<select id="printerScopeSelect" style="padding:8px 10px; border:1px solid ' + borderColor + '; border-radius:4px; background:' + inputBg + '; color:' + textColor + ';">' +
                            '<option value="machine">All Users (Per-Machine)</option>' +
                            '<option value="user">Current Logged-in User Only</option>' +
                        '</select>' +
                        '<button type="button" onclick="pluginHandler.printers.addPrinter()" style="background:#28a745; color:white; border:none; padding:8px 18px; border-radius:4px; cursor:pointer; font-weight:bold;">Add Printer</button>' +
                    '</div>' +
                    '<div id="printerActionStatus" style="margin-top:10px; font-size:13px;"></div>' +
                '</div>' +

                '<div id="printersListArea" style="border:1px solid ' + borderColor + '; border-radius:6px; padding:15px; background:' + cardBg + '; overflow-x:auto;">' +
                    '<div style="opacity:0.7;">Click "Refresh Printers" to load installed printers from this endpoint.</div>' +
                '</div>' +
            '</div>';

        if (typeof currentNode !== 'undefined' && currentNode && (currentNode.conn & 1)) {
            pluginHandler.printers.refreshPrinters();
        }
    };

    obj.refreshPrinters = function () {
        var listArea = document.getElementById('printersListArea');
        if (!listArea || typeof currentNode === 'undefined' || !currentNode) return;

        listArea.innerHTML = '<div style="font-weight:bold; opacity:0.8;">Loading printers from endpoint...</div>';

        var sender = (typeof meshserver !== 'undefined') ? meshserver : ((typeof server !== 'undefined') ? server : null);
        if (sender) {
            sender.send({
                action: 'plugin',
                plugin: 'printers',
                pluginaction: 'getPrinters',
                nodeid: currentNode._id
            });
        }
    };

    obj.addPrinter = function () {
        var uncInput = document.getElementById('printerUncInput');
        var scopeSelect = document.getElementById('printerScopeSelect');
        var statusDiv = document.getElementById('printerActionStatus');
        if (!uncInput || !scopeSelect || !statusDiv || typeof currentNode === 'undefined' || !currentNode) return;

        var uncPath = uncInput.value.trim();
        var scope = scopeSelect.value;

        if (!/^\\\\[^\\/:*?"<>|]+\\[^\\/:*?"<>|]+$/.test(uncPath)) {
            statusDiv.innerHTML = '<span style="color:#dc3545; font-weight:bold;">Invalid format. Please use \\\\ServerName\\PrinterShare (e.g. \\\\srv-print\\PC10CMP1).</span>';
            return;
        }

        statusDiv.innerHTML = '<span style="color:#007bff; font-weight:bold;">Adding printer ' + pluginHandler.printers.esc(uncPath) + '... Please wait (pulling driver from print server).</span>';

        var sender = (typeof meshserver !== 'undefined') ? meshserver : ((typeof server !== 'undefined') ? server : null);
        if (sender) {
            sender.send({
                action: 'plugin',
                plugin: 'printers',
                pluginaction: 'addPrinter',
                nodeid: currentNode._id,
                uncPath: uncPath,
                scope: scope
            });
        }
    };

    obj.setDefaultPrinter = function (index) {
        var list = pluginHandler.printers._lastPrinters || [];
        var p = list[index];
        var statusDiv = document.getElementById('printerActionStatus');
        if (!p || !statusDiv || typeof currentNode === 'undefined' || !currentNode) return;

        statusDiv.innerHTML = '<span style="color:#007bff; font-weight:bold;">Setting default printer to ' + pluginHandler.printers.esc(p.name) + '...</span>';

        var sender = (typeof meshserver !== 'undefined') ? meshserver : ((typeof server !== 'undefined') ? server : null);
        if (sender) {
            sender.send({
                action: 'plugin',
                plugin: 'printers',
                pluginaction: 'setDefaultPrinter',
                nodeid: currentNode._id,
                printerName: p.name
            });
        }
    };

    obj.removePrinter = function (index) {
        var list = pluginHandler.printers._lastPrinters || [];
        var p = list[index];
        var statusDiv = document.getElementById('printerActionStatus');
        if (!p || !statusDiv || typeof currentNode === 'undefined' || !currentNode) return;

        if (!confirm('Are you sure you want to remove "' + p.name + '" (' + p.scope + ')?')) return;

        statusDiv.innerHTML = '<span style="color:#007bff; font-weight:bold;">Removing printer ' + pluginHandler.printers.esc(p.name) + '...</span>';

        var sender = (typeof meshserver !== 'undefined') ? meshserver : ((typeof server !== 'undefined') ? server : null);
        if (sender) {
            sender.send({
                action: 'plugin',
                plugin: 'printers',
                pluginaction: 'removePrinter',
                nodeid: currentNode._id,
                printerName: p.name,
                scope: p.scope
            });
        }
    };

    obj.onPrintersData = function (serverObj, msg) {
        var listArea = document.getElementById('printersListArea');
        if (!listArea) return;

        if (!msg || msg.error) {
            listArea.innerHTML = '<div style="color:#dc3545; font-weight:bold;">Error: ' + pluginHandler.printers.esc(msg ? msg.error : 'Unknown error') + '</div>';
            return;
        }

        var data = msg.data || {};
        var printers = data.printers || [];
        var loggedInUser = data.loggedInUser || 'None';
        pluginHandler.printers._lastPrinters = printers;

        var isDark = document.body.classList.contains('dark-mode');
        var borderColor = isDark ? '#444' : '#ddd';

        var html = '<div style="margin-bottom:12px; font-size:13px; opacity:0.85;"><strong>Currently Logged-in User:</strong> ' + pluginHandler.printers.esc(loggedInUser) + '</div>';

        if (printers.length === 0) {
            html += '<div style="opacity:0.7;">No printers found on this endpoint.</div>';
            listArea.innerHTML = html;
            return;
        }

        html += '<table style="width:100%; border-collapse:collapse; font-size:13px;">' +
                '<thead>' +
                    '<tr style="border-bottom:2px solid ' + borderColor + '; text-align:left;">' +
                        '<th style="padding:8px;">Printer Name</th>' +
                        '<th style="padding:8px;">Scope</th>' +
                        '<th style="padding:8px;">Port / Path</th>' +
                        '<th style="padding:8px;">Driver</th>' +
                        '<th style="padding:8px; text-align:right;">Actions</th>' +
                    '</tr>' +
                '</thead><tbody>';

        for (var i = 0; i < printers.length; i++) {
            var p = printers[i];
            var badgeBg = (p.scope === 'All Users') ? '#28a745' : '#fd7e14';
            var defaultBadge = p.isDefault ? ' <span style="background:#007bff; color:white; padding:2px 7px; border-radius:10px; font-size:10px; font-weight:bold; margin-left:6px;">Default</span>' : '';
            var setDefBtn = p.isDefault
                ? ''
                : '<button type="button" onclick="pluginHandler.printers.setDefaultPrinter(' + i + ')" style="background:#17a2b8; color:white; border:none; padding:4px 9px; border-radius:4px; cursor:pointer; font-size:11px; margin-right:6px;">Set Default</button>';
            var removeBtn = '<button type="button" onclick="pluginHandler.printers.removePrinter(' + i + ')" style="background:#dc3545; color:white; border:none; padding:4px 9px; border-radius:4px; cursor:pointer; font-size:11px;">Remove</button>';

            html += '<tr style="border-bottom:1px solid ' + borderColor + ';">' +
                        '<td style="padding:8px; font-weight:bold;">' + pluginHandler.printers.esc(p.name) + defaultBadge + '</td>' +
                        '<td style="padding:8px;"><span style="background:' + badgeBg + '; color:white; padding:3px 8px; border-radius:12px; font-size:11px; font-weight:bold;">' + pluginHandler.printers.esc(p.scope) + '</span></td>' +
                        '<td style="padding:8px;">' + pluginHandler.printers.esc(p.port || 'N/A') + '</td>' +
                        '<td style="padding:8px;">' + pluginHandler.printers.esc(p.driver || 'N/A') + '</td>' +
                        '<td style="padding:8px; text-align:right; white-space:nowrap;">' + setDefBtn + removeBtn + '</td>' +
                    '</tr>';
        }

        html += '</tbody></table>';
        listArea.innerHTML = html;
    };

    obj.onActionResult = function (serverObj, msg) {
        var statusDiv = document.getElementById('printerActionStatus');
        if (!statusDiv) return;

        if (!msg || msg.error) {
            statusDiv.innerHTML = '<span style="color:#dc3545; font-weight:bold;">Failed: ' + pluginHandler.printers.esc(msg ? msg.error : 'Unknown error') + '</span>';
        } else {
            statusDiv.innerHTML = '<span style="color:#28a745; font-weight:bold;">' + pluginHandler.printers.esc(msg.message || 'Action completed successfully!') + '</span>';
            setTimeout(function () { pluginHandler.printers.refreshPrinters(); }, 1500);
        }
    };

    obj.esc = function (s) {
        if (s == null) return '';
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    };

    // ==========================================
    // Part 2: Server-Side Code (Message Routing)
    // ==========================================

    function sendToBrowser(client, payload) {
        if (!client) return;
        var data = JSON.stringify(payload);
        try {
            if (client.ws && typeof client.ws.send === 'function') {
                client.ws.send(data);
            } else if (typeof client.send === 'function') {
                client.send(data);
            }
        } catch (e) {
            console.log('[Printers] sendToBrowser error:', e);
        }
    }

    obj.serveraction = function (command, myparent, grandparent) {
        if (command.plugin !== 'printers') return;

        var agentActions = ['getPrinters', 'addPrinter', 'removePrinter', 'setDefaultPrinter'];
        if (agentActions.indexOf(command.pluginaction) !== -1) {
            var agent = obj.meshServer.webserver.wsagents[command.nodeid];
            var targetMethod = (command.pluginaction === 'getPrinters') ? 'onPrintersData' : 'onActionResult';

            if (!agent) {
                sendToBrowser(myparent, {
                    action: 'plugin',
                    plugin: 'printers',
                    method: targetMethod,
                    error: 'Agent is offline.'
                });
                return;
            }

            var reqId = 'req_' + Date.now() + '_' + Math.floor(Math.random() * 100000);
            pendingRequests[reqId] = myparent;
            setTimeout(function () { delete pendingRequests[reqId]; }, 120000);

            agent.send(JSON.stringify({
                action: 'plugin',
                plugin: 'printers',
                method: command.pluginaction,
                reqId: reqId,
                uncPath: command.uncPath || '',
                printerName: command.printerName || '',
                scope: command.scope || 'machine'
            }));
        }

        if (command.pluginaction === 'printersResult' || command.pluginaction === 'actionResult') {
            var client = pendingRequests[command.reqId];
            if (client) {
                delete pendingRequests[command.reqId];
                sendToBrowser(client, {
                    action: 'plugin',
                    plugin: 'printers',
                    method: (command.pluginaction === 'printersResult') ? 'onPrintersData' : 'onActionResult',
                    data: command.data,
                    message: command.message,
                    error: command.error
                });
            }
        }
    };

    return obj;
};

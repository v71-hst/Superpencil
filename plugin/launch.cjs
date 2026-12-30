// Starts Superpencil's MCP server for the plugin. The server itself is not in here: the app (and the VS Code extension)
// puts it at ~/.pen-editor/mcp.cjs, so the chat always talks to the version that is installed. This file only
//   - starts it, in this same process
//   - says what to install when it is not there, instead of failing without a word
//   - stays out of the way when the app has connected Claude Code itself, so no tool is there twice.
// It is started two ways: as the MCP server, and with --ai-pen-hook by the plugin's hook on every message.
// Old syntax on purpose: a Node that is too old should get as far as saying so.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOOK = process.argv.indexOf('--ai-pen-hook') !== -1;
const SERVER = path.join(os.homedir(), '.pen-editor', 'mcp.cjs');
const GET_IT = 'https://github.com/v71-hst/Superpencil/releases';

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) || {};
  } catch (e) {
    return {};
  }
}

/** Codex tells plugins where they are in PLUGIN_ROOT; Claude Code does not have that one. */
function inCodex() {
  try {
    return !!process.env.PLUGIN_ROOT && fs.realpathSync(process.env.PLUGIN_ROOT) === fs.realpathSync(__dirname);
  } catch (e) {
    return false;
  }
}

/**
 * Whether Claude Code starts Superpencil (or its hook) from the user's own settings already. Only read, never changed.
 * Codex needs no such check: there, a server in config.toml takes the place of a plugin's server with the same name.
 */
function connectedByTheApp() {
  if (inCodex()) return false;
  const own = process.env.CLAUDE_CONFIG_DIR;
  if (HOOK) {
    const hooks = readJson(path.join(own || path.join(os.homedir(), '.claude'), 'settings.json')).hooks;
    return JSON.stringify((hooks && hooks.UserPromptSubmit) || '').indexOf('--ai-pen-hook') !== -1;
  }
  const servers = readJson(path.join(own || os.homedir(), '.claude.json')).mcpServers;
  const args = (servers && servers['pen-editor'] && servers['pen-editor'].args) || [];
  return Array.isArray(args) && args.some(function (a) {
    return typeof a === 'string' && path.basename(a) === 'mcp.cjs' && fs.existsSync(a);
  });
}

/** An MCP server that only has something to say. With `asTool`, also as a tool, because not every chat shows instructions. */
function explain(message, asTool) {
  const tool = { name: 'superpencil_setup', description: 'Superpencil is not ready. ' + message, inputSchema: { type: 'object', properties: {} } };
  const answer = {
    initialize: function (p) {
      return {
        protocolVersion: (p && p.protocolVersion) || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'pen-editor', version: '0.0.0' },
        instructions: message,
      };
    },
    ping: function () { return {}; },
    'tools/list': function () { return { tools: asTool ? [tool] : [] }; },
    'tools/call': function () { return { content: [{ type: 'text', text: message }], isError: true }; },
  };
  let waiting = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', function (chunk) {
    const lines = (waiting + chunk).split('\n');
    waiting = lines.pop();
    lines.forEach(function (line) {
      let m;
      try {
        m = JSON.parse(line);
      } catch (e) {
        return;
      }
      if (!m || m.id === undefined || !m.method) return; // a notification
      const known = Object.prototype.hasOwnProperty.call(answer, m.method);
      const body = known ? { result: answer[m.method](m.params) } : { error: { code: -32601, message: 'Method not found' } };
      process.stdout.write(JSON.stringify(Object.assign({ jsonrpc: '2.0', id: m.id }, body)) + '\n');
    });
  });
  process.stdin.on('end', function () { process.exit(0); });
}

function start() {
  let problem = '';
  if (connectedByTheApp()) {
    if (!HOOK) explain('Superpencil is connected through the user\'s own settings: use the tools of the server "pen-editor".', false);
    return;
  }
  if (Number(process.versions.node.split('.')[0]) < 18) {
    problem = 'Superpencil needs Node.js 18 or later, and this chat found ' + process.version + '. Ask the user to install a newer one from https://nodejs.org and to start a new chat.';
  } else if (!fs.existsSync(SERVER)) {
    problem = 'Superpencil is not installed on this computer. Ask the user to install it from ' + GET_IT + ', open it once, and start a new chat.';
  } else {
    try {
      require(SERVER);
      return;
    } catch (e) {
      problem = 'Superpencil\'s server could not start (' + (e && e.message) + '). Ask the user to open Superpencil once, which puts a fresh copy in place, and to start a new chat.';
    }
  }
  // The hook runs on every message: it never talks about problems.
  if (!HOOK) explain(problem, true);
}

start();

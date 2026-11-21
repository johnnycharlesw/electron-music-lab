#!/usr/bin/env node
/**
 * Build every tool's bundle, then verify the files the launcher expects.
 *
 * Build details live in launcher/tools.js alongside the required file list, so
 * this script and the launcher's "ready / build needed" check cannot drift.
 *
 * Modern builders (webpack, spectrogram) use the shared toolchain installed
 * once at the repo root, so no tool needs its own heavy node_modules.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { TOOLS, findTool, getToolStatus, buildHintFor } = require('../launcher/tools');
const { buildWebpackTool } = require('./webpack-tools');
const { buildSpectrogramTool } = require('./spectrogram-tools');

const rootPath = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const options = { only: [], force: false, help: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--only') {
      const value = argv[++i];
      if (!value) {
        throw new Error('--only requires a tool id');
      }
      options.only.push(...value.split(',').filter(Boolean));
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return options;
}

function showHelp() {
  console.log(`Usage: npm run build:tools -- [options]

Builds each tool's bundle in its own folder and checks the files the launcher
needs. Without --force, tools whose outputs already exist are skipped.

Options:
  --only <id>   Build only these ids (repeatable or comma-separated).
  --force       Rebuild tools whose outputs already exist.
  -h, --help    Show this message.

Available tool ids: ${TOOLS.map((tool) => tool.id).join(', ')}`);
}

function runStep(cwd, step) {
  const [command, ...args] = step;
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${step.join(' ')} exited with code ${result.status}`);
  }
}

async function runBuilder(tool) {
  switch (tool.builder) {
    case 'webpack':
      return buildWebpackTool(tool, rootPath);
    case 'spectrogram':
      return buildSpectrogramTool(tool, rootPath);
    default:
      throw new Error(`Unknown builder: ${tool.builder}`);
  }
}

async function buildTool(tool, force) {
  console.log(`\n${tool.title} (${tool.folder})`);

  const before = getToolStatus(tool, rootPath, fs);
  if (before.ready && !force) {
    console.log('  already built - skipping (use --force to rebuild)');
    return 'skipped';
  }
  if (!before.ready) {
    console.log(`  missing before build: ${before.missing.join(', ')}`);
  }

  const hasSteps = tool.buildSteps && tool.buildSteps.length > 0;
  if (!tool.builder && !hasSteps) {
    if (before.ready) {
      console.log('  no build step needed');
      return 'skipped';
    }
    console.error(`  no build step configured; expected files are checked in. Try: ${buildHintFor(tool) || 'restore the missing files'}`);
    return 'failed';
  }

  try {
    if (tool.builder) {
      console.log(`  > builder: ${tool.builder}`);
      await runBuilder(tool);
    } else {
      const toolPath = path.join(rootPath, tool.folder);
      for (const step of tool.buildSteps) {
        console.log(`  > ${step.join(' ')}`);
        runStep(toolPath, step);
      }
    }
  } catch (error) {
    console.error(`  failed: ${error.message}`);
    return 'failed';
  }

  const after = getToolStatus(tool, rootPath, fs);
  if (!after.ready) {
    console.error(`  build finished but still missing: ${after.missing.join(', ')}`);
    return 'failed';
  }

  console.log('  ok');
  return 'built';
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    showHelp();
    process.exitCode = 1;
    return;
  }

  if (options.help) {
    showHelp();
    return;
  }

  if (options.only.length > 0) {
    const unknown = options.only.filter((id) => !findTool(id));
    if (unknown.length > 0) {
      console.error(`Unknown tool id(s): ${unknown.join(', ')}`);
      showHelp();
      process.exitCode = 1;
      return;
    }
  }

  const tools = options.only.length > 0
    ? options.only.map(findTool)
    : TOOLS;

  console.log(`Building ${tools.length} tool(s) for Electron Music Lab`);
  const summary = { built: 0, skipped: 0, failed: 0 };

  for (const tool of tools) {
    summary[await buildTool(tool, options.force)] += 1;
  }

  console.log(`\nSummary: ${summary.built} built, ${summary.skipped} skipped, ${summary.failed} failed`);
  if (summary.failed > 0) {
    process.exitCode = 1;
  }
}

main();

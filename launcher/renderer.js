import './index.css';

const grid = document.querySelector('#grid');
const filterInput = document.querySelector('#filter');
const countLabel = document.querySelector('#count');
const emptyState = document.querySelector('#empty');
const statusLabel = document.querySelector('#status');
const versionLabel = document.querySelector('#version');

let tools = [];

function renderCard(tool) {
  const card = document.createElement('button');
  card.type = 'button';
  if (!tool.ready && tool.buildHint) {
    card.title = tool.buildHint;
  }

  const title = document.createElement('h2');
  title.textContent = tool.title;

  const description = document.createElement('p');
  description.textContent = tool.description;

  const status = document.createElement('p');
  status.textContent = tool.ready ? 'Ready' : 'Build needed';

  const meta = document.createElement('p');
  meta.textContent = tool.ready
    ? tool.note || tool.folder
    : `Missing: ${tool.missing.join(', ')}`;

  const action = document.createElement('span');
  action.textContent = tool.ready ? 'Launch app' : 'Open setup guide';

  card.append(title, description, status, meta, action);
  card.addEventListener('click', () => openTool(tool));
  return card;
}

function render() {
  const query = filterInput.value.trim().toLowerCase();
  const visible = tools.filter((tool) =>
    `${tool.title} ${tool.description} ${tool.folder}`
      .toLowerCase()
      .includes(query));

  grid.replaceChildren(...visible.map(renderCard));
  emptyState.hidden = visible.length > 0;
  const readyCount = tools.filter((tool) => tool.ready).length;
  countLabel.textContent = `${visible.length} shown · ${readyCount} of ${tools.length} ready`;
}

async function openTool(tool) {
  statusLabel.textContent = `Launching ${tool.title}…`;
  try {
    const result = await window.musicLab.openTool(tool.id);
    if (!result.ok) {
      statusLabel.textContent = result.error || 'Could not launch the tool.';
    } else if (result.reused) {
      statusLabel.textContent = `${tool.title} is already running.`;
    } else {
      statusLabel.textContent = `${tool.title} launched in its own app.`;
    }
  } catch (error) {
    statusLabel.textContent = `Could not launch the tool: ${error.message}`;
  }
}

filterInput.addEventListener('input', render);

async function initialize() {
  try {
    const data = await window.musicLab.listTools();
    tools = data.tools;
    versionLabel.textContent = `v${data.appVersion}`;
    render();
  } catch (error) {
    grid.textContent = '';
    emptyState.hidden = false;
    emptyState.textContent = `Could not load tools: ${error.message}`;
  }
}

initialize();

const profileSelect = document.getElementById('profileSelect');
const addProfileButton = document.getElementById('addProfile');
const printerSelect = document.getElementById('printerSelect');
const refreshButton = document.getElementById('refreshPrinters');
const portInput = document.getElementById('portInput');
const toolInput = document.getElementById('toolPath');
const selectToolButton = document.getElementById('selectTool');
const statusText = document.getElementById('statusText');
const titleElement = document.getElementById('appTitle');
const saveButton = document.getElementById('saveButton');
const messageBox = document.getElementById('message');
const activityList = document.getElementById('activityList');
const updateUrlInput = document.getElementById('updateUrl');
const pdfRotationCheckbox = document.getElementById('pdfRotation');
const checkUpdateButton = document.getElementById('checkUpdates');
const installUpdateButton = document.getElementById('installUpdate');
const updateStatusText = document.getElementById('updateStatus');
const corsTextarea = document.getElementById('corsOrigins');
const emailClientSelect = document.getElementById('emailClient');
const outlookPathInput = document.getElementById('outlookPath');
const selectOutlookButton = document.getElementById('selectOutlook');
const testMailButton = document.getElementById('testMail');
const profileIdHint = document.getElementById('profileIdHint');
const profileSaveButton = document.getElementById('profileSaveButton');
const profileDeleteButton = document.getElementById('profileDeleteButton');
const profileModal = document.getElementById('profileModal');
const newProfileNameInput = document.getElementById('newProfileName');
const newProfilePrinterSelect = document.getElementById('newProfilePrinter');
const confirmProfileCreateButton = document.getElementById('confirmProfileCreate');
const cancelProfileCreateButton = document.getElementById('cancelProfileCreate');

let availableProfiles = [];
let currentProfileId = null;

function showTab(name) {
  document.querySelectorAll('.tab').forEach((button) => {
    const active = button.dataset.tab === name;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.dataset.tab !== name);
  });
}

function setStatus(text) {
  statusText.textContent = `Status: ${text}`;
}

function setMessage(text, isError = false) {
  messageBox.textContent = text;
  messageBox.style.color = isError ? '#c62828' : '#2e7d32';
}

function setUpdateStatus(payload = {}) {
  if (!payload) {
    return;
  }
  updateStatusText.textContent = payload.message || '';
  const shouldEnableInstall = payload.status === 'downloaded';
  installUpdateButton.disabled = !shouldEnableInstall;
}

function formatTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleTimeString();
}

function createActivityItem(entry) {
  const li = document.createElement('li');
  li.className = `activity-item ${entry.level || 'info'}`;

  const time = document.createElement('time');
  time.textContent = formatTimestamp(entry.timestamp);

  const message = document.createElement('p');
  message.className = 'message';
  message.textContent = entry.message || '';

  li.appendChild(time);
  li.appendChild(message);
  return li;
}

function renderActivity(items = []) {
  activityList.innerHTML = '';
  items.forEach((entry) => {
    activityList.appendChild(createActivityItem(entry));
  });
}

function prependActivity(entry) {
  const element = createActivityItem(entry);
  activityList.insertBefore(element, activityList.firstChild);
  while (activityList.children.length > 50) {
    activityList.removeChild(activityList.lastChild);
  }
}

function populatePrinters(printers, selectedName) {
  printerSelect.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Bitte auswaehlen';
  printerSelect.appendChild(placeholder);

  printers.forEach((printer) => {
    const option = document.createElement('option');
    option.value = printer.name;
    option.textContent = printer.displayName || printer.name;
    if (printer.name === selectedName) {
      option.selected = true;
    }
    printerSelect.appendChild(option);
  });
}

async function loadPrinters(selected) {
  try {
    const printers = await window.printAPI.listPrinters();
    populatePrinters(printers, selected || printerSelect.value);
    setMessage('Druckerliste aktualisiert.');
  } catch (error) {
    console.error(error);
    setMessage('Drucker konnten nicht geladen werden.', true);
  }
}

function renderProfiles(list = [], selectedId) {
  profileSelect.innerHTML = '';
  list.forEach((profile) => {
    const option = document.createElement('option');
    option.value = profile.id;
    option.textContent = profile.name;
    option.selected = profile.id === selectedId;
    profileSelect.appendChild(option);
  });
  profileSelect.disabled = list.length === 0;
}

async function applyConfig(config = {}) {
  availableProfiles = config.profiles || availableProfiles;
  currentProfileId = config.activeProfileId || currentProfileId;

  if (availableProfiles.length > 0 && !currentProfileId) {
    currentProfileId = availableProfiles[0].id;
  }

  renderProfiles(availableProfiles, currentProfileId);
  if (profileSelect.value !== currentProfileId) {
    profileSelect.value = currentProfileId || '';
  }

  if (profileIdHint) {
    profileIdHint.textContent = currentProfileId
      ? `Profil-ID: ${currentProfileId}`
      : 'Profil-ID: -';
  }

  if (typeof config.status === 'string') {
    setStatus(config.status);
  }

  if (config.updateStatus) {
    setUpdateStatus(config.updateStatus);
  }

  if (config.version) {
    titleElement.textContent = `PrintServerV2 (v${config.version})`;
  }

  portInput.value = config.httpPort ?? portInput.value;
  toolInput.value = config.pdfToolPath || '';
  updateUrlInput.value = config.updateFeedUrl || '';
  corsTextarea.value = (config.corsOrigins || ['https://handelsleine.komoji.de/']).join('\n');
  pdfRotationCheckbox.checked = Boolean(config.pdfRotation);
  if (emailClientSelect) {
    emailClientSelect.value = config.emailClient || 'outlook';
  }
  if (outlookPathInput) {
    outlookPathInput.value = config.outlookPath || '';
  }
}

async function loadConfig() {
  const config = await window.printAPI.getConfig();
  await applyConfig(config);
  await loadPrinters(config.printerName);
}

function openProfileModal() {
  if (!Array.isArray(availableProfiles)) {
    availableProfiles = [];
  }
  newProfileNameInput.value = '';
  populateNewProfilePrinters();
  profileModal.classList.remove('hidden');
  newProfileNameInput.focus();
}

function closeProfileModal() {
  profileModal.classList.add('hidden');
}

function populateNewProfilePrinters() {
  newProfilePrinterSelect.innerHTML = '';
  const printers = Array.from(printerSelect.options).filter((option) => option.value);
  if (!printers.length) {
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Keine Drucker gefunden';
    newProfilePrinterSelect.appendChild(placeholder);
    newProfilePrinterSelect.disabled = true;
    return;
  }
  newProfilePrinterSelect.disabled = false;
  printers.forEach((option) => {
    const clone = document.createElement('option');
    clone.value = option.value;
    clone.textContent = option.textContent;
    newProfilePrinterSelect.appendChild(clone);
  });
  const currentPrinter = printerSelect.value;
  if (currentPrinter) {
    newProfilePrinterSelect.value = currentPrinter;
  }
}

async function saveConfig() {
  try {
    const payload = {
      httpPort: Number(portInput.value),
      pdfToolPath: toolInput.value,
      updateFeedUrl: updateUrlInput.value,
      emailClient: emailClientSelect.value || 'outlook',
      outlookPath: outlookPathInput.value,
      corsOrigins: corsTextarea.value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    };

    const config = await window.printAPI.saveConfig(payload);
    await applyConfig(config);
    setMessage('Konfiguration gespeichert.');
    setStatus('Globale Einstellungen aktualisiert.');
  } catch (error) {
    console.error(error);
    setMessage('Fehler beim Speichern.', true);
  }
}

async function saveProfile() {
  try {
    if (!currentProfileId) {
      setMessage('Bitte zuerst ein Profil waehlen.', true);
      return;
    }
    const payload = {
      profileId: currentProfileId,
      printerName: printerSelect.value,
      pdfRotation: Boolean(pdfRotationCheckbox.checked)
    };
    const config = await window.printAPI.saveProfile(payload);
    await applyConfig(config);
    setMessage('Profil gespeichert.');
  } catch (error) {
    console.error(error);
    setMessage('Profil konnte nicht gespeichert werden.', true);
  }
}

async function deleteProfile() {
  if (!currentProfileId) {
    setMessage('Kein Profil ausgewaehlt.', true);
    return;
  }

  const profile = availableProfiles.find((item) => item.id === currentProfileId);
  const label = profile?.name || currentProfileId;
  const confirmed = window.confirm(
    `Profil "${label}" wirklich loeschen? Dieser Vorgang kann nicht rueckgaengig gemacht werden.`
  );
  if (!confirmed) {
    return;
  }

  try {
    const config = await window.printAPI.deleteProfile(currentProfileId);
    await applyConfig(config);
    setMessage(`Profil "${label}" entfernt.`);
  } catch (error) {
    console.error(error);
    setMessage('Profil konnte nicht geloescht werden.', true);
  }
}
async function selectOutlook() {
  try {
    const result = await window.printAPI.selectOutlook();
    if (result?.error) {
      setMessage(result.error, true);
      return;
    }
    if (result?.path) {
      outlookPathInput.value = result.path;
      emailClientSelect.value = 'outlook';
      setMessage('Outlook-Pfad aktualisiert.');
    }
  } catch (error) {
    console.error(error);
    setMessage('Outlook konnte nicht ausgewaehlt werden.', true);
  }
}

async function testMailClient() {
  testMailButton.disabled = true;
  try {
    setMessage('Oeffne Outlook-Entwurf...');
    const result = await window.printAPI.testMail();
    if (!result?.ok) {
      setMessage(result?.error || 'E-Mail-Aufruf fehlgeschlagen.', true);
      return;
    }
    setMessage('Outlook-Entwurf geoeffnet. Nicht senden, wenn es nur ein Test war.');
  } catch (error) {
    console.error(error);
    setMessage('E-Mail-Aufruf fehlgeschlagen.', true);
  } finally {
    testMailButton.disabled = false;
  }
}

async function selectPdfTool() {
  const filePath = await window.printAPI.selectPdfTool();
  if (filePath) {
    toolInput.value = filePath;
    setMessage('PDFtoPrinter Pfad aktualisiert.');
  }
}

async function handleProfileChange(event) {
  const selectedId = event.target.value;
  if (!selectedId || selectedId === currentProfileId) {
    return;
  }

  try {
    const config = await window.printAPI.setActiveProfile(selectedId);
    await applyConfig(config);
    await loadPrinters(config.printerName);
    setMessage(`Profil "${config.activeProfileName || ''}" aktiviert.`);
  } catch (error) {
    console.error(error);
    setMessage('Profil konnte nicht aktiviert werden.', true);
    profileSelect.value = currentProfileId || '';
  }
}

async function handleProfileCreate() {
  populateNewProfilePrinters();
  openProfileModal();
}

async function confirmProfileCreate() {
  const name = newProfileNameInput.value.trim();
  const printer = newProfilePrinterSelect.value;

  if (!name) {
    setMessage('Profilname ist erforderlich.', true);
    newProfileNameInput.focus();
    return;
  }

  if (!printer) {
    setMessage('Bitte einen Drucker fuer das neue Profil waehlen.', true);
    newProfilePrinterSelect.focus();
    return;
  }

  try {
    const config = await window.printAPI.createProfile({
      name,
      settings: {
        printerName: printer,
        pdfRotation: Boolean(pdfRotationCheckbox.checked)
      }
    });
    closeProfileModal();
    await applyConfig(config);
    setMessage(`Profil "${config.activeProfileName}" erstellt.`);
  } catch (error) {
    console.error(error);
    setMessage('Profil konnte nicht erstellt werden.', true);
  }
}

window.addEventListener('DOMContentLoaded', async () => {
  try {
    await loadConfig();
    const entries = await window.printAPI.getActivity();
    renderActivity(entries);
  } catch (error) {
    console.error(error);
    setMessage('Fehler beim Laden der Konfiguration.', true);
  }

  document.querySelectorAll('.tab').forEach((button) => {
    button.addEventListener('click', () => showTab(button.dataset.tab));
  });
  refreshButton.addEventListener('click', () => loadPrinters());
  saveButton.addEventListener('click', () => saveConfig());
  profileSaveButton.addEventListener('click', () => saveProfile());
  profileDeleteButton.addEventListener('click', () => deleteProfile());
  selectToolButton.addEventListener('click', selectPdfTool);
  selectOutlookButton.addEventListener('click', selectOutlook);
  testMailButton.addEventListener('click', testMailClient);
  profileSelect.addEventListener('change', handleProfileChange);
  addProfileButton.addEventListener('click', handleProfileCreate);
  confirmProfileCreateButton.addEventListener('click', confirmProfileCreate);
  cancelProfileCreateButton.addEventListener('click', () => {
    closeProfileModal();
  });
  checkUpdateButton.addEventListener('click', () => {
    setUpdateStatus({ message: 'Suche nach Updates...' });
    window.printAPI.checkForUpdates();
  });
  installUpdateButton.addEventListener('click', () => window.printAPI.installUpdate());

  window.printAPI.onStatus((status) => setStatus(status));
  window.printAPI.onActivity((entry) => prependActivity(entry));
  window.printAPI.onUpdateStatus((payload) => setUpdateStatus(payload));
});

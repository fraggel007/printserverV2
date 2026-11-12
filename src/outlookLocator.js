const fs = require('fs');
const { execFileSync } = require('child_process');

const REGISTRY_KEYS = [
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\OUTLOOK.EXE',
  'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths\\OUTLOOK.EXE',
  'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\OUTLOOK.EXE'
];

const FALLBACK_PATHS = [
  'C:\\Program Files\\Microsoft Office\\root\\Office16\\OUTLOOK.EXE',
  'C:\\Program Files (x86)\\Microsoft Office\\root\\Office16\\OUTLOOK.EXE',
  'C:\\Program Files\\Microsoft Office\\Office16\\OUTLOOK.EXE',
  'C:\\Program Files (x86)\\Microsoft Office\\Office16\\OUTLOOK.EXE',
  'C:\\Program Files\\Microsoft Office\\root\\Office15\\OUTLOOK.EXE',
  'C:\\Program Files (x86)\\Microsoft Office\\root\\Office15\\OUTLOOK.EXE',
  'C:\\Program Files\\Microsoft Office\\Office15\\OUTLOOK.EXE',
  'C:\\Program Files (x86)\\Microsoft Office\\Office15\\OUTLOOK.EXE'
];

let cachedDiscovery;

function fileExists(candidate) {
  try {
    return Boolean(candidate) && fs.existsSync(candidate);
  } catch {
    return false;
  }
}

function queryRegistry(key) {
  try {
    const output = execFileSync('reg', ['query', key, '/ve'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const match = output.match(/REG_\w+\s+(.+)/i);
    return match ? match[1].trim() : null;
  } catch {
    return null;
  }
}

function discoverOutlookPath() {
  if (cachedDiscovery !== undefined) {
    return cachedDiscovery;
  }

  const fromRegistry = REGISTRY_KEYS.map(queryRegistry).find((candidate) => fileExists(candidate));
  cachedDiscovery = fromRegistry || FALLBACK_PATHS.find((candidate) => fileExists(candidate)) || null;
  return cachedDiscovery;
}

function resolveOutlookPath(userPreference) {
  if (fileExists(userPreference)) {
    return userPreference;
  }
  return discoverOutlookPath();
}

module.exports = {
  resolveOutlookPath,
  discoverOutlookPath
};

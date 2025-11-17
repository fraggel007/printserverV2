const fs = require('fs');
const path = require('path');
const { app } = require('electron');

function fileExists(candidate) {
  try {
    return candidate && fs.existsSync(candidate);
  } catch {
    return false;
  }
}

function getBundledPath() {
  const candidates = [
    path.join(process.resourcesPath, 'bin', 'PDFtoPrinter.exe'),
    path.join(app.getAppPath(), 'bin', 'PDFtoPrinter.exe'),
    path.join(__dirname, '..', 'bin', 'PDFtoPrinter.exe')
  ];

  return candidates.find(fileExists) || null;
}

function resolvePdfToolPath(userPreference) {
  if (fileExists(userPreference)) {
    return userPreference;
  }

  return getBundledPath();
}

module.exports = {
  resolvePdfToolPath
};

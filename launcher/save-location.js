const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Resolve the folder Song Maker should open for its native Save dialog.
 * Windows often redirects Music into OneDrive, so prefer that folder when it
 * exists; otherwise use the regular Music folder in the user's home.
 */
function musicDirectory(options = {}) {
  const home = options.home || os.homedir();
  const platform = options.platform || process.platform;
  const exists = options.exists || fs.existsSync;

  const oneDriveMusic = path.join(home, 'OneDrive', 'Music');
  if (platform === 'win32' && exists(oneDriveMusic)) {
    return oneDriveMusic;
  }
  return path.join(home, 'Music');
}

module.exports = { musicDirectory };

// iPhone: Kurzbefehle-Aktion „Erneuerung melden“ (native/RenewIntent.swift). App Intents müssen im App-Ziel selbst liegen
// (Metadaten-Auszug läuft nur dort, nicht in Pods) → Datei ins App-Verzeichnis kopieren und im Xcode-Projekt eintragen.
const fs = require('fs');
const path = require('path');
const { withXcodeProject, IOSConfig } = require('expo/config-plugins');

const FILE = 'RenewIntent.swift';

module.exports = function withRenewIntent(config) {
  return withXcodeProject(config, (c) => {
    const { projectRoot, platformProjectRoot, projectName } = c.modRequest;
    fs.copyFileSync(path.join(projectRoot, 'native', FILE), path.join(platformProjectRoot, projectName, FILE));
    const project = c.modResults;
    if (!project.hasFile(`${projectName}/${FILE}`))
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${projectName}/${FILE}`, groupName: projectName, project });
    return c;
  });
};

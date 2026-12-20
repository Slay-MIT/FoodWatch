// Bundles the on-device food models into the iOS app.
//
// The model files are not in git. CI downloads them from GitHub releases
// (checking each sha256) into assets/models/ before `expo prebuild`: the food
// VLM + its vision part (models-v1, about 230 MB) and the dish classifier,
// converted to Core ML in CI from models-v2 (dish_classifier.mlmodel, ~41 MB).
// This plugin copies them into the generated iOS project and adds them to the
// app target's "Copy Bundle Resources", so they end up in the root of
// FoodWatch.app (src/lib/ml/runner.ts and modules/dish-classifier find them).
//
// Locally (or in Expo Go) the files are usually absent: the plugin then warns
// and skips, and the app falls back to manual entry for photos.
const fs = require('fs');
const path = require('path');
const { IOSConfig, withXcodeProject } = require('expo/config-plugins');

// The VLM and its vision part only work together; the dish classifier works on its own.
const GROUPS = [
  ['foodwatch-vlm-q4_k_m.gguf', 'mmproj-foodwatch-vlm-q8_0.gguf'],
  ['dish_classifier.mlmodel'],
];

function withBundledModels(config, { source = 'assets/models' } = {}) {
  return withXcodeProject(config, (cfg) => {
    const root = cfg.modRequest.projectRoot;
    const iosRoot = cfg.modRequest.platformProjectRoot;
    const projectName = cfg.modRequest.projectName;
    const files = [];
    for (const group of GROUPS) {
      const missing = group.filter((f) => !fs.existsSync(path.join(root, source, f)));
      if (missing.length) console.warn(`[withBundledModels] Not bundling ${group.join(' + ')}; missing in ${source}/: ${missing.join(', ')}`);
      else files.push(...group);
    }
    if (!files.length) return cfg;
    const destDir = path.join(iosRoot, projectName, 'models');
    fs.mkdirSync(destDir, { recursive: true });
    for (const f of files) {
      fs.copyFileSync(path.join(root, source, f), path.join(destDir, f));
      const filepath = path.join(projectName, 'models', f);
      if (!cfg.modResults.hasFile(filepath)) {
        IOSConfig.XcodeUtils.addResourceFileToGroup({
          filepath,
          groupName: projectName,
          isBuildFile: true,
          project: cfg.modResults,
        });
      }
    }
    return cfg;
  });
}

module.exports = withBundledModels;

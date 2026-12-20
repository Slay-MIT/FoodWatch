// Bundles the on-device food models into the iOS app.
//
// The model files (about 270 MB) are not in git. CI downloads them from the
// GitHub release `models-v1` into assets/models/ (checking each sha256) before
// `expo prebuild`; this plugin then copies them into the generated iOS project
// and adds them to the app target's "Copy Bundle Resources", so they end up in
// the root of FoodWatch.app, where src/lib/ml/runner.ts finds them via
// Paths.bundle.
//
// Locally (or in Expo Go) the files are usually absent: the plugin then warns
// and skips, and the app falls back to manual entry for photos.
const fs = require('fs');
const path = require('path');
const { IOSConfig, withXcodeProject } = require('expo/config-plugins');

const FILES = [
  'foodwatch-vlm-q4_k_m.gguf',
  'mmproj-foodwatch-vlm-q8_0.gguf',
  'dish_classifier_fp16.onnx',
  'classes.json',
];

function withBundledModels(config, { source = 'assets/models' } = {}) {
  return withXcodeProject(config, (cfg) => {
    const root = cfg.modRequest.projectRoot;
    const iosRoot = cfg.modRequest.platformProjectRoot;
    const projectName = cfg.modRequest.projectName;
    const present = FILES.filter((f) => fs.existsSync(path.join(root, source, f)));
    if (present.length !== FILES.length) {
      const missing = FILES.filter((f) => !present.includes(f));
      console.warn(`[withBundledModels] Not bundling food models; missing in ${source}/: ${missing.join(', ')}`);
      return cfg;
    }
    const destDir = path.join(iosRoot, projectName, 'models');
    fs.mkdirSync(destDir, { recursive: true });
    for (const f of FILES) {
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

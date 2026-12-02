/**
 * The app's minimum iOS version, set in the three places it lives.
 *
 * WHY 16.0 (Expo SDK 55 defaults to 15.1). expo-router 55.0.18 -- the newest
 * SDK 55 release -- sets `UIAction.subtitle` without an availability check
 * (ios/LinkPreview/LinkPreviewNativeActionView.swift:141), and Xcode 27.2's SDK
 * marks that API iOS 16+. Compiling for 15.1 is therefore a hard error. SDK 56
 * moves the floor to 16.4 anyway; nothing here runs on iOS 15. See the
 * iteration-3 Decisions Log (2026-12-02).
 *
 * WHERE IT LIVES, and why all three:
 *   1. ios/Podfile.properties.json `ios.deploymentTarget` -- the Podfile's
 *      `platform :ios` line reads it;
 *   2. the app target's IPHONEOS_DEPLOYMENT_TARGET in the Xcode project;
 *   3. every CocoaPods target. Xcode 27.2 also REFUSES any target below 15.0,
 *      and some pods' resource bundles still declare 9.0 (SDWebImage), 12.4
 *      (RNSVG filters) and 13.4 (AsyncStorage). `react_native_post_install`
 *      leaves those alone, so the Podfile hook below raises them. It only
 *      raises: a pod asking for more keeps it.
 *
 * WHY A PLUGIN. ios/ is generated (`npx expo prebuild --clean`) and gitignored;
 * a hand edit would vanish on the next prebuild.
 */
const { withPodfile, withPodfileProperties, withXcodeProject } = require('expo/config-plugins');

const MINIMUM = '16.0';
const MARKER = '# withIosDeploymentTarget';

const SNIPPET = `
    ${MARKER}
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |build_config|
        current = build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if current.nil? || Gem::Version.new(current) < Gem::Version.new('${MINIMUM}')
          build_config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '${MINIMUM}'
        end
      end
    end
`;

function withPodsHook(config) {
  return withPodfile(config, (cfg) => {
    const contents = cfg.modResults.contents;
    if (contents.includes(MARKER)) return cfg;
    const hook = 'post_install do |installer|';
    if (!contents.includes(hook)) {
      throw new Error('withIosDeploymentTarget: no post_install hook in the Podfile');
    }
    cfg.modResults.contents = contents.replace(hook, `${hook}${SNIPPET}`);
    return cfg;
  });
}

function withPodfileMinimum(config) {
  return withPodfileProperties(config, (cfg) => {
    cfg.modResults['ios.deploymentTarget'] = MINIMUM;
    return cfg;
  });
}

function withAppTargetMinimum(config) {
  return withXcodeProject(config, (cfg) => {
    const configurations = cfg.modResults.pbxXCBuildConfigurationSection();
    for (const key of Object.keys(configurations)) {
      const settings = configurations[key].buildSettings;
      if (settings && settings.IPHONEOS_DEPLOYMENT_TARGET !== undefined) {
        settings.IPHONEOS_DEPLOYMENT_TARGET = MINIMUM;
      }
    }
    return cfg;
  });
}

module.exports = function withIosDeploymentTarget(config) {
  return withPodsHook(withPodfileMinimum(withAppTargetMinimum(config)));
};

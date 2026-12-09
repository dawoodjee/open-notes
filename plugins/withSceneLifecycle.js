/**
 * Adopt UIKit's scene lifecycle, which iOS 27 requires.
 *
 * WHY. An app built with the iOS 27 SDK that still creates its window in
 * `application(_:didFinishLaunchingWithOptions:)` is killed at launch on
 * iOS 27: EXC_BREAKPOINT in
 * `_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`, before any
 * JS runs. Xcode 27.2 is the only Xcode here, and Expo SDK 55's template has
 * no scene support (Expo ships `ExpoAppSceneDelegate` from SDK 57.0.23 and
 * makes it the default in SDK 58 -- delete this plugin on that upgrade). See
 * the iteration-3 Decisions Log (2026-12-08). iOS 26 only warns, which is why
 * the 26.5 simulators never showed it.
 *
 * WHAT. Three edits, each failing loudly if the template it expects drifts:
 *   1. Info.plist declares one scene, run by `SceneDelegate`;
 *   2. SceneDelegate.swift is written and added to the app target. It makes
 *      the window and starts React Native in it, using the factory the
 *      AppDelegate already built;
 *   3. AppDelegate stops making its own window.
 *
 * THE PART THAT IS EASY TO MISS: links. Under scenes, iOS stops calling
 * `application(_:open:options:)`. A link that cold-starts the app arrives in
 * the scene's connection options, and one that arrives while it runs comes to
 * `scene(_:openURLContexts:)`. Both are routed back into the AppDelegate's
 * existing handler (Expo's subscribers + RCTLinkingManager), and the cold-start
 * one also goes in as `launchOptions[.url]`, which is exactly what
 * RCTLinkingManager's getInitialURL reads. Without that, opening the sign-in
 * email with the app closed would land signed out.
 *
 * WHY A PLUGIN. ios/ is generated and gitignored; a hand edit would vanish on
 * the next `expo prebuild --clean`.
 */
const fs = require('fs');
const path = require('path');
const { IOSConfig, withAppDelegate, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

const SCENE_DELEGATE = `import UIKit
import React

/// Written by plugins/withSceneLifecycle.js -- edit it there, not here.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
          let appDelegate = UIApplication.shared.delegate as? AppDelegate,
          let factory = appDelegate.reactNativeFactory else {
      return
    }

    // A link that launched the app: RCTLinkingManager.getInitialURL reads
    // launchOptions[.url], and Expo's linking registry learns it through the
    // AppDelegate's open-URL handler.
    var launchOptions: [UIApplication.LaunchOptionsKey: Any] = [:]
    if let url = connectionOptions.urlContexts.first?.url {
      launchOptions[.url] = url
      _ = appDelegate.application(UIApplication.shared, open: url, options: [:])
    }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    // Some libraries look for the window on the app delegate.
    appDelegate.window = window
    factory.startReactNative(withModuleName: "main", in: window, launchOptions: launchOptions)

    if let activity = connectionOptions.userActivities.first {
      self.scene(scene, continue: activity)
    }
  }

  // A link that arrives while the app is running.
  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    guard let url = URLContexts.first?.url,
          let appDelegate = UIApplication.shared.delegate as? AppDelegate else {
      return
    }
    _ = appDelegate.application(UIApplication.shared, open: url, options: [:])
  }

  // Universal links (none today), routed the same way for completeness.
  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    guard let appDelegate = UIApplication.shared.delegate as? AppDelegate else {
      return
    }
    _ = appDelegate.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }
}
`;

// The template's window creation, which the scene delegate now owns.
const APP_DELEGATE_WINDOW = `#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif
`;
const APP_DELEGATE_MARKER = '// withSceneLifecycle: the window is made by SceneDelegate';

function withSceneManifest(config) {
  return withInfoPlist(config, (cfg) => {
    cfg.modResults.UIApplicationSceneManifest = {
      // One window. iPad Split View and Slide Over still work; this only
      // stops a second Notes window.
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    };
    return cfg;
  });
}

function withSceneDelegateFile(config) {
  return withXcodeProject(config, (cfg) => {
    const projectName = cfg.modRequest.projectName;
    const file = path.join(cfg.modRequest.platformProjectRoot, projectName, 'SceneDelegate.swift');
    fs.writeFileSync(file, SCENE_DELEGATE);
    const filepath = `${projectName}/SceneDelegate.swift`;
    if (!cfg.modResults.hasFile(filepath)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath,
        groupName: projectName,
        project: cfg.modResults,
      });
    }
    return cfg;
  });
}

function withAppDelegateWithoutWindow(config) {
  return withAppDelegate(config, (cfg) => {
    const contents = cfg.modResults.contents;
    if (contents.includes(APP_DELEGATE_MARKER)) return cfg;
    if (cfg.modResults.language !== 'swift' || !contents.includes(APP_DELEGATE_WINDOW)) {
      throw new Error(
        "withSceneLifecycle: AppDelegate.swift no longer has the template's window block; " +
          'the Expo template changed -- check whether it now adopts scenes itself'
      );
    }
    cfg.modResults.contents = contents.replace(APP_DELEGATE_WINDOW, `    ${APP_DELEGATE_MARKER}\n`);
    return cfg;
  });
}

module.exports = function withSceneLifecycle(config) {
  return withAppDelegateWithoutWindow(withSceneDelegateFile(withSceneManifest(config)));
};

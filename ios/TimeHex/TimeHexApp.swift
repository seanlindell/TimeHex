//
//  TimeHexApp.swift
//  TimeHex
//
//  Created by Sean Lindell on 7/11/26.
//

import SwiftUI
import UIKit

@main
struct TimeHexApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
        }
        .onChange(of: scenePhase) { _, phase in
            // Leaving the app is when the background poll's clock should
            // start, not whenever the last in-app sync happened to be.
            if phase == .background {
                FlowRefreshTask.reconcile()
            }
        }
    }
}

/// Registers the background poll's handler, and starts listening for the push
/// tokens ActivityKit hands out.
///
/// A UIKit delegate rather than SwiftUI's `.backgroundTask` scene modifier: the
/// modifier registers after launch when the app is started in the background —
/// by a widget button, a Siri phrase or a Live Activity tap, which is every
/// path a `LiveActivityIntent` takes — and iOS 18.4 aborts such a launch with
/// "All launch handlers must be registered before application finishes
/// launching". `didFinishLaunching` is early enough on every path.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _: UIApplication,
        didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        FlowRefreshTask.register()
        FlowPushRegistrar.shared.observe()
        return true
    }
}

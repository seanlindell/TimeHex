//
//  TimeHexShortcuts.swift
//  TimeHex
//

import AppIntents

/// The phrases Siri accepts without the user building a shortcut first, and the
/// actions offered on the Action Button.
///
/// Lives in the app target only: `AppShortcutsProvider` is a per-app
/// declaration, and the intents themselves are compiled into the widget
/// extension too. Every phrase has to contain `\(.applicationName)` — the
/// system rejects a provider whose phrases don't name the app.
struct TimeHexShortcuts: AppShortcutsProvider {
    /// The closest tile color to the app's green tint — `ShortcutTileColor` has
    /// no plain green, and lime is the nearest of the fifteen it does offer.
    static let shortcutTileColor = ShortcutTileColor.lime

    @AppShortcutsBuilder
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartFlowIntent(),
            phrases: [
                "Start a \(\.$bucket) flow in \(.applicationName)",
                "Start \(\.$bucket) in \(.applicationName)",
                "Track \(\.$bucket) with \(.applicationName)",
            ],
            shortTitle: "Start Flow",
            systemImageName: "play.circle.fill"
        )

        AppShortcut(
            intent: StopFlowIntent(),
            phrases: [
                "Stop my \(.applicationName) flow",
                "Stop tracking in \(.applicationName)",
            ],
            shortTitle: "Stop Flow",
            systemImageName: "stop.circle.fill"
        )

        AppShortcut(
            intent: CurrentFlowIntent(),
            phrases: [
                "What am I tracking in \(.applicationName)",
                "What's running in \(.applicationName)",
            ],
            shortTitle: "Current Flow",
            systemImageName: "timer"
        )

        AppShortcut(
            intent: RefreshFlowIntent(),
            phrases: [
                "Refresh my \(.applicationName) flow",
                "Sync \(.applicationName)",
            ],
            shortTitle: "Refresh Flow",
            systemImageName: "arrow.clockwise.circle.fill"
        )
    }

    /// Re-asks `BucketEntityQuery` for its suggested buckets.
    ///
    /// Required, not an optimization: a phrase with a parameter in it is only
    /// offered once the system has a snapshot of that parameter's possible
    /// values, and it takes that snapshot when asked to. Without this call
    /// "Start Flow" is missing from the Shortcuts app entirely while the two
    /// parameterless actions show up fine — which is exactly what a first run
    /// on the simulator did.
    ///
    /// Called whenever the bucket list is (re)loaded, since a bucket created on
    /// the web should become sayable without reinstalling the app.
    static func refreshParameters() {
        updateAppShortcutParameters()
    }
}

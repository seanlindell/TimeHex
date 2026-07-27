//
//  TimezoneMismatchPrompt.swift
//  TimeHex
//

import SwiftUI

/// Alert shown when the device's timezone differs from the account's.
///
/// The iOS counterpart to the web's `TimezoneMismatchPrompt.vue`, with the same
/// two choices and the same "ask once per device zone" rule. Unlike the web it
/// does not reload the app afterwards — `AccountTimeZoneStore` is observable, so
/// dependent views recompute on their own.
struct TimezoneMismatchPrompt: ViewModifier {
    @Bindable var store: AccountTimeZoneStore
    let client: APIClient

    @State private var updateFailed = false

    func body(content: Content) -> some View {
        content
            .alert("Update your timezone?", isPresented: isPresented) {
                Button("Keep current", role: .cancel) {
                    store.dismissMismatch()
                }
                Button("Update timezone") {
                    Task {
                        updateFailed = await store.adoptDeviceTimeZone(using: client) == false
                    }
                }
            } message: {
                message
            }
            .alert("Couldn't update timezone", isPresented: $updateFailed) {
                Button("OK", role: .cancel) {}
            } message: {
                Text("Your saved timezone is unchanged. Please try again.")
            }
    }

    private var isPresented: Binding<Bool> {
        Binding(
            get: { store.isPromptingForMismatch },
            // Any dismissal that isn't the explicit "Update" action counts as
            // declining, so a swipe-away doesn't re-prompt on the next launch.
            set: {
                if !$0, store.isPromptingForMismatch {
                    store.dismissMismatch()
                }
            }
        )
    }

    private var message: Text {
        Text(
            "This device's timezone is \(store.deviceTimeZoneName), but your saved timezone is "
                + "\(store.accountTimeZoneName ?? "not set"). Update your saved timezone to \(store.deviceTimeZoneName)?"
        )
    }
}

extension View {
    /// Attaches the account-vs-device timezone prompt.
    func timezoneMismatchPrompt(store: AccountTimeZoneStore, client: APIClient) -> some View {
        modifier(TimezoneMismatchPrompt(store: store, client: client))
    }
}

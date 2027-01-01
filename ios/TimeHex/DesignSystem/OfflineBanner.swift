//
//  OfflineBanner.swift
//  TimeHex
//

import SwiftUI

/// Says the app can't reach TimeHex, and what that means for what's on screen.
///
/// Deliberately a banner rather than an alert or an empty state: the data
/// underneath is still the last good copy and worth reading, so the offline
/// state should annotate it, not replace it. Writes are refused while it's up —
/// there is no queue until Phase 8 — so the copy says so rather than letting a
/// disabled Stop button go unexplained.
struct OfflineBanner: View {
    /// False once the screen has data on it, so a cold launch with no
    /// connection doesn't promise a "last loaded" copy that doesn't exist.
    var hasCachedData: Bool

    var body: some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text("You're offline")
                    .font(Theme.Typography.subheadlineStrong)
                Text(detail)
                    .font(Theme.Typography.footnote)
                    .foregroundStyle(Theme.Colors.muted)
            }
        } icon: {
            Image(systemName: "wifi.slash")
                .foregroundStyle(Theme.Colors.warning)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private var detail: String {
        hasCachedData
            ? "Showing what TimeHex loaded last. Changes can't be saved until you reconnect."
            : "TimeHex will load your day as soon as you're back online."
    }
}

/// The counterpart for a load that failed while the device *was* online — a
/// server problem rather than a connectivity one.
struct LoadErrorBanner: View {
    let error: APIError
    var retry: () async -> Void

    var body: some View {
        HStack(alignment: .top, spacing: Theme.Metrics.rowSpacing) {
            Image(systemName: "exclamationmark.triangle")
                .foregroundStyle(Theme.Colors.warning)

            Text(error.userMessage)
                .font(Theme.Typography.footnote)
                .foregroundStyle(Theme.Colors.muted)

            Spacer(minLength: 8)

            Button("Retry") {
                Task { await retry() }
            }
            .font(Theme.Typography.footnoteStrong)
        }
        .padding(.vertical, 4)
    }
}

#Preview("Banners") {
    List {
        OfflineBanner(hasCachedData: true)
        OfflineBanner(hasCachedData: false)
        LoadErrorBanner(error: .http(status: 500, body: nil), retry: {})
    }
}

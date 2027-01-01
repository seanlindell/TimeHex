//
//  LegalLinks.swift
//  TimeHex
//

import SwiftUI

/// Hosted legal pages opened from the app (#401).
///
/// Always points at `timehex.net` — even when the app talks to a self-hosted
/// server or a local development server — because that policy is the one that
/// covers the app. The `?app=1` query opens the header-free view so nothing
/// reachable from inside the app leads to pricing or checkout.
nonisolated enum LegalURLs {
    static let privacyPolicy = URL(string: "https://timehex.net/privacy?app=1")!
    static let termsOfService = URL(string: "https://timehex.net/terms?app=1")!
}

/// Settings rows linking to the privacy policy and terms of service.
///
/// Uses SwiftUI `Link` so VoiceOver reads each row as a link.
struct LegalSettingsSection: View {
    var body: some View {
        Section(heading: "Legal") {
            legalRow(
                title: "Privacy Policy",
                systemImage: "hand.raised",
                destination: LegalURLs.privacyPolicy
            )
            legalRow(
                title: "Terms of Service",
                systemImage: "doc.text",
                destination: LegalURLs.termsOfService
            )
        }
    }

    private func legalRow(title: String, systemImage: String, destination: URL) -> some View {
        Link(destination: destination) {
            HStack {
                Label {
                    Text(title)
                        .foregroundStyle(Theme.Colors.highlighted)
                } icon: {
                    Image(systemName: systemImage)
                        .foregroundStyle(Theme.Colors.primary)
                }
                Spacer()
                Image(systemName: "arrow.up.right")
                    .font(Theme.Typography.footnoteStrong)
                    .foregroundStyle(Theme.Colors.muted)
                    .accessibilityHidden(true)
            }
        }
    }
}

/// Compact Privacy Policy and Terms of Service links for the auth screens.
///
/// Uses separate SwiftUI `Link` controls (not inline markdown inside one
/// `Text`) so VoiceOver focuses each item individually and announces it as a
/// link. Stacks vertically at large Dynamic Type sizes via `ViewThatFits`.
struct LegalLinksFooter: View {
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) {
                privacyLink
                Text("·")
                    .foregroundStyle(Theme.Colors.muted)
                    .accessibilityHidden(true)
                termsLink
            }
            VStack(spacing: 8) {
                privacyLink
                termsLink
            }
        }
        .font(Theme.Typography.footnote)
        .tint(Theme.Colors.primary)
    }

    private var privacyLink: some View {
        Link("Privacy Policy", destination: LegalURLs.privacyPolicy)
            .padding(.vertical, 4)
    }

    private var termsLink: some View {
        Link("Terms of Service", destination: LegalURLs.termsOfService)
            .padding(.vertical, 4)
    }
}

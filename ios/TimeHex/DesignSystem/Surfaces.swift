//
//  Surfaces.swift
//  TimeHex
//

import SwiftUI
import UIKit

extension View {
    /// The one card style: a panel on the shell.
    func panel(padding: CGFloat = Theme.Metrics.contentPadding) -> some View {
        self.padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.Colors.panel, in: .rect(cornerRadius: Theme.Metrics.cornerRadius))
    }

    /// The theme's page behind a list, and its panel behind each row. A row that
    /// sets a background of its own keeps it.
    fileprivate func themedList() -> some View {
        scrollContentBackground(.hidden)
            .background(Theme.Colors.shell)
            .font(Theme.Typography.body)
            .foregroundStyle(Theme.Colors.text)
    }

    /// Everything that is set once for the whole app: the theme, its accent and its typeface.
    func themed(_ palette: Palette = .emerald) -> some View {
        environment(\.palette, palette)
            .tint(Theme.Colors.primary)
            .font(Theme.Typography.body)
    }
}

/// A `Form` in the theme's colors.
struct ThemedForm<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        Form {
            Group { content }
                .listRowBackground(Theme.Colors.panel)
        }
        .themedList()
    }
}

/// A `List` in the theme's colors.
struct ThemedList<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        List {
            Group { content }
                .listRowBackground(Theme.Colors.panel)
        }
        .themedList()
    }
}

/// A section's heading in a list of panels.
struct SectionHeading<Trailing: View>: View {
    let title: LocalizedStringKey
    @ViewBuilder var trailing: Trailing

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title)
                .font(Theme.Typography.sectionTitle)
                .foregroundStyle(Theme.Colors.highlighted)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 8)
            trailing
                .font(Theme.Typography.duration)
                .foregroundStyle(Theme.Colors.muted)
        }
        .textCase(nil)
    }
}

/// The explanation under a section.
struct SectionFooter<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 4) { content }
            .font(Theme.Typography.footnote)
            .foregroundStyle(Theme.Colors.muted)
    }
}

extension SectionHeading where Trailing == EmptyView {
    init(title: LocalizedStringKey) {
        self.init(title: title) { EmptyView() }
    }
}

/// The app's own buttons. The label is the fill's partner in the theme
/// (`onPrimary`, `onError`), which a system style can't know.
struct ThemedButtonStyle: ButtonStyle {
    enum Kind { case primary, danger, quiet, quietDanger }

    var kind: Kind = .primary
    var isLarge = false

    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(isLarge ? Theme.Typography.headline : Theme.Typography.subheadlineStrong)
            .foregroundStyle(foreground)
            .tint(foreground)
            .padding(.horizontal, 14)
            .padding(.vertical, isLarge ? 14 : 11)
            .frame(minHeight: isLarge ? 50 : 44)
            .background(background, in: .rect(cornerRadius: Theme.Metrics.controlRadius))
            .contentShape(.rect(cornerRadius: Theme.Metrics.controlRadius))
            .opacity(isEnabled ? (configuration.isPressed ? 0.75 : 1) : 0.45)
    }

    private var foreground: Color {
        switch kind {
        case .primary: Theme.Colors.onPrimary
        case .danger: Theme.Colors.onError
        case .quiet: Theme.Colors.highlighted
        case .quietDanger: Theme.Colors.error
        }
    }

    private var background: Color {
        switch kind {
        case .primary: Theme.Colors.primary
        case .danger: Theme.Colors.error
        case .quiet, .quietDanger: Theme.Colors.inset.opacity(0.6)
        }
    }
}

extension ButtonStyle where Self == ThemedButtonStyle {
    static func themed(_ kind: ThemedButtonStyle.Kind = .primary, isLarge: Bool = false) -> ThemedButtonStyle {
        ThemedButtonStyle(kind: kind, isLarge: isLarge)
    }
}

/// A text field outside a form: sign-in, signup and email verification.
struct ThemedFieldStyle: TextFieldStyle {
    // swiftlint:disable:next identifier_name
    func _body(configuration: TextField<Self._Label>) -> some View {
        configuration
            .font(Theme.Typography.body)
            .padding(.horizontal, 14)
            .frame(minHeight: 50)
            .background(Theme.Colors.panel, in: .rect(cornerRadius: Theme.Metrics.controlRadius))
            .overlay(
                RoundedRectangle(cornerRadius: Theme.Metrics.controlRadius)
                    .strokeBorder(Theme.Colors.border, lineWidth: 1)
            )
    }
}

extension TextFieldStyle where Self == ThemedFieldStyle {
    static var themed: ThemedFieldStyle {
        ThemedFieldStyle()
    }
}

/// The mark and the name, on the screens before a person is signed in.
struct BrandHeader: View {
    let title: LocalizedStringKey
    let subtitle: LocalizedStringKey

    var body: some View {
        VStack(spacing: 10) {
            Hexagon()
                .stroke(Theme.Colors.primary, style: StrokeStyle(lineWidth: 8, lineJoin: .round))
                .frame(width: 64, height: 68)
                .padding(.bottom, 6)
                .accessibilityHidden(true)
            Text(title)
                .font(Theme.Typography.manrope(34, .heavy, relativeTo: .largeTitle))
                .tracking(-1.2)
                .foregroundStyle(Theme.Colors.highlighted)
                .accessibilityAddTraits(.isHeader)
            Text(subtitle)
                .font(Theme.Typography.subheadline)
                .foregroundStyle(Theme.Colors.muted)
        }
        .multilineTextAlignment(.center)
    }
}

/// The navigation bar is UIKit's: it takes the typeface here, and its colors
/// from the traits the palette travels in.
@MainActor
enum NavigationBarType {
    static func install() {
        func font(_ size: CGFloat, _ weight: ManropeWeight, _ style: UIFont.TextStyle, limit: CGFloat) -> UIFont? {
            UIFont(name: weight.rawValue, size: size).map {
                UIFontMetrics(forTextStyle: style).scaledFont(for: $0, maximumPointSize: limit)
            }
        }
        let bar = UINavigationBar.appearance()
        if let large = font(33, .heavy, .largeTitle, limit: 48) {
            bar.largeTitleTextAttributes = [.font: large, .kern: -1.0]
        }
        if let inline = font(17, .bold, .headline, limit: 24) {
            bar.titleTextAttributes = [.font: inline]
        }
    }
}

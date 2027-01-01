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
            .background(WindowPalette(palette: palette))
            .tint(Theme.Colors.primary)
            .font(Theme.Typography.body)
    }
}

/// Hands the palette to the window. A sheet is presented by the window, not by
/// the view that asked for it, so it finds no palette in the view tree.
struct WindowPalette: UIViewRepresentable {
    let palette: Palette

    func makeUIView(context _: Context) -> Carrier {
        Carrier(palette: palette)
    }

    func updateUIView(_ view: Carrier, context _: Context) {
        view.palette = palette
    }

    final class Carrier: UIView {
        var palette: Palette {
            didSet { apply() }
        }

        init(palette: Palette) {
            self.palette = palette
            super.init(frame: .zero)
            isUserInteractionEnabled = false
        }

        @available(*, unavailable)
        required init?(coder _: NSCoder) {
            fatalError("Not made from a storyboard")
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            apply()
        }

        private func apply() {
            window?.traitOverrides[PaletteTrait.self] = palette
        }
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
    enum Kind { case primary, danger, quiet, quietDanger, raised }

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
        case .quiet, .raised: Theme.Colors.highlighted
        case .quietDanger: Theme.Colors.error
        }
    }

    private var background: Color {
        switch kind {
        case .primary: Theme.Colors.primary
        case .danger: Theme.Colors.error
        case .quiet, .quietDanger: Theme.Colors.inset.opacity(0.6)
        // On a bucket's tint, where a grey fill looks disabled.
        case .raised: Theme.Colors.panel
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
            bar.largeTitleTextAttributes = [.font: large, .kern: -1.0, .foregroundColor: UIColor(Theme.Colors.highlighted)]
        }
        if let inline = font(17, .bold, .headline, limit: 24) {
            bar.titleTextAttributes = [.font: inline, .foregroundColor: UIColor(Theme.Colors.highlighted)]
        }
    }
}

extension Section where Parent == SectionHeading<EmptyView>, Content: View, Footer == EmptyView {
    /// `Section("Title")` with the app's own heading.
    init(heading: LocalizedStringKey, @ViewBuilder content: () -> Content) {
        self.init(content: content) { SectionHeading(title: heading) }
    }
}

/// A row that opens a screen: its icon in the accent, its words in the text color.
struct ThemedLabel: View {
    let title: LocalizedStringKey
    let systemImage: String

    var body: some View {
        Label {
            Text(title)
        } icon: {
            Image(systemName: systemImage).foregroundStyle(Theme.Colors.primary)
        }
    }
}

//
//  GoogleSignInButton.swift
//  TimeHex
//

import SwiftUI

/// "Continue with Google" as Google's branding guidelines draw it: its logo,
/// its typeface and its colors, which no theme changes.
/// https://developers.google.com/identity/branding-guidelines
struct GoogleSignInButton: View {
    static let fontName = "GoogleSans-Medium"

    let action: () -> Void

    /// Google's iOS button is 14pt text, a 20pt logo and a 12pt gap. All three
    /// grow together, to the size of the buttons around it and with the text size.
    @ScaledMetric(relativeTo: .body) private var textSize: CGFloat = 16

    var body: some View {
        Button(action: action) {
            HStack(spacing: textSize * 12 / 14) {
                Image(.googleLogo)
                    .resizable()
                    .interpolation(.high)
                    .frame(width: textSize * 20 / 14, height: textSize * 20 / 14)
                    .accessibilityHidden(true)
                Text("Continue with Google")
                    .font(.custom(Self.fontName, fixedSize: textSize))
            }
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(GoogleButtonStyle())
    }
}

private struct GoogleButtonStyle: ButtonStyle {
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let isDark = colorScheme == .dark
        let shape = RoundedRectangle(cornerRadius: Theme.Metrics.controlRadius)

        configuration.label
            .foregroundStyle(Color(UIColor(hex: isDark ? 0xE3E3E3 : 0x1F1F1F)))
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(minHeight: 50)
            .background(Color(UIColor(hex: isDark ? 0x131314 : 0xFFFFFF)), in: shape)
            .overlay(shape.strokeBorder(Color(UIColor(hex: isDark ? 0x8E918F : 0x747775)), lineWidth: 1))
            .contentShape(shape)
            .opacity(isEnabled ? (configuration.isPressed ? 0.75 : 1) : 0.45)
    }
}

#Preview {
    VStack {
        GoogleSignInButton {}
        GoogleSignInButton {}.environment(\.colorScheme, .dark)
        GoogleSignInButton {}.disabled(true)
    }
    .padding()
}

//
//  BucketChip.swift
//  TimeHex
//

import SwiftUI

#if os(watchOS)
    /// A bucket's short code in its own color, on a tinted background.
    ///
    /// Mirrors how the web renders bucket codes (colored text inside a bordered
    /// block) rather than a solid pill, so a bucket looks like the same thing in
    /// both clients.
    struct BucketChip: View {
        let code: String
        let colorHex: String?
        var size: Size = .regular

        enum Size {
            case regular
            case compact

            var font: Font {
                switch self {
                case .regular: Theme.Typography.code
                case .compact: Font.system(.footnote, design: .rounded).weight(.bold)
                }
            }

            var padding: EdgeInsets {
                switch self {
                case .regular: EdgeInsets(top: 6, leading: 10, bottom: 6, trailing: 10)
                case .compact: EdgeInsets(top: 3, leading: 7, bottom: 3, trailing: 7)
                }
            }
        }

        private var color: Color {
            .bucket(colorHex)
        }

        var body: some View {
            Text(code)
                .font(size.font)
                .foregroundStyle(color)
                .padding(size.padding)
                .background(color.opacity(0.13), in: RoundedRectangle(cornerRadius: 8))
                .overlay(
                    RoundedRectangle(cornerRadius: 8)
                        .strokeBorder(color.opacity(0.35), lineWidth: 1)
                )
                .accessibilityLabel(Text(code))
        }
    }

    /// A tag, styled to read as secondary to a `BucketChip`.
    struct TagChip: View {
        let code: String
        let colorHex: String?

        private var color: Color {
            .bucket(colorHex)
        }

        var body: some View {
            Text(code)
                .font(.caption)
                .foregroundStyle(color)
                .padding(.horizontal, 7)
                .padding(.vertical, 2)
                .background(color.opacity(0.13), in: Capsule())
        }
    }
#else
    /// The chip at the start of a list's row, as wide in every row, so the names line up.
    struct ChipColumn: View {
        let code: String
        let colorHex: String?

        @ScaledMetric(relativeTo: .footnote) private var width: CGFloat = 58

        var body: some View {
            BucketChip(code: code, colorHex: colorHex, size: .compact, fillsWidth: true)
                .frame(width: width)
        }
    }

    /// A bucket's or a goal's short code: its color as an outline, faintly as the
    /// background, and as readable text.
    ///
    /// The web draws the same block everywhere a bucket appears, so a bucket looks
    /// like the same thing in every client. The hairline outside the outline keeps
    /// the shape when the color is the panel's own.
    struct BucketChip: View {
        let code: String
        let colorHex: String?
        var size: Size = .regular
        /// Fills the width it is given, so the chips of a list line up.
        var fillsWidth = false

        enum Size {
            case regular
            case compact

            var font: Font {
                switch self {
                case .regular: Theme.Typography.code
                case .compact: Theme.Typography.manrope(13, .heavy, relativeTo: .footnote)
                }
            }

            var padding: EdgeInsets {
                switch self {
                case .regular: EdgeInsets(top: 8, leading: 13, bottom: 8, trailing: 13)
                case .compact: EdgeInsets(top: 4, leading: 7, bottom: 4, trailing: 7)
                }
            }

            var outline: CGFloat {
                self == .regular ? 3 : 2
            }

            var radius: CGFloat {
                self == .regular ? 12 : 8
            }
        }

        var body: some View {
            Text(code)
                .font(size.font)
                .tracking(-0.4)
                .foregroundStyle(Color.ink(colorHex))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .padding(size.padding)
                .frame(maxWidth: fillsWidth ? .infinity : nil)
                .bucketBlock(colorHex, radius: size.radius, outline: size.outline)
                .accessibilityLabel(Text(code))
        }
    }

    /// A tag, styled to read as secondary to a `BucketChip`.
    struct TagChip: View {
        let code: String
        let colorHex: String?

        var body: some View {
            Text(code)
                .font(Theme.Typography.manrope(12, .bold, relativeTo: .caption))
                .foregroundStyle(Color.ink(colorHex))
                .lineLimit(1)
                .padding(.horizontal, 8)
                .padding(.vertical, 2.5)
                .background(Color.tint(colorHex), in: Capsule())
                .overlay(Capsule().strokeBorder(Color.edge(colorHex).opacity(0.55), lineWidth: 1))
        }
    }

    extension View {
        /// The outlined, tinted block of a color a person picked.
        func bucketBlock(_ colorHex: String?, radius: CGFloat, outline: CGFloat) -> some View {
            background(Color.tint(colorHex), in: .rect(cornerRadius: radius))
                .background(Theme.Colors.panel, in: .rect(cornerRadius: radius))
                .overlay(RoundedRectangle(cornerRadius: radius).strokeBorder(Color.edge(colorHex), lineWidth: outline))
        }
    }
#endif

#Preview("Chips") {
    VStack(alignment: .leading, spacing: 16) {
        HStack {
            BucketChip(code: "DW", colorHex: "#22c55e")
            BucketChip(code: "MTG", colorHex: "#3b82f6")
            BucketChip(code: "REST", colorHex: "#f0a", size: .compact)
            // Malformed hex the web's "Random Color" button can produce.
            BucketChip(code: "??", colorHex: "#a3f2c")
        }
        HStack {
            TagChip(code: "focus", colorHex: "#8b5cf6")
            TagChip(code: "urgent", colorHex: "#ef4444")
        }
    }
    .padding()
}

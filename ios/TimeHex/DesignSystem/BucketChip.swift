//
//  BucketChip.swift
//  TimeHex
//

import SwiftUI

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

//
//  BucketTile.swift
//  TimeHex
//

import SwiftUI

/// A bucket as the web's bucket page draws it: a block in its own color, code
/// first, name under it.
struct BucketTile: View {
    let code: String
    let name: String
    let colorHex: String?
    var detail: String?
    var isSelected = false
    var isFavorite = false
    var radius: CGFloat = 18

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .title3) private var minHeight: CGFloat = 92

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 4) {
                Text(code)
                    .font(Theme.Typography.manrope(24, .heavy, relativeTo: .title3))
                    .tracking(-0.8)
                    .foregroundStyle(Color.ink(colorHex))
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                if isFavorite {
                    Image(systemName: "star.fill")
                        .font(.subheadline)
                        .foregroundStyle(Color.ink(colorHex))
                        .padding(.top, 6)
                        .accessibilityLabel(Text("Favorite"))
                }
                Spacer(minLength: 0)
                if isSelected {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.title3)
                        .foregroundStyle(Color.ink(colorHex))
                }
            }
            Spacer(minLength: 0)
            VStack(alignment: .leading, spacing: 2) {
                Text(name)
                    .font(Theme.Typography.footnoteStrong)
                    .foregroundStyle(Theme.Colors.highlighted)
                    .lineLimit(dynamicTypeSize.isAccessibilitySize ? nil : 3)
                    .multilineTextAlignment(.leading)
                if let detail {
                    Text(detail)
                        .font(Theme.Typography.caption)
                        .foregroundStyle(Theme.Colors.text)
                }
            }
        }
        .padding(13)
        .frame(maxWidth: .infinity, minHeight: minHeight, maxHeight: .infinity, alignment: .topLeading)
        .bucketBlock(colorHex, radius: radius, outline: 3.5)
        .contentShape(.rect)
    }
}

#Preview("Tiles") {
    LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 12)], spacing: 12) {
        BucketTile(code: "WRK", name: "Work", colorHex: "#2563eb", isSelected: true)
        BucketTile(code: "SLP", name: "Sleep", colorHex: "#ffffff")
        BucketTile(code: "NGT", name: "Night Shift", colorHex: "#0b0b0b")
        BucketTile(code: "JPN", name: "Learning Japanese with a long bucket name", colorHex: "#facc15")
    }
    .padding()
}

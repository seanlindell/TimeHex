//
//  BrandLockup.swift
//  TimeHex
//

import SwiftUI

/// The TimeHex clock hands inside `Hexagon`, matching `public/favicon.svg`.
struct ClockHands: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX + rect.width * 0.50, y: rect.minY + rect.height * 29.4 / 106))
        path.addLine(to: CGPoint(x: rect.minX + rect.width * 0.50, y: rect.minY + rect.height * 54.5 / 106))
        path.addLine(to: CGPoint(x: rect.minX + rect.width * 68.6 / 100, y: rect.minY + rect.height * 65.6 / 106))
        return path
    }
}

/// Outlined hexagonal clock mark in the theme's primary color (no filled tile).
struct TimeHexClockMark: View {
    var width: CGFloat = 34

    private var strokeWidth: CGFloat {
        max(2, width * 0.11)
    }

    var body: some View {
        ZStack {
            Hexagon()
                .stroke(
                    Theme.Colors.primary,
                    style: StrokeStyle(lineWidth: strokeWidth, lineCap: .round, lineJoin: .round)
                )
            ClockHands()
                .stroke(
                    Theme.Colors.primary,
                    style: StrokeStyle(lineWidth: strokeWidth, lineCap: .round, lineJoin: .round)
                )
        }
        .frame(width: width, height: width * 1.06)
        .accessibilityHidden(true)
    }
}

/// The outlined clock mark beside "TimeHex" in one color, for signed-out screens.
struct BrandLockup: View {
    @ScaledMetric(relativeTo: .title) private var markWidth: CGFloat = 34

    var body: some View {
        HStack(spacing: 10) {
            TimeHexClockMark(width: min(markWidth, 48))
            Text("TimeHex")
                .font(Theme.Typography.manrope(32, .heavy, relativeTo: .largeTitle))
                .tracking(-1.0)
                .foregroundStyle(Theme.Colors.highlighted)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("TimeHex"))
        .accessibilityAddTraits(.isHeader)
    }
}

#Preview {
    BrandLockup()
        .padding()
}

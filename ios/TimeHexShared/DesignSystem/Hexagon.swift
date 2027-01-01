//
//  Hexagon.swift
//  TimeHex
//

import SwiftUI

/// The brand's hexagon, from its top corner clockwise, where a clock's twelve is.
struct Hexagon: Shape {
    func path(in rect: CGRect) -> Path {
        // The web's outline, on its 100 by 106 canvas.
        let corners = [(50.0, 6.0), (91, 29.5), (91, 76.5), (50, 100), (9, 76.5), (9, 29.5)]
        var path = Path()
        path.addLines(corners.map { corner in
            CGPoint(x: rect.minX + rect.width * corner.0 / 100, y: rect.minY + rect.height * corner.1 / 106)
        })
        path.closeSubpath()
        return path
    }
}

nonisolated enum ScoreText {
    /// Whole percent, rounded down as on the web, so 99.9 doesn't read as a perfect day.
    static func short(_ percentage: Double) -> String {
        "\(Int(percentage.rounded(.down)))%"
    }

    static func spoken(_ percentage: Double) -> String {
        "\(Int(percentage.rounded(.down))) percent"
    }
}

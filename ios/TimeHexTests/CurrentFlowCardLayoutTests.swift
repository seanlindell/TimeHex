//
//  CurrentFlowCardLayoutTests.swift
//  TimeHexTests
//

import SwiftUI
import Testing
@testable import TimeHex
import UIKit

@Suite("CurrentFlowCard Dynamic Type layout")
@MainActor
struct CurrentFlowCardLayoutTests {
    private static let sampleFlow = CurrentFlow(
        id: 12,
        startTime: Date().addingTimeInterval(-3725).timeIntervalSince1970,
        duration: 3725,
        description: "Deep work session",
        timeBucketId: 1,
        timeBucketName: "Deep Work",
        timeBucketCode: "DW",
        timeBucketColor: "#22c55e",
        code: "DW",
        textVersion: nil,
        isRunning: true,
        tags: [3]
    )

    private static let sampleTags = [
        Tag(id: 3, name: "focus", code: "focus", color: "#8b5cf6", userId: 7),
    ]

    private func makeCard(dynamicTypeSize: DynamicTypeSize) -> some View {
        CurrentFlowCard(
            flow: Self.sampleFlow,
            tags: Self.sampleTags,
            timeZone: TimeZone(secondsFromGMT: 0) ?? .current,
            quickStartBuckets: [],
            canEdit: true,
            onStart: {},
            onQuickStart: { _ in },
            onSwitch: {},
            onAdjust: {},
            onSplit: {},
            onStop: {},
            onEditTags: {}
        )
        .environment(\.dynamicTypeSize, dynamicTypeSize)
    }

    private func fittedSize(for dynamicTypeSize: DynamicTypeSize, width: CGFloat) -> CGSize {
        let controller = UIHostingController(rootView: makeCard(dynamicTypeSize: dynamicTypeSize))
        return controller.sizeThatFits(in: CGSize(width: width, height: UIView.layoutFittingExpandedSize.height))
    }

    @Test(
        "running controls never overflow horizontally at any Dynamic Type size",
        arguments: [
            DynamicTypeSize.xSmall,
            .large,
            .xxLarge,
            .xxxLarge,
            .accessibility1,
            .accessibility3,
            .accessibility5,
        ]
    )
    func fitsWithinCardWidthAcrossDynamicTypeSizes(size: DynamicTypeSize) {
        // Cover Pro (362pt), compact iPhone SE/mini (335pt), and a narrow
        // fallback width (220pt) that forces all three controls to stack.
        for width in [CGFloat(362), CGFloat(335), CGFloat(220)] {
            let fitted = fittedSize(for: size, width: width)
            #expect(fitted.width <= width + 0.5)
            #expect(fitted.height > 0)
        }
    }

    @Test("controls stack vertically when large text exceeds a single row")
    func stacksVerticallyAtAccessibilitySizes() {
        let compact = fittedSize(for: .large, width: 335)
        let accessibility = fittedSize(for: .accessibility3, width: 335)
        let narrowAccessibility = fittedSize(for: .accessibility5, width: 220)

        #expect(accessibility.height > compact.height)
        #expect(narrowAccessibility.height > accessibility.height)
    }
}

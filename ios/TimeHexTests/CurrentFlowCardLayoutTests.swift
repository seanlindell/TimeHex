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

    private func makeCard() -> CurrentFlowCard {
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
    }

    private func fittedSize(of view: some View, dynamicTypeSize: DynamicTypeSize, width: CGFloat) -> CGSize {
        let controller = UIHostingController(rootView: view.environment(\.dynamicTypeSize, dynamicTypeSize))
        return controller.sizeThatFits(in: CGSize(width: width, height: UIView.layoutFittingExpandedSize.height))
    }

    @Test(
        "running card fits within card width at any Dynamic Type size",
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
        let card = makeCard()
        // Cover Pro (362pt), compact iPhone SE/mini (335pt), and a narrow
        // fallback width (220pt) that stacks at larger sizes.
        for width in [CGFloat(362), CGFloat(335), CGFloat(220)] {
            let fitted = fittedSize(of: card, dynamicTypeSize: size, width: width)
            #expect(fitted.width <= width + 0.5)
            #expect(fitted.height > 0)
        }
    }

    @Test("controls stay on a single row at default text size without wrapping")
    func controlsStaySingleRowAtDefaultTextSize() {
        let controls = makeCard().runningControls
        let wide = fittedSize(of: controls, dynamicTypeSize: .large, width: 600)
        let compactPhoneInnerWidth = fittedSize(of: controls, dynamicTypeSize: .large, width: 303)

        #expect(abs(compactPhoneInnerWidth.height - wide.height) <= 1)
    }

    @Test("controls stack from one row to two rows to three rows as available width shrinks at the same text size")
    func controlsStackAcrossAllThreeTiersAtSameTextSize() {
        let controls = makeCard().runningControls
        // Measure only `runningControls` at a fixed Dynamic Type size so height
        // changes come purely from tier transitions, not from larger text.
        let singleRow = fittedSize(of: controls, dynamicTypeSize: .accessibility3, width: 800)
        let twoRows = fittedSize(of: controls, dynamicTypeSize: .accessibility3, width: 330)
        let threeRows = fittedSize(of: controls, dynamicTypeSize: .accessibility3, width: 200)

        #expect(twoRows.height > singleRow.height * 1.5)
        #expect(threeRows.height > twoRows.height * 1.25)
        #expect(twoRows.width <= 330.5)
        #expect(threeRows.width <= 200.5)
    }
}

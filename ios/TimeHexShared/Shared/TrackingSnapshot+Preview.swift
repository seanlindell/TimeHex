//
//  TrackingSnapshot+Preview.swift
//  TimeHex
//

import Foundation

extension TrackingSnapshot {
    /// Plausible data for the widget gallery and Xcode previews. Never shown to
    /// a signed-in user: `getSnapshot` only uses it for `context.isPreview`.
    nonisolated static let preview = TrackingSnapshot(
        flow: Flow(
            bucketId: 1,
            bucketName: "Deep Work",
            colorHex: "#22c55e",
            description: nil,
            startedAt: Date().addingTimeInterval(-3725)
        ),
        goals: [
            Goal(
                id: 1,
                name: "Deep Work",
                code: "DW",
                colorHex: "#22c55e",
                status: .incomplete,
                fractionOfMinimum: 0.62,
                formattedDuration: "2:29:00",
                duration: 8940,
                minimum: 14400,
                maximum: nil
            ),
            Goal(
                id: 2,
                name: "Reading",
                code: "RD",
                colorHex: "#3b82f6",
                status: .complete,
                fractionOfMinimum: 1,
                formattedDuration: "45:00",
                duration: 2700,
                minimum: 1800,
                maximum: nil
            ),
            Goal(
                id: 3,
                name: "Meetings",
                code: "MTG",
                colorHex: "#8b5cf6",
                status: .complete,
                fractionOfMinimum: 1,
                formattedDuration: "1:35:00",
                duration: 5700,
                minimum: 3600,
                maximum: 7200
            ),
            Goal(
                id: 4,
                name: "Email",
                code: "EM",
                colorHex: "#f59e0b",
                status: .over,
                fractionOfMinimum: nil,
                formattedDuration: "1:10:00",
                duration: 4200,
                minimum: nil,
                maximum: 3600
            ),
            Goal(
                id: 5,
                name: "Exercise",
                code: "EX",
                colorHex: "#10b981",
                status: .incomplete,
                fractionOfMinimum: 0.5,
                formattedDuration: "20:00",
                duration: 1200,
                minimum: 2400,
                maximum: nil
            ),
            Goal(
                id: 6,
                name: "Social Media",
                code: "SOC",
                colorHex: "#ec4899",
                status: .complete,
                fractionOfMinimum: nil,
                formattedDuration: "15:00",
                duration: 900,
                minimum: nil,
                maximum: 2700
            ),
            Goal(
                id: 7,
                name: "Japanese Study",
                code: "JP",
                colorHex: "#06b6d4",
                status: .incomplete,
                fractionOfMinimum: 0.33,
                formattedDuration: "20:00",
                duration: 1200,
                minimum: 3600,
                maximum: 5400
            ),
            Goal(
                id: 8,
                name: "Admin & Planning",
                code: "ADM",
                colorHex: "#a855f7",
                status: .complete,
                fractionOfMinimum: nil,
                formattedDuration: "30:00",
                duration: 1800,
                minimum: nil,
                maximum: 1800
            ),
        ],
        overallPercentage: 68,
        quickStartBuckets: [
            QuickStartBucket(id: 1, name: "Deep Work", code: "DW", colorHex: "#22c55e"),
            QuickStartBucket(id: 2, name: "Reading", code: "RD", colorHex: "#3b82f6"),
            QuickStartBucket(id: 3, name: "Email", code: "EM", colorHex: "#f59e0b"),
            QuickStartBucket(id: 4, name: "Admin", code: "AD", colorHex: "#a855f7"),
        ],
        capturedAt: Date()
    )
}

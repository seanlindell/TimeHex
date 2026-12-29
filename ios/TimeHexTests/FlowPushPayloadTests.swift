//
//  FlowPushPayloadTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// The server writes a Live Activity push by hand, and iOS drops one it can't
/// decode without telling anybody. These are the payloads the server's own
/// tests expect it to send (`test/push/ApnsLiveActivityChannel.test.ts`); change
/// them there too.
@Suite("Live activity push payloads")
struct FlowPushPayloadTests {
    private let now = Date(timeIntervalSince1970: 1_782_000_000)

    private func decode(_ json: String) throws -> PushedContent {
        try JSONDecoder().decode(Payload.self, from: Data(json.utf8)).aps
    }

    @Test("An update carries the flow, with its start to the second")
    func update() throws {
        let aps = try decode("""
        {"aps": {
          "timestamp": 1782000000, "event": "update",
          "content-state": {
            "bucketName": "Deep Work", "bucketColorHex": "#22c55e",
            "flowDescription": "Draft", "startedAt": 803692200
          },
          "stale-date": 1782014400
        }}
        """)

        #expect(aps.event == "update")
        #expect(aps.state == .init(
            bucketName: "Deep Work",
            bucketColorHex: "#22c55e",
            flowDescription: "Draft",
            startedAt: now.addingTimeInterval(-600)
        ))
    }

    @Test("A start names the app's attributes and says when it was requested")
    func start() throws {
        let aps = try decode("""
        {"aps": {
          "timestamp": 1782000000, "event": "start",
          "content-state": {
            "bucketName": "Deep Work", "bucketColorHex": "#22c55e",
            "flowDescription": "Draft", "startedAt": 803692200
          },
          "stale-date": 1782003600,
          "attributes-type": "FlowActivityAttributes",
          "attributes": {"requestedAt": 803692800},
          "input-push-token": 1,
          "alert": {"title": "Timer started", "body": "Deep Work"}
        }}
        """)

        #expect(aps.attributesType == String(describing: FlowActivityAttributes.self))
        #expect(aps.attributes?.requestedAt == now)
        #expect(aps.state.startedAt == now.addingTimeInterval(-600))
    }

    @Test("An end carries a state that decodes, with nothing in it to show")
    func end() throws {
        let aps = try decode("""
        {"aps": {
          "timestamp": 1782000000, "event": "end", "dismissal-date": 1781999940,
          "content-state": {
            "bucketName": "Stopped", "bucketColorHex": null,
            "flowDescription": null, "startedAt": 803692800
          }
        }}
        """)

        #expect(aps.event == "end")
        #expect(aps.state.bucketColorHex == nil)
        #expect(aps.state.flowDescription == nil)
    }
}

/// What ActivityKit reads of a payload, with the decoder it is documented to
/// use: one with no date or key strategy set.
private struct Payload: Decodable {
    let aps: PushedContent
}

private struct PushedContent: Decodable {
    let event: String
    let state: FlowActivityAttributes.ContentState
    let attributesType: String?
    let attributes: FlowActivityAttributes?

    enum CodingKeys: String, CodingKey {
        case event
        case state = "content-state"
        case attributesType = "attributes-type"
        case attributes
    }
}

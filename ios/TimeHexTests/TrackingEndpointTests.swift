//
//  TrackingEndpointTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// The write endpoints iOS M3 added to `APIClient`.
///
/// These assert the wire format rather than the response handling: every one of
/// them is non-idempotent, and the ways to get them wrong (an omitted key that
/// silently clears a field, seconds sent as milliseconds) are invisible from
/// the Swift side.
@Suite("Tracking endpoints")
struct TrackingEndpointTests {
    private func stub(status: Int = 200, json: String = Fixtures.actionResultNull) -> StubbedAPI {
        StubbedAPI { _, _ in (.stub(status: status), Fixtures.data(json)) }
    }

    // MARK: - Flow

    @Test("flow/new sends the bucket, description, and tags")
    func startFlow() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.startFlow(bucketId: 1, description: "Reviewing", tagIds: [3, 4])

        let request = try #require(api.requests.first)
        #expect(request.stubPath == "/api/flow/new")
        #expect(request.httpMethod == "POST")

        let body = try #require(request.jsonBody)
        #expect(body["timeBucketId"] as? Int == 1)
        #expect(body["description"] as? String == "Reviewing")
        #expect(body["newTags"] as? [Int] == [3, 4])
        // Omitted, not null: the server defaults it to "now", and sending an
        // explicit null would start the flow at the epoch.
        #expect(body["startTime"] == nil)
    }

    @Test("flow/new sends a start time as whole epoch seconds")
    func startFlowAtATime() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.startFlow(bucketId: 1, startTime: Date(timeIntervalSince1970: 1_770_000_000.9))

        #expect(try #require(api.requests.first?.jsonBody)["startTime"] as? Int == 1_770_000_000)
    }

    @Test("flow/replace carries the description through and omits newTags when nil")
    func replaceFlow() async throws {
        let api = stub()
        defer { api.finish() }

        // The endpoint writes `description` as-is, so a caller that forgets it
        // wipes the running flow's description.
        _ = try await api.client.replaceFlow(bucketId: 2, description: "Kept", tagIds: [])
        _ = try await api.client.replaceFlow(bucketId: 2, description: "Kept", tagIds: nil)

        let clearedBody = try #require(api.requests.first?.jsonBody)
        #expect(api.requests.first?.stubPath == "/api/flow/replace")
        #expect(clearedBody["timeBucketId"] as? Int == 2)
        #expect(clearedBody["description"] as? String == "Kept")
        #expect(clearedBody["newTags"] as? [Int] == [])

        let unchangedBody = try #require(api.requests.last?.jsonBody)
        #expect(unchangedBody["timeBucketId"] as? Int == 2)
        #expect(unchangedBody["description"] as? String == "Kept")
        #expect(!unchangedBody.keys.contains("newTags"))
    }

    @Test("flow/stop and flow/clear-tags take no body")
    func bodylessFlowCalls() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.stopFlow()
        _ = try await api.client.clearFlowTags()

        #expect(api.requests.map(\.stubPath) == ["/api/flow/stop", "/api/flow/clear-tags"])
        #expect(api.requests.allSatisfy { $0.httpBodyStream == nil })
    }

    @Test("flow/split sends a timestamp, not an offset")
    func splitFlow() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.splitFlow(at: Date(timeIntervalSince1970: 1_770_003_600), bucketId: 2)

        let body = try #require(api.requests.first?.jsonBody)
        #expect(api.requests.first?.stubPath == "/api/flow/split")
        #expect(body["splitTimestamp"] as? Int == 1_770_003_600)
        #expect(body["timeBucketId"] as? Int == 2)
        // `splitTimeAgo` is the alternative form; sending both is ambiguous.
        #expect(body["splitTimeAgo"] == nil)
    }

    @Test("flow/add-tag identifies the tag by id")
    func addTagToFlow() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.addTagToFlow(tagId: 3)

        #expect(api.requests.first?.stubPath == "/api/flow/add-tag")
        #expect(try #require(api.requests.first?.jsonBody)["tagId"] as? Int == 3)
    }

    // MARK: - Entries

    @Test("entry/create sends both bounds and returns the new id")
    func createEntry() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 200), Data(#"{"Success":true,"Message":"Entry created","ResponseObject":91}"#.utf8))
        }
        defer { api.finish() }

        let result = try await api.client.createEntry(
            bucketId: 1,
            start: Date(timeIntervalSince1970: 1_770_000_000),
            end: Date(timeIntervalSince1970: 1_770_003_600),
            description: "Backfilled",
            tagIds: [3]
        )

        #expect(result.success)
        #expect(result.responseObject == 91)

        let body = try #require(api.requests.first?.jsonBody)
        #expect(api.requests.first?.stubPath == "/api/entry/create")
        #expect(body["startTime"] as? Int == 1_770_000_000)
        #expect(body["endTime"] as? Int == 1_770_003_600)
        #expect(body["newTags"] as? [Int] == [3])
    }

    @Test("a rejected create reports the server's message rather than throwing")
    func createEntryRejected() async throws {
        let api = StubbedAPI { _, _ in
            (.stub(status: 200), Data(#"{"Success":false,"Message":"Could not create entry","ResponseObject":null}"#.utf8))
        }
        defer { api.finish() }

        let result = try await api.client.createEntry(
            bucketId: 1,
            start: Date(timeIntervalSince1970: 1_770_003_600),
            end: Date(timeIntervalSince1970: 1_770_000_000)
        )

        #expect(result.success == false)
        #expect(result.message == "Could not create entry")
        #expect(result.responseObject == nil)
    }

    @Test("entry/edit sends only the changed fields, each with its expected value (#316)")
    func editEntry() async throws {
        let api = stub()
        defer { api.finish() }

        var edit = EntryEdit()
        edit.bucketId = .init(value: 2, expected: 1)
        // An empty string is the only way to clear a description.
        edit.description = .init(value: "", expected: "Old")
        edit.tagIds = .init(value: [], expected: [3, 4])
        _ = try await api.client.editEntry(id: 41, edit)

        let body = try #require(api.requests.first?.jsonBody)
        #expect(api.requests.first?.stubPath == "/api/entry/edit")
        #expect(body["id"] as? Int == 41)
        #expect(body["timeBucketId"] as? Int == 2)
        #expect(body["expectedTimeBucketId"] as? Int == 1)
        #expect(body["description"] as? String == "")
        #expect(body["expectedDescription"] as? String == "Old")
        #expect(body["newTags"] as? [Int] == [])
        #expect(body["expectedTags"] as? [Int] == [3, 4])
        // An unchanged field is left out, so the server keeps it as stored.
        #expect(body["startTime"] == nil)
        #expect(body["expectedStartTime"] == nil)
        #expect(body["endTime"] == nil)
        #expect(body["expectedEndTime"] == nil)
    }

    @Test("entry/edit sends a time change as both times with both expected times")
    func editEntryTimes() async throws {
        let api = stub()
        defer { api.finish() }

        var edit = EntryEdit()
        edit.startTime = .init(value: 1_770_000_000, expected: 1_770_000_000)
        edit.endTime = .init(value: 1_770_007_800, expected: 1_770_007_200)
        _ = try await api.client.editEntry(id: 41, edit)

        let body = try #require(api.requests.first?.jsonBody)
        #expect(body["startTime"] as? Int == 1_770_000_000)
        #expect(body["expectedStartTime"] as? Int == 1_770_000_000)
        #expect(body["endTime"] as? Int == 1_770_007_800)
        #expect(body["expectedEndTime"] as? Int == 1_770_007_200)
        #expect(body.keys.sorted() == ["endTime", "expectedEndTime", "expectedStartTime", "id", "startTime"])
    }

    @Test("entry/edit leaves out an expected value the entry didn't have")
    func editEntryWithoutExpectedBucket() async throws {
        let api = stub()
        defer { api.finish() }

        var edit = EntryEdit()
        edit.bucketId = .init(value: 2, expected: nil)
        _ = try await api.client.editEntry(id: 41, edit)

        let body = try #require(api.requests.first?.jsonBody)
        #expect(body["timeBucketId"] as? Int == 2)
        #expect(body["expectedTimeBucketId"] == nil)
        #expect(body.keys.sorted() == ["id", "timeBucketId"])
    }

    @Test("entry/delete and entry/split address the entry by id")
    func deleteAndSplitEntry() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.deleteEntry(id: 41)
        _ = try await api.client.splitEntry(id: 41, at: Date(timeIntervalSince1970: 1_770_003_600))

        #expect(api.requests.map(\.stubPath) == ["/api/entry/delete", "/api/entry/split"])
        #expect(try #require(api.requests.first?.jsonBody)["id"] as? Int == 41)
        #expect(try #require(api.requests.last?.jsonBody)["splitTimestamp"] as? Int == 1_770_003_600)
    }

    @Test("a mutating call is never retried")
    func writesAreNotRetried() async {
        let api = StubbedAPI(retryPolicy: RetryPolicy(maxRetries: 3, baseDelay: .zero)) { _, _ in
            (.stub(status: 503), Data())
        }
        defer { api.finish() }

        // Every endpoint here is non-idempotent: a retried `flow/new` would
        // bank a second entry, a retried `entry/create` would duplicate one.
        _ = try? await api.client.startFlow(bucketId: 1)
        _ = try? await api.client.stopFlow()
        _ = try? await api.client.deleteEntry(id: 41)

        #expect(api.requestCount == 3)
    }
}

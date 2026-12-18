//
//  ManagementEndpointTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// The bucket/tag/goal/goal-override endpoints iOS M6 added.
///
/// Like the M3 endpoint tests, these assert the **wire format**: the goal
/// endpoints take a flat body with PascalCase ranges nested inside it, and the
/// ways to get that wrong (snake_case range keys, a nested `input` object) all
/// fail as a silent no-op rather than an error.
@Suite("Management endpoints")
struct ManagementEndpointTests {
    private func stub(json: String = Fixtures.actionResultNull) -> StubbedAPI {
        StubbedAPI { _, _ in (.stub(status: 200), Fixtures.data(json)) }
    }

    // MARK: - Buckets

    @Test("bucket/create sends name, code, and color and no id")
    func createBucket() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.createBucket(name: "Deep Work", code: "DW", color: "#22c55e")

        let request = try #require(api.requests.first)
        #expect(request.stubPath == "/api/bucket/create")
        #expect(request.httpMethod == "POST")

        let body = try #require(request.jsonBody)
        #expect(body["name"] as? String == "Deep Work")
        #expect(body["code"] as? String == "DW")
        #expect(body["color"] as? String == "#22c55e")
        // `bucket/create` ignores an id, but sending one would make the create
        // and edit bodies indistinguishable in a proxy log.
        #expect(body["id"] == nil)
    }

    @Test("bucket/edit identifies the bucket and sends the fields it is given")
    func editBucket() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.editBucket(id: 4, name: "Deep Work", code: "DEEP", color: "#22c55e")

        let body = try #require(api.requests.first?.jsonBody)
        #expect(api.requests.first?.stubPath == "/api/bucket/edit")
        #expect(body["id"] as? Int == 4)
        #expect(body["code"] as? String == "DEEP")
    }

    @Test("bucket/edit leaves out a nil field, which the server keeps (#316)")
    func editBucketPartially() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.editBucket(id: 4, name: "Deep Work")

        let body = try #require(api.requests.first?.jsonBody)
        #expect(body.keys.sorted() == ["id", "name"])
    }

    @Test("the bucket lifecycle endpoints take a bare id")
    func bucketLifecycle() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.deleteBucket(id: 4)
        _ = try await api.client.restoreBucket(id: 4)
        _ = try await api.client.permanentlyDeleteBucket(id: 4)

        #expect(api.requests.map(\.stubPath) == [
            "/api/bucket/delete",
            "/api/bucket/restore",
            "/api/bucket/permanentdelete",
        ])
        #expect(api.requests.allSatisfy { $0.jsonBody?["id"] as? Int == 4 })
    }

    @Test("bucket/deleteimpact reads the count, and null means not deletable")
    func deleteImpact() async throws {
        let api = StubbedAPI { request, _ in
            request.stubPath.hasSuffix("/9")
                ? (.stub(status: 200), Fixtures.data(Fixtures.bucketDeleteImpact))
                : (.stub(status: 200), Data("null".utf8))
        }
        defer { api.finish() }

        #expect(try await api.client.bucketDeleteImpact(id: 9)?.entryCount == 12)
        // An active bucket has no impact to report: the endpoint answers `null`
        // with HTTP 200 rather than a 404.
        #expect(try await api.client.bucketDeleteImpact(id: 1) == nil)
    }

    // MARK: - Tags

    @Test("tag/create, tag/edit, and tag/delete match their bucket counterparts")
    func tagLifecycle() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.createTag(name: "focus", code: "FOCU", color: "#8b5cf6")
        _ = try await api.client.editTag(id: 3, name: "focus", code: "FOCU", color: "#8b5cf6")
        _ = try await api.client.deleteTag(id: 3)

        #expect(api.requests.map(\.stubPath) == ["/api/tag/create", "/api/tag/edit", "/api/tag/delete"])
        #expect(api.requests[0].jsonBody?["id"] == nil)
        #expect(api.requests[1].jsonBody?["id"] as? Int == 3)
        #expect(api.requests[2].jsonBody?["id"] as? Int == 3)
    }

    // MARK: - Goals

    private var sampleInput: GoalInput {
        GoalInput(
            name: "Focus time",
            code: "FOCU",
            color: "#22c55e",
            weight: 1.5,
            favorite: true,
            buckets: [1, 2],
            goalRanges: [
                GoalRange(minimum: 7200, maximum: nil, timeType: .weekdays),
                GoalRange(minimum: 1800, maximum: 3600, timeType: .weekends),
            ]
        )
    }

    @Test("goal/create sends a flat body with PascalCase ranges")
    func createGoal() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.createGoal(sampleInput)

        let body = try #require(api.requests.first?.jsonBody)
        #expect(api.requests.first?.stubPath == "/api/goal/create")
        #expect(body["id"] == nil)
        #expect(body["name"] as? String == "Focus time")
        #expect(body["weight"] as? Double == 1.5)
        #expect(body["favorite"] as? Bool == true)
        #expect(body["buckets"] as? [Int] == [1, 2])

        // The endpoint reads `range.Minimum` / `range.TimeType`; lower-cased or
        // snake_cased keys would write a goal with null bounds and no error.
        let ranges = try #require(body["goalRanges"] as? [[String: Any]])
        #expect(ranges.count == 2)
        #expect(ranges[0]["Minimum"] as? Int == 7200)
        #expect(ranges[0]["Maximum"] == nil)
        #expect(ranges[0]["TimeType"] as? String == "weekdays")
        #expect(ranges[1]["Maximum"] as? Int == 3600)
    }

    @Test("goal/edit adds the id to the same body")
    func editGoal() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.editGoal(id: 5, sampleInput)

        let body = try #require(api.requests.first?.jsonBody)
        #expect(api.requests.first?.stubPath == "/api/goal/edit")
        #expect(body["id"] as? Int == 5)
        #expect(body["code"] as? String == "FOCU")
    }

    @Test("goal reads hit the id-scoped paths")
    func goalReads() async throws {
        let api = StubbedAPI { request, _ in
            switch request.stubPath {
            case "/api/goal/all": (.stub(status: 200), Fixtures.data(Fixtures.goals))
            case "/api/goal/5": (.stub(status: 200), Fixtures.data(Fixtures.editGoal))
            case "/api/goal/ranges/5": (.stub(status: 200), Fixtures.data(Fixtures.goalRanges))
            default: (.stub(status: 200), Data("null".utf8))
            }
        }
        defer { api.finish() }

        #expect(try await api.client.goals().count == 2)
        #expect(try await api.client.goal(id: 5)?.buckets == [1, 2])
        #expect(try await api.client.goalRanges(goalId: 5).map(\.timeType) == [.weekdays, .weekends])
    }

    // MARK: - Goal overrides

    @Test("goaloverride/create sends the day key and both bounds")
    func createOverride() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.createGoalOverride(
            GoalOverrideInput(timeGoalId: 5, date: "2026-08-01", minimum: 900, maximum: nil, reason: "Travel day")
        )

        let body = try #require(api.requests.first?.jsonBody)
        #expect(api.requests.first?.stubPath == "/api/goaloverride/create")
        #expect(body["timeGoalId"] as? Int == 5)
        // A date, not a timestamp: the server stores it as a `date` column in
        // the account's timezone.
        #expect(body["date"] as? String == "2026-08-01")
        #expect(body["minimum"] as? Int == 900)
        #expect(body["maximum"] is NSNull)
        #expect(body["reason"] as? String == "Travel day")
    }

    @Test("a rejected override carries its reason in ResponseObject")
    func rejectedOverride() async throws {
        let api = stub(json: Fixtures.goalOverrideRejected)
        defer { api.finish() }

        let result = try await api.client.createGoalOverride(
            GoalOverrideInput(timeGoalId: 5, date: "2026-08-01", minimum: nil, maximum: nil, reason: "")
        )

        #expect(!result.success)
        // `Message` is developer-facing here; the copy worth showing is the
        // other field, which is what `userFacingOutcome` picks.
        #expect(result.responseObject == "An override already exists for this goal on this day.")
        #expect(result.userFacingOutcome.message == "An override already exists for this goal on this day.")
    }

    @Test("goaloverride/edit and /delete take the override's own id")
    func overrideLifecycle() async throws {
        let api = stub()
        defer { api.finish() }

        _ = try await api.client.editGoalOverride(
            id: 2,
            GoalOverrideInput(timeGoalId: 5, date: "2026-08-02", minimum: nil, maximum: 3600, reason: "Short day")
        )
        _ = try await api.client.deleteGoalOverride(id: 2)

        #expect(api.requests.map(\.stubPath) == ["/api/goaloverride/edit", "/api/goaloverride/delete"])
        #expect(api.requests[0].jsonBody?["id"] as? Int == 2)
        #expect(api.requests[0].jsonBody?["minimum"] is NSNull)
        #expect(api.requests[1].jsonBody?["id"] as? Int == 2)
    }
}

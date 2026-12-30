//
//  TrackingSnapshotTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// The snapshot is what the widgets fall back to and what the Live Activity is
/// built from, so these cover the two things that would be invisible until a
/// user complained: a flow that shouldn't be drawn as running, and a partial
/// refresh wiping the half it didn't fetch.
@Suite("Tracking snapshot")
struct TrackingSnapshotTests {
    private func store() -> TrackingSnapshotStore {
        let name = "timehex.tests.\(UUID().uuidString)"
        UserDefaults().removePersistentDomain(forName: name)
        return TrackingSnapshotStore(defaults: UserDefaults(suiteName: name)!)
    }

    private func flow(
        isRunning: Bool = true,
        startTime: Double? = 1_770_010_000,
        bucketName: String? = "Deep Work",
        description: String? = nil
    ) -> CurrentFlow {
        CurrentFlow(
            id: 12,
            startTime: startTime,
            duration: 60,
            description: description,
            timeBucketId: 1,
            timeBucketName: bucketName,
            timeBucketCode: "DW",
            timeBucketColor: "#22c55e",
            code: "DW",
            textVersion: nil,
            isRunning: isRunning,
            tags: []
        )
    }

    // MARK: - Flow

    @Test("A running flow becomes a drawable snapshot flow")
    func runningFlowMaps() throws {
        let mapped = try #require(TrackingSnapshot.Flow(flow()))

        #expect(mapped.bucketName == "Deep Work")
        #expect(mapped.colorHex == "#22c55e")
        #expect(mapped.startedAt == Date(timeIntervalSince1970: 1_770_010_000))
    }

    @Test("An idle flow has nothing to draw")
    func idleFlowIsNil() {
        #expect(TrackingSnapshot.Flow(flow(isRunning: false)) == nil)
        #expect(TrackingSnapshot.Flow(.idle) == nil)
    }

    /// Everything on these surfaces counts up from the start time, so a flow
    /// without one can't be rendered at all — better no card than a timer
    /// counting from 1970.
    @Test("A running flow with no start time is refused")
    func missingStartTimeIsNil() {
        #expect(TrackingSnapshot.Flow(flow(startTime: nil)) == nil)
    }

    @Test("A flow with no bucket name still renders")
    func unnamedBucketFallsBack() throws {
        let mapped = try #require(TrackingSnapshot.Flow(flow(bucketName: nil)))
        #expect(mapped.bucketName == "Tracking")
    }

    /// `flow/current` returns "" rather than null for a cleared description,
    /// and an empty line on the Lock Screen just eats space.
    @Test("An empty description is dropped rather than drawn blank")
    func emptyDescriptionIsDropped() throws {
        #expect(try #require(TrackingSnapshot.Flow(flow(description: ""))).description == nil)
        #expect(try #require(TrackingSnapshot.Flow(flow(description: "Notes"))).description == "Notes")
    }

    // MARK: - Storage

    @Test("A snapshot survives a round trip through the App Group")
    func roundTrips() throws {
        let store = store()
        store.save(.preview)

        let loaded = try #require(store.load())
        #expect(loaded == .preview)
    }

    @Test("Nothing stored reads as nothing, not as an empty snapshot")
    func emptyStoreIsNil() {
        #expect(store().load() == nil)
    }

    /// The Track tab and the Goals tab each refresh their own half; whichever
    /// runs second must not blank the other's data.
    @Test("Merging one half keeps the other")
    func mergeKeepsUntouchedHalves() throws {
        let store = store()
        store.save(.preview)

        store.merge(.flow) { $0.flow = nil }

        let loaded = try #require(store.load())
        #expect(loaded.flow == nil)
        #expect(loaded.goals == TrackingSnapshot.preview.goals)
        #expect(loaded.overallPercentage == TrackingSnapshot.preview.overallPercentage)
    }

    @Test("Merging into an empty store starts from the empty snapshot")
    func mergeWithoutExistingSnapshot() throws {
        let store = store()
        store.merge(.goals) { $0.overallPercentage = 42 }

        let loaded = try #require(store.load())
        #expect(loaded.overallPercentage == 42)
        #expect(loaded.goals.isEmpty)
    }

    @Test("Merging records when the app last heard from the server")
    func mergeStampsCapturedAt() throws {
        let store = store()
        let now = Date(timeIntervalSince1970: 1_770_100_000)

        store.merge(.goals, now: now) { $0.overallPercentage = 10 }

        #expect(try #require(store.load()).capturedAt == now)
    }

    /// The background poll confirms the flow every few minutes for hours. The
    /// Goal Completion widget's badge must keep saying how old the goals are.
    @Test("Merging one part leaves the other part's timestamp alone")
    func mergeStampsOnlyItsPart() throws {
        let store = store()
        let goalsRead = Date(timeIntervalSince1970: 1_770_100_000)
        let flowRead = goalsRead.addingTimeInterval(60 * 60)

        store.merge(.goals, now: goalsRead) { $0.overallPercentage = 10 }
        store.merge(.flow, now: flowRead) { $0.flow = nil }

        let loaded = try #require(store.load())
        #expect(loaded.capturedAt(of: .goals) == goalsRead)
        #expect(loaded.capturedAt(of: .flow) == flowRead)
        #expect(loaded.capturedAt == flowRead)
    }

    @Test("A snapshot fetched whole stamps both parts")
    func wholeSnapshotStampsBothParts() {
        let fetched = Date(timeIntervalSince1970: 1_770_100_000)
        let snapshot = TrackingSnapshot(
            flow: flow(),
            goals: [],
            overallPercentage: nil,
            orderedBuckets: [],
            capturedAt: fetched
        )

        #expect(snapshot.flowCapturedAt == fetched)
        #expect(snapshot.goalsCapturedAt == fetched)
    }

    /// A cache written by the version before the per-part stamps is still on
    /// the phone after the update, and must not read as "no cache".
    @Test("A cache without the per-part timestamps still decodes, and speaks for both parts")
    func cacheWithoutPartStampsDecodes() throws {
        let written = Date(timeIntervalSince1970: 1_770_100_000)
        let json = #"{"goals":[],"quickStartBuckets":[],"capturedAt":\#(written.timeIntervalSinceReferenceDate)}"#

        let decoded = try JSONDecoder().decode(TrackingSnapshot.self, from: Data(json.utf8))

        #expect(decoded.flowCapturedAt == nil)
        #expect(decoded.goalsCapturedAt == nil)
        #expect(decoded.capturedAt(of: .flow) == written)
        #expect(decoded.capturedAt(of: .goals) == written)
    }

    /// A cache written by the previous build has goals without `duration`,
    /// `minimum`, or `maximum`, and must still decode cleanly.
    @Test("A cache written by the previous build without goal targets still decodes")
    func cacheWithoutGoalTargetFieldsDecodes() throws {
        let written = Date(timeIntervalSince1970: 1_770_100_000)
        let json = """
        {
          "goals": [
            {
              "id": 1,
              "name": "Deep Work",
              "code": "DW",
              "colorHex": "#22c55e",
              "status": "incomplete",
              "fractionOfMinimum": 0.62,
              "formattedDuration": "2:29:00"
            },
            {
              "id": 2,
              "name": "Email",
              "code": "EM",
              "colorHex": "#f59e0b",
              "status": "over",
              "formattedDuration": "1:10:00"
            }
          ],
          "overallPercentage": 68,
          "quickStartBuckets": [],
          "capturedAt": \(written.timeIntervalSinceReferenceDate)
        }
        """

        let decoded = try JSONDecoder().decode(TrackingSnapshot.self, from: Data(json.utf8))

        #expect(decoded.goals.count == 2)
        let first = try #require(decoded.goals.first)
        #expect(first.duration == nil)
        #expect(first.minimum == nil)
        #expect(first.maximum == nil)
        #expect(first.barFraction == 0.62)
        #expect(GoalWidgetFormatting.trackedText(for: first) == "2:29:00")
        #expect(GoalWidgetFormatting.trackedAgainstTargetText(for: first) == "2:29:00")
        #expect(GoalWidgetFormatting.statusSummary(for: first).text == "In progress")

        let second = decoded.goals[1]
        #expect(second.barFraction == 1)
        #expect(GoalWidgetFormatting.statusSummary(for: second).text == "Over")
    }

    @Test("Mapping GoalProgress preserves duration and bounds in the snapshot")
    func goalProgressMapsTargetFields() {
        let progress = GoalProgress(
            goalId: 7,
            name: "Meetings",
            code: "MTG",
            color: "#8b5cf6",
            min: 3600,
            max: 7200,
            status: .complete,
            duration: 5400,
            formattedDuration: "1:30:00"
        )

        let goal = TrackingSnapshot.Goal(progress)
        #expect(goal.duration == 5400)
        #expect(goal.minimum == 3600)
        #expect(goal.maximum == 7200)
        #expect(goal.barFraction == 0.75)
        #expect(goal.minimumMarkFraction == 0.5)
    }

    @Test("Merging into a cache without the per-part timestamps keeps its age for the other part")
    func mergeIntoCacheWithoutPartStamps() throws {
        let store = store()
        let written = Date(timeIntervalSince1970: 1_770_100_000)
        var old = TrackingSnapshot.preview
        old.capturedAt = written
        store.save(old)

        store.merge(.flow, now: written.addingTimeInterval(60 * 60)) { $0.flow = nil }

        #expect(try #require(store.load()).capturedAt(of: .goals) == written)
    }

    @Test("Signing out leaves nothing behind")
    func clearRemovesEverything() {
        let store = store()
        store.save(.preview)
        store.clear()

        #expect(store.load() == nil)
    }

    // MARK: - Staleness

    @Test("Staleness is measured from the capture, not the render")
    func staleness() {
        let captured = Date(timeIntervalSince1970: 1_770_000_000)
        var snapshot = TrackingSnapshot.preview
        snapshot.capturedAt = captured

        #expect(!snapshot.isStale(asOf: captured.addingTimeInterval(59 * 60)))
        #expect(snapshot.isStale(asOf: captured.addingTimeInterval(61 * 60)))
    }
}

/// The reload cadence is a budget decision, so it gets pinned down rather than
/// left to whatever the provider happened to write.
@Suite("Widget refresh policy")
struct WidgetRefreshPolicyTests {
    @Test("A running flow is refreshed most often, a signed-out one least")
    func ordering() {
        let running = WidgetRefreshPolicy.interval(isSignedOut: false, isRunning: true)
        let idle = WidgetRefreshPolicy.interval(isSignedOut: false, isRunning: false)
        let signedOut = WidgetRefreshPolicy.interval(isSignedOut: true, isRunning: false)

        #expect(running < idle)
        #expect(idle < signedOut)
    }

    /// Signed out means nothing can change until the app is opened — and that
    /// reloads the timeline itself — so a running-looking cache mustn't buy a
    /// faster cadence.
    @Test("Signed out wins over a cached running flow")
    func signedOutWins() {
        #expect(
            WidgetRefreshPolicy.interval(isSignedOut: true, isRunning: true)
                == WidgetRefreshPolicy.signedOut
        )
    }

    @Test("The next reload is the interval past the entry's date")
    func nextReload() {
        let now = Date(timeIntervalSince1970: 1_770_000_000)
        let next = WidgetRefreshPolicy.nextReload(after: now, isSignedOut: false, isRunning: true)

        #expect(next == now.addingTimeInterval(WidgetRefreshPolicy.running))
    }
}

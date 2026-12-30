//
//  SurfaceAndHistoryParityTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// Regression tests for #368: intent stop fallback, snapshot loader ordering,
/// delete impact decoding, and History unloaded-month averages.
@MainActor
@Suite("Intent stop, snapshot & history parity (#368)")
struct SurfaceAndHistoryParityTests {
    private let chicago = TimeZone(identifier: "America/Chicago")!

    private let flow = TrackingSnapshot.Flow(
        bucketId: 1,
        bucketName: "Deep Work",
        colorHex: "#22c55e",
        description: nil,
        startedAt: Date(timeIntervalSince1970: 1_770_010_000)
    )

    private func makeSnapshotStore() -> TrackingSnapshotStore {
        let name = "timehex.tests.\(UUID().uuidString)"
        UserDefaults().removePersistentDomain(forName: name)
        return TrackingSnapshotStore(defaults: UserDefaults(suiteName: name)!)
    }

    @Test("bucket/deleteimpact decodes HasRunningTimer and defaults it for older servers")
    func bucketDeleteImpactDecoding() throws {
        let decoder = JSONDecoder()
        let withTimer = try decoder.decode(
            BucketDeleteImpact.self,
            from: Data(#"{ "EntryCount": 0, "HasRunningTimer": true }"#.utf8)
        )
        #expect(withTimer == BucketDeleteImpact(entryCount: 0, hasRunningTimer: true))

        let withoutTimer = try decoder.decode(
            BucketDeleteImpact.self,
            from: Data(#"{ "EntryCount": 5, "HasRunningTimer": false }"#.utf8)
        )
        #expect(withoutTimer == BucketDeleteImpact(entryCount: 5, hasRunningTimer: false))

        let legacy = try decoder.decode(BucketDeleteImpact.self, from: Fixtures.data(Fixtures.bucketDeleteImpact))
        #expect(legacy == BucketDeleteImpact(entryCount: 12, hasRunningTimer: false))
    }

    @Test("A confirmed Stop takes the timer down even when the follow-up refresh fails")
    func stopClearsTimerWhenRefreshFails() async throws {
        let store = makeSnapshotStore()
        await TrackingSync.publish(flow: flow, store: store)
        let stopConfirmed = ResponseMode()
        let api = StubbedAPI { request, _ in
            switch request.stubPath {
            case "/api/flow/stop":
                stopConfirmed.startFailing()
                return (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
            case "/api/flow/current" where !stopConfirmed.isFailing:
                return (.stub(status: 200), Fixtures.data(Fixtures.currentFlowRunning))
            default:
                return (.stub(status: 503), Data())
            }
        }
        defer { api.finish() }

        let dialog = try await StopFlowIntent.stop(client: api.client, snapshots: store)

        #expect(dialog.hasPrefix("Stopped Deep Work"))
        #expect(store.load()?.flow == nil)
    }

    @Test("A Stop that finds nothing running clears a stale timer even when refresh fails")
    func stopClearsStaleTimerWhenNothingRunningAndRefreshFails() async throws {
        let store = makeSnapshotStore()
        await TrackingSync.publish(flow: flow, store: store)
        let checkedFlow = ResponseMode()
        let api = StubbedAPI { request, _ in
            if request.stubPath == "/api/flow/current", !checkedFlow.isFailing {
                checkedFlow.startFailing()
                return (.stub(status: 200), Fixtures.data(Fixtures.currentFlowIdle))
            }
            return (.stub(status: 503), Data())
        }
        defer { api.finish() }

        let dialog = try await StopFlowIntent.stop(client: api.client, snapshots: store)

        #expect(dialog == "Nothing is running.")
        #expect(store.load()?.flow == nil)
    }

    @Test("A refresh waiting on slow reports does not put back a timer stopped meanwhile")
    func refreshDoesNotOverwriteStopDuringSlowReports() async {
        let store = makeSnapshotStore()
        let goalsReached = DispatchSemaphore(value: 0)
        let releaseGoals = DispatchSemaphore(value: 0)
        let api = StubbedAPI(concurrent: true) { request, _ in
            switch request.stubPath {
            case "/api/flow/current":
                return (.stub(status: 200), Fixtures.data(Fixtures.currentFlowRunning))
            case "/api/goal/progress":
                goalsReached.signal()
                _ = releaseGoals.wait(timeout: .now() + 10)
                return (.stub(status: 200), Fixtures.data(Fixtures.goalProgress))
            case "/api/bucket/all":
                return (.stub(status: 200), Fixtures.data(Fixtures.buckets))
            case "/api/composite/percentage":
                return (.stub(status: 200), Fixtures.data(Fixtures.dayPercentage))
            default:
                return (.stub(status: 404), Data())
            }
        }
        defer {
            releaseGoals.signal()
            api.finish()
        }

        let refreshTask = Task { await TrackingSync.refresh(client: api.client, store: store) }
        #expect(await wait(for: goalsReached))
        for _ in 0 ..< 50 where store.load()?.flow == nil {
            try? await Task.sleep(for: .milliseconds(10))
        }
        #expect(store.load()?.flow != nil)

        await TrackingSync.publish(flow: nil, store: store)
        releaseGoals.signal()
        _ = await refreshTask.value

        #expect(store.load()?.flow == nil)
    }

    @Test("A failed report still hands over a flow that answers later")
    func snapshotLoaderHandsOverLateFlow() async {
        let goalsFailed = DispatchSemaphore(value: 0)
        let api = StubbedAPI(concurrent: true) { request, _ in
            switch request.stubPath {
            case "/api/goal/progress":
                goalsFailed.signal()
                return (.stub(status: 500), Data())
            case "/api/flow/current":
                _ = goalsFailed.wait(timeout: .now() + 10)
                return (.stub(status: 200), Fixtures.data(Fixtures.currentFlowIdle))
            case "/api/bucket/all":
                return (.stub(status: 200), Fixtures.data(Fixtures.buckets))
            case "/api/composite/percentage":
                return (.stub(status: 200), Fixtures.data(Fixtures.dayPercentage))
            default:
                return (.stub(status: 404), Data())
            }
        }
        defer {
            goalsFailed.signal()
            api.finish()
        }

        let received = LockedBox<CurrentFlow?>(nil)
        await #expect(throws: APIError.self) {
            _ = try await TrackingSnapshotLoader(client: api.client).fetch { flow in
                received.set(flow)
            }
        }
        #expect(received.get()?.isRunning == false)
    }

    @Test("a month that hasn't loaded shows no average from the previous month's padding days")
    func historyShowsNoAverageForUnloadedMonth() async {
        let mode = ResponseMode()
        let fullDays = Array(repeating: #"{ "totalPercentage": 100, "goalStatuses": [] }"#, count: 35)
        let api = StubbedAPI { request, _ in
            if mode.isFailing {
                return (.stub(status: 503), Data())
            }
            guard request.stubPath == "/api/record/days" else { return ReportingStub.read(request) }
            return (.stub(status: 200), Fixtures.data("[\(fullDays.joined(separator: ","))]"))
        }
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.load()
        #expect(store.averagePercentage == 100)

        mode.startFailing()
        await store.showMonth(offsetBy: -1)

        #expect(store.loadError != nil)
        #expect(store.records["2026-06-30"]?.totalPercentage == 100)
        #expect(store.averagePercentage == nil)

        await store.showMonth(offsetBy: 1)
        #expect(store.averagePercentage == 100)
    }

    @Test("a month or timezone change cancelled before it finishes loads on the next visit")
    func cancelledHistoryChangesReloadOnNextVisit() async throws {
        let started = DispatchSemaphore(value: 0)
        let release = DispatchSemaphore(value: 0)
        let api = StubbedAPI(concurrent: true) { request, attempt in
            if attempt == 1 || attempt == 3 {
                started.signal()
                _ = release.wait(timeout: .now() + 10)
                throw URLError(.cancelled)
            }
            return ReportingStub.read(request)
        }
        defer {
            release.signal()
            api.finish()
        }
        let tokyo = try #require(TimeZone(identifier: "Asia/Tokyo"))
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.loadIfNeeded(trackingRevision: 1, timeZone: chicago)
        #expect(api.requests.count == 1)

        let monthVisit = Task { await store.showMonth(offsetBy: -1) }
        #expect(await wait(for: started))
        monthVisit.cancel()
        release.signal()
        await monthVisit.value
        #expect(api.requests.count == 2)
        #expect(store.averagePercentage == nil)

        await store.loadIfNeeded(trackingRevision: 1, timeZone: chicago)
        #expect(api.requests.count == 3)
        #expect(api.requests[1].url?.query == api.requests[2].url?.query)

        let zoneVisit = Task { await store.loadIfNeeded(trackingRevision: 1, timeZone: tokyo) }
        #expect(await wait(for: started))
        zoneVisit.cancel()
        release.signal()
        await zoneVisit.value
        #expect(api.requests.count == 4)

        await store.loadIfNeeded(trackingRevision: 1, timeZone: tokyo)
        #expect(api.requests.count == 5)
    }

    @Test("reconnecting after an offline month change recovers both the calendar and hourly activity")
    func reconnectAfterOfflineMonthChangeRecoversHeatmap() async {
        let isOffline = LockedBox(false)
        let api = StubbedAPI { request, _ in
            if isOffline.get() {
                return (.stub(status: 503), Data())
            }
            return ReportingStub.read(request)
        }
        defer { api.finish() }
        let store = HistoryStore(
            client: api.client,
            connectivity: StubConnectivity(),
            timeZone: chicago,
            now: Date(timeIntervalSince1970: 1_783_000_000)
        )

        await store.loadIfNeeded(trackingRevision: 1)
        await store.loadHeatmap()
        #expect(store.heatmap != nil)

        isOffline.set(true)
        await store.showMonth(offsetBy: -1)
        await store.loadHeatmap()
        #expect(store.loadError != nil)
        #expect(store.heatmapFailed)

        // Reconnect: refreshIfVisible must recover both the unloaded month and its failed heatmap.
        isOffline.set(false)
        await store.refreshIfVisible(trackingRevision: 1)

        #expect(store.loadError == nil)
        #expect(!store.heatmapFailed)
        #expect(store.heatmap != nil)
    }
}

private final class LockedBox<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Value

    init(_ value: Value) {
        self.value = value
    }

    func get() -> Value {
        lock.withLock { value }
    }

    func set(_ newValue: Value) {
        lock.withLock { value = newValue }
    }
}

//
//  TrackingTestSupport.swift
//  TimeHexTests
//

import Foundation
@testable import TimeHex

/// Connectivity a test can flip, standing in for `NetworkMonitor`.
@MainActor
final class StubConnectivity: ConnectivityReporting {
    var isOnline: Bool

    init(isOnline: Bool = true) {
        self.isOnline = isOnline
    }
}

/// Lets a stub start answering differently partway through a test — the shape
/// every "it worked, then the network went away" case needs.
final class ResponseMode: @unchecked Sendable {
    private let lock = NSLock()
    private var failing = false

    var isFailing: Bool {
        lock.withLock { failing }
    }

    func startFailing() {
        lock.withLock { failing = true }
    }
}

/// Canned server responses for the Track tab's reads.
///
/// `nonisolated` because the stub handler runs off the test's actor; making
/// these main-actor bound would make them uncallable from the responder.
nonisolated enum TrackingStub {
    /// Answers every read `TrackingStore.load` makes, and a successful
    /// `ActionResult` for anything else, so a test only has to describe the one
    /// response it cares about.
    static func read(_ request: URLRequest, flowJSON: String) -> (HTTPURLResponse, Data) {
        switch request.stubPath {
        case "/api/flow/current": (.stub(status: 200), Fixtures.data(flowJSON))
        case "/api/entry/today": (.stub(status: 200), Fixtures.data(Fixtures.todayEntries))
        case "/api/bucket/all": (.stub(status: 200), Fixtures.data(Fixtures.buckets))
        case "/api/tag/all": (.stub(status: 200), Fixtures.data(Fixtures.tags))
        default: (.stub(status: 200), Fixtures.data(Fixtures.actionResultNull))
        }
    }

    /// A `flow/current` body with a chosen bucket and tag set, for the tag-delta
    /// cases the shared fixtures don't cover.
    static func runningFlow(bucketId: Int = 1, tagIds: [Int] = []) -> String {
        """
        {
          "Id": 12, "StartTime": 1770010000, "Duration": 60, "Description": "Existing",
          "TimeBucketId": \(bucketId), "TimeBucketName": "Deep Work", "TimeBucketCode": "DW",
          "TimeBucketColor": "#22c55e", "Code": "DW", "TextVersion": null,
          "IsRunning": true, "Tags": \(tagIds)
        }
        """
    }

    /// The API's way of rejecting an action: HTTP 200 with `Success: false`.
    static func rejection(_ message: String) -> (HTTPURLResponse, Data) {
        (.stub(status: 200), Data(#"{"Success":false,"Message":"\#(message)","ResponseObject":null}"#.utf8))
    }
}

/// A `TrackingStore` wired to a stubbed server, with the pieces a test needs to
/// poke at afterwards.
@MainActor
struct TrackingHarness {
    let store: TrackingStore
    let api: StubbedAPI
    let connectivity: StubConnectivity
    /// A throwaway suite, since these tests run in parallel and both the recents
    /// list and the widgets' snapshot are single shared keys — and the real ones
    /// live in the App Group, which a test must not scribble on.
    let defaults: UserDefaults
    /// What the widgets and the Live Activity would see.
    let snapshots: TrackingSnapshotStore

    init(
        online: Bool = true,
        concurrent: Bool = false,
        respond: @escaping @Sendable (URLRequest, Int) throws -> (HTTPURLResponse, Data)
    ) {
        let name = "timehex.tests.\(UUID().uuidString)"
        UserDefaults().removePersistentDomain(forName: name)
        defaults = UserDefaults(suiteName: name)!
        snapshots = TrackingSnapshotStore(defaults: defaults)

        api = StubbedAPI(concurrent: concurrent, respond: respond)
        connectivity = StubConnectivity(isOnline: online)
        store = TrackingStore(
            client: api.client,
            connectivity: connectivity,
            recents: BucketRecents(defaults: defaults),
            snapshotStore: snapshots
        )
    }

    /// Convenience for the common "answer every read from these fixtures" case.
    init(online: Bool = true, flowJSON: String) {
        self.init(online: online) { request, _ in
            TrackingStub.read(request, flowJSON: flowJSON)
        }
    }

    var requestPaths: [String] {
        api.requests.map(\.stubPath)
    }

    func requests(to path: String) -> [URLRequest] {
        api.requests.filter { $0.stubPath == path }
    }

    func finish() {
        api.finish()
    }
}

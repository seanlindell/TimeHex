//
//  NetworkingHardeningTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

/// #295: plain HTTP only on the local network, cancellation that stays
/// cancellation, and shared surfaces that never outlive their sign-in.
@Suite("Networking hardening")
struct NetworkingHardeningTests {
    // MARK: - IOS2-1 / SEC2-9: what counts as a local IPv6 address

    @Test(
        "public IPv6 literals are refused over plain HTTP",
        arguments: [
            "http://[2606:4700::192.168.1.1]",
            "http://[2001:4860::10.0.0.1]",
            "http://[::10.0.0.1]",
            "http://[fc::1]",
            "http://[fd1::1]",
            "http://[fe8::1]",
            "http://[fec0::1]",
            "http://[::ffff:8.8.8.8]",
            "http://[2606:4700:4700::1111]",
        ]
    )
    func publicIPv6Refused(address: String) {
        #expect(throws: ServerAddress.Invalid.insecureRemoteHost) {
            _ = try ServerAddress.normalize(address)
        }
    }

    @Test(
        "local IPv6 literals are allowed over plain HTTP",
        arguments: [
            "http://[::1]:3000",
            "http://[0:0:0:0:0:0:0:1]",
            "http://[fe80::1]",
            "http://[febf::1]",
            "http://[fd00::10]:3000",
            "http://[fc00::1]",
            "http://[::ffff:192.168.1.10]:3000",
            "http://[0:0:0:0:0:ffff:10.0.0.2]",
        ]
    )
    func localIPv6Allowed(address: String) throws {
        _ = try ServerAddress.normalize(address)
    }

    @Test("the expanded loopback spelling is loopback")
    func expandedLoopback() {
        #expect(ServerAddress.isLocalNetworkHost("0:0:0:0:0:0:0:1"))
        #expect(ServerAddress.isLocalNetworkHost("[fe80::1%en0]"))
        #expect(!ServerAddress.isLocalNetworkHost("[not-an-address]"))
    }

    // MARK: - IOS2-2: cancellation is not a failure

    @Test("cancelling a GET during retry backoff throws CancellationError and stops retrying")
    func cancelDuringBackoff() async {
        let firstAttempt = DispatchSemaphore(value: 0)
        let api = StubbedAPI(retryPolicy: RetryPolicy(maxRetries: 2, baseDelay: .seconds(10))) { _, attempt in
            if attempt == 0 {
                firstAttempt.signal()
            }
            return (.stub(status: 503), Data())
        }
        defer { api.finish() }

        let task = Task<any Error, Never> {
            do {
                _ = try await api.client.buckets()
                return URLError(.unknown)
            } catch {
                return error
            }
        }

        #expect(await wait(for: firstAttempt))
        try? await Task.sleep(for: .milliseconds(50))
        task.cancel()
        let thrown = await task.value

        #expect(thrown is CancellationError)
        #expect(api.requestCount == 1)
    }

    @Test("a request URLSession cancels surfaces as CancellationError")
    func urlCancelledIsCancellation() async {
        let api = StubbedAPI { _, _ in throw URLError(.cancelled) }
        defer { api.finish() }

        await #expect(throws: CancellationError.self) {
            _ = try await api.client.buckets()
        }
    }

    @Test("a cancelled Track load shows no error banner")
    @MainActor
    func cancelledLoadSetsNoError() async {
        let harness = TrackingHarness { request, _ in
            if request.stubPath == "/api/flow/current" {
                throw URLError(.cancelled)
            }
            return TrackingStub.read(request, flowJSON: Fixtures.currentFlowIdle)
        }
        defer { harness.finish() }

        await harness.store.load()

        #expect(harness.store.loadError == nil)
    }
}

// MARK: - IOS-6 / IOS2-3: shared surfaces follow the sign-in

@Suite("Shared surfaces follow the sign-in")
struct SnapshotOwnershipTests {
    /// The sign-in a test's snapshot store sees as current.
    final class Owner: @unchecked Sendable {
        private let lock = NSLock()
        private var value: String?

        init(_ value: String?) {
            self.value = value
        }

        var current: String? {
            get { lock.withLock { value } }
            set { lock.withLock { value = newValue } }
        }
    }

    private func makeStore(_ defaults: IsolatedDefaults, owner: Owner) -> TrackingSnapshotStore {
        TrackingSnapshotStore(defaults: defaults.suite, currentOwner: { owner.current })
    }

    @Test("a write claimed before sign-out is dropped")
    func writeAfterSignOutDropped() {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let owner = Owner("server#1")
        let store = makeStore(defaults, owner: owner)

        let claim = store.claim()
        owner.current = nil // signed out while the read was in flight
        store.clear()

        #expect(!store.save(.preview, claim: claim))
        #expect(store.merge(.flow, claim: claim) { $0.flow = TrackingSnapshot.preview.flow } == nil)
        #expect(store.load() == nil)
    }

    @Test("another account's snapshot is never read back")
    func otherOwnersSnapshotIsAMiss() {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let owner = Owner("server#1")
        let store = makeStore(defaults, owner: owner)

        #expect(store.save(.preview, claim: store.claim()))
        #expect(store.load() != nil)

        owner.current = "server#2"
        #expect(store.load() == nil)

        // The new sign-in's first partial write starts from nothing.
        let merged = store.merge(.goals, claim: store.claim()) { $0.overallPercentage = 5 }
        #expect(merged?.flow == nil)
        #expect(merged?.overallPercentage == 5)
    }

    @Test("a 401 in the background poll takes the cached flow down")
    func refreshFlowUnauthorizedClears() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let owner = Owner("server#1")
        let store = makeStore(defaults, owner: owner)
        store.save(.preview)
        #expect(store.load()?.flow != nil)

        let api = StubbedAPI(deviceToken: "revoked") { _, _ in
            (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError))
        }
        defer { api.finish() }

        await TrackingSync.refreshFlow(client: api.client, store: store)

        #expect(store.load() == nil)
    }

    @Test("a 401 for a sign-in that has since changed leaves the new cache alone")
    func staleUnauthorizedLeavesCache() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let owner = Owner("server#1")
        let store = makeStore(defaults, owner: owner)

        let api = StubbedAPI(deviceToken: "old") { _, _ in
            // Signed in again, and the new session cached its flow, while
            // the old token's request was in flight.
            owner.current = "server#2"
            store.save(.preview)
            return (.stub(status: 401), Fixtures.data(Fixtures.unauthorizedError))
        }
        defer { api.finish() }

        await TrackingSync.refreshFlow(client: api.client, store: store)

        #expect(store.load()?.flow != nil)
    }

    @Test("a refresh that outlives its sign-in publishes nothing")
    func refreshAfterSignOutPublishesNothing() async {
        let defaults = IsolatedDefaults()
        defer { defaults.clean() }
        let owner = Owner("server#1")
        let store = makeStore(defaults, owner: owner)

        let api = StubbedAPI(deviceToken: "key") { request, _ in
            owner.current = nil // signed out mid-read
            switch request.stubPath {
            case "/api/goal/progress": return (.stub(status: 200), Fixtures.data(Fixtures.goalProgress))
            case "/api/composite/percentage": return (.stub(status: 200), Fixtures.data(Fixtures.dayPercentage))
            default: return TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
            }
        }
        defer { api.finish() }

        let published = await TrackingSync.refresh(client: api.client, store: store)

        #expect(published == nil)
        #expect(store.load() == nil)

        // The same read for a sign-in that stayed is published.
        owner.current = "server#1"
        let kept = StubbedAPI(deviceToken: "key") { request, _ in
            switch request.stubPath {
            case "/api/goal/progress": (.stub(status: 200), Fixtures.data(Fixtures.goalProgress))
            case "/api/composite/percentage": (.stub(status: 200), Fixtures.data(Fixtures.dayPercentage))
            default: TrackingStub.read(request, flowJSON: Fixtures.currentFlowRunning)
            }
        }
        defer { kept.finish() }
        #expect(await TrackingSync.refresh(client: kept.client, store: store) != nil)
        #expect(store.load()?.flow != nil)
    }
}

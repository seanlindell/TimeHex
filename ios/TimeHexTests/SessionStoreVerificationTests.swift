//
//  SessionStoreVerificationTests.swift
//  TimeHexTests
//

import Foundation
import Testing
@testable import TimeHex

@Suite("Session store verification")
@MainActor
struct SessionStoreVerificationTests {
    @Test("a verification universal link extracts the token and enters the app")
    func handlesVerificationUniversalLink() async throws {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "signup-device-key", apiKeyId: 8))
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.verificationComplete))
        })

        try await session.handleIncomingURL(
            #require(URL(string: "https://stub.timehex.test/verifyemail?token=verify-me"))
        )

        let request = try #require(recorder.requests.first)
        #expect(request.url?.path == "/api/email/completeVerification")
        #expect(request.url?.query == "token=verify-me")
        #expect(session.state == .signedIn)
        #expect(session.verificationError == nil)
    }

    @Test("verification accepts a raw token and rejects empty input locally")
    func parsesVerificationInput() async throws {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "signup-device-key", apiKeyId: 8))
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.verificationComplete))
        })

        await session.completeEmailVerification(from: "  raw-token  ")

        let request = try #require(recorder.requests.first)
        #expect(request.url?.query == "token=raw-token")

        let emptySession = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.verificationComplete))
        })
        await emptySession.completeEmailVerification(from: "   ")

        await emptySession.completeEmailVerification(from: "https://timehex.net/verifyemail")

        #expect(recorder.requests.count == 1)
        #expect(emptySession.verificationError == "Paste the verification link or token from your email.")
    }

    @Test("verification token consumption is never retried")
    func doesNotRetryVerification() async {
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { request, _ in
            _ = recorder.record(request)
            throw URLError(.timedOut)
        })

        await session.completeEmailVerification(from: "single-use-token")

        #expect(recorder.requests.count == 1)
        #expect(session.verificationError == "Couldn't reach TimeHex. Please try again.")
    }

    @Test("a duplicate verification link is ignored while the first request is in flight")
    func ignoresConcurrentVerification() async {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "signup-device-key", apiKeyId: 8))
        let recorder = RequestRecorder()
        let requestStarted = DispatchSemaphore(value: 0)
        let responseGate = DispatchSemaphore(value: 0)
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorder.record(request)
            requestStarted.signal()
            guard responseGate.wait(timeout: .now() + 30) == .success else {
                throw URLError(.timedOut)
            }
            return (.stub(status: 200), Fixtures.data(Fixtures.verificationComplete))
        })

        let firstVerification = Task {
            await session.completeEmailVerification(from: "verify-once")
        }
        let didStart = await withCheckedContinuation { continuation in
            DispatchQueue.global().async {
                continuation.resume(returning: requestStarted.wait(timeout: .now() + 30) == .success)
            }
        }
        #expect(didStart)
        guard didStart else {
            responseGate.signal()
            await firstVerification.value
            return
        }

        await session.completeEmailVerification(from: "verify-once")
        responseGate.signal()
        await firstVerification.value
        await session.completeEmailVerification(from: "verify-once")

        #expect(recorder.requests.count == 1)
        #expect(session.state == .signedIn)
        #expect(session.verificationError == nil)
    }

    @Test("verification while signed out keeps a visible success notice")
    func verifiesWhileSignedOut() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.verificationComplete))
        })
        session.restore()

        await session.completeEmailVerification(from: "verify-while-signed-out")

        #expect(session.state == .signedOut)
        #expect(session.verificationNotice == "Your email has been verified.")
        #expect(session.emailVerificationRevision == 1)
    }

    @Test("continuing without verification enters the app")
    func continuesWithoutVerification() async {
        let session = SessionStore(tokenStore: InMemoryDeviceTokenStore(), responder: { _, _ in
            (.stub(status: 200), Fixtures.data(Fixtures.signupSuccess))
        })

        await session.signUp(
            username: "Sean",
            email: "sean@example.com",
            password: "hunter22",
            passwordConfirmation: "hunter22"
        )
        session.continueWithoutVerification()

        #expect(session.state == .signedIn)
        #expect(session.verificationNotice == nil)
    }

    @Test("resending verification uses the stored device token")
    func resendsVerification() async throws {
        let store = InMemoryDeviceTokenStore(token: DeviceToken(key: "signup-device-key", apiKeyId: 8))
        let recorder = RequestRecorder()
        let session = SessionStore(tokenStore: store, responder: { request, _ in
            _ = recorder.record(request)
            return (.stub(status: 200), Fixtures.data(Fixtures.verificationSent))
        })

        await session.resendVerificationEmail()

        let request = try #require(recorder.requests.first)
        #expect(request.url?.path == "/api/email/startVerification")
        #expect(request.value(forHTTPHeaderField: "Authorization") == "signup-device-key")
        #expect(session.verificationNotice == "A new verification email is on its way.")
    }
}

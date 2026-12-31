//
//  WatchSession.swift
//  TimeHex
//

import Foundation
import Observation

/// The iPhone, as the watch's sign-in needs it.
@MainActor
protocol WatchPhone: AnyObject {
    /// Throws when the iPhone can't be reached or gives no usable answer.
    func requestCredentials() async throws -> WatchLink.Reply
}

/// Who the watch app is signed in as, which is whoever the iPhone app is.
///
/// The watch holds a copy of the iPhone's device token, so signing out on the
/// iPhone, which revokes it, ends the watch's session too. The watch never
/// revokes it: it isn't the watch's to end.
@MainActor
@Observable
final class WatchSession {
    enum State: Equatable {
        /// Waiting for the iPhone's answer.
        case connecting
        case signedIn(owner: String)
        case signedOut(Reason)
    }

    enum Reason: Equatable {
        case phoneUnreachable
        case phoneSignedOut
        /// The server refused the token, and the iPhone has no other one yet.
        case tokenRejected
    }

    private(set) var state: State = .connecting
    /// The signed-in account's client; nil when signed out.
    private(set) var client: APIClient?

    @ObservationIgnored private let tokenStore: any DeviceTokenStoring
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let urlSession: URLSession
    /// Strong, though the watch's phone holds the session too: both live as
    /// long as the app, and a phone that went away would never answer.
    @ObservationIgnored private var phone: (any WatchPhone)?
    @ObservationIgnored private var isAsking = false
    /// A key the server refused, so the iPhone handing out the same one again
    /// doesn't start a loop of 401s.
    @ObservationIgnored private var rejectedKey: String?

    private static let lastChangeKey = "timehex.watch.lastSignInChange"

    /// When the iPhone sent the last word on who is signed in.
    private var lastChange: Date {
        get { Date(timeIntervalSince1970: defaults.double(forKey: Self.lastChangeKey)) }
        set { defaults.set(newValue.timeIntervalSince1970, forKey: Self.lastChangeKey) }
    }

    init(tokenStore: any DeviceTokenStoring, defaults: UserDefaults = AppGroup.defaults, urlSession: URLSession = .shared) {
        self.tokenStore = tokenStore
        self.defaults = defaults
        self.urlSession = urlSession
        openStoredSession()
    }

    func connect(to phone: any WatchPhone) {
        self.phone = phone
    }

    /// Asks the iPhone for its sign-in, unless the watch already has one.
    func askPhoneIfNeeded() async {
        guard client == nil else { return }
        await askPhone()
    }

    /// The button's version: takes even a refused key again, since the reason
    /// it was refused may be over.
    func tryAgain() async {
        rejectedKey = nil
        await askPhoneIfNeeded()
    }

    /// The iPhone app said who is signed in there.
    func phoneSignInChanged(_ signIn: WatchLink.SignIn) async {
        guard signIn.sentAt > lastChange else { return }
        lastChange = signIn.sentAt

        guard let owner = signIn.owner else {
            signOut(.phoneSignedOut)
            return
        }
        guard state != .signedIn(owner: owner) else { return }
        // Another account, another server, or a new sign-in to the same one:
        // what the watch holds is no longer the iPhone's.
        signOut(.phoneUnreachable)
        await askPhone()
    }

    private func askPhone() async {
        guard !isAsking, let phone else { return }
        isAsking = true
        defer { isAsking = false }

        do {
            var reply: WatchLink.Reply
            var knownChange: Date
            repeat {
                state = .connecting
                knownChange = lastChange
                reply = try await phone.requestCredentials()
                // Overtaken by a change the iPhone announced meanwhile. Only
                // then: an iPhone whose clock was set back answers with an
                // older date every time.
            } while lastChange != knownChange && reply.sentAt < lastChange
            lastChange = max(lastChange, reply.sentAt)
            accept(reply.credentials)
        } catch {
            state = .signedOut(.phoneUnreachable)
        }
    }

    private func accept(_ credentials: WatchLink.Credentials?) {
        guard let credentials else {
            state = .signedOut(.phoneSignedOut)
            return
        }
        guard credentials.token.key != rejectedKey else {
            state = .signedOut(.tokenRejected)
            return
        }
        ServerSelection(defaults: defaults).select(credentials.serverURL)
        // A token that can't be stored lasts until the app closes, and the
        // next launch asks again.
        try? tokenStore.save(credentials.token)
        open(credentials.token, environment: ServerSelection(defaults: defaults).environment)
    }

    private func openStoredSession() {
        let environment = ServerSelection(defaults: defaults).environment
        if let token = tokenStore.token(for: environment) {
            open(token, environment: environment)
        }
    }

    private func open(_ token: DeviceToken, environment: APIEnvironment) {
        client = APIClient(
            environment: environment,
            session: urlSession,
            tokenProvider: { token.key },
            onUnauthorized: { [weak self] in await self?.credentialRejected($0) }
        )
        state = .signedIn(owner: token.owner)
    }

    /// A 401. The iPhone may have signed in again since, with a new token.
    private func credentialRejected(_ key: String) async {
        guard client != nil, tokenStore.load().map({ $0.key == key }) ?? true else { return }
        rejectedKey = key
        signOut(.tokenRejected)
        await askPhone()
    }

    /// Forgets the account and everything kept for it on the watch.
    private func signOut(_ reason: Reason) {
        try? tokenStore.clear()
        client = nil
        BucketRecents(defaults: defaults).clear()
        WatchDayStore.clearCache(in: defaults)
        state = .signedOut(reason)
    }
}

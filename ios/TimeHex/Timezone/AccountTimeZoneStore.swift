//
//  AccountTimeZoneStore.swift
//  TimeHex
//

import Foundation
import Observation

/// Source of truth for the timezone the app does day math in.
///
/// Cached in `UserDefaults` so that a cold launch renders "today" correctly
/// before `user/timezone` comes back — without the cache the first frame would
/// use the device zone and could show the wrong day, then visibly re-render.
@MainActor
@Observable
final class AccountTimeZoneStore {
    private enum Keys {
        static let cachedName = "timehex.accountTimezone"
        /// Mirrors the web's `timehex.dismissedTimezone` localStorage key, but
        /// stays device-local: declining on iPhone shouldn't silence the browser.
        static let dismissed = "timehex.dismissedTimezone"
    }

    private static let aliases: [String: String] = {
        guard let url = Bundle.main.url(forResource: "TimezoneAliases", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let aliases = try? JSONDecoder().decode([String: String].self, from: data)
        else {
            assertionFailure("TimezoneAliases.json must be bundled with TimeHex")
            return [:]
        }
        return Dictionary(uniqueKeysWithValues: aliases.map { ($0.key.lowercased(), $0.value.lowercased()) })
    }()

    private static func canonicalName(_ name: String) -> String {
        let key = name.lowercased()
        return aliases[key] ?? key
    }

    /// IANA name from the server, e.g. `America/Chicago`. Nil until first fetch
    /// on a device that has never synced.
    private(set) var accountTimeZoneName: String?
    private(set) var isPromptingForMismatch = false
    /// The zone being saved, which Settings shows until the answer is in.
    private(set) var updatingTo: String?
    var isUpdating: Bool {
        updatingTo != nil
    }

    private var revision = 0
    private let defaults: UserDefaults
    private let deviceTimeZoneProvider: () -> TimeZone

    init(defaults: UserDefaults = .standard, deviceTimeZoneProvider: @escaping () -> TimeZone = { TimeZone.current }) {
        self.defaults = defaults
        self.deviceTimeZoneProvider = deviceTimeZoneProvider
        accountTimeZoneName = defaults.string(forKey: Keys.cachedName)
    }

    /// The zone all day math should use.
    ///
    /// Falls back to the device zone only when the account has no timezone set
    /// and nothing is cached — a new account, essentially. An unrecognized IANA
    /// name (server data newer than this device's tzdata) also falls back
    /// rather than crashing.
    var timeZone: TimeZone {
        accountTimeZoneName.flatMap(TimeZone.init(identifier:)) ?? deviceTimeZoneProvider()
    }

    var dayBoundary: DayBoundary {
        DayBoundary(timeZone: timeZone)
    }

    var deviceTimeZoneName: String {
        deviceTimeZoneProvider().identifier
    }

    /// True when the device has moved away from the account's saved zone.
    var hasMismatch: Bool {
        guard let accountTimeZoneName else { return false }
        return Self.canonicalName(accountTimeZoneName) != Self.canonicalName(deviceTimeZoneName)
    }

    // MARK: - Syncing

    /// Refreshes the cached timezone and decides whether to raise the prompt.
    ///
    /// Failures are swallowed on purpose: this runs on app launch, and a
    /// transient network error should not produce an error banner over the
    /// user's day. The cached value keeps working.
    func refresh(using client: APIClient) async {
        guard !isUpdating else { return }
        let read = revision
        let timezone: UserTimezone?
        do {
            timezone = try await client.userTimezone()
        } catch {
            // Keep whatever is cached. Written out rather than `try?` because
            // that would flatten the optional and make "request failed"
            // indistinguishable from "account has no timezone set".
            return
        }

        guard !Task.isCancelled, revision == read, !isUpdating else { return }
        if let name = timezone?.timezoneName {
            setAccountTimeZone(name)
        }
        evaluateMismatch()
    }

    /// Raises the prompt when the device zone differs from the account's and the
    /// user hasn't already declined *this specific* zone. Mirrors the web's
    /// behavior: declining is remembered until the device zone changes again.
    func evaluateMismatch() {
        guard hasMismatch else {
            // Back in sync — clear any stale dismissal so a future move prompts.
            defaults.removeObject(forKey: Keys.dismissed)
            isPromptingForMismatch = false
            return
        }

        let dismissed = defaults.string(forKey: Keys.dismissed).map { Self.canonicalName($0) }
        isPromptingForMismatch = dismissed != Self.canonicalName(deviceTimeZoneName)
    }

    /// Accepts the prompt: points the account at the device's zone.
    @discardableResult
    func adoptDeviceTimeZone(using client: APIClient) async -> Bool {
        await update(to: deviceTimeZoneName, using: client).success
    }

    /// Points the account at `name`. When it fails, the saved zone stays and
    /// the outcome's message says why.
    func update(to name: String, using client: APIClient) async -> ActionOutcome {
        let fallback = "Couldn't update timezone. Please try again."
        guard !isUpdating else { return ActionOutcome(success: false, message: fallback) }
        revision += 1
        let update = revision
        updatingTo = name
        defer { updatingTo = nil }

        var outcome: ActionOutcome
        do {
            outcome = try await client.updateTimezone(name: name).outcome
        } catch {
            outcome = .failure(error, fallback: fallback)
        }
        if outcome.isUnconfirmed, let stored = try? await client.userTimezone()?.timezoneName, stored == name {
            // The answer was lost, but the save wasn't.
            outcome = ActionOutcome(success: true, message: "")
        }
        guard outcome.success, revision == update else {
            return ActionOutcome(success: false, message: outcome.success || outcome.message.isEmpty ? fallback : outcome.message)
        }

        setAccountTimeZone(name)
        if hasMismatch {
            // Picking another zone than the device's is an answer to the prompt too.
            dismissMismatch()
        } else {
            defaults.removeObject(forKey: Keys.dismissed)
            isPromptingForMismatch = false
        }
        return outcome
    }

    /// The zones to choose from: every one the server knows, each once. A zone
    /// with several names is listed under its current one, or under the name
    /// the account has saved. The website's list is made the same way.
    func selectable(_ options: [TimezoneOption]) -> [TimezoneOption] {
        let names = Set(options.map { $0.name.lowercased() })
        let current = accountTimeZoneName.map(Self.canonicalName)
        return options.filter { option in
            if option.name == accountTimeZoneName {
                return true
            }
            let canonical = Self.canonicalName(option.name)
            return canonical != current && (canonical == option.name.lowercased() || !names.contains(canonical))
        }
    }

    /// Closing the alert alone carries no decision.
    func closePrompt() {
        isPromptingForMismatch = false
    }

    func dismissMismatch() {
        defaults.set(deviceTimeZoneName, forKey: Keys.dismissed)
        isPromptingForMismatch = false
    }

    private func setAccountTimeZone(_ name: String) {
        accountTimeZoneName = name
        defaults.set(name, forKey: Keys.cachedName)
    }

    /// Wipes cached timezone state. Called at sign-out so the next account on
    /// this device doesn't inherit the previous one's day boundaries.
    func clear() {
        revision += 1
        accountTimeZoneName = nil
        isPromptingForMismatch = false
        defaults.removeObject(forKey: Keys.cachedName)
        defaults.removeObject(forKey: Keys.dismissed)
    }
}

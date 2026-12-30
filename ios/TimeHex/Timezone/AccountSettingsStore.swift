//
//  AccountSettingsStore.swift
//  TimeHex
//

import Foundation
import Observation

/// Source of truth for the signed-in account's settings: the clock it shows
/// times with (#356), and the ones the Settings tab can change (#384). The
/// timezone has a store of its own, `AccountTimeZoneStore`.
///
/// The clock and the day ownership are cached, like the account's timezone, so
/// a cold launch or an offline one already draws times, and counts today, the
/// way the account asked for.
@MainActor
@Observable
final class AccountSettingsStore {
    private static let entryFillTypeKey = "timehex.entryFillType"

    /// The clock to draw times with. The device's until the account's is known.
    private(set) var clockFormat: ClockFormat
    /// Which day an entry that crosses midnight counts towards (#369). The
    /// server's default until the account's is known.
    private(set) var entryFillType: UserSettings.EntryFillType
    /// As the server last had them; nil until a read has succeeded.
    private(set) var settings: UserSettings?
    /// The latest read failed, so with no `settings` there is nothing to wait for.
    private(set) var lastReadFailed = false
    /// The change being saved. One at a time, so an answer can't land on top
    /// of a later choice.
    private(set) var saving: UserSettings.Change?

    @ObservationIgnored private let defaults: UserDefaults
    /// Numbers the reads, so one that is overtaken by a later read or by a
    /// save can't put back an older answer.
    @ObservationIgnored private var lastStarted = 0
    @ObservationIgnored private var lastApplied = 0
    /// Counts the sign-outs, so a save that outlives one is not applied to the
    /// next account.
    @ObservationIgnored private var account = 0

    init(defaults: UserDefaults = AppGroup.defaults) {
        self.defaults = defaults
        clockFormat = ClockFormat.cached(in: defaults)
        entryFillType = defaults.string(forKey: Self.entryFillTypeKey)
            .flatMap(UserSettings.EntryFillType.init(rawValue:)) ?? .endTime
    }

    /// What the controls show: the stored settings, with the change being saved
    /// already made. A failed or refused save goes back by itself.
    var shown: UserSettings? {
        guard let saving else { return settings }
        return settings?.applying(saving)
    }

    /// Re-reads the account's settings. Returns them, or nil when the read
    /// failed, in which case the last known ones stay.
    @discardableResult
    func refresh(using client: APIClient) async -> UserSettings? {
        lastStarted += 1
        let read = lastStarted
        lastReadFailed = false
        guard let loaded = try? await client.settings() else {
            if read == lastStarted {
                lastReadFailed = true
            }
            return nil
        }

        if read > lastApplied {
            lastApplied = read
            apply(loaded)
        }
        return loaded
    }

    /// Saves one setting and leaves the others as the server has them. When it
    /// fails, `settings` still holds the stored value and the outcome's message
    /// says why.
    func save(_ change: UserSettings.Change, using client: APIClient) async -> ActionOutcome {
        let fallback = "Couldn't save this setting. Please try again."
        guard saving == nil else { return ActionOutcome(success: false, message: fallback) }
        let account = account
        saving = change
        defer {
            if account == self.account {
                saving = nil
            }
        }

        var outcome: ActionOutcome
        do {
            outcome = try await client.updateSettings(change).outcome
        } catch {
            outcome = .failure(error, fallback: fallback)
        }
        guard account == self.account else { return outcome }

        if outcome.success {
            // Overtakes every read under way: it may have been answered before the save.
            lastStarted += 1
            lastApplied = lastStarted
            if let settings {
                apply(settings.applying(change))
            }
        } else if outcome.isUnconfirmed, let stored = await refresh(using: client), stored == stored.applying(change) {
            // The answer was lost, but the save wasn't.
            outcome = ActionOutcome(success: true, message: "")
        }
        return outcome.success || !outcome.message.isEmpty ? outcome : ActionOutcome(success: false, message: fallback)
    }

    /// The address was just confirmed in this app.
    func markEmailVerified() {
        settings?.emailVerified = true
    }

    /// Called at sign-out, so the next account on this device doesn't inherit
    /// this one's settings — not even from a read or a save still on its way.
    func clear() {
        account += 1
        lastApplied = lastStarted
        saving = nil
        settings = nil
        lastReadFailed = false
        clockFormat = .automatic
        defaults.removeObject(forKey: ClockFormat.cacheKey)
        entryFillType = .endTime
        defaults.removeObject(forKey: Self.entryFillTypeKey)
    }

    private func apply(_ new: UserSettings) {
        settings = new
        clockFormat = new.clockFormat ?? .automatic
        defaults.set(clockFormat.rawValue, forKey: ClockFormat.cacheKey)
        entryFillType = new.entryFillType
        defaults.set(entryFillType.rawValue, forKey: Self.entryFillTypeKey)
    }
}

//
//  Fixtures+Management.swift
//  TimeHexTests
//

import Foundation

/// Payloads for the endpoints only the M6 management screens read.
///
/// Split out of `Fixtures` because that enum had grown past what one type is
/// meant to hold; these are the same kind of thing, written from the same
/// sources of truth.
extension Fixtures {
    // MARK: - Buckets

    /// `bucket/alldeleted`. Same shape as `buckets`, with `Deleted` set.
    static let deletedBuckets = """
    [
      { "Id": 9, "Name": "Old Project", "Code": "OLD", "Color": "#f97316", "UserId": 7, "Deleted": true }
    ]
    """

    static let bucketDeleteImpact = """
    { "EntryCount": 12 }
    """

    // MARK: - Goals

    /// `goal/all`. `Weight` is a Postgres `decimal`, so it arrives as a
    /// **string** here even though `goal/[id]` sends a number.
    static let goals = """
    [
      { "Id": 5, "Name": "Focus time", "Code": "FOCU", "Color": "#22c55e", "UserId": 7, "Favorite": true, "Weight": "1", "Hash": null },
      { "Id": 6, "Name": "Meetings cap", "Code": "MTG", "Color": "#3b82f6", "UserId": 7, "Favorite": false, "Weight": "0.5", "Hash": "abc" }
    ]
    """

    /// `goal/[id]` — `EditGoalView`, whose `Weight` is already a number.
    static let editGoal = """
    {
      "Id": 5, "Name": "Focus time", "Code": "FOCU", "Weight": 1.5, "Color": "#22c55e",
      "UserId": 7, "Favorite": true, "Buckets": [1, 2]
    }
    """

    /// `goal/ranges/[id]`, a weekday/weekend pair with one open-ended bound.
    static let goalRanges = """
    [
      { "Id": 11, "TimeGoalId": 5, "Minimum": 7200, "Maximum": 14400, "TimeType": "weekdays" },
      { "Id": 12, "TimeGoalId": 5, "Minimum": 1800, "Maximum": null, "TimeType": "weekends" }
    ]
    """

    static let goalOverride = """
    {
      "Id": 2, "TimeGoalId": 5, "Date": "2026-08-01",
      "Minimum": 900, "Maximum": null, "Reason": "Travel day"
    }
    """

    /// How `goaloverride/*` rejects an action: the **user-facing** copy is in
    /// `ResponseObject`, not `Message`.
    static let goalOverrideRejected = """
    {
      "Success": false,
      "Message": "Could not create goal override",
      "ResponseObject": "An override already exists for this goal on this day."
    }
    """
}

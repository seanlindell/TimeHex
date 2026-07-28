//
//  Fixtures.swift
//  TimeHexTests
//

import Foundation

/// JSON payloads for every endpoint the M2/M3 screens consume.
///
/// These mirror the server's exact serialization, taken from the view models in
/// `shared/types/view` and the services that build them. Two were captured
/// verbatim from a running dev server (`utilities/timezones` and the 401 error
/// body); the rest are written from the source of truth because they need an
/// authenticated account with data in it.
///
/// Values were chosen to pin down the parts that are easy to get wrong:
/// fractional epoch seconds, milliseconds in exactly one place, nulls on every
/// nullable column, and empty collections.
enum Fixtures {
    // MARK: - Buckets & tags

    static let buckets = """
    [
      { "Id": 1, "Name": "Deep Work", "Code": "DW", "Color": "#22c55e", "UserId": 7, "Deleted": false },
      { "Id": 2, "Name": "Meetings", "Code": "MTG", "Color": "#3b82f6", "UserId": 7, "Deleted": false }
    ]
    """

    /// The totals query left-joins buckets, so name/code/color are nullable.
    static let bucketTotals = """
    [
      { "TimeBucketId": 1, "Name": "Deep Work", "Code": "DW", "Color": "#22c55e", "TotalDuration": 14400 },
      { "TimeBucketId": 9, "Name": null, "Code": null, "Color": null, "TotalDuration": 1800 }
    ]
    """

    static let tags = """
    [
      { "Id": 3, "Name": "focus", "Code": "focus", "Color": "#8b5cf6", "UserId": 7 }
    ]
    """

    // MARK: - Entries & flow

    /// Second element is the synthetic entry the server appends for the running
    /// flow — note the fractional `EndTime`, and that its `Id` is the *flow's*
    /// id, which can collide with a real entry id.
    ///
    /// That row comes from `entry/summary`, **not** `entry/today`
    /// (`EntryService.getSummaryEntries` appends it; `getTodayEntries` doesn't),
    /// so today's list is safe to edit and delete row-by-row. It stays in this
    /// fixture because the fractional timestamp is the decoding case worth
    /// pinning, and both endpoints decode into `[Entry]`.
    static let todayEntries = """
    [
      {
        "Id": 41,
        "StartTime": 1770000000,
        "EndTime": 1770007200,
        "Description": "Wrote the networking layer",
        "TimeBucketId": 1,
        "TimeBucketName": "Deep Work",
        "TimeBucketCode": "DW",
        "TimeBucketColor": "#22c55e",
        "Tags": [ { "Id": 3, "Name": "focus", "Code": "focus", "Color": "#8b5cf6" } ]
      },
      {
        "Id": 12,
        "StartTime": 1770010000,
        "EndTime": 1770012345.6789,
        "Description": null,
        "TimeBucketId": null,
        "TimeBucketName": null,
        "TimeBucketCode": null,
        "TimeBucketColor": null,
        "Tags": []
      }
    ]
    """

    static let currentFlowRunning = """
    {
      "Id": 12,
      "StartTime": 1770010000,
      "Duration": 2345.6789,
      "Description": null,
      "TimeBucketId": 1,
      "TimeBucketName": "Deep Work",
      "TimeBucketCode": "DW",
      "TimeBucketColor": "#22c55e",
      "Code": "DW",
      "TextVersion": "Deep Work: 39:05",
      "IsRunning": true,
      "Tags": [3, 4]
    }
    """

    /// Nothing running: an all-null object rather than a null body.
    static let currentFlowIdle = """
    {
      "Id": null,
      "StartTime": null,
      "Duration": null,
      "Description": null,
      "TimeBucketId": null,
      "TimeBucketName": null,
      "TimeBucketCode": null,
      "TimeBucketColor": null,
      "Code": null,
      "TextVersion": null,
      "IsRunning": false,
      "Tags": []
    }
    """

    // MARK: - Goals

    static let goalProgress = """
    [
      {
        "GoalId": 5, "Name": "Focus time", "Code": "FOCUS", "Color": "#22c55e",
        "Min": 7200, "Max": null, "Status": "incomplete",
        "Duration": 3600, "FormattedDuration": "1:00:00",
        "OverrideId": null, "OverrideReason": null
      },
      {
        "GoalId": 6, "Name": "Meetings cap", "Code": "MTG", "Color": "#3b82f6",
        "Min": null, "Max": 3600, "Status": "over",
        "Duration": 5400, "FormattedDuration": "1:30:00",
        "OverrideId": 2, "OverrideReason": "Offsite"
      }
    ]
    """

    // MARK: - Settings & timezone

    static let settings = """
    {
      "Username": "sean",
      "Email": "sean@example.com",
      "EmailVerified": true,
      "TimezoneId": 512,
      "EntryFillType": "split_time",
      "GoalPercentageCalculationType": "weight_per_minute"
    }
    """

    static let userTimezone = """
    { "TimezoneId": 512, "TimezoneName": "America/Chicago" }
    """

    /// An account that has never set a timezone.
    static let userTimezoneUnset = """
    { "TimezoneId": 0, "TimezoneName": null }
    """

    /// Captured verbatim from `GET /api/utilities/timezones` on a dev server.
    static let timezoneOptions = """
    [
      { "Id": 1, "Name": "Africa/Abidjan" },
      { "Id": 2, "Name": "Africa/Accra" },
      { "Id": 3, "Name": "Africa/Addis_Ababa" }
    ]
    """

    // MARK: - API keys & envelopes

    /// `CreatedAt` is epoch **milliseconds** here, unlike every other timestamp.
    static let apiKeys = """
    [
      { "Id": 4, "Name": "Sean's iPhone", "Permission": "edit", "CreatedAt": 1770000000000 },
      { "Id": 5, "Name": "Reporting script", "Permission": "read_only", "CreatedAt": 1769000000000 }
    ]
    """

    static let deviceTokenSuccess = """
    { "Success": true, "Message": "Device token created", "ResponseObject": { "Id": 4, "Key": "6f1c2e...-uuid" } }
    """

    static let deviceTokenBadCredentials = """
    { "Success": false, "Message": "Invalid credentials", "ResponseObject": null }
    """

    /// Throttling is a domain failure, not HTTP 429.
    static let deviceTokenRateLimited = """
    { "Success": false, "Message": "Rate limit exceeded (deviceTokenEmail)", "ResponseObject": null }
    """

    static let actionResultNull = """
    { "Success": true, "Message": "API key deleted", "ResponseObject": null }
    """

    /// Captured verbatim from the dev server: what an unauthenticated or
    /// invalid-key request returns. Note it is an h3 error body, not an
    /// `ActionResult`, so it must never be decoded as one.
    static let unauthorizedError = """
    {
      "error": true,
      "url": "http://localhost:3000/api/bucket/all",
      "statusCode": 401,
      "statusMessage": "Server Error",
      "message": "Unauthorized"
    }
    """

    static func data(_ json: String) -> Data {
        Data(json.utf8)
    }
}

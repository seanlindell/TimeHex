//
//  Fixtures+Ownership.swift
//  TimeHexTests
//

import Foundation

/// Responses from a server that applies Entry Day Ownership to every report.
extension Fixtures {
    static let travelEntries = """
    [
        {"Id":1,"StartTime":1767276000,"EndTime":1767279600,"Tags":[],
         "OwnedStartZone":"America/New_York","OwnedEndZone":"America/New_York"},
        {"Id":2,"StartTime":1767326400,"EndTime":1767333600,"OwnedEndTime":1767330000,"Tags":[],
         "OwnedStartZone":"America/New_York","OwnedEndZone":"America/New_York"},
        {"Id":3,"StartTime":1767333600,"EndTime":1767348000,"Tags":[],
         "OwnedStartZone":"America/New_York","OwnedEndZone":"America/Los_Angeles"},
        {"Id":4,"StartTime":1767351600,"EndTime":1767355200,"Tags":[],"OwnedEndZone":"Unknown/Zone"}
    ]
    """

    /// `entry/today` under `split_time`: a 23:00–01:00 entry, of which today
    /// counts 00:00–01:00. `StartTime`/`EndTime` are the stored times.
    static let splitDayEntries = """
    [
      {
        "Id": 50,
        "StartTime": 1770001200,
        "EndTime": 1770008400,
        "OwnedStartTime": 1770004800,
        "OwnedEndTime": 1770008400,
        "Description": "Late session",
        "TimeBucketId": 1,
        "TimeBucketName": "Deep Work",
        "TimeBucketCode": "DW",
        "TimeBucketColor": "#22c55e",
        "Tags": []
      }
    ]
    """

    /// `composite/day` for the second day of that entry under `split_time`.
    static let splitDayComposite = """
    {
      "entries": [
        {
          "id": 50, "start_time": 1770001200, "end_time": 1770008400,
          "owned_start_time": 1770004800, "owned_end_time": 1770008400,
          "description": "Late session",
          "time_bucket_id": 1, "time_bucket_name": "Deep Work",
          "time_bucket_code": "DW", "time_bucket_color": "#22c55e",
          "formatted_duration": null
        }
      ],
      "goalStatuses": [],
      "dayPercentage": 0
    }
    """
}

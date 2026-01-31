<template>
    
    <div>
        <div class="text-2xl font-bold">
            This is a dump of an old markdown file, copy it into a markdown editor if you want to try and use it.
        </div>
# TimeHex API Documentation V1 (2025-06-17)

# Disclaimer

TimeHex.net is in beta. It is likely there will be downtime, data loss, bugs, and security holes that are found throughout development. By using TimeHex in it's beta you are accepting the risks that come with this. There is also very little input validation so please don't try to break things.

Much better docs are coming eventually.

# Authentication

Generate and store a secure API key by going to the settings page and clicking the "Generate New API Key" button.

Save this key to a secure place, it cannot be retrieved after you leave the page. Clicking the button again will overwrite any existing API key and it will not be possible to restore the old one.

Whenever you send a request to the api, include the API key in an HTTP header called "Authorization". This will allow you to use almost any API route in the app, with the exception of routes that modify settings.

# Bucket

## GET - Bucket
https://timehex.net/api/bucket/[id]

returns: {  
color: string, 
id: number,  
name: string,  
user_id: number,  
code: string
}

## GET - All Buckets
https://timehex.net/api/bucket/all

returns:
{  
color: string,  
id: number,
name: string,  
user_id: number, 
code: string
}[]

## POST - Create Bucket
https://timehex.net/api/bucket/create

request body: {
name: string, 
code: string, 
color: string
}


## POST - Edit Bucket
https://timehex.net/api/bucket/edit

request body: {
id: number, 
name: string, 
code: string, 
color: string
}

# Entry

## GET - Get Entry
https://timehex.net/api/entry/[id]

returns: {
end_time: number  (unix timestamp in seconds),
start_time: number  (unix timestamp in seconds),
id: number,
user_id: number,
time_bucket_id: number,
description: string | null
}

## GET - Get Today
https://timhex/net/api/entry/today

Note: Based on your timezone in user settings. Never includes the current running timer.

returns: {  
id: number,
start_time: number,
end_time: number, 
description: string | null,
time_bucket_id: number | null,
time_bucket_name: string | null,
time_bucket_code: string | null, 
time_bucket_color: string | null,
code: string | null,
formatted_duration: string
}[]

## GET - Get Entries
https://timehex.net/api/entries/summary

Note: Includes the current running timer if your time range ends on the current day. Uses the date if provided, otherwise, uses the startTime/endTime if provided, otherwise uses the current day. Omits entries shorter than the given minimumDuration if provided, otherwise returns all entries in rage.

request query parameters: 
date: string? (ISO Format: yyyy-mm-dd; takes priority over startTime/endTime)
startTime: number? (unix timestamp)
endTime: number?
minimumDuration: number? (in seconds)

returns: {  
id: number;  
start_time: number;  
end_time: number;  
description: string | null;  
time_bucket_id: number | null;  
time_bucket_name: string | null;  
time_bucket_code: string | null;  
time_bucket_color: string | null;  
code: string | null;  
formatted_duration: string;  
}[]

## POST - Split Entry
https://timehex.net/api/entries/split

request body: {
id: number,
firstTimeBucketId: number?, (uses existing entry if not provided)
secondTimeBucketId: number?, (uses existing entry if not provided)
firstDescription: string,
secondDescription: string,
splitTimestamp: number (UNIX timestamp to split at)
}

## POST - Edit Entry
https://timehex.net/api/entries/edit

request body: { 
id: number, 
description: string?, (leaves existing value if omitted)
timeBucketId: number?, (leaves existing value if omitted)
startTime: number?, (leaves existing value if omitted)
endTime: number? (leaves existing value if omitted)
}

# Flow

## GET - Current Flow
https://timehex.net/api/flow/current

returns: {  
id: number,
start_time: number,
duration: number,
description: string | null,  
time_bucket_id: number | undefined,
time_bucket_name: string | undefined,  
time_bucket_code: string | undefined, 
time_bucket_color: string | undefined,  
code: string | undefined,  
text_version: string,  
is_running: boolean  
}

## POST - New Flow
https://timehex.net/api/flow/new

Note: The current flow will be converted to an entry ending at the current time.

request body: {
timeBucketId: number? (uses this code to lookup the time bucket if omitted), 
description: string? (uses blank description if omitted), 
startTime: number? (uses current time if omitted), 
code: string? (must provide timeBucketId if omitted)
}

## POST - Replace Flow
https://timehex.net/api/flow/replace

Note: The current flow will not be converted to an entry

request body: {
timeBucketId: number? (uses this code to lookup the time bucket if omitted), 
description: string? (uses blank description if omitted), 
startTime: number? (uses current time if omitted), 
code: string? (must provide timeBucketId if omitted)
}

## POST - Split Flow
https://timehex.net/api/flow/split

request body: {
id: number,
timeBucketId: number?, (time bucket to change the new flow to, uses existing flow's bucket if not provided)
code: string? (a different way to specify the new flow's time bucket),
description: string,
splitTimestamp: number? (UNIX timestamp to split at; cannot be used alongside splitTimeAgo),
splitTimeAgo: number" (number of seconds ago to split at; cannot be used alongside splitTimestamp)
}

## POST - Stop Flow
https://timehex.net/api/flow/stop

# Goal

## GET - Goals Summary
https://timhex.net/api/goals/progress

returns: {  
name: string,
code: string, 
color: string,  
min: number | null, (Minimum duration for goal to be considered "Complete")
max: number | null,  (Maximum duration allowed for goal)
status: string,
duration: number, (Total duration of time towards the goal)
formattedDuration: string  
}[]

## GET - Week's Goal Percentages
https://timehex.net/api/watch/percentages

returns: {  
date: string (MM/dd),
day: string (Mon, Tue, etc.), 
percentage: string
}[]
    </div>
</template>

<script setup lang="ts">

</script>
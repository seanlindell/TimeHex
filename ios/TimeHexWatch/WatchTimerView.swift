//
//  WatchTimerView.swift
//  TimeHexWatch
//

import SwiftUI

/// What is running, with Stop and Switch; or, when nothing is, the buckets to
/// start with one tap.
struct WatchTimerView: View {
    let store: WatchTimerStore
    @State private var isSwitching = false

    var body: some View {
        Group {
            if store.flow.isRunning, let start = store.flow.startDate {
                running(since: start)
            } else if store.hasLoaded {
                WatchBucketList(store: store, header: "Start a timer")
            } else if let error = store.loadError {
                WatchMessageView(
                    title: "Couldn't load",
                    message: error.userMessage,
                    symbol: "wifi.exclamationmark",
                    actionTitle: "Try again"
                ) { await store.refresh() }
            } else {
                ProgressView()
            }
        }
        .navigationTitle("Timer")
        .sheet(isPresented: $isSwitching) {
            NavigationStack {
                WatchBucketList(store: store, header: "Switch to") { isSwitching = false }
            }
        }
        .alert("Couldn't do that", isPresented: errorBinding) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
        .sensoryFeedback(.success, trigger: store.changeCount)
    }

    private func running(since start: Date) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    BucketChip(code: store.flow.timeBucketCode ?? "—", colorHex: store.flow.timeBucketColor, size: .compact)
                    Text(store.flow.timeBucketName ?? "No bucket")
                        .font(.headline)
                        .lineLimit(1)
                }
                .accessibilityElement(children: .combine)

                WatchElapsedText(start: start)

                if let description = store.flow.description, !description.isEmpty {
                    Text(description)
                        .font(.footnote)
                        .foregroundStyle(Theme.Colors.secondaryLabel)
                        .lineLimit(2)
                }
                if store.loadError != nil {
                    WatchStaleNote()
                }

                HStack {
                    Button {
                        Task { await store.stop() }
                    } label: {
                        Label("Stop", systemImage: "stop.fill")
                    }
                    .tint(Theme.Colors.danger)

                    Button {
                        isSwitching = true
                    } label: {
                        Label("Switch", systemImage: "arrow.left.arrow.right")
                    }
                    .tint(Theme.Colors.primary)
                }
                .labelStyle(.iconOnly)
                .disabled(store.isMutating)
                .padding(.top, 6)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            // In line with the title, clear of the rounded corners and the
            // page indicator.
            .scenePadding(.horizontal)
        }
    }

    private var errorBinding: Binding<Bool> {
        Binding(
            get: { store.actionError != nil },
            set: {
                if !$0 {
                    store.actionError = nil
                }
            }
        )
    }
}

/// The buckets, recently used first; a tap starts one.
struct WatchBucketList: View {
    let store: WatchTimerStore
    let header: String
    /// Called when a bucket is picked, before the server has answered.
    var onPick: () -> Void = {}

    var body: some View {
        List {
            Section {
                ForEach(store.choices) { bucket in
                    Button {
                        onPick()
                        Task { await store.start(bucket) }
                    } label: {
                        HStack {
                            BucketChip(code: bucket.code, colorHex: bucket.color, size: .compact)
                            Text(bucket.name)
                                .lineLimit(2)
                        }
                    }
                    .accessibilityLabel(Text("\(bucket.name), \(bucket.code)"))
                }
            } header: {
                Text(header)
            } footer: {
                if store.loadError != nil {
                    WatchStaleNote()
                } else if store.choices.isEmpty, store.hasLoaded {
                    Text(store.buckets
                        .isEmpty ? "No buckets yet. Add one on your iPhone or on the web." : "There is no other bucket to switch to.")
                }
            }
        }
        .disabled(store.isMutating)
    }
}

/// The running timer. Counts seconds while the wrist is up, and minutes in the
/// dimmed state, where the system redraws only once a minute.
struct WatchElapsedText: View {
    let start: Date

    var body: some View {
        TimelineView(.periodic(from: start, by: 1)) { context in
            let elapsed = context.date.timeIntervalSince(start)
            let isLive = context.cadence <= .seconds
            Text(isLive ? DurationFormatter.string(seconds: elapsed, alwaysShowHours: true) : DurationFormatter.compact(seconds: elapsed))
                .font(.system(size: 40, weight: .semibold, design: .rounded).monospacedDigit())
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .accessibilityLabel(Text("Elapsed time"))
                .accessibilityValue(Text(DurationFormatter.compact(seconds: elapsed)))
        }
    }
}

/// The last read failed, and what is on screen is from before that.
struct WatchStaleNote: View {
    var body: some View {
        Label("May be out of date", systemImage: "wifi.exclamationmark")
            .font(.caption2)
            .foregroundStyle(Theme.Colors.over)
    }
}

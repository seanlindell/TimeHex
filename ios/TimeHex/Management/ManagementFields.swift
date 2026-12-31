//
//  ManagementFields.swift
//  TimeHex
//

import SwiftUI

/// The name/code/color trio every bucket, tag, and goal form starts with.
///
/// Codes are 3–4 characters and upper-cased as you type, matching the web's
/// validation — they are what the pickers, chips, and charts render, so a
/// lower-case or ten-letter one would break the layout everywhere it appears.
struct IdentityFields: View {
    let namePrompt: String
    var originalCode: String?
    @Binding var name: String
    @Binding var code: String
    @Binding var colorHex: String

    @Environment(\.dynamicTypeSize) private var typeSize

    static func nameTooLong(_ name: String) -> Bool {
        name.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.count > 255
    }

    var body: some View {
        Section {
            field("Name") {
                TextField(namePrompt, text: $name)
                    .textInputAutocapitalization(.words)
            }

            field("Code") {
                TextField("Code", text: $code, prompt: Text("ABC"))
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .onChange(of: code) { _, new in
                        let upper = new.uppercased()
                        if upper != new {
                            code = upper
                        }
                    }
            }

            ColorField(colorHex: $colorHex)
        } footer: {
            SectionFooter {
                if Self.nameTooLong(name) {
                    Text("Use at most 255 characters.").foregroundStyle(Theme.Colors.error)
                }
                Text(CodeRules.requirement)
                    .foregroundStyle(CodeRules.isValid(code, original: originalCode) ? Theme.Colors.muted : Theme.Colors.error)
            }
        }
    }

    /// The label stays beside the value, so a filled field still says what it is.
    private func field(_ title: LocalizedStringKey, @ViewBuilder input: () -> some View) -> some View {
        LabeledContent {
            input().multilineTextAlignment(typeSize.isAccessibilitySize ? .leading : .trailing)
        } label: {
            Text(title).accessibilityHidden(true)
        }
    }
}

/// A bucket, tag or goal in its list: the chip beside the name, or above it at
/// the largest text sizes, where a name beside it would have no room.
struct CatalogRow<Chip: View, Detail: View>: View {
    let name: String
    @ViewBuilder var chip: Chip
    @ViewBuilder var detail: Detail

    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let isLarge = typeSize.isAccessibilitySize
        let layout = isLarge
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
            : AnyLayout(HStackLayout(spacing: Theme.Metrics.rowSpacing))

        layout {
            chip
            VStack(alignment: .leading, spacing: 2) {
                Text(name)
                    .foregroundStyle(Theme.Colors.highlighted)
                    .lineLimit(isLarge ? nil : 1)
                detail
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
    }
}

/// What the server and the web agree a bucket/tag/goal code is.
///
/// The server's rule is `/^[A-Z0-9]{3,4}$/` (`catalogValidation.ts`), so the
/// characters have to be ASCII: `isLetter` alone accepts `ÅBC`, which would
/// enable Save here and come back `Success: false` from every write endpoint.
nonisolated enum CodeRules {
    static let requirement = "A code is 3 or 4 capital letters or digits. It stands for the name in lists and charts."

    static func isValid(_ code: String, original: String? = nil) -> Bool {
        if code == original {
            return true
        }
        let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
        return (3 ... 4).contains(trimmed.count)
            && trimmed == trimmed.uppercased()
            && trimmed.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
    }
}

/// A color well bound to the stored hex string, with the web's "Random Color"
/// escape hatch next to it.
///
/// The stored value stays a string rather than becoming a `Color` because that
/// is what the API round-trips. A color the web wrote before it padded its
/// random hex may not parse at all (see `Color(hex:)`); the field swaps that
/// for a readable one on appear, so the well shows a real color and the save
/// carries one the API accepts rather than handing the bad string back.
struct ColorField: View {
    @Binding var colorHex: String

    private var color: Binding<Color> {
        Binding(
            get: { .bucket(colorHex) },
            set: { colorHex = $0.hexString }
        )
    }

    var body: some View {
        HStack(spacing: 14) {
            ColorPicker("Color", selection: color, supportsOpacity: false)

            Button("Random") {
                colorHex = Color.randomBucketHex()
            }
            .buttonStyle(.themed(.quiet))
            .font(Theme.Typography.footnote)
        }
        .onAppear {
            if Color(hex: colorHex) == nil {
                colorHex = Color.randomBucketHex()
            }
        }
    }
}

/// One optional duration bound (a goal's minimum or maximum).
///
/// Off is a real value, not an empty field: a goal can bound one end, both, or
/// neither, and "no maximum" is different from "a maximum of zero". The wheel
/// stays collapsed behind the summary because a goal can have seven ranges, and
/// fourteen expanded pickers would be unusable.
struct DurationField: View {
    let title: String
    @Binding var seconds: Int?

    @State private var isExpanded = false

    private var isEnabled: Binding<Bool> {
        Binding(
            get: { seconds != nil },
            set: { enabled in
                seconds = enabled ? (seconds ?? 0) : nil
                isExpanded = enabled
            }
        )
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Toggle(title, isOn: isEnabled)
                    .toggleStyle(.switch)

                if let seconds {
                    Button {
                        isExpanded.toggle()
                    } label: {
                        Text(DurationFormatter.string(seconds: Double(seconds), alwaysShowHours: true))
                            .font(Theme.Typography.duration)
                    }
                    .buttonStyle(.themed(.quiet))
                }
            }

            if let value = seconds, !DurationWheel.limits.contains(value) {
                Button("Use the nearest allowed duration (0–168 hours)") {
                    seconds = min(max(value, 0), DurationWheel.limits.upperBound)
                }
                .buttonStyle(.borderless)
                .foregroundStyle(Theme.Colors.primary)
            }

            if isExpanded, seconds != nil {
                DurationWheel(seconds: Binding(get: { seconds ?? 0 }, set: { seconds = $0 }))
            }
        }
    }
}

/// Hours/minutes/seconds wheels. Seconds are offered because the web's duration
/// input has them, so a goal set up there can be edited here without silently
/// rounding its bounds.
struct DurationWheel: View {
    @Binding var seconds: Int

    // GOAL_RANGE_MAX_SECONDS on the server is exactly seven days.
    private static let maximumHours = 7 * 24
    static let limits = 0 ... maximumHours * 3600

    /// Legacy bounds can exceed the current server limits. Keep the stored
    /// value intact until the user edits it, with a valid tag on each wheel.
    private var selection: Int {
        min(max(seconds, 0), Self.limits.upperBound)
    }

    var subhourOptionCount: Int {
        selection == Self.limits.upperBound ? 1 : 60
    }

    var body: some View {
        HStack(spacing: 0) {
            wheel("Hours", selection: hourBinding, count: Self.maximumHours + 1, unit: "h")
            wheel("Minutes", selection: minuteBinding, count: subhourOptionCount, unit: "m")
                .disabled(subhourOptionCount == 1)
            wheel("Seconds", selection: secondBinding, count: subhourOptionCount, unit: "s")
                .disabled(subhourOptionCount == 1)
        }
        .frame(height: 140)
    }

    /// The three wheels are a view onto one seconds count rather than three
    /// pieces of state, so they can't drift from the value being edited.
    var hourBinding: Binding<Int> {
        Binding(get: { selection / 3600 }, set: { recompose(hours: $0) })
    }

    var minuteBinding: Binding<Int> {
        Binding(get: { (selection / 60) % 60 }, set: { recompose(minutes: $0) })
    }

    var secondBinding: Binding<Int> {
        Binding(get: { selection % 60 }, set: { recompose(secs: $0) })
    }

    private func recompose(hours: Int? = nil, minutes: Int? = nil, secs: Int? = nil) {
        let hour = hours ?? selection / 3600
        let minute = minutes ?? (selection / 60) % 60
        let second = secs ?? selection % 60
        seconds = min(Self.limits.upperBound, hour * 3600 + minute * 60 + second)
    }

    private func wheel(_ label: String, selection: Binding<Int>, count: Int, unit: String) -> some View {
        Picker(label, selection: selection) {
            ForEach(0 ..< count, id: \.self) { value in
                Text("\(value) \(unit)").tag(value)
            }
        }
        .pickerStyle(.wheel)
        .frame(maxWidth: .infinity)
        .clipped()
        .accessibilityLabel(Text(label))
    }
}

/// The destructive row every editor ends with, behind a confirmation.
struct DeleteButton: View {
    let title: String
    let confirmationTitle: String
    let message: String
    let action: () -> Void

    @State private var isConfirming = false

    var body: some View {
        // `.tint` as well as the destructive role: the role reddens the title
        // but leaves the symbol on the app's green accent.
        Button(role: .destructive) {
            isConfirming = true
        } label: {
            // The role reddens the *title* but leaves the symbol on the app's
            // green accent, and `.tint` on the button doesn't reach it either —
            // so the label colours itself, or delete doesn't read as delete.
            Label(title, systemImage: "trash")
                .foregroundStyle(Theme.Colors.error)
        }
        .confirmationDialog(confirmationTitle, isPresented: $isConfirming, titleVisibility: .visible) {
            Button("Delete", role: .destructive, action: action)
        } message: {
            Text(message)
        }
    }
}

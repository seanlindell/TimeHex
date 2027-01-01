//
//  GoalCompletionWidgetLayout.swift
//  TimeHex
//

import SwiftUI
#if canImport(UIKit)
    import UIKit
#endif

/// Computes how many goals fit in the Medium and Large widgets for a given
/// usable size and Dynamic Type setting, using the real line heights of the
/// widgets' typeface so rows and `"+N more"` never clip.
nonisolated enum GoalCompletionWidgetLayout {
    nonisolated struct Plan: Equatable, Sendable {
        let columns: Int
        let visibleCount: Int
        let overflowCount: Int
        /// True when `"+N more"` should be rendered as a bottom footer rather
        /// than inline in the header (Medium puts overflow in the header unless
        /// the stale badge occupies that slot; Large always uses a bottom footer).
        let usesBottomOverflowFooter: Bool
    }

    /// Measured per-style line heights for a Dynamic Type size.
    nonisolated struct TypographyMetrics: Equatable, Sendable {
        let title3: CGFloat
        let headline: CGFloat
        let footnote: CGFloat
        let caption1: CGFloat
        let caption2: CGFloat
    }

    #if canImport(UIKit)
        private static let uiCategories: [DynamicTypeSize: UIContentSizeCategory] = [
            .xSmall: .extraSmall,
            .small: .small,
            .medium: .medium,
            .large: .large,
            .xLarge: .extraLarge,
            .xxLarge: .extraExtraLarge,
            .xxxLarge: .extraExtraExtraLarge,
            .accessibility1: .accessibilityMedium,
            .accessibility2: .accessibilityLarge,
            .accessibility3: .accessibilityExtraLarge,
            .accessibility4: .accessibilityExtraExtraLarge,
            .accessibility5: .accessibilityExtraExtraExtraLarge,
        ]
    #endif

    /// Maximum Dynamic Type sizes supported by the unscrollable widget frames.
    /// Beyond these sizes a single header + row + overflow footer exceeds the
    /// fixed widget height on compact phones, so the widget views clamp their
    /// environment to match.
    static let maxMediumDynamicTypeSize: DynamicTypeSize = .accessibility1
    static let maxLargeDynamicTypeSize: DynamicTypeSize = .accessibility2

    static func metrics(for size: DynamicTypeSize) -> TypographyMetrics {
        #if canImport(UIKit)
            let category = uiCategories[size] ?? .large
            let traits = UITraitCollection(preferredContentSizeCategory: category)
            // The sizes the widget's views use for each style, rounded up to half
            // points: a line takes whole pixels, not whole points.
            func height(_ size: CGFloat, _ style: UIFont.TextStyle) -> CGFloat {
                let system = UIFont.preferredFont(forTextStyle: style, compatibleWith: traits)
                guard let manrope = UIFont(name: ManropeWeight.medium.rawValue, size: size) else { return ceil(system.lineHeight) }
                return ceil(UIFontMetrics(forTextStyle: style).scaledFont(for: manrope, compatibleWith: traits).lineHeight * 2) / 2
            }
            return TypographyMetrics(
                title3: height(20, .title3),
                headline: height(17, .headline),
                footnote: height(13, .footnote),
                caption1: height(12, .caption1),
                caption2: height(11, .caption2)
            )
        #else
            return TypographyMetrics(title3: 25, headline: 22, footnote: 18, caption1: 16, caption2: 13)
        #endif
    }

    /// Layout plan for `systemMedium`.
    ///
    /// Uses two columns at regular text sizes so 6–8 goals fit legibly, dropping
    /// to one column at accessibility text sizes or narrow widths. When not
    /// stale, `"+N more"` sits in the header trailing slot so overflow never
    /// steals a row of goals; when both stale and overflowing, `"+N more"` moves
    /// to a bottom footer and reserves its height cleanly.
    static func mediumPlan(
        goalCount: Int,
        availableSize: CGSize,
        dynamicTypeSize: DynamicTypeSize,
        isStale: Bool
    ) -> Plan {
        guard goalCount > 0 else {
            return Plan(columns: 2, visibleCount: 0, overflowCount: 0, usesBottomOverflowFooter: false)
        }

        let effectiveSize = min(dynamicTypeSize, maxMediumDynamicTypeSize)
        let columns = (effectiveSize.isAccessibilitySize || availableSize.width < 220) ? 1 : 2
        let type = metrics(for: effectiveSize)
        let headerHeight = max(24, type.headline)
        let headerGap: CGFloat = 6
        let rowHeight = type.caption2 + 1 + 4
        let rowSpacing: CGFloat = 4
        let footerHeight = type.caption2 + 4

        let bodyHeight = max(0, availableSize.height - headerHeight - headerGap)
        let maxRowsNoFooter = max(1, Int(floor((bodyHeight + rowSpacing) / (rowHeight + rowSpacing))))
        let capacityNoFooter = min(maxRowsNoFooter, 4) * columns

        if goalCount <= capacityNoFooter {
            return Plan(
                columns: columns,
                visibleCount: goalCount,
                overflowCount: 0,
                usesBottomOverflowFooter: false
            )
        }

        // Overflowing: if not stale, "+N more" goes into the header trailing
        // slot, keeping all rows. If stale, the stale badge owns the header
        // trailing slot so "+N more" moves to a bottom footer when it fits.
        if !isStale {
            return Plan(
                columns: columns,
                visibleCount: capacityNoFooter,
                overflowCount: goalCount - capacityNoFooter,
                usesBottomOverflowFooter: false
            )
        }

        let bodyHeightWithFooter = max(0, bodyHeight - footerHeight)
        let rawRowsWithFooter = Int(floor((bodyHeightWithFooter + rowSpacing) / (rowHeight + rowSpacing)))
        if rawRowsWithFooter >= 1 {
            let capacityWithFooter = min(rawRowsWithFooter, 4) * columns
            let visible = min(goalCount, capacityWithFooter)
            return Plan(
                columns: columns,
                visibleCount: visible,
                overflowCount: goalCount - visible,
                usesBottomOverflowFooter: goalCount > visible
            )
        }

        // At extreme accessibility sizes (e.g. AX5), a row plus a bottom footer
        // cannot both fit in Medium's height; keep "+N more" in the header
        // alongside the stale indicator so the one visible row is not clipped.
        let visible = min(goalCount, columns)
        return Plan(
            columns: columns,
            visibleCount: visible,
            overflowCount: goalCount - visible,
            usesBottomOverflowFooter: false
        )
    }

    /// Layout plan for `systemLarge`.
    ///
    /// Always single-column so each goal gets its full name, progress bar,
    /// tracked/target reading, and time left. Always puts `"+N more"` in a
    /// bottom footer when goals overflow.
    static func largePlan(
        goalCount: Int,
        availableSize: CGSize,
        dynamicTypeSize: DynamicTypeSize
    ) -> Plan {
        guard goalCount > 0 else {
            return Plan(columns: 1, visibleCount: 0, overflowCount: 0, usesBottomOverflowFooter: false)
        }

        let effectiveSize = min(dynamicTypeSize, maxLargeDynamicTypeSize)
        let type = metrics(for: effectiveSize)
        // Header + 5pt bottom padding + 1pt divider + 5pt bottom padding.
        let headerHeight = max(34, type.title3 + 1 + type.caption1)
        let headerGap: CGFloat = 11
        // At accessibility sizes, each row stacks name / tracked / status / bar
        // so long names and numbers stay readable instead of colliding.
        let rowHeight: CGFloat = if effectiveSize.isAccessibilitySize {
            type.footnote + 3 + type.caption1 + 3 + type.caption1 + 3 + 5
        } else {
            type.footnote + 1 + type.caption1
        }
        let rowSpacing: CGFloat = effectiveSize.isAccessibilitySize ? 10 : 5
        let footerHeight = type.caption1 + 4

        let bodyHeight = max(0, availableSize.height - headerHeight - headerGap)
        let capacityNoFooter = max(1, Int(floor((bodyHeight + rowSpacing) / (rowHeight + rowSpacing))))

        if goalCount <= capacityNoFooter {
            return Plan(
                columns: 1,
                visibleCount: goalCount,
                overflowCount: 0,
                usesBottomOverflowFooter: false
            )
        }

        let bodyHeightWithFooter = max(0, bodyHeight - footerHeight)
        let capacityWithFooter = max(1, Int(floor((bodyHeightWithFooter + rowSpacing) / (rowHeight + rowSpacing))))
        let visible = min(goalCount, capacityWithFooter)
        return Plan(
            columns: 1,
            visibleCount: visible,
            overflowCount: goalCount - visible,
            usesBottomOverflowFooter: goalCount > visible
        )
    }

    /// Estimated total height required by the planned Medium content, used by
    /// tests to confirm the layout never clips.
    static func estimatedMediumHeight(
        plan: Plan,
        dynamicTypeSize: DynamicTypeSize
    ) -> CGFloat {
        let effectiveSize = min(dynamicTypeSize, maxMediumDynamicTypeSize)
        let type = metrics(for: effectiveSize)
        let headerHeight = max(24, type.headline)
        guard plan.visibleCount > 0 else { return headerHeight }
        let rows = Int(ceil(Double(plan.visibleCount) / Double(max(1, plan.columns))))
        let rowHeight = type.caption2 + 1 + 4
        let footerHeight = (plan.usesBottomOverflowFooter && plan.overflowCount > 0) ? (type.caption2 + 4) : 0
        return headerHeight + 6 + CGFloat(rows) * rowHeight + CGFloat(max(0, rows - 1)) * 4 + footerHeight
    }

    /// Estimated total height required by the planned Large content, used by
    /// tests to confirm the layout never clips.
    static func estimatedLargeHeight(
        plan: Plan,
        dynamicTypeSize: DynamicTypeSize
    ) -> CGFloat {
        let effectiveSize = min(dynamicTypeSize, maxLargeDynamicTypeSize)
        let type = metrics(for: effectiveSize)
        let headerHeight = max(34, type.title3 + 1 + type.caption1)
        guard plan.visibleCount > 0 else { return headerHeight }
        let rowHeight: CGFloat = if effectiveSize.isAccessibilitySize {
            type.footnote + 3 + type.caption1 + 3 + type.caption1 + 3 + 5
        } else {
            type.footnote + 1 + type.caption1
        }
        let rowSpacing: CGFloat = effectiveSize.isAccessibilitySize ? 10 : 5
        let footerHeight = (plan.usesBottomOverflowFooter && plan.overflowCount > 0) ? (type.caption1 + 4) : 0
        return headerHeight + 11
            + CGFloat(plan.visibleCount) * rowHeight
            + CGFloat(max(0, plan.visibleCount - 1)) * rowSpacing
            + footerHeight
    }
}

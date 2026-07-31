//
//  TimeHexWidgetBundle.swift
//  TimeHexWidgets
//

import SwiftUI
import WidgetKit

/// Everything this extension vends: the two Home Screen widgets and the running
/// flow's Live Activity.
@main
struct TimeHexWidgetBundle: WidgetBundle {
    var body: some Widget {
        CurrentFlowWidget()
        GoalCompletionWidget()
        FlowLiveActivity()
    }
}

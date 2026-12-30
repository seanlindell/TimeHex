# kotlinx.serialization keeps what it needs through its own consumer rules.

# Glance creates a widget's action from its class name when the widget is tapped.
# Without its constructor the tap fails with only a log line, and only in a
# release build.
-keep class * implements androidx.glance.appwidget.action.ActionCallback { <init>(); }

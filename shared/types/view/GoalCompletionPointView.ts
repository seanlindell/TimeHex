/**
 * One sample of the day's overall goal-completion percentage, used to plot how
 * completion evolves over the course of the current day.
 */
export type GoalCompletionPointView = {
    /** Wall-clock label for this sample ("HH:mm" in the user's timezone). */
    Time: string;
    /** Overall goal-completion percentage at this moment in the day. */
    Completion: number;
};

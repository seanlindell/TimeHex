/** Keep positive sub-minute estimates visible when midnight clips the window. */
export default function formatSuggestionWindow(seconds: number): string {
    return seconds < 60 ? `${seconds} seconds` : `${Math.round(seconds / 60)} minutes`;
}

import { createPrivateKey } from "node:crypto";

/**
 * The settings for Apple's push service (APNs), read from the environment on
 * every call. `isApnsConfigured()` in `server/utils/integrations.ts` delegates
 * here, so the endpoints and the services agree.
 */

/** The published iOS app. A fork built under another identifier sets APNS_TOPIC. */
const DEFAULT_TOPIC = "net.timehex.app";

const ORIGINS = {
    production: "https://api.push.apple.com",
    sandbox: "https://api.sandbox.push.apple.com",
} as const;

export type ApnsConfig = {
    teamId: string;
    keyId: string;
    /** The `.p8` key's contents, with real line breaks. */
    privateKey: string;
    /** The app's bundle ID. */
    topic: string;
    /** The APNs server for the environment the app's tokens come from. */
    origin: string;
};

type Setting = "APNS_TEAM_ID" | "APNS_KEY_ID" | "APNS_PRIVATE_KEY" | "APNS_TOPIC" | "APNS_ENVIRONMENT";
const REQUIRED = ["APNS_TEAM_ID", "APNS_KEY_ID", "APNS_PRIVATE_KEY"] as const;

function setting(name: Setting): string {
    return (process.env[name] ?? "").trim();
}

/** An unknown environment is not guessed at: either guess loses every token. */
function apnsOrigin(): string | null {
    const environment = setting("APNS_ENVIRONMENT") || "production";
    return environment === "production" || environment === "sandbox" ? ORIGINS[environment] : null;
}

/** The settings, or null when push to iOS is off. */
export function apnsConfigFromEnv(): ApnsConfig | null {
    const origin = apnsOrigin();
    if (origin === null || REQUIRED.some((name) => setting(name).length === 0)) return null;

    return {
        teamId: setting("APNS_TEAM_ID"),
        keyId: setting("APNS_KEY_ID"),
        privateKey: setting("APNS_PRIVATE_KEY").replace(/\\n/g, "\n"),
        topic: setting("APNS_TOPIC") || DEFAULT_TOPIC,
        origin,
    };
}

/** What is wrong with the settings, for the boot log. Empty when push is off. */
export function apnsConfigProblems(): string[] {
    const missing = REQUIRED.filter((name) => setting(name).length === 0);
    if (missing.length === REQUIRED.length) return [];
    if (missing.length > 0) {
        return [`${missing.join(" and ")} is not set, so push notifications to iOS are switched off.`];
    }

    if (apnsOrigin() === null) {
        return ["APNS_ENVIRONMENT must be \"production\" or \"sandbox\", so push notifications to iOS are switched off."];
    }

    try {
        const key = createPrivateKey(apnsConfigFromEnv()!.privateKey);
        if (key.asymmetricKeyDetails?.namedCurve === "prime256v1") return [];
    } catch {
        // Reported below: what the parser says can quote the key.
    }
    return ["APNS_PRIVATE_KEY is not the contents of an Apple .p8 key, so every push notification to iOS will fail."];
}

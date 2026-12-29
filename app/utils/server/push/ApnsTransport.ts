import { connect, constants, type ClientHttp2Session } from "node:http2";

export type ApnsRequest = {
    /** The APNs server, e.g. `https://api.push.apple.com`. */
    origin: string;
    deviceToken: string;
    headers: Record<string, string>;
    body: string;
};

export type ApnsResponse = {
    status: number;
    /** Apple's error string (`BadDeviceToken`, …); null on success. */
    reason: string | null;
};

export interface IApnsTransport {
    /** Send one notification. Rejects when Apple could not be reached or did not answer. */
    send(request: ApnsRequest): Promise<ApnsResponse>;
}

const RESPONSE_TIMEOUT_MS = 10_000;
// Apple asks for connections to be reused, but one left idle for long can be
// dropped by something in between without either end hearing of it.
const IDLE_TIMEOUT_MS = 5 * 60_000;
const MAX_RESPONSE_LENGTH = 4_096;

/**
 * The HTTP/2 connection to APNs, which accepts nothing older and wants it kept
 * open between pushes. `fetch` promises neither.
 */
export class ApnsTransport implements IApnsTransport {

    private sessions = new Map<string, ClientHttp2Session>();

    async send(request: ApnsRequest): Promise<ApnsResponse> {
        const open = this.sessions.get(request.origin);
        if (open !== undefined) {
            try {
                return await this.post(open, request);
            } catch {
                // Most likely a connection that had died while idle. A new one
                // settles it; if that fails too, the failure is real.
            }
        }
        return await this.post(this.connect(request.origin), request);
    }

    private connect(origin: string): ClientHttp2Session {
        const current = this.sessions.get(origin);
        if (current !== undefined) return current;

        const session = connect(origin);
        const forget = () => {
            if (this.sessions.get(origin) === session) this.sessions.delete(origin);
        };
        // A request on the session rejects by itself; without a listener the
        // session's own error would bring the process down.
        session.on("error", forget);
        session.on("goaway", forget);
        session.on("close", forget);
        session.setTimeout(IDLE_TIMEOUT_MS, () => session.close());
        // An open connection must not hold up a shutdown.
        session.unref();

        this.sessions.set(origin, session);
        return session;
    }

    private async post(session: ClientHttp2Session, { origin, deviceToken, headers, body }: ApnsRequest): Promise<ApnsResponse> {
        return await new Promise<ApnsResponse>((resolve, reject) => {
            const fail = (error: Error) => {
                clearTimeout(timer);
                // Whatever went wrong, the next push starts on a new connection.
                if (this.sessions.get(origin) === session) this.sessions.delete(origin);
                session.close();
                reject(error);
            };
            const timer = setTimeout(() => {
                session.destroy();
                fail(new Error("APNs did not answer in time"));
            }, RESPONSE_TIMEOUT_MS);

            // Throws when the session closed since it was looked up.
            let stream;
            try {
                stream = session.request({
                    ...headers,
                    [constants.HTTP2_HEADER_METHOD]: "POST",
                    [constants.HTTP2_HEADER_PATH]: `/3/device/${deviceToken}`,
                });
            } catch (error) {
                fail(error as Error);
                return;
            }

            let status = 0;
            let answer = "";
            stream.setEncoding("utf8");
            stream.on("response", (received) => {
                status = Number(received[constants.HTTP2_HEADER_STATUS]);
            });
            stream.on("data", (chunk: string) => {
                if (answer.length < MAX_RESPONSE_LENGTH) answer += chunk;
            });
            stream.on("error", fail);
            stream.on("close", () => {
                if (status === 0) {
                    fail(new Error("APNs closed the connection without answering"));
                    return;
                }
                clearTimeout(timer);
                resolve({ status, reason: parseReason(answer) });
            });
            stream.end(body);
        });
    }
}

function parseReason(answer: string): string | null {
    try {
        const { reason } = JSON.parse(answer) as { reason?: unknown };
        // It goes into the log, so only something shaped like Apple's strings.
        return typeof reason === "string" && /^[A-Za-z]{1,64}$/.test(reason) ? reason : null;
    } catch {
        return null;
    }
}

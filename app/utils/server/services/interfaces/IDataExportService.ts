import type { DataExportView } from "~~/shared/types/view/DataExportView";

/** A finished export, ready to send as an attachment. */
export type DataExportFile = {
    FileName: string;
    ContentType: string;
    Body: string | Uint8Array;
};

/**
 * The full-history data export (#138): every entry, bucket, tag, goal and
 * setting an account owns. Read from one snapshot, so the parts agree with
 * each other however busy the account is. Deliberately not gated on billing
 * state: a lapsed account keeps its export (#134).
 */
export interface IDataExportService {
    /** The whole account as one document. */
    getExport(userId: number): Promise<DataExportView>;
    /** `getExport` as a pretty-printed `.json` attachment. */
    getJsonFile(userId: number): Promise<DataExportFile>;
    /** The same data as a `.zip` of one CSV file per table, plus a README. */
    getCsvArchive(userId: number): Promise<DataExportFile>;
}

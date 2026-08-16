import type { DataExportView } from "~~/shared/types/view/DataExportView";

export interface IDataExportService {
	getDataExport(userId: number): Promise<DataExportView>;
	getCsvFiles(data: DataExportView): Record<string, string>;
	getCsvZip(data: DataExportView): Promise<Uint8Array>;
}

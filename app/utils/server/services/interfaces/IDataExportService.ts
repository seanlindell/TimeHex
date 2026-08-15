import type {
	DataExportFile,
	DataExportFormat,
} from "~~/shared/types/view/DataExportView";

export interface IDataExportService {
	exportData(userId: number, format: DataExportFormat): Promise<DataExportFile>;
}

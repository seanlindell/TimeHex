import type { ImportInput, ImportPreview, ImportResult } from "~~/shared/types/view/ImportView";
export interface IImportService {
    preview(userId: number, input: ImportInput): Promise<ImportPreview>;
    commit(userId: number, input: ImportInput): Promise<ImportResult>;
}

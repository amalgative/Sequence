export type DetectedImportFormat = "csv" | "tsv" | "xlsx" | "xml" | "xer" | "unknown";

export interface ImportPreviewSummary {
  readonly filename: string;
  readonly format: DetectedImportFormat;
  readonly sheetCount: number;
  readonly sheetNames: readonly string[];
  readonly rowCount: number;
  readonly columnNames: readonly string[];
  readonly dependencyCount: number;
  readonly resourceCount: number;
  readonly warnings: readonly string[];
  readonly sampleRows: readonly string[][];
  readonly canImport: boolean;
  readonly error?: string;
}

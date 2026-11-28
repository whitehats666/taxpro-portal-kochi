import { useState, useEffect, useCallback } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  Download,
  AlertTriangle,
  CheckCircle2,
  BookmarkPlus,
  Trash2,
} from 'lucide-react';
import { apiDownload, apiFetch } from '../lib/apiClient.ts';
import {
  downloadSampleTemplate,
  parseFinancialFile,
  type ParsedFilePreview,
} from '../lib/fileParser.ts';
import type {
  ClientSummaryRow,
  ColumnMappingConfig,
  MappingTemplate,
  UploadRecord,
} from '../types/taxpro.ts';

interface UploadWorkbenchProps {
  clients: ClientSummaryRow[];
  fixedClientId?: number;
  uploadsHistory: UploadRecord[];
  onUploadComplete: () => void;
}

const STANDARD_FIELDS: Array<{
  key: keyof ColumnMappingConfig;
  label: string;
  required?: boolean;
}> = [
  { key: 'transactionDate', label: 'Transaction Date', required: true },
  { key: 'invoiceNumber', label: 'Invoice Number' },
  { key: 'partyName', label: 'Party / Vendor / Customer' },
  { key: 'category', label: 'Expense / Ledger Category' },
  { key: 'salesAmount', label: 'Sales Amount (₹)' },
  { key: 'purchaseAmount', label: 'Purchase Amount (₹)' },
  { key: 'expenseAmount', label: 'Expense Amount (₹)' },
  { key: 'incomeAmount', label: 'Other Income (₹)' },
  { key: 'gstAmount', label: 'GST Amount (₹)' },
  { key: 'taxableValue', label: 'Taxable Value (₹)' },
  { key: 'gstDirection', label: 'GST Direction (Output / Input)' },
  { key: 'description', label: 'Description / Notes' },
];

export function UploadWorkbench({
  clients,
  fixedClientId,
  uploadsHistory,
  onUploadComplete,
}: UploadWorkbenchProps) {
  const [selectedClientId, setSelectedClientId] = useState<number>(
    fixedClientId ?? clients[0]?.id ?? 0
  );
  const [financialYear, setFinancialYear] = useState('2026-27');
  const [templates, setTemplates] = useState<MappingTemplate[]>([]);
  const [queue, setQueue] = useState<ParsedFilePreview[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [mapping, setMapping] = useState<ColumnMappingConfig>({});
  const [templateName, setTemplateName] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [lastUploadResult, setLastUploadResult] = useState<UploadRecord | null>(null);

  useEffect(() => {
    if (fixedClientId) setSelectedClientId(fixedClientId);
    else if (!selectedClientId && clients.length > 0) setSelectedClientId(clients[0].id);
  }, [fixedClientId, clients, selectedClientId]);

  const loadTemplates = useCallback(async () => {
    try {
      const res = await apiFetch<{ templates: MappingTemplate[] }>('/api/mapping-templates');
      setTemplates(res.templates);
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const activeFile = queue[activeIndex] ?? null;

  useEffect(() => {
    if (activeFile) {
      setMapping(activeFile.suggestedMapping);
    }
  }, [activeFile]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setParseError(null);
    const parsedList: ParsedFilePreview[] = [];
    for (const file of Array.from(fileList)) {
      try {
        const preview = await parseFinancialFile(file);
        parsedList.push(preview);
      } catch (err: unknown) {
        setParseError(
          `${file.name}: ${err instanceof Error ? err.message : 'Unable to parse file'}`
        );
      }
    }
    if (parsedList.length > 0) {
      setQueue((prev) => [...prev, ...parsedList]);
      setActiveIndex(queue.length);
    }
  };

  const handleApplyTemplate = (templateId: string) => {
    const found = templates.find((t) => String(t.id) === templateId);
    if (!found || !activeFile) return;
    // Match template columns that exist in current file headers
    const nextMap: ColumnMappingConfig = {};
    (Object.keys(found.mapping) as Array<keyof ColumnMappingConfig>).forEach((k) => {
      const targetCol = found.mapping[k];
      if (targetCol && activeFile.headers.includes(targetCol)) {
        nextMap[k] = targetCol;
      }
    });
    setMapping(nextMap);
  };

  const handleSaveTemplate = async () => {
    if (!templateName.trim()) return;
    try {
      await apiFetch('/api/mapping-templates', {
        method: 'POST',
        body: JSON.stringify({
          name: templateName.trim(),
          clientId: selectedClientId || null,
          mapping,
        }),
      });
      setTemplateName('');
      await loadTemplates();
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Failed to save template');
    }
  };

  const handleImportActiveFile = async () => {
    if (!activeFile || !selectedClientId) return;
    if (!mapping.transactionDate) {
      setParseError('Please map the Transaction Date column before importing.');
      return;
    }
    setProcessing(true);
    setParseError(null);
    try {
      const res = await apiFetch<{ upload: UploadRecord }>(
        `/api/clients/${selectedClientId}/uploads`,
        {
          method: 'POST',
          body: JSON.stringify({
            fileName: activeFile.fileName,
            fileType: activeFile.fileType,
            fileSize: activeFile.fileSize,
            financialYear,
            mapping,
            rows: activeFile.rows,
          }),
        }
      );
      setLastUploadResult(res.upload);
      const nextQueue = queue.filter((_, idx) => idx !== activeIndex);
      setQueue(nextQueue);
      setActiveIndex(0);
      onUploadComplete();
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : 'Upload processing failed');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Target Client & Sample Templates Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          {!fixedClientId && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Target Client *
              </label>
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(Number(e.target.value))}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md min-w-[240px]"
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName} ({c.clientCode})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Financial Year
            </label>
            <select
              value={financialYear}
              onChange={(e) => setFinancialYear(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="2026-27">FY 2026-27</option>
              <option value="2025-26">FY 2025-26</option>
              <option value="2024-25">FY 2024-25</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 mr-1">Sample Templates:</span>
          <button
            type="button"
            onClick={() => downloadSampleTemplate('xlsx')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() => downloadSampleTemplate('csv')}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV (.csv)</span>
          </button>
        </div>
      </div>

      {/* Drag & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFilesSelected(e.dataTransfer.files);
        }}
        className={`bg-white border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
          isDragging ? 'border-blue-600 bg-blue-50/40' : 'border-slate-300'
        }`}
      >
        <UploadCloud className="w-8 h-8 text-slate-400 mx-auto" />
        <h3 className="mt-3 text-sm font-semibold text-slate-900">
          Drag and drop client financial files here
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          Supports multiple Excel (.xlsx), CSV (.csv), and structured tabular PDF (.pdf) datasets
        </p>
        <label className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer">
          <span>Select Files from Computer</span>
          <input
            type="file"
            multiple
            accept=".xlsx,.xls,.csv,.pdf"
            onChange={(e) => handleFilesSelected(e.target.files)}
            className="hidden"
          />
        </label>
      </div>

      {parseError && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{parseError}</span>
        </div>
      )}

      {/* Last Upload Validation Result Report (Never Silently Discard Invalid Rows) */}
      {lastUploadResult && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              {lastUploadResult.errorRows === 0 ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              )}
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Validation Complete — {lastUploadResult.fileName}
                </h4>
                <p className="text-xs text-slate-500 tabular-nums">
                  Total Rows: {lastUploadResult.totalRows} · Imported Valid:{' '}
                  {lastUploadResult.validRows} · Flagged Errors:{' '}
                  {lastUploadResult.errorRows} · Duplicates Blocked:{' '}
                  {lastUploadResult.duplicateRows}
                </p>
              </div>
            </div>
            {lastUploadResult.errorRows > 0 && (
              <button
                type="button"
                onClick={() =>
                  apiDownload(
                    `/api/uploads/${lastUploadResult.id}/errors.csv`,
                    `validation-errors-${lastUploadResult.id}.csv`
                  )
                }
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-amber-50 border border-amber-300 text-amber-900 rounded-md hover:bg-amber-100 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Error Details CSV</span>
              </button>
            )}
          </div>

          {lastUploadResult.validationErrors.length > 0 && (
            <div className="overflow-x-auto max-h-60">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3">Row #</th>
                    <th className="py-2 px-3">Field</th>
                    <th className="py-2 px-3">Rejected Value</th>
                    <th className="py-2 px-3">Validation Issue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lastUploadResult.validationErrors.slice(0, 25).map((err, i) => (
                    <tr key={i}>
                      <td className="py-2 px-3 font-mono">{err.rowNumber}</td>
                      <td className="py-2 px-3 font-medium text-slate-800">{err.field}</td>
                      <td className="py-2 px-3 font-mono text-red-700">{err.value || 'EMPTY'}</td>
                      <td className="py-2 px-3 text-slate-600">{err.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Active File Preview & Column Mapping Workbench */}
      {activeFile && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          {/* File Queue Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 flex-wrap">
              {queue.map((f, idx) => (
                <button
                  key={`${f.fileName}-${idx}`}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                    idx === activeIndex
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{f.fileName}</span>
                  <span className="opacity-75 tabular-nums">({f.rows.length} rows)</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setQueue((prev) => prev.filter((_, i) => i !== activeIndex));
                setActiveIndex(0);
              }}
              className="text-xs text-slate-500 hover:text-red-700 flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Discard File</span>
            </button>
          </div>

          {/* Saved Templates Loader & Saver */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Apply Saved Column Mapping Template
              </label>
              <select
                defaultValue=""
                onChange={(e) => handleApplyTemplate(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
              >
                <option value="">Auto-Detected Mapping (Select template to override)</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Save Current Mapping for Future Uploads
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  placeholder="e.g., Client Custom Tally Format"
                  className="flex-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                />
                <button
                  type="button"
                  onClick={handleSaveTemplate}
                  disabled={!templateName.trim()}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>Save Template</span>
                </button>
              </div>
            </div>
          </div>

          {/* Column Mapping Grid */}
          <div>
            <h4 className="text-sm font-semibold text-slate-900 mb-3">
              Map Uploaded Columns to Standard TaxPro Fields
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {STANDARD_FIELDS.map((field) => (
                <div key={field.key}>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {field.label} {field.required && <span className="text-red-600">*</span>}
                  </label>
                  <select
                    value={mapping[field.key] || ''}
                    onChange={(e) =>
                      setMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value || undefined,
                      }))
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                  >
                    <option value="">-- Not Mapped --</option>
                    {activeFile.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Live File Preview Table */}
          <div>
            <h4 className="text-xs font-semibold text-slate-700 mb-2">
              File Preview (First 5 Detected Rows)
            </h4>
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    {activeFile.headers.map((h) => (
                      <th key={h} className="py-2 px-3 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeFile.rows.slice(0, 5).map((r, i) => (
                    <tr key={i}>
                      {activeFile.headers.map((h) => (
                        <td key={h} className="py-2 px-3 whitespace-nowrap text-slate-700">
                          {String(r[h] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleImportActiveFile}
              disabled={processing || !selectedClientId}
              className="px-5 py-2.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {processing
                ? 'Validating & Importing...'
                : `Validate & Import ${activeFile.rows.length} Rows`}
            </button>
          </div>
        </div>
      )}

      {/* Upload History Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100">
          <h4 className="text-sm font-semibold text-slate-900">Upload History</h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4">File Name</th>
                <th className="py-2.5 px-4">Format</th>
                <th className="py-2.5 px-4">FY</th>
                <th className="py-2.5 px-4 text-right">Total</th>
                <th className="py-2.5 px-4 text-right">Valid</th>
                <th className="py-2.5 px-4 text-right">Errors</th>
                <th className="py-2.5 px-4 text-right">Duplicates</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Error Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {uploadsHistory.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No files uploaded yet.
                  </td>
                </tr>
              ) : (
                uploadsHistory.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{u.fileName}</td>
                    <td className="py-3 px-4 uppercase font-mono text-slate-600">{u.fileType}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">{u.financialYear}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{u.totalRows}</td>
                    <td className="py-3 px-4 text-right font-mono text-emerald-700 tabular-nums">
                      {u.validRows}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-red-700 tabular-nums">
                      {u.errorRows}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-amber-700 tabular-nums">
                      {u.duplicateRows}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded ${
                          u.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : u.status === 'completed_with_errors'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {u.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {u.errorRows > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            apiDownload(
                              `/api/uploads/${u.id}/errors.csv`,
                              `validation-errors-${u.id}.csv`
                            )
                          }
                          className="text-blue-700 hover:underline font-medium cursor-pointer"
                        >
                          Download CSV
                        </button>
                      ) : (
                        <span className="text-slate-400">Clean</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

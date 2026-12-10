'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  TrendingUp, Database, RefreshCw, ChevronDown, Play, X, Download,
  CheckCircle2, AlertCircle, Loader2, Search as SearchIcon, ArrowUpDown,
  Maximize2, ArrowLeft, Upload, Save, ChevronLeft, ChevronRight,
} from 'lucide-react';
import { Line, Bar } from 'react-chartjs-2';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, BarElement,
  Tooltip, Legend, Filler, type Plugin,
} from 'chart.js';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Tooltip, Legend, Filler);

// Forecast bars use their own labels: the app-wide "valueLabels" plugin draws
// horizontal text that overlaps once several models sit side by side, so here each
// value is written vertically just above its own bar.
const FORECAST_BARS_PER_PAGE = 4;
const MODAL_CHARTS = ['Historical & Forecast Trend', 'Forecast by Period', 'Period-over-Period Change'];
const compactValue = (v: number) =>
  new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
const forecastBarLabelPlugin: Plugin<'bar'> = {
  id: 'forecastBarLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.font = '600 10px sans-serif';
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    chart.data.datasets.forEach((ds, di) => {
      const meta = chart.getDatasetMeta(di);
      if (meta.hidden) return;
      meta.data.forEach((el, i) => {
        const v = ds.data[i] as number | null;
        if (v == null || isNaN(Number(v))) return;
        const { x, y } = el.tooltipPosition(false);
        ctx.save();
        ctx.translate(x, y - 4);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(compactValue(Number(v)), 0, 0);
        ctx.restore();
      });
    });
    ctx.restore();
  },
};

// Data-viz palette (see the dataviz skill's reference palette) — sequential blue for
// single-hue magnitude, and the blue<->red diverging pair for the growth chart's sign.
const VIZ_BLUE = '#2563EB';
const VIZ_RED = '#e34948';
// One color per forecasting model, in a fixed order (never cycled/reassigned) — pink
// is the primary "forecast" color (actuals are blue), teal covers a second model
// (Holt-Winters, SARIMA); the extra two only come into play if the API ever adds a
// third/fourth model.
const MODEL_COLORS = ['#E8527C', '#14A59B', '#eda100', '#4a3aa7'];
const hexToRgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

// The forecasting API only knows how to build a time series out of a table that has
// exactly these three columns (case-sensitive) — a row id, a date, and an amount.
const REQUIRED_COLUMNS = ['GUID', 'Date', 'Amount'];

type Frequency = 'raw' | 'weekly' | 'monthly';

interface TableRow { GUID: string; Date: string; Amount: number; }
interface LoadedData {
  table: string;
  filter_column: string | null;
  filter_value: string | null;
  rows: number;
  data: TableRow[];
  // The actual source column names behind the generic Date/Amount shape above —
  // GUID/Date/Amount mode uses those names verbatim, but "use date column" mode
  // picks whatever date/target column the user chose (e.g. "date"/"electric_bill"),
  // so the preview table shows what the API actually returned instead of a
  // hardcoded "Date"/"Amount" label.
  dateColumnName: string;
  amountColumnName: string;
}
// The API returns historical actuals and each model's forecast as separate arrays —
// every model (Holt-Winters, SARIMA, …) gets its own forecast series plus an accuracy/
// wape score, rather than one flat series with a single "Forecast" column.
interface HistoricalPoint { Date: string; Actual: number; Type: 'historical'; }
interface ModelForecastPoint { Date: string; Forecast: number; }
interface ForecastModel { model: string; accuracy: string; wape: string; forecast: ModelForecastPoint[]; }
interface ForecastResult {
  frequency: Frequency;
  forecast_count: number;
  historical: HistoricalPoint[];
  models: ForecastModel[];
}
let toastSeq = 0;

const formatNumber = (n: number | null | undefined, maxFractionDigits = 0) =>
  n === null || n === undefined || Number.isNaN(n)
    ? '—'
    : new Intl.NumberFormat('en-IN', { maximumFractionDigits: maxFractionDigits }).format(n);

const formatDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const extractErrorMessage = (payload: any, fallback: string): string => {
  const detail = payload?.detail;
  if (!detail) return fallback;
  if (typeof detail === 'string') return detail;
  if (typeof detail?.message === 'string') return detail.message;
  if (Array.isArray(detail) && detail[0]?.msg) return detail[0].msg;
  return fallback;
};

export default function Forecast() {
  const [toasts, setToasts] = useState<{ id: number; type: 'success' | 'error' | 'info'; message: string }[]>([]);
  const addToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = ++toastSeq;
    setToasts(prev => [...prev, { id, type, message }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000);
  }, []);

  // ── Tables + per-table columns (fetched lazily, one table at a time) ───────────
  // The forecasting API sits on a very small Postgres connection pool — firing all
  // 13+ tables' /columns calls in parallel on mount reliably exhausts it ("sorry,
  // too many clients already") and a handful come back as 500s, which made whatever
  // table happened to lose that race look "unsupported" even when it wasn't. Fetching
  // only the selected table's columns, one request at a time, avoids that entirely.
  const [tables, setTables] = useState<string[]>([]);
  const [tablesLoading, setTablesLoading] = useState(true);
  const [columnsByTable, setColumnsByTable] = useState<Record<string, string[]>>({});
  const [columnsLoading, setColumnsLoading] = useState(false);
  // Numeric-only columns, for the Target column picker specifically — a forecast
  // target has to be numeric, so it's fetched from /columns_numeric instead of the
  // general /columns list used by Filter column / Selected columns.
  const [numericColumnsByTable, setNumericColumnsByTable] = useState<Record<string, string[]>>({});
  // Datetime-only columns, for the Date column picker specifically — fetched from
  // /columns_datetime for whichever table is currently selected.
  const [datetimeColumnsByTable, setDatetimeColumnsByTable] = useState<Record<string, string[]>>({});

  const loadTables = useCallback(async () => {
    setTablesLoading(true);
    try {
      const res = await fetch('/api/forecasting/tables');
      const json = await res.json();
      if (!res.ok) throw new Error(extractErrorMessage(json, 'Failed to load tables.'));
      setTables(Array.isArray(json?.tables) ? json.tables : []);
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to load tables.');
    } finally {
      setTablesLoading(false);
    }
  }, [addToast]);

  useEffect(() => { loadTables(); }, [loadTables]);

  // ── Upload a new table (CSV/Excel) straight into the forecasting API's dataset ──
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadTableName, setUploadTableName] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const closeUploadModal = () => {
    setUploadModalOpen(false);
    setUploadTableName('');
    setUploadFile(null);
  };

  const handleUploadFile = async () => {
    if (!uploadTableName.trim() || !uploadFile) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.set('file', uploadFile, uploadFile.name);
      const qs = new URLSearchParams({ table_name: uploadTableName.trim() });
      const res = await fetch(`/api/forecasting/upload-file?${qs.toString()}`, {
        method: 'POST',
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(extractErrorMessage(json, 'Failed to upload file.'));
      addToast('success', `Uploaded "${uploadFile.name}" as table "${uploadTableName.trim()}".`);
      closeUploadModal();
      loadTables(); // the new table should now show up in the Table dropdown
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to upload file.');
    } finally {
      setUploading(false);
    }
  };

  const fetchColumnsFor = useCallback(async (t: string): Promise<string[]> => {
    if (columnsByTable[t]) return columnsByTable[t];
    const res = await fetch(`/api/forecasting/tables/${encodeURIComponent(t)}/columns`);
    const json = await res.json();
    if (!res.ok) throw new Error(extractErrorMessage(json, `Failed to load columns for ${t}.`));
    const cols: string[] = Array.isArray(json?.columns) ? json.columns : [];
    setColumnsByTable(prev => ({ ...prev, [t]: cols }));
    return cols;
  }, [columnsByTable]);

  const fetchNumericColumnsFor = useCallback(async (t: string): Promise<string[]> => {
    if (numericColumnsByTable[t]) return numericColumnsByTable[t];
    const res = await fetch(`/api/forecasting/tables/${encodeURIComponent(t)}/columns_numeric`);
    const json = await res.json();
    if (!res.ok) throw new Error(extractErrorMessage(json, `Failed to load numeric columns for ${t}.`));
    const cols: string[] = Array.isArray(json?.columns) ? json.columns : [];
    setNumericColumnsByTable(prev => ({ ...prev, [t]: cols }));
    return cols;
  }, [numericColumnsByTable]);

  const fetchDatetimeColumnsFor = useCallback(async (t: string): Promise<string[]> => {
    if (datetimeColumnsByTable[t]) return datetimeColumnsByTable[t];
    const res = await fetch(`/api/forecasting/tables/${encodeURIComponent(t)}/columns_datetime`);
    const json = await res.json();
    if (!res.ok) throw new Error(extractErrorMessage(json, `Failed to load datetime columns for ${t}.`));
    const cols: string[] = Array.isArray(json?.columns) ? json.columns : [];
    setDatetimeColumnsByTable(prev => ({ ...prev, [t]: cols }));
    return cols;
  }, [datetimeColumnsByTable]);

  const isEligible = (t: string) => REQUIRED_COLUMNS.every(c => (columnsByTable[t] || []).includes(c));

  const [tableDropdownOpen, setTableDropdownOpen] = useState(false);
  const [tableSearch, setTableSearch] = useState('');
  const [tableSort, setTableSort] = useState<'asc' | 'desc'>('asc');
  const tableDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tableDropdownOpen) return;
    const onClick = (e: MouseEvent) => {
      if (tableDropdownRef.current && !tableDropdownRef.current.contains(e.target as Node)) {
        setTableDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [tableDropdownOpen]);

  const visibleTables = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const filtered = q ? tables.filter(t => t.toLowerCase().includes(q)) : tables;
    const sorted = [...filtered].sort((a, b) => a.localeCompare(b));
    return tableSort === 'asc' ? sorted : sorted.reverse();
  }, [tables, tableSearch, tableSort]);

  // ── Step 1: table + filter selection, then "load" it server-side ───────────
  const [selectedTable, setSelectedTable] = useState('');

  // Filter column is a single choice (the API only takes one filter_column per call).
  // Filter value stays multi-select — the API's comma-separated filter_value list
  // handles picking several values within that one column.
  const [filterColumn, setFilterColumn] = useState('');
  const [filterValueOptions, setFilterValueOptions] = useState<string[]>([]);
  const [selectedFilterValues, setSelectedFilterValues] = useState<string[]>([]);
  const [filterValuesLoading, setFilterValuesLoading] = useState(false);
  const [filterValueDropdownOpen, setFilterValueDropdownOpen] = useState(false);
  const filterValueDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!filterValueDropdownOpen) return;
    const onClick = (e: MouseEvent) => {
      if (filterValueDropdownRef.current && !filterValueDropdownRef.current.contains(e.target as Node)) {
        setFilterValueDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [filterValueDropdownOpen]);

  // Custom dropdown for Filter column too (not a native <select>) — same reason as
  // Table: native selects sometimes open upward when there's no room below.
  const [filterColumnDropdownOpen, setFilterColumnDropdownOpen] = useState(false);
  const filterColumnDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!filterColumnDropdownOpen) return;
    const onClick = (e: MouseEvent) => {
      if (filterColumnDropdownRef.current && !filterColumnDropdownRef.current.contains(e.target as Node)) {
        setFilterColumnDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [filterColumnDropdownOpen]);

  // Aggregation — sent to the API as "sum"/"mean", shown in the UI as "Sum"/"Average"
  // (the API's own wording is "mean", not "average").
  const [aggregation, setAggregation] = useState<'sum' | 'mean'>('sum');
  const AGGREGATION_OPTIONS: { value: 'sum' | 'mean'; label: string }[] = [
    { value: 'sum', label: 'Sum' },
    { value: 'mean', label: 'Average' },
  ];
  const [aggregationDropdownOpen, setAggregationDropdownOpen] = useState(false);
  const aggregationDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aggregationDropdownOpen) return;
    const onClick = (e: MouseEvent) => {
      if (aggregationDropdownRef.current && !aggregationDropdownRef.current.contains(e.target as Node)) {
        setAggregationDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [aggregationDropdownOpen]);

  const handleSelectFilterColumn = async (col: string) => {
    setFilterColumn(col);
    setSelectedFilterValues([]);
    setFilterValueOptions([]);
    if (!col || !selectedTable) return;
    setFilterValuesLoading(true);
    try {
      const res = await fetch(`/api/forecasting/tables/${encodeURIComponent(selectedTable)}/columns/${encodeURIComponent(col)}/values`);
      const json = await res.json();
      if (!res.ok) throw new Error(extractErrorMessage(json, 'Failed to load filter values.'));
      setFilterValueOptions(Array.isArray(json?.values) ? json.values : []);
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to load filter values.');
    } finally {
      setFilterValuesLoading(false);
    }
  };

  const toggleFilterValue = (v: string) => {
    setSelectedFilterValues(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]);
  };

  const selectedColumns = columnsByTable[selectedTable] || [];
  // Target column is restricted to numeric columns (/columns_numeric) — a forecast
  // target has to be numeric, unlike Filter column / Selected columns, which still
  // use the full column list above.
  const targetColumnOptions = numericColumnsByTable[selectedTable] || [];
  // Date column is restricted to datetime columns (/columns_datetime) for whichever
  // table is currently selected.
  const dateColumnOptions = datetimeColumnsByTable[selectedTable] || [];
  const selectedEligible = selectedTable ? isEligible(selectedTable) : false;
  // Every column the backend returns is filterable — same list as Selected columns,
  // not just the ones outside GUID/Date/Amount.
  const filterColumnOptions = selectedColumns;

  // "Use date column" always on now — the API builds the series from a chosen date +
  // target column. Hard-coded to true (no dropdown shown) instead of the old
  // True/False picker, since the GUID/Date/Amount fixed-column mode is no longer offered.
  const [useDateColumn] = useState(true);

  // Date column / Target column — single-choice dropdowns, same column list and same
  // custom-dropdown pattern as Filter column.
  const [dateColumn, setDateColumn] = useState('');
  const [dateColumnDropdownOpen, setDateColumnDropdownOpen] = useState(false);
  const dateColumnDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!dateColumnDropdownOpen) return;
    const onClick = (e: MouseEvent) => {
      if (dateColumnDropdownRef.current && !dateColumnDropdownRef.current.contains(e.target as Node)) {
        setDateColumnDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [dateColumnDropdownOpen]);

  const [targetColumn, setTargetColumn] = useState('');
  const [targetColumnDropdownOpen, setTargetColumnDropdownOpen] = useState(false);
  const targetColumnDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!targetColumnDropdownOpen) return;
    const onClick = (e: MouseEvent) => {
      if (targetColumnDropdownRef.current && !targetColumnDropdownRef.current.contains(e.target as Node)) {
        setTargetColumnDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [targetColumnDropdownOpen]);

  // "Selected columns" — every column the backend reports for this table is shown as
  // a checkbox, freely toggleable (the API happens to require GUID + Date + Amount to
  // actually build a time series, so that's the default and any other pick surfaces
  // the API's own validation error as a toast, rather than being blocked client-side).
  const [selectedColumnsForLoad, setSelectedColumnsForLoad] = useState<string[]>(REQUIRED_COLUMNS);
  const [selectedColumnsDropdownOpen, setSelectedColumnsDropdownOpen] = useState(false);
  const selectedColumnsDropdownRef = useRef<HTMLDivElement>(null);
  const toggleSelectedColumnForLoad = (c: string) => {
    setSelectedColumnsForLoad(prev => prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]);
  };
  useEffect(() => {
    if (!selectedColumnsDropdownOpen) return;
    const onClick = (e: MouseEvent) => {
      if (selectedColumnsDropdownRef.current && !selectedColumnsDropdownRef.current.contains(e.target as Node)) {
        setSelectedColumnsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [selectedColumnsDropdownOpen]);

  const [loadedData, setLoadedData] = useState<LoadedData | null>(null);
  const [dataLoading, setDataLoading] = useState(false);

  const resetDownstream = () => {
    setLoadedData(null);
    setForecastResult(null);
  };

  const handleSelectTable = async (t: string) => {
    setSelectedTable(t);
    setFilterColumn('');
    setSelectedFilterValues([]);
    setFilterValueOptions([]);
    setSelectedColumnsForLoad([]);
    setDateColumn('');
    setTargetColumn('');
    resetDownstream();
    if (!t) return;
    setColumnsLoading(true);
    try {
      const [cols] = await Promise.all([fetchColumnsFor(t), fetchNumericColumnsFor(t), fetchDatetimeColumnsFor(t)]);
      // Default to the columns the API actually needs, but leave it freely editable.
      setSelectedColumnsForLoad(REQUIRED_COLUMNS.filter(c => cols.includes(c)));
    } catch (err: any) {
      addToast('error', err?.message || `Failed to load columns for ${t}.`);
    } finally {
      setColumnsLoading(false);
    }
  };

  const handleLoadData = async () => {
    if (!selectedTable) return;
    if (useDateColumn ? (!dateColumn || !targetColumn) : selectedColumnsForLoad.length === 0) return;
    setDataLoading(true);
    resetDownstream();
    try {
      const qs = new URLSearchParams();
      if (useDateColumn) {
        qs.set('use_date_column', 'true');
        qs.set('date_column', dateColumn);
        qs.set('target_column', targetColumn);
      } else {
        qs.set('selected_columns', selectedColumnsForLoad.join(','));
      }
      if (filterColumn && selectedFilterValues.length > 0) {
        qs.set('filter_column', filterColumn);
        qs.set('filter_value', selectedFilterValues.join(','));
      }
      qs.set('aggregation', aggregation);
      const res = await fetch(`/api/forecasting/tables/${encodeURIComponent(selectedTable)}?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(extractErrorMessage(json, 'Failed to load table data.'));
      // In "use date column" mode the API names the row keys after whichever date/target
      // columns were picked (e.g. "Month"/"TotalAmount"), not GUID/Date/Amount — the
      // preview table below always reads GUID/Date/Amount, so remap onto that shape here.
      const rawRows: any[] = Array.isArray(json.data) ? json.data : [];
      const rows: TableRow[] = useDateColumn
        ? rawRows.map(r => ({ GUID: '', Date: r[dateColumn], Amount: Number(r[targetColumn]) }))
        : rawRows;
      setLoadedData({
        table: selectedTable,
        filter_column: json.filter_column ?? null,
        filter_value: json.filter_value ?? null,
        rows: json.rows ?? rawRows.length,
        data: rows,
        dateColumnName: useDateColumn ? dateColumn : 'Date',
        amountColumnName: useDateColumn ? targetColumn : 'Amount',
      });
      addToast('success', `Loaded ${formatNumber(json.rows ?? json.data?.length ?? 0)} rows from ${selectedTable}.`);
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to load table data.');
    } finally {
      setDataLoading(false);
    }
  };

  const dataSummary = useMemo(() => {
    if (!loadedData || loadedData.data.length === 0) return null;
    let min = loadedData.data[0].Date, max = loadedData.data[0].Date, total = 0;
    for (const r of loadedData.data) {
      if (r.Date < min) min = r.Date;
      if (r.Date > max) max = r.Date;
      total += Number(r.Amount) || 0;
    }
    return { min, max, total, count: loadedData.data.length };
  }, [loadedData]);

  // Preview table search + sort (over the sample of rows the API returns).
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewSortCol, setPreviewSortCol] = useState<'Date' | 'Amount'>('Date');
  const [previewSortDir, setPreviewSortDir] = useState<'asc' | 'desc'>('asc');
  const togglePreviewSort = (col: 'Date' | 'Amount') => {
    if (previewSortCol === col) setPreviewSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setPreviewSortCol(col); setPreviewSortDir('asc'); }
  };
  const previewRows = useMemo(() => {
    if (!loadedData) return [];
    const q = previewSearch.trim().toLowerCase();
    const filtered = q
      ? loadedData.data.filter(r => formatDate(r.Date).toLowerCase().includes(q) || String(r.Amount).includes(q))
      : loadedData.data;
    const sorted = [...filtered].sort((a, b) => {
      const av = previewSortCol === 'Date' ? a.Date : a.Amount;
      const bv = previewSortCol === 'Date' ? b.Date : b.Amount;
      return av < bv ? -1 : av > bv ? 1 : 0;
    });
    return previewSortDir === 'asc' ? sorted : sorted.reverse();
  }, [loadedData, previewSearch, previewSortCol, previewSortDir]);

  // ── Step 2: forecast ─────────────────────────────────────────────────────
  const [frequency, setFrequency] = useState<Frequency>('weekly');
  const [periods, setPeriods] = useState<number | ''>(4);
  const [forecastResult, setForecastResult] = useState<ForecastResult | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);

  // ── Save Actual Forecast ─────────────────────────────────────────────────
  // save_mode "all" only needs a table name; "single" also needs which model's
  // forecast to save, picked from /get_algorithms rather than typed freely.
  const [saveForecastModalOpen, setSaveForecastModalOpen] = useState(false);
  const [saveMode, setSaveMode] = useState<'single' | 'forecast'>('forecast');
  const [saveTableName, setSaveTableName] = useState('');
  const [saveModelName, setSaveModelName] = useState('');
  const [algorithms, setAlgorithms] = useState<string[]>([]);
  const [algorithmsLoading, setAlgorithmsLoading] = useState(false);
  const [savingForecast, setSavingForecast] = useState(false);

  const openSaveForecastModal = () => {
    setSaveTableName(selectedTable || '');
    setSaveMode('forecast');
    setSaveModelName('');
    setSaveForecastModalOpen(true);
  };

  const fetchAlgorithms = useCallback(async () => {
    if (algorithms.length > 0) return;
    setAlgorithmsLoading(true);
    try {
      const res = await fetch('/api/forecasting/get_algorithms');
      const json = await res.json();
      if (!res.ok) throw new Error(extractErrorMessage(json, 'Failed to load algorithms.'));
      const list: string[] = Array.isArray(json) ? json : Array.isArray(json?.algorithms) ? json.algorithms : [];
      setAlgorithms(list);
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to load algorithms.');
    } finally {
      setAlgorithmsLoading(false);
    }
  }, [algorithms, addToast]);

  useEffect(() => {
    if (saveMode === 'single' && saveForecastModalOpen) fetchAlgorithms();
  }, [saveMode, saveForecastModalOpen, fetchAlgorithms]);

  const handleSaveActualForecast = async () => {
    if (!saveTableName.trim()) { addToast('error', 'Table name is required.'); return; }
    if (saveMode === 'single' && !saveModelName) { addToast('error', 'Please select a model.'); return; }
    setSavingForecast(true);
    try {
      const qs = new URLSearchParams({ save_mode: saveMode, table_name: saveTableName.trim() });
      if (saveMode === 'single') qs.set('model_name', saveModelName);
      const res = await fetch(`/api/forecasting/save_actual_forecast?${qs.toString()}`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(extractErrorMessage(json, 'Failed to save forecast.'));
      addToast('success', 'Forecast saved.');
      setSaveForecastModalOpen(false);
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to save forecast.');
    } finally {
      setSavingForecast(false);
    }
  };

  // Chart date range filter — the API's Date values are plain "YYYY-MM-DD" strings,
  // same format <input type="date"> uses, so they compare/filter lexicographically
  // with no parsing needed. Empty string on either end means "no bound".
  const [chartDateFrom, setChartDateFrom] = useState('');
  const [chartDateTo, setChartDateTo] = useState('');
  // Which quick-range button (if any) produced the current from/to — cleared as
  // soon as the user edits either date field by hand, so the highlighted button
  // never lies about what's actually being shown.
  const [activeRangePreset, setActiveRangePreset] = useState<string | null>('all');
  const chartDateBounds = useMemo(() => {
    if (!forecastResult) return null;
    const allDates = [
      ...forecastResult.historical.map(d => d.Date),
      ...forecastResult.models.flatMap(m => m.forecast.map(d => d.Date)),
    ];
    if (allDates.length === 0) return null;
    let min = allDates[0], max = allDates[0];
    for (const d of allDates) {
      if (d < min) min = d;
      if (d > max) max = d;
    }
    return { min, max };
  }, [forecastResult]);

  // Quick-range presets (All, then every 1M–12M), styled like a stock-chart range
  // picker — "from" is N months back from the data's latest date, clamped to its
  // earliest.
  const RANGE_PRESETS: { key: string; label: string; months: number | null }[] = [
    { key: 'all', label: 'All', months: null },
    ...Array.from({ length: 12 }, (_, i) => {
      const n = i + 1;
      return { key: `${n}m`, label: n === 12 ? '1Y' : `${n}M`, months: n };
    }),
  ];
  const applyRangePreset = (preset: typeof RANGE_PRESETS[number]) => {
    setActiveRangePreset(preset.key);
    if (preset.months === null || !chartDateBounds) {
      setChartDateFrom('');
      setChartDateTo('');
      return;
    }
    const max = new Date(`${chartDateBounds.max}T00:00:00`);
    const from = new Date(max);
    from.setMonth(from.getMonth() - preset.months);
    const fromStr = from.toISOString().slice(0, 10);
    setChartDateTo(chartDateBounds.max);
    setChartDateFrom(fromStr < chartDateBounds.min ? chartDateBounds.min : fromStr);
  };

  // Total distinct dates across historical + every model, unfiltered — the "of Y
  // points" half of the chart's date-filter counter.
  const totalChartPoints = useMemo(() => {
    if (!forecastResult) return 0;
    const dateSet = new Set<string>();
    forecastResult.historical.forEach(d => dateSet.add(d.Date));
    forecastResult.models.forEach(m => m.forecast.forEach(d => dateSet.add(d.Date)));
    return dateSet.size;
  }, [forecastResult]);

  // Results — two independent tables instead of one wide grid: "Actual Data" (every
  // historical point) and "Forecast Data" (every model's forecast, flattened into one
  // row per date+model with an Algorithm column), side by side like a before/after
  // read of the series. Each has its own small sort control.
  const [actualSortCol, setActualSortCol] = useState<'Date' | 'Value'>('Date');
  const [actualSortDir, setActualSortDir] = useState<'asc' | 'desc'>('asc');
  const toggleActualSort = (col: 'Date' | 'Value') => {
    if (actualSortCol === col) setActualSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setActualSortCol(col); setActualSortDir('asc'); }
  };

  const [forecastRowSortCol, setForecastRowSortCol] = useState<'Date' | 'Value' | 'Algorithm'>('Date');
  const [forecastRowSortDir, setForecastRowSortDir] = useState<'asc' | 'desc'>('asc');
  const toggleForecastRowSort = (col: 'Date' | 'Value' | 'Algorithm') => {
    if (forecastRowSortCol === col) setForecastRowSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setForecastRowSortCol(col); setForecastRowSortDir('asc'); }
  };

  const actualRows = useMemo(() => {
    if (!forecastResult) return [];
    const rows = forecastResult.historical.map(d => ({ Date: d.Date, Value: d.Actual }));
    return [...rows].sort((a, b) => {
      const cmp = actualSortCol === 'Date' ? a.Date.localeCompare(b.Date) : a.Value - b.Value;
      return actualSortDir === 'asc' ? cmp : -cmp;
    });
  }, [forecastResult, actualSortCol, actualSortDir]);

  const forecastRows = useMemo(() => {
    if (!forecastResult) return [];
    const rows: { Date: string; Value: number; Algorithm: string; colorIndex: number }[] = [];
    forecastResult.models.forEach((m, i) => {
      m.forecast.forEach(d => rows.push({ Date: d.Date, Value: d.Forecast, Algorithm: m.model, colorIndex: i }));
    });
    return [...rows].sort((a, b) => {
      let cmp: number;
      if (forecastRowSortCol === 'Date') cmp = a.Date.localeCompare(b.Date) || a.colorIndex - b.colorIndex;
      else if (forecastRowSortCol === 'Value') cmp = a.Value - b.Value;
      else cmp = a.Algorithm.localeCompare(b.Algorithm);
      return forecastRowSortDir === 'asc' ? cmp : -cmp;
    });
  }, [forecastResult, forecastRowSortCol, forecastRowSortDir]);

  const handleRunForecast = async () => {
    if (!loadedData) { addToast('error', 'Load a table’s data first.'); return; }
    setForecastLoading(true);
    setChartDateFrom('');
    setChartDateTo('');
    try {
      const qs = new URLSearchParams({ frequency, count: String(periods || 1) });
      const res = await fetch(`/api/forecasting/forecast?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(extractErrorMessage(json, 'Failed to generate forecast.'));
      setForecastResult(json);
    } catch (err: any) {
      addToast('error', err?.message || 'Failed to generate forecast.');
    } finally {
      setForecastLoading(false);
    }
  };

  const downloadForecast = () => {
    if (!forecastResult) return;
    // Exports the same two tables the page shows — Actual Data and Forecast Data —
    // as separate sheets, in whatever sort order is currently applied to each.
    const wb = XLSX.utils.book_new();
    const actualWs = XLSX.utils.json_to_sheet(
      actualRows.map(r => ({ 'Actual Date': r.Date, 'Actual Value': r.Value }))
    );
    XLSX.utils.book_append_sheet(wb, actualWs, 'Actual Data');
    const forecastWs = XLSX.utils.json_to_sheet(
      forecastRows.map(r => ({ 'Forecast Date': r.Date, 'Forecast Value': r.Value, Algorithm: r.Algorithm }))
    );
    XLSX.utils.book_append_sheet(wb, forecastWs, 'Forecast Data');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    saveAs(new Blob([buf], { type: 'application/octet-stream' }), `forecast_${selectedTable}_${frequency}.xlsx`);
  };

  // Shared by all three charts below, so the date-range filter scopes them together.
  const filteredHistorical = useMemo(() => {
    if (!forecastResult) return [];
    return forecastResult.historical.filter(d =>
      (!chartDateFrom || d.Date >= chartDateFrom) && (!chartDateTo || d.Date <= chartDateTo)
    );
  }, [forecastResult, chartDateFrom, chartDateTo]);

  const filteredModels = useMemo(() => {
    if (!forecastResult) return [];
    return forecastResult.models.map(m => ({
      ...m,
      forecast: m.forecast.filter(d =>
        (!chartDateFrom || d.Date >= chartDateFrom) && (!chartDateTo || d.Date <= chartDateTo)
      ),
    }));
  }, [forecastResult, chartDateFrom, chartDateTo]);

  // Chart 1 — "Historical & Forecast Trend": historical (green) plus one line per
  // model, each its own color from MODEL_COLORS — Holt-Winters and SARIMA today, so
  // green + blue + red = the "3 different color graph". All series share one date
  // axis (the union of every date across historical + every model's forecast); a
  // series is null on dates outside its own range, so Chart.js naturally breaks the
  // line there. To avoid a gap at the hand-off, the last historical point is also
  // seeded as each model's starting value, so its line picks up exactly where the
  // green one ends instead of jumping in from nothing.
  // Highest-accuracy model's accuracy string, for the "Best Accuracy" stat tile.
  const bestModelAccuracy = useMemo(() => {
    if (!forecastResult || forecastResult.models.length === 0) return null;
    const best = [...forecastResult.models].sort(
      (a, b) => (parseFloat(b.accuracy) || 0) - (parseFloat(a.accuracy) || 0)
    )[0];
    return best?.accuracy ?? null;
  }, [forecastResult]);

  const chartData = useMemo(() => {
    if (!forecastResult) return null;
    const hist = filteredHistorical;
    const models = filteredModels;
    if (hist.length === 0 && models.every(m => m.forecast.length === 0)) return null;

    const dateSet = new Set<string>();
    hist.forEach(d => dateSet.add(d.Date));
    models.forEach(m => m.forecast.forEach(d => dateSet.add(d.Date)));
    const dates = Array.from(dateSet).sort();

    const histMap = new Map(hist.map(d => [d.Date, d.Actual]));
    const lastHistoricalDate = hist.length ? hist[hist.length - 1].Date : null;
    const lastHistoricalValue = lastHistoricalDate !== null ? histMap.get(lastHistoricalDate) ?? null : null;

    return {
      labels: dates.map(formatDate),
      datasets: [
        {
          label: 'Historical',
          data: dates.map(d => histMap.has(d) ? histMap.get(d)! : null),
          borderColor: VIZ_BLUE,
          backgroundColor: hexToRgba(VIZ_BLUE, 0.10),
          pointBackgroundColor: VIZ_BLUE,
          pointRadius: 3,
          pointHoverRadius: 6,
          tension: 0.3,
          fill: true,
          spanGaps: false,
        },
        ...models.map((m, i) => {
          const fMap = new Map(m.forecast.map(d => [d.Date, d.Forecast]));
          const color = MODEL_COLORS[i % MODEL_COLORS.length];
          return {
            label: m.model,
            data: dates.map(d => {
              if (fMap.has(d)) return fMap.get(d)!;
              if (d === lastHistoricalDate && lastHistoricalValue !== null) return lastHistoricalValue;
              return null;
            }),
            borderColor: color,
            borderDash: [6, 4],
            backgroundColor: hexToRgba(color, 0.12),
            pointBackgroundColor: color,
            pointRadius: (ctx: any) => dates[ctx.dataIndex] === lastHistoricalDate ? 0 : 3,
            pointHoverRadius: 6,
            tension: 0.3,
            fill: true,
            spanGaps: false,
          };
        }),
      ],
    };
  }, [forecastResult, filteredHistorical, filteredModels]);

  // Chart 2 — "Forecast by period": a magnitude comparison across periods, grouped
  // bars — one series per model, same colors as the line chart above so a model reads
  // as the same color everywhere.
  const barPeriods = useMemo(() => {
    const periodSet = new Set<string>();
    filteredModels.forEach(m => m.forecast.forEach(d => periodSet.add(d.Date)));
    return Array.from(periodSet).sort();
  }, [filteredModels]);
  const [barPage, setBarPage] = useState(0);
  const barPageCount = Math.max(1, Math.ceil(barPeriods.length / FORECAST_BARS_PER_PAGE));
  useEffect(() => { setBarPage(0); }, [barPeriods]);
  const barChartData = useMemo(() => {
    const models = filteredModels;
    const page = Math.min(barPage, barPageCount - 1);
    const periods = barPeriods.slice(page * FORECAST_BARS_PER_PAGE, (page + 1) * FORECAST_BARS_PER_PAGE);
    if (periods.length === 0) return null;
    return {
      labels: periods.map(formatDate),
      datasets: models.map((m, i) => {
        const map = new Map(m.forecast.map(d => [d.Date, d.Forecast]));
        return {
          label: m.model,
          data: periods.map(p => map.has(p) ? map.get(p)! : null),
          backgroundColor: MODEL_COLORS[i % MODEL_COLORS.length],
          borderRadius: 4,
          maxBarThickness: 48,
        };
      }),
    };
  }, [filteredModels, barPeriods, barPage, barPageCount]);

  // Chart 3 — "Period-over-period change": % change vs the previous point, walking
  // through historical actuals and then — since only one series can plot a sign per
  // bar — the single most accurate model's forecast for the future leg. Diverging
  // measure (growth vs decline against a 0% baseline), so it gets the diverging
  // blue<->red pair rather than a second sequential hue.
  const changeChartData = useMemo(() => {
    if (!forecastResult) return null;
    const bestModel = [...filteredModels].sort(
      (a, b) => (parseFloat(b.accuracy) || 0) - (parseFloat(a.accuracy) || 0)
    )[0];
    const combined = [
      ...filteredHistorical.map(d => ({ Date: d.Date, value: d.Actual })),
      ...(bestModel ? bestModel.forecast.map(d => ({ Date: d.Date, value: d.Forecast })) : []),
    ].sort((a, b) => a.Date.localeCompare(b.Date));
    if (combined.length < 2) return null;
    // Skip index 0 — it has no previous point to compare against.
    const entries = combined.slice(1).map((d, i) => {
      const prev = combined[i].value;
      const change = prev === 0 ? null : ((d.value - prev) / Math.abs(prev)) * 100;
      return { label: formatDate(d.Date), change };
    }).filter(e => e.change !== null);
    if (entries.length === 0) return null;
    return {
      labels: entries.map(e => e.label),
      datasets: [{
        label: `Change vs previous period${bestModel ? ` (${bestModel.model})` : ''}`,
        data: entries.map(e => e.change),
        backgroundColor: entries.map(e => (e.change as number) < 0 ? VIZ_RED : VIZ_BLUE),
        borderRadius: 4,
        maxBarThickness: 32,
      }],
    };
  }, [forecastResult, filteredHistorical, filteredModels]);

  // Shared between the inline chart and its expanded modal view, so tooltip/legend
  // behavior stays identical in both places.
  const chartOptions = useMemo(() => ({
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true, position: 'top' as const, align: 'end' as const, labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 11 } } },
      tooltip: {
        callbacks: {
          label: (ctx: any) => `${ctx.dataset.label}: ₹${formatNumber(Number(ctx.parsed.y))}`,
        },
      },
    },
    scales: {
      y: { ticks: { callback: (v: any) => `₹${formatNumber(Number(v))}` } },
    },
  }), []);

  // One bar series per model now, so the legend is what tells them apart.
  const barChartOptions = useMemo(() => ({
    maintainAspectRatio: false,
    layout: { padding: { top: 8 } },
    plugins: {
      valueLabels: false, // replaced by forecastBarLabelPlugin (vertical, no overlap)
      legend: { display: true, position: 'top' as const, align: 'end' as const, labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 11 } } },
      tooltip: { callbacks: { label: (ctx: any) => `${ctx.dataset.label}: ₹${formatNumber(Number(ctx.parsed.y))}` } },
    },
    scales: {
      y: { grace: '18%', ticks: { callback: (v: any) => `₹${formatNumber(Number(v))}` } },
    },
  }), []);

  const changeChartOptions = useMemo(() => ({
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: (ctx: any) => `${Number(ctx.parsed.y) >= 0 ? '+' : ''}${Number(ctx.parsed.y).toFixed(1)}%` } },
    },
    scales: {
      y: {
        ticks: { callback: (v: any) => `${Number(v) >= 0 ? '+' : ''}${Number(v)}%` },
        grid: { color: (ctx: any) => ctx.tick.value === 0 ? '#c3c2b7' : '#e1e0d9' },
      },
    },
  }), []);

  const [chartModalOpen, setChartModalOpen] = useState(false);
  const [modalChartIndex, setModalChartIndex] = useState(0);
  // Escape closes the expanded chart, same as the modal's own Back button.
  useEffect(() => {
    if (!chartModalOpen) return;
    setModalChartIndex(0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setChartModalOpen(false);
      // ←/→ switch charts, but not while typing in the date inputs.
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') setModalChartIndex(i => Math.min(MODAL_CHARTS.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setModalChartIndex(i => Math.max(0, i - 1));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [chartModalOpen]);

  // The date-range filter — shared markup between the inline card and the expanded
  // modal (only the size classes on the inputs/text differ slightly by `compact`).
  // Prev / Next through forecast periods, FORECAST_BARS_PER_PAGE at a time.
  const renderBarPager = () => {
    if (barPeriods.length <= FORECAST_BARS_PER_PAGE) return null;
    const page = Math.min(barPage, barPageCount - 1);
    const from = page * FORECAST_BARS_PER_PAGE + 1;
    const to = Math.min(barPeriods.length, from + FORECAST_BARS_PER_PAGE - 1);
    const btn = 'flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-card-border text-accent hover:bg-tint disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-not-allowed';
    return (
      <div className="flex items-center justify-end gap-2 mt-2">
        <span className="text-[11px] text-gray-500 mr-1">Periods {from}–{to} of {barPeriods.length}</span>
        <button type="button" className={btn} disabled={page === 0} onClick={() => setBarPage(page - 1)}>
          <ChevronLeft className="w-3.5 h-3.5" /> Prev
        </button>
        <button type="button" className={btn} disabled={page >= barPageCount - 1} onClick={() => setBarPage(page + 1)}>
          Next <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  const renderChartDateFilter = (compact: boolean) => (
    <div className={compact ? 'mb-3' : 'mb-4'}>
      <p className="text-[11px] text-gray-500 mb-1.5">
        Filter the chart to a date range — pick a <b>From</b> and/or <b>To</b> date below.
      </p>
      <div className="flex flex-wrap items-end gap-3">
      <div>
        <label className="block text-[11px] font-semibold text-gray-500 mb-1">From date</label>
        <input
          type="date"
          value={chartDateFrom}
          min={chartDateBounds?.min}
          max={chartDateTo || chartDateBounds?.max}
          onChange={e => { setChartDateFrom(e.target.value); setActiveRangePreset(null); }}
          className={`px-2 py-1 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-400 ${compact ? 'text-xs' : 'text-sm'}`}
        />
      </div>
      <div>
        <label className="block text-[11px] font-semibold text-gray-500 mb-1">To date</label>
        <input
          type="date"
          value={chartDateTo}
          min={chartDateFrom || chartDateBounds?.min}
          max={chartDateBounds?.max}
          onChange={e => { setChartDateTo(e.target.value); setActiveRangePreset(null); }}
          className={`px-2 py-1 border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-400 ${compact ? 'text-xs' : 'text-sm'}`}
        />
      </div>
      <div className="flex flex-wrap bg-tint rounded-xl p-1 gap-y-1">
        {RANGE_PRESETS.map(preset => (
          <button
            key={preset.key}
            type="button"
            onClick={() => applyRangePreset(preset)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeRangePreset === preset.key ? 'bg-accent text-white shadow-sm' : 'text-accent hover:bg-white/60'
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <span className="text-[11px] text-gray-400 pb-1.5 ml-auto">
        {chartData ? `Showing ${formatNumber(chartData.labels.length)} of ${formatNumber(totalChartPoints)} points` : 'No points in this range'}
      </span>
      </div>
    </div>
  );

  return (
    <div className="w-full max-w-[1400px] mx-auto p-4 sm:p-6">
      {/* Toasts */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-stretch gap-2 w-80">
        {toasts.map(t => (
          <div key={t.id} className={`flex items-start gap-2 rounded-lg shadow-lg px-3 py-2.5 text-sm text-white ${
            t.type === 'success' ? 'bg-emerald-600' : t.type === 'error' ? 'bg-red-600' : 'bg-blue-600'
          }`}>
            {t.type === 'success' ? <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />}
            <span className="leading-snug break-words">{t.message}</span>
          </div>
        ))}
      </div>

      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-tint flex items-center justify-center flex-shrink-0">
            <TrendingUp className="w-6 h-6 text-accent" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-800 font-heading">Sales Forecasting</h2>
            <p className="text-xs text-gray-500">Pick a table and generate a time-series forecast</p>
          </div>
        </div>
      </div>

      {/* Step 1: Data Source */}
      <div className="bg-white border border-card-border rounded-2xl shadow-sm p-5 mb-4">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-full bg-accent text-white text-xs font-bold flex items-center justify-center flex-shrink-0 font-heading">1</span>
            <h3 className="text-sm font-bold text-gray-800 font-heading">Data Source</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setUploadModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-accent border border-tint rounded-lg hover:bg-tint transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Files
            </button>
            <button
              onClick={loadTables}
              disabled={tablesLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-accent border border-tint rounded-lg hover:bg-tint transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${tablesLoading ? 'animate-spin' : ''}`} />
              Refresh tables
            </button>
            <button
              onClick={() => window.open(`/ForecastViewTable${selectedTable ? `?table=${encodeURIComponent(selectedTable)}` : ''}`, '_blank')}
              disabled={tablesLoading || tables.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-accent border border-tint rounded-lg hover:bg-tint transition-colors disabled:opacity-50"
            >
              <SearchIcon className="w-3.5 h-3.5" />
              View Table
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Table — custom dropdown (not a native <select>) so the list always opens
              downward and scrolls, instead of the browser sometimes flipping it above
              the field when there isn't room below. */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Table</label>
            <div className="relative" ref={tableDropdownRef}>
              <button
                type="button"
                onClick={() => !tablesLoading && setTableDropdownOpen(o => !o)}
                disabled={tablesLoading}
                className="w-full flex items-center justify-between h-[50px] px-3 border border-card-border rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-50"
              >
                <span className={`truncate ${selectedTable ? 'text-gray-900' : 'text-gray-400'}`}>
                  {tablesLoading ? 'Loading tables…' : selectedTable || 'Select a table'}
                </span>
                <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${tableDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {tableDropdownOpen && !tablesLoading && (
                <div className="absolute z-20 mt-1 w-full max-h-80 overflow-hidden border border-card-border rounded-2xl bg-white shadow-xl flex flex-col">
                  <div className="flex items-center gap-1.5 p-1.5 border-b border-gray-100">
                    <div className="relative flex-1">
                      <SearchIcon className="w-3.5 h-3.5 text-gray-400 absolute left-2 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        autoFocus
                        value={tableSearch}
                        onChange={e => setTableSearch(e.target.value)}
                        placeholder="Search tables…"
                        className="w-full pl-7 pr-2 py-1.5 text-sm border border-gray-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-400"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setTableSort(s => s === 'asc' ? 'desc' : 'asc')}
                      title={tableSort === 'asc' ? 'Sorted A–Z' : 'Sorted Z–A'}
                      className="flex items-center gap-1 px-2 py-1.5 text-xs text-gray-500 hover:text-gray-700 hover:bg-gray-50 rounded-md border border-gray-200 flex-shrink-0"
                    >
                      <ArrowUpDown className="w-3.5 h-3.5" />
                      {tableSort === 'asc' ? 'A–Z' : 'Z–A'}
                    </button>
                  </div>
                  <div className="overflow-y-auto p-1">
                    {visibleTables.length === 0 ? (
                      <p className="px-2.5 py-1.5 text-xs text-gray-400">No tables found.</p>
                    ) : (
                      visibleTables.map(t => (
                        <button
                          type="button"
                          key={t}
                          onClick={() => { handleSelectTable(t); setTableDropdownOpen(false); setTableSearch(''); }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-sm truncate hover:bg-tint ${t === selectedTable ? 'bg-tint text-accent font-bold' : 'text-gray-900'}`}
                        >
                          {t}{!isEligible(t) && columnsByTable[t] ? ' (unsupported schema)' : ''}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Filter column — custom dropdown (same reason as Table), single choice;
              every column the backend returns is listed, same as Selected columns. */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              Filter column <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <div className="relative" ref={filterColumnDropdownRef}>
              <button
                type="button"
                onClick={() => selectedTable && !columnsLoading && setFilterColumnDropdownOpen(o => !o)}
                disabled={!selectedTable || columnsLoading}
                className="w-full flex items-center justify-between h-[50px] px-3 border border-card-border rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-50 disabled:text-gray-400"
              >
                <span className={`truncate ${filterColumn ? 'text-gray-900' : 'text-gray-400'}`}>
                  {columnsLoading ? 'Loading columns…' : filterColumn || 'No filter'}
                </span>
                <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${filterColumnDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {filterColumnDropdownOpen && selectedTable && !columnsLoading && (
                <div className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto border border-card-border rounded-2xl bg-white shadow-xl p-1">
                  <button
                    type="button"
                    onClick={() => { handleSelectFilterColumn(''); setFilterColumnDropdownOpen(false); }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-sm truncate hover:bg-tint ${!filterColumn ? 'bg-tint text-accent font-bold' : 'text-gray-900'}`}
                  >
                    No filter
                  </button>
                  {filterColumnOptions.map(c => (
                    <button
                      type="button"
                      key={c}
                      onClick={() => { handleSelectFilterColumn(c); setFilterColumnDropdownOpen(false); }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-sm truncate hover:bg-tint ${c === filterColumn ? 'bg-tint text-accent font-bold' : 'text-gray-900'}`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Aggregation — shown as "Sum"/"Average" but sent to the API as "sum"/"mean". */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Aggregation</label>
            <div className="relative" ref={aggregationDropdownRef}>
              <button
                type="button"
                onClick={() => setAggregationDropdownOpen(o => !o)}
                className="w-full flex items-center justify-between h-[50px] px-3 border border-card-border rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <span className="truncate text-gray-900">
                  {AGGREGATION_OPTIONS.find(o => o.value === aggregation)?.label}
                </span>
                <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${aggregationDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {aggregationDropdownOpen && (
                <div className="absolute z-20 mt-1 w-full border border-card-border rounded-2xl bg-white shadow-xl p-1">
                  {AGGREGATION_OPTIONS.map(o => (
                    <button
                      type="button"
                      key={o.value}
                      onClick={() => { setAggregation(o.value); setAggregationDropdownOpen(false); }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-sm hover:bg-tint ${o.value === aggregation ? 'bg-tint text-accent font-bold' : 'text-gray-900'}`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {!useDateColumn ? (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Selected columns — every column the backend returns, freely multi-selectable */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                Selected columns
                {selectedColumnsForLoad.length > 0 && (
                  <span className="ml-1.5 font-normal text-gray-400">({selectedColumnsForLoad.length} selected)</span>
                )}
              </label>
              <div className="relative" ref={selectedColumnsDropdownRef}>
                <button
                  type="button"
                  onClick={() => selectedTable && !columnsLoading && setSelectedColumnsDropdownOpen(o => !o)}
                  disabled={!selectedTable || columnsLoading}
                  className="w-full flex items-center justify-between h-[50px] px-3 border border-card-border rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <span className={`truncate ${selectedColumnsForLoad.length === 0 ? 'text-gray-400' : 'text-gray-900'}`}>
                    {columnsLoading
                      ? 'Loading columns…'
                      : selectedColumnsForLoad.length === 0
                        ? 'Select columns…'
                        : selectedColumnsForLoad.length <= 3
                          ? selectedColumnsForLoad.join(', ')
                          : `${selectedColumnsForLoad.length} columns selected`}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${selectedColumnsDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {selectedColumnsDropdownOpen && selectedTable && !columnsLoading && (
                  <div className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto border border-card-border rounded-2xl bg-white shadow-xl p-2 space-y-0.5">
                    <div className="flex items-center justify-between px-2 pb-1.5 mb-1 border-b border-gray-100">
                      <button type="button" onClick={() => setSelectedColumnsForLoad(selectedColumns)} className="text-[11px] text-blue-600 hover:underline">Select all</button>
                      <button type="button" onClick={() => setSelectedColumnsForLoad(REQUIRED_COLUMNS.filter(c => selectedColumns.includes(c)))} className="text-[11px] text-gray-400 hover:underline">Reset to required</button>
                    </div>
                    {selectedColumns.map(c => {
                      const required = REQUIRED_COLUMNS.includes(c);
                      return (
                        <label key={c} className="flex items-center gap-2.5 px-2 py-1.5 hover:bg-tint cursor-pointer rounded-lg">
                          <input
                            type="checkbox"
                            checked={selectedColumnsForLoad.includes(c)}
                            onChange={() => toggleSelectedColumnForLoad(c)}
                            className="h-4 w-4 text-blue-600 rounded flex-shrink-0"
                          />
                          <span className={`text-sm truncate ${required ? 'text-gray-900 font-medium' : 'text-gray-700'}`}>
                            {c}{required ? ' (required)' : ''}
                          </span>
                        </label>
                      );
                    })}
                    <p className="px-2 pt-1.5 mt-1 border-t border-gray-100 text-[11px] text-gray-400">
                      This API needs exactly GUID, Date and Amount to build a time series — other combinations will return an error.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Date column — single choice, same dropdown pattern as Filter column, but
                restricted to datetime columns (/columns_datetime) like Target column is
                restricted to numeric ones. */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Date column</label>
              <div className="relative" ref={dateColumnDropdownRef}>
                <button
                  type="button"
                  onClick={() => selectedTable && !columnsLoading && setDateColumnDropdownOpen(o => !o)}
                  disabled={!selectedTable || columnsLoading}
                  className="w-full flex items-center justify-between h-[50px] px-3 border border-card-border rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <span className={`truncate ${dateColumn ? 'text-gray-900' : 'text-gray-400'}`}>
                    {columnsLoading ? 'Loading columns…' : dateColumn || 'Select a column'}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${dateColumnDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {dateColumnDropdownOpen && selectedTable && !columnsLoading && (
                  <div className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto border border-card-border rounded-2xl bg-white shadow-xl p-1">
                    {dateColumnOptions.length > 0 ? dateColumnOptions.map(c => (
                      <button
                        type="button"
                        key={c}
                        onClick={() => { setDateColumn(c); setDateColumnDropdownOpen(false); }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-sm truncate hover:bg-tint ${c === dateColumn ? 'bg-tint text-accent font-bold' : 'text-gray-900'}`}
                      >
                        {c}
                      </button>
                    )) : (
                      <div className="px-2.5 py-1.5 text-sm text-gray-400">No datetime columns found.</div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Target column — single choice, same pattern */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">Target column</label>
              <div className="relative" ref={targetColumnDropdownRef}>
                <button
                  type="button"
                  onClick={() => selectedTable && !columnsLoading && setTargetColumnDropdownOpen(o => !o)}
                  disabled={!selectedTable || columnsLoading}
                  className="w-full flex items-center justify-between h-[50px] px-3 border border-card-border rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <span className={`truncate ${targetColumn ? 'text-gray-900' : 'text-gray-400'}`}>
                    {columnsLoading ? 'Loading columns…' : targetColumn || 'Select a column'}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${targetColumnDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {targetColumnDropdownOpen && selectedTable && !columnsLoading && (
                  <div className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto border border-card-border rounded-2xl bg-white shadow-xl p-1">
                    {targetColumnOptions.length > 0 ? targetColumnOptions.map(c => (
                      <button
                        type="button"
                        key={c}
                        onClick={() => { setTargetColumn(c); setTargetColumnDropdownOpen(false); }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-sm truncate hover:bg-tint ${c === targetColumn ? 'bg-tint text-accent font-bold' : 'text-gray-900'}`}
                      >
                        {c}
                      </button>
                    )) : (
                      <div className="px-2.5 py-1.5 text-sm text-gray-400">No numeric columns found.</div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Filter value — multi-select checkbox dropdown for the one active filter
            column; the API takes a comma-separated filter_value list. */}
        {filterColumn && (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                {filterColumn} values
                {selectedFilterValues.length > 0 && (
                  <span className="ml-1.5 font-normal text-gray-400">({selectedFilterValues.length} selected)</span>
                )}
              </label>
              <div className="relative" ref={filterValueDropdownRef}>
                <button
                  type="button"
                  onClick={() => !filterValuesLoading && setFilterValueDropdownOpen(o => !o)}
                  disabled={filterValuesLoading}
                  className="w-full flex items-center justify-between h-[50px] px-3 border border-card-border rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-50 disabled:text-gray-400"
                >
                  <span className={`truncate ${selectedFilterValues.length === 0 ? 'text-gray-400' : 'text-gray-900'}`}>
                    {filterValuesLoading
                      ? 'Loading…'
                      : selectedFilterValues.length === 0
                        ? 'All values'
                        : selectedFilterValues.length <= 2
                          ? selectedFilterValues.join(', ')
                          : `${selectedFilterValues.length} values selected`}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-gray-400 flex-shrink-0 transition-transform ${filterValueDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {filterValueDropdownOpen && (
                  <div className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto border border-card-border rounded-2xl bg-white shadow-xl p-2 space-y-0.5">
                    {filterValueOptions.length === 0 ? (
                      <p className="px-2 py-1.5 text-xs text-gray-400">No values found.</p>
                    ) : (
                      <>
                        <div className="flex items-center justify-between px-2 pb-1.5 mb-1 border-b border-gray-100">
                          <button type="button" onClick={() => setSelectedFilterValues(filterValueOptions)} className="text-[11px] text-blue-600 hover:underline">Select all</button>
                          <button type="button" onClick={() => setSelectedFilterValues([])} className="text-[11px] text-gray-400 hover:underline">Clear</button>
                        </div>
                        {filterValueOptions.map(v => (
                          <label key={v} className="flex items-center gap-2.5 px-2 py-1.5 hover:bg-tint cursor-pointer rounded-lg">
                            <input
                              type="checkbox"
                              checked={selectedFilterValues.includes(v)}
                              onChange={() => toggleFilterValue(v)}
                              className="h-4 w-4 text-blue-600 rounded flex-shrink-0"
                            />
                            <span className="text-sm text-gray-900 truncate">{v}</span>
                          </label>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
            {selectedFilterValues.length > 0 && (
              <div className="sm:col-span-1 lg:col-span-2">
                <label className="block text-xs font-semibold text-gray-700 mb-1.5 invisible" aria-hidden="true">values</label>
                <div className="flex flex-wrap gap-1.5 content-start">
                  {selectedFilterValues.map(v => (
                    <span key={v} className="flex items-center gap-1 pl-2 pr-1 py-0.5 bg-blue-50 text-blue-700 text-[11px] font-medium rounded-full border border-blue-100">
                      {v}
                      <button type="button" onClick={() => toggleFilterValue(v)} className="hover:bg-blue-100 rounded-full p-0.5">
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={handleLoadData}
            disabled={
              !selectedTable || columnsLoading || dataLoading ||
              (useDateColumn ? (!dateColumn || !targetColumn) : selectedColumnsForLoad.length === 0)
            }
            className={`flex items-center gap-1.5 px-5 h-11 text-sm font-bold rounded-xl shadow-sm transition-colors ${
              !selectedTable || columnsLoading || dataLoading ||
              (useDateColumn ? (!dateColumn || !targetColumn) : selectedColumnsForLoad.length === 0)
                ? 'bg-tint text-accent/50 cursor-not-allowed'
                : 'bg-accent hover:bg-accent-hover text-white'
            }`}
          >
            {dataLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
            Load Data
          </button>
          {loadedData && (
            <span className="text-xs text-gray-500 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              {formatNumber(loadedData.rows)} rows loaded from <b className="text-gray-700">{loadedData.table}</b>
              {loadedData.filter_value && <> filtered to <b className="text-gray-700">{loadedData.filter_value}</b></>}
            </span>
          )}
        </div>

        {/* Summary — sits above the preview table */}
        {loadedData && dataSummary && (
          <div className="mt-4 grid grid-cols-1 gap-2">
            <div className="bg-tint rounded-xl px-3 py-2.5">
              <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wide">Rows</p>
              <p className="text-sm font-bold text-gray-800">{formatNumber(loadedData.rows)}</p>
            </div>
          </div>
        )}

        {/* Preview — search + sortable columns, above the true row total */}
        {loadedData && dataSummary && (
          <div className="mt-3">
            <div className="flex items-center justify-between gap-3 mb-1.5">
              <div className="relative w-48">
                <SearchIcon className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={previewSearch}
                  onChange={e => setPreviewSearch(e.target.value)}
                  placeholder="Search preview…"
                  className="w-full pl-7 pr-2 py-1 text-xs border border-gray-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-400"
                />
              </div>
              <span className="text-[11px] text-gray-500 flex-shrink-0">
                Showing {formatNumber(previewRows.length)} of <b className="text-gray-700">{formatNumber(loadedData.rows)}</b> rows
              </span>
            </div>
            <div className="border border-gray-100 rounded-lg max-h-40 overflow-auto">
              <table className="min-w-full text-xs">
                <thead className="bg-gray-50 sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-1.5 font-semibold text-gray-500">
                      <button type="button" onClick={() => togglePreviewSort('Date')} className="flex items-center gap-1 hover:text-gray-700">
                        {loadedData.dateColumnName} <ArrowUpDown className={`w-3 h-3 ${previewSortCol === 'Date' ? 'text-blue-600' : 'text-gray-300'}`} />
                      </button>
                    </th>
                    <th className="text-right px-3 py-1.5 font-semibold text-gray-500">
                      <button type="button" onClick={() => togglePreviewSort('Amount')} className="flex items-center gap-1 ml-auto hover:text-gray-700">
                        {loadedData.amountColumnName} <ArrowUpDown className={`w-3 h-3 ${previewSortCol === 'Amount' ? 'text-blue-600' : 'text-gray-300'}`} />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.length === 0 ? (
                    <tr><td colSpan={2} className="px-3 py-3 text-center text-gray-400">No rows match "{previewSearch}".</td></tr>
                  ) : (
                    previewRows.map((r, i) => (
                      <tr key={i} className="border-t border-gray-50">
                        <td className="px-3 py-1.5 text-gray-600">{formatDate(r.Date)}</td>
                        <td className="px-3 py-1.5 text-right text-gray-800 font-medium">₹{formatNumber(r.Amount, 2)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Generate Forecast */}
      <div className={`bg-white border border-card-border rounded-2xl shadow-sm p-5 mb-4 transition-opacity ${!loadedData ? 'opacity-[0.55] pointer-events-none' : ''}`}>
        <div className="flex items-center gap-2 mb-4">
          <span className={`w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center flex-shrink-0 font-heading ${
            forecastResult ? 'bg-emerald-500' : !loadedData ? 'bg-tint text-accent' : 'bg-accent'
          }`}>2</span>
          <h3 className="text-sm font-bold text-gray-800 font-heading">Generate Forecast</h3>
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Frequency</label>
            <div className="flex bg-tint rounded-xl p-1">
              {(['weekly', 'monthly'] as Frequency[]).map(f => (
                <button
                  key={f}
                  onClick={() => setFrequency(f)}
                  className={`px-4 py-2 rounded-lg text-xs font-semibold capitalize transition-colors ${
                    frequency === f ? 'bg-accent text-white shadow-sm' : 'text-accent hover:bg-white/60'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">Periods ahead</label>
            <input
              type="number"
              min={0}
              max={52}
              value={periods}
              placeholder="4"
              onFocus={e => e.target.select()}
              onChange={e => setPeriods(e.target.value === '' ? '' : Math.max(0, Math.min(52, Math.floor(Number(e.target.value)) || 0)))}
              className="w-24 h-[50px] px-3 border border-card-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-accent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
          </div>
          <button
            onClick={handleRunForecast}
            disabled={!loadedData || forecastLoading || !periods}
            className="flex items-center gap-1.5 px-5 h-11 bg-accent hover:bg-accent-hover text-white text-sm font-bold rounded-xl shadow-sm transition-colors disabled:opacity-40"
          >
            {forecastLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            Run Forecast
          </button>
          {forecastResult && (
            <div className="flex items-center gap-2 ml-auto">
              <button
                onClick={openSaveForecastModal}
                className="flex items-center gap-1.5 px-3 h-11 bg-tint hover:bg-[#DCE8FD] text-accent text-xs font-bold rounded-xl border border-transparent transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                Save Actual Forecast
              </button>
              <button
                onClick={downloadForecast}
                className="flex items-center gap-1.5 px-3 h-11 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold rounded-xl border border-emerald-200 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download Excel
              </button>
            </div>
          )}
        </div>

        {forecastResult && (
          <div className="mt-5">
            {/* Stat tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
              <div className="bg-tint rounded-xl px-3 py-2.5">
                <p className="text-[10px] font-bold text-accent/70 uppercase tracking-wide font-heading">Historical</p>
                <p className="text-base font-bold text-gray-800">{formatNumber(forecastResult.historical.length)}</p>
              </div>
              <div className="bg-tint rounded-xl px-3 py-2.5">
                <p className="text-[10px] font-bold text-accent/70 uppercase tracking-wide font-heading">Forecast Periods</p>
                <p className="text-base font-bold text-gray-800">{formatNumber(forecastResult.forecast_count)}</p>
              </div>
              <div className="bg-tint rounded-xl px-3 py-2.5">
                <p className="text-[10px] font-bold text-accent/70 uppercase tracking-wide font-heading">Models</p>
                <p className="text-base font-bold text-gray-800">{formatNumber(forecastResult.models.length)}</p>
              </div>
              <div className="bg-tint rounded-xl px-3 py-2.5">
                <p className="text-[10px] font-bold text-accent/70 uppercase tracking-wide font-heading">Best Accuracy</p>
                <p className="text-base font-bold text-gray-800">
                  {bestModelAccuracy ?? '—'}
                </p>
              </div>
            </div>

            {/* Chart date filter — narrows the chart (and only the chart) to a range;
                the results table on the right has its own separate period filter. */}
            {renderChartDateFilter(true)}

            <div className="relative h-64 border border-card-border rounded-2xl p-3">
              <button
                type="button"
                onClick={() => setChartModalOpen(true)}
                title="Expand all charts"
                className="absolute top-2 right-2 z-10 flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-gray-500 bg-white/90 border border-card-border rounded-md shadow-sm hover:text-accent hover:border-accent"
              >
                <Maximize2 className="w-3 h-3" /> Expand
              </button>
              {chartData ? (
                <Line data={chartData} options={chartOptions} />
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-gray-400">
                  No data in this date range.
                </div>
              )}
            </div>

            {/* Results — Actual Data and Forecast Data as two separate tables side by
                side, rather than one wide grid with a column per model. */}
            <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Actual Data */}
              <div className="border border-card-border rounded-2xl overflow-hidden">
                <div className="bg-navy px-3 py-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-white tracking-wide font-heading">ACTUAL DATA</span>
                  <span className="text-[11px] text-white/70">{formatNumber(actualRows.length)} rows</span>
                </div>
                <div className="max-h-80 overflow-auto">
                  <table className="min-w-full text-xs">
                    <thead className="bg-tint sticky top-0">
                      <tr>
                        <th className="text-left px-3 py-2 font-bold text-gray-700">
                          <button type="button" onClick={() => toggleActualSort('Date')} className="flex items-center gap-1 hover:text-accent">
                            Actual Date <ArrowUpDown className={`w-3 h-3 ${actualSortCol === 'Date' ? 'text-accent' : 'text-gray-400'}`} />
                          </button>
                        </th>
                        <th className="text-right px-3 py-2 font-bold text-gray-700">
                          <button type="button" onClick={() => toggleActualSort('Value')} className="flex items-center gap-1 ml-auto hover:text-accent">
                            Actual Value <ArrowUpDown className={`w-3 h-3 ${actualSortCol === 'Value' ? 'text-accent' : 'text-gray-400'}`} />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {actualRows.length === 0 ? (
                        <tr><td colSpan={2} className="px-3 py-3 text-center text-gray-400">No historical data.</td></tr>
                      ) : (
                        actualRows.map((r, i) => (
                          <tr key={i} className={`border-t border-card-border ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}`}>
                            <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(r.Date)}</td>
                            <td className="px-3 py-1.5 text-right text-gray-800 font-semibold whitespace-nowrap tabular-nums">₹{formatNumber(r.Value, 2)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Forecast Data */}
              <div className="border border-card-border rounded-2xl overflow-hidden">
                <div className="bg-emerald-600 px-3 py-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-white tracking-wide font-heading">FORECAST DATA</span>
                  <span className="text-[11px] text-white/70">{formatNumber(forecastRows.length)} rows</span>
                </div>
                <div className="max-h-80 overflow-auto">
                  <table className="min-w-full text-xs">
                    <thead className="bg-emerald-50 sticky top-0">
                      <tr>
                        <th className="text-left px-3 py-2 font-bold text-gray-700">
                          <button type="button" onClick={() => toggleForecastRowSort('Date')} className="flex items-center gap-1 hover:text-emerald-700">
                            Forecast Date <ArrowUpDown className={`w-3 h-3 ${forecastRowSortCol === 'Date' ? 'text-emerald-600' : 'text-gray-400'}`} />
                          </button>
                        </th>
                        <th className="text-right px-3 py-2 font-bold text-gray-700">
                          <button type="button" onClick={() => toggleForecastRowSort('Value')} className="flex items-center gap-1 ml-auto hover:text-emerald-700">
                            Forecast Value <ArrowUpDown className={`w-3 h-3 ${forecastRowSortCol === 'Value' ? 'text-emerald-600' : 'text-gray-400'}`} />
                          </button>
                        </th>
                        <th className="text-left px-3 py-2 font-bold text-gray-700">
                          <button type="button" onClick={() => toggleForecastRowSort('Algorithm')} className="flex items-center gap-1 hover:text-emerald-700">
                            Algorithm <ArrowUpDown className={`w-3 h-3 ${forecastRowSortCol === 'Algorithm' ? 'text-emerald-600' : 'text-gray-400'}`} />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {forecastRows.length === 0 ? (
                        <tr><td colSpan={3} className="px-3 py-3 text-center text-gray-400">No forecast data.</td></tr>
                      ) : (
                        forecastRows.map((r, i) => (
                          <tr key={i} className={`border-t border-card-border ${i % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}`}>
                            <td className="px-3 py-1.5 text-gray-600 whitespace-nowrap">{formatDate(r.Date)}</td>
                            <td className="px-3 py-1.5 text-right text-emerald-700 font-semibold whitespace-nowrap tabular-nums">₹{formatNumber(r.Value, 2)}</td>
                            <td className="px-3 py-1.5 text-gray-700 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: MODEL_COLORS[r.colorIndex % MODEL_COLORS.length] }} />
                                {r.Algorithm}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Two supporting charts, scoped by the same date range as the line
                chart above: a plain magnitude read of the forecast, and a
                period-over-period growth read across the whole visible series. */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
              <div className="relative border border-card-border rounded-2xl p-3">
                <button
                  type="button"
                  onClick={() => setChartModalOpen(true)}
                  title="Expand all charts"
                  className="absolute top-2 right-2 z-10 flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-gray-500 bg-white/90 border border-card-border rounded-md shadow-sm hover:text-accent hover:border-accent"
                >
                  <Maximize2 className="w-3 h-3" /> Expand
                </button>
                <h4 className="text-xs font-bold text-gray-700 mb-2 font-heading">Forecast by Period</h4>
                <div className="h-56">
                  {barChartData ? (
                    <Bar data={barChartData} options={barChartOptions as any} plugins={[forecastBarLabelPlugin]} />
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-gray-400">
                      No forecast periods in this range.
                    </div>
                  )}
                </div>
                {renderBarPager()}
              </div>
              <div className="relative border border-card-border rounded-2xl p-3">
                <button
                  type="button"
                  onClick={() => setChartModalOpen(true)}
                  title="Expand all charts"
                  className="absolute top-2 right-2 z-10 flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-gray-500 bg-white/90 border border-card-border rounded-md shadow-sm hover:text-accent hover:border-accent"
                >
                  <Maximize2 className="w-3 h-3" /> Expand
                </button>
                <h4 className="text-xs font-bold text-gray-700 mb-2 font-heading">Period-over-Period Change</h4>
                <div className="h-56">
                  {changeChartData ? (
                    <Bar data={changeChartData} options={changeChartOptions} />
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-gray-400">
                      Not enough points in this range to compare.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Expanded chart modal — bigger canvas + the same date filter, for when the
          inline 256px-tall chart is too cramped to read with a long series. */}
      {chartModalOpen && forecastResult && (
        <div
          className="fixed inset-0 z-[200] bg-black/60 flex items-center justify-center p-4"
          onClick={() => setChartModalOpen(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-6xl h-[85vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-gray-100 flex-shrink-0">
              <button
                type="button"
                onClick={() => setChartModalOpen(false)}
                className="flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-gray-900"
              >
                <ArrowLeft className="w-4 h-4" /> Back
              </button>
              <h3 className="text-sm font-bold text-gray-800">Forecast Charts</h3>
              <button
                type="button"
                onClick={() => setChartModalOpen(false)}
                className="text-gray-400 hover:text-gray-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 flex flex-col px-5 py-4">
              {renderChartDateFilter(false)}

              {/* One chart at a time — Prev / Next (or the tabs, or ←/→ keys)
                  instead of scrolling down through all three. */}
              <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                <div className="flex items-center gap-1 bg-tint rounded-xl p-1">
                  {MODAL_CHARTS.map((title, i) => (
                    <button
                      key={title}
                      type="button"
                      onClick={() => setModalChartIndex(i)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                        i === modalChartIndex ? 'bg-accent text-white shadow-sm' : 'text-accent hover:bg-white'
                      }`}
                    >
                      {title}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-500 mr-1">{modalChartIndex + 1} of {MODAL_CHARTS.length}</span>
                  <button
                    type="button"
                    onClick={() => setModalChartIndex(i => Math.max(0, i - 1))}
                    disabled={modalChartIndex === 0}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-card-border text-accent hover:bg-tint disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-4 h-4" /> Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalChartIndex(i => Math.min(MODAL_CHARTS.length - 1, i + 1))}
                    disabled={modalChartIndex === MODAL_CHARTS.length - 1}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-accent text-white hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Next <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 flex flex-col border border-gray-100 rounded-lg p-3">
                <h4 className="text-xs font-bold text-gray-700 mb-2">{MODAL_CHARTS[modalChartIndex]}</h4>
                <div className="flex-1 min-h-0">
                  {modalChartIndex === 0 && (chartData ? (
                    <Line data={chartData} options={chartOptions} />
                  ) : (
                    <div className="h-full flex items-center justify-center text-sm text-gray-400">No data in this date range.</div>
                  ))}
                  {modalChartIndex === 1 && (barChartData ? (
                    <Bar data={barChartData} options={barChartOptions as any} plugins={[forecastBarLabelPlugin]} />
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-gray-400">No forecast periods in this range.</div>
                  ))}
                  {modalChartIndex === 2 && (changeChartData ? (
                    <Bar data={changeChartData} options={changeChartOptions} />
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-gray-400">Not enough points in this range to compare.</div>
                  ))}
                </div>
                {modalChartIndex === 1 && renderBarPager()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upload Files modal — upload a CSV/Excel file into the forecasting API under
          a new (or existing) table name, so it shows up in the Table dropdown above. */}
      {uploadModalOpen && (
        <div
          className="fixed inset-0 z-[200] bg-black/60 flex items-center justify-center p-4"
          onClick={() => !uploading && closeUploadModal()}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-blue-600" />
                Upload File
              </h3>
              <button type="button" onClick={() => !uploading && closeUploadModal()} className="text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Table name</label>
                <input
                  type="text"
                  value={uploadTableName}
                  onChange={e => setUploadTableName(e.target.value)}
                  placeholder="e.g. sales_2025"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">File</label>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={e => setUploadFile(e.target.files?.[0] ?? null)}
                  className="w-full text-sm text-gray-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-sm file:font-medium file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                />
                {uploadFile && (
                  <p className="mt-1.5 text-xs text-gray-500 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                    {uploadFile.name}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 px-5 py-3 border-t border-gray-100 bg-gray-50">
              <button
                type="button"
                onClick={() => !uploading && closeUploadModal()}
                disabled={uploading}
                className="flex-1 py-2 text-sm bg-white text-gray-700 rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUploadFile}
                disabled={!uploadTableName.trim() || !uploadFile || uploading}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {saveForecastModalOpen && (
        <div
          className="fixed inset-0 z-[200] bg-black/60 flex items-center justify-center p-4"
          onClick={() => !savingForecast && setSaveForecastModalOpen(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
                <Save className="w-4 h-4 text-blue-600" />
                Save Actual Forecast
              </h3>
              <button type="button" onClick={() => !savingForecast && setSaveForecastModalOpen(false)} className="text-gray-400 hover:text-gray-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Save mode</label>
                <select
                  value={saveMode}
                  onChange={e => { setSaveMode(e.target.value as 'single' | 'forecast'); setSaveModelName(''); }}
                  disabled={savingForecast}
                  className="w-full h-[50px] px-3 border border-card-border rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-50"
                >
                  <option value="single">Single Forecast</option>
                  <option value="forecast">All Forecast</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Table name</label>
                <input
                  type="text"
                  value={saveTableName}
                  onChange={e => setSaveTableName(e.target.value)}
                  placeholder="e.g. sales_2025"
                  disabled={savingForecast}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-gray-50"
                />
              </div>

              {saveMode === 'single' && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">Model name</label>
                  <select
                    value={saveModelName}
                    onChange={e => setSaveModelName(e.target.value)}
                    disabled={savingForecast || algorithmsLoading}
                    className="w-full h-[50px] px-3 border border-card-border rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-accent disabled:bg-gray-50"
                  >
                    <option value="">{algorithmsLoading ? 'Loading models…' : 'Select a model'}</option>
                    {algorithms.map(a => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 px-5 py-3 border-t border-gray-100 bg-gray-50">
              <button
                type="button"
                onClick={() => !savingForecast && setSaveForecastModalOpen(false)}
                disabled={savingForecast}
                className="flex-1 py-2 text-sm bg-white text-gray-700 rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveActualForecast}
                disabled={!saveTableName.trim() || (saveMode === 'single' && !saveModelName) || savingForecast}
                className="flex-1 flex items-center justify-center gap-1.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {savingForecast ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

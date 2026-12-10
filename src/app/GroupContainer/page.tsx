// container with data sources and info object




'use client';

import { useState, useEffect, SetStateAction, useRef, ReactNode, useCallback, Suspense } from "react";
import { useTranslation } from "react-i18next";
import PptxGenJS from "pptxgenjs";
import { useSearchParams } from "next/navigation";
import LanguageSelector from "../components/LanguageSelector";
import { useLanguage } from "../context/LanguageContext";
import { translateBatch, translateText, formatNumber } from "../utils/translateService";
// import { MdManageSearch } from "react-icons/md";
import { FaPlay, FaPen, FaTrash, FaEdit, FaCheck, FaBan } from "react-icons/fa";
import { FaFileUpload, FaCaretUp, FaCaretDown, FaUpload, FaTimes, FaComment, FaBars, FaSearch } from 'react-icons/fa';
import axios from "axios";
import React from "react";
import { saveAs } from 'file-saver';
import * as XLSX from 'xlsx';
// import { useDropzone } from "react-dropzone";
import { PencilIcon, TrashIcon, PlusIcon, CheckIcon, ChevronUpIcon, ChevronDownIcon, Edit, Sparkles, LayoutGrid, MousePointerClick, MessageCircle, Users, Settings, LogOut, Eye, EyeOff, X, User as UserIcon, Table2, FileText, FolderOpen, Layers, Filter, ReceiptText, ChartColumn, Search, Play, Pencil, Trash2, RefreshCw, WandSparkles, FileUp, FileSpreadsheet, Maximize2, ArrowDown, ChevronLeft, ChevronRight, FileScan, ChartLine } from 'lucide-react';
import { Pie, Bar, Line } from "react-chartjs-2";
import { MdArrowDropDown, MdArrowDropUp } from 'react-icons/md';
import {
  Chart as ChartJS,
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
  type Plugin,
  // ChartData,
} from "chart.js";
import { isCsvUploadEnabled } from "../utils/csvUploadFlag";
import { readBoardNames, BOARD_NAMES_EVENT, announceActiveBoard } from "../utils/boardNames";
import { CardGridSkeleton, RowsSkeleton, ChipsSkeleton, ResultSkeleton } from "../components/Skeletons";
import RunningPrompt from "../components/RunningPrompt";
import DocumentExtraction from "../components/DocumentExtraction";
import { FiMic, FiSave } from "react-icons/fi";
import { toast } from "react-toastify";
import styles from "../CXO/CXO.module.css";
import ExcelTableComponent from "../components/ExcelTableComponent";
import TimelineSettings from "../components/TimelineSettings";
import ParameterSettings from "../components/ParameterSettings";
import { usePathname, useRouter } from 'next/navigation';
import TallySetting from "../components/TallySetting";
import ManageParameterSetting from "../components/Manageparametersetting";
import KpiUpdates from "../components/KpiUpdates";
import TransactionData from "../components/transactionData";
import dynamic from "next/dynamic";
const ReportComponent = dynamic(() => import("../components/ReportComponent"), { ssr: false });
const LiveData = dynamic(() => import("../components/LiveData"), { ssr: false });
const Forecast = dynamic(() => import("../components/Forecast"), { ssr: false });



// Compact number for on-chart labels: 4.8M, 12.5K, 1,250, 0.71
const formatChartValue = (v: number) =>
  Math.abs(v) >= 10000
    ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v)
    : Number.isInteger(v) ? v.toLocaleString() : v.toFixed(2);

// Draws values above bars / line points and percentages inside pie slices
const valueLabelPlugin: Plugin = {
  id: 'valueLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const type = (chart.config as { type?: string }).type;
    ctx.save();
    chart.data.datasets.forEach((dataset, di) => {
      const meta = chart.getDatasetMeta(di);
      if (meta.hidden) return;
      const values = dataset.data as (number | null)[];
      if (type === 'pie' || type === 'doughnut') {
        const total = values.reduce<number>((acc, v) => acc + (Number(v) || 0), 0);
        if (!total) return;
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        meta.data.forEach((el, i) => {
          const pct = ((Number(values[i]) || 0) / total) * 100;
          if (pct < 4) return; // too thin to fit a label
          const { x, y } = el.tooltipPosition(false);
          ctx.fillText(`${Math.round(pct)}%`, x, y);
        });
        return;
      }
      if (meta.data.length > 15) return; // too crowded to label every point
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      meta.data.forEach((el, i) => {
        const v = values[i];
        if (v == null || isNaN(Number(v))) return;
        const { x, y } = el.tooltipPosition(false);
        ctx.fillText(formatChartValue(Number(v)), x, y - 6);
      });
    });
    ctx.restore();
  },
};

ChartJS.register(
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
  valueLabelPlugin
);

type Prompt = {
  output_type: string;
  name: string;
  filename: string;
  created_by: string;
  // loggedInUserName: ReactNode;
  id: string;
  prompt_text: string;
  user_name?: string;
  prompt_title: string;
  created_at: Date | string;
  updated_at: Date | string;
  data_source_id?: number;
  dataset_name?: string;
};

type RunResult = {
  message?: string[];
  table?: {
    columns: string[];
    data: string[][];
  };
  charts?: unknown[];
  detail?: string;
};

// interface ConfigurationDetails {
//   key1: string;
//   key2: number;
//   // Add other properties as per the actual structure
// }

// interface Item {
//   id?: string;
//   name?: string;
//   configuration_details: ConfigurationDetails;
// }

interface Item {
  id?: string;
  name?: string;
  configuration_details: Record<string, string>;
}



interface ChartDataFormat {
  labels: string[];
  categories?: string[];
  values: number[] | number[][];
  isStacked?: boolean;
}

interface ChartData {
  chart_type: 'bar' | 'line' | 'pie';
  data_format: {
    labels: string[];
    categories: string[];
    values: number[][] | number[]; // nested for bar/line, flat for pie
    isStacked: boolean;
  };
  insight: string[];
}

// interface MasterDataItem {
//   id: number;
//   table_name: string;
//   file_name: string;
// }



interface MasterDataItem {
  id: string;
  fieldName: string;
  fieldDescription: string;
  fieldType: string;
  fieldLength: string;
  fieldValue: string;
}

interface MasterDataTable {
  id: string;
  table_name: string;
  description: string;
}



type DocumentationColumn = {
  column_name: string;
  description: string;
};

type DocumentationItem = {
  id: string;
  data_source_id: number;
  source_name: string;
  source_type: string;
  columns: DocumentationColumn[];
};

const PROMPT_HEADER_PREFIX = "Header: ";
const PROMPT_OUTPUT_PREFIX = "Output: ";
// Comments the app writes for itself (header, output badges) — hidden from the Comments list
const isInternalComment = (c: { comment_text?: string }) =>
  !!c.comment_text && (c.comment_text.startsWith(PROMPT_HEADER_PREFIX) || c.comment_text.startsWith(PROMPT_OUTPUT_PREFIX));
const PROMPT_HEADER_MAX = 100;
const PROMPT_TEXT_MAX = 500;

interface PromptComment {
  id: number;           // ✅ 'id' not 'comment_id'
  comment_text: string;
  prompt_id: number;
  user_id: number | null;
  user_name: string | null;
  is_edited: boolean;
  created_at: string;
  updated_at: string;
}




function GroupContainerPage() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const boardId = searchParams.get("board_id");
  const mainBoardId = searchParams.get("main_board_id");
  const [isViewer, setIsViewer] = useState(false);
  const [isEditorOrAnalyst, setIsEditorOrAnalyst] = useState(false);
  // US-based users don't get the Reports / Live Data / KPI Updates tabs.
  const [hideUsRestrictedTabs, setHideUsRestrictedTabs] = useState(false);
  useEffect(() => {
    try {
      const parsed = JSON.parse(sessionStorage.getItem('currentUserData') || '{}');
      const role = parsed.orgRole;
      setIsViewer(role === 'VIEWER' || role === 'EDITOR' || role === 'ANALYST');
      setIsEditorOrAnalyst(role === 'EDITOR' || role === 'ANALYST');
      setHideUsRestrictedTabs(parsed.country === 'United States');
    } catch {}
  }, []);
  // type Prompt = {
  //   id: string;
  //   prompt_text: string;
  //   user_name: string;
  // };
  const [promptRunInfo, setPromptRunInfo] = useState<Record<string, {
  sourceName: string | null;
  filteredVersion: string | null;
}>>({});
  const [promptOutputTypes, setPromptOutputTypes] = useState<Record<string, string>>({});

  // Keep the C / T / M output badges across reloads (per board)
  useEffect(() => {
    if (!boardId) return;
    try {
      const stored = localStorage.getItem(`prompt_output_types_${boardId}`);
      setPromptOutputTypes(stored ? JSON.parse(stored) : {});
    } catch {
      setPromptOutputTypes({});
    }
  }, [boardId]);

  useEffect(() => {
    if (!boardId || Object.keys(promptOutputTypes).length === 0) return;
    try {
      const key = `prompt_output_types_${boardId}`;
      const stored = JSON.parse(localStorage.getItem(key) || '{}');
      localStorage.setItem(key, JSON.stringify({ ...stored, ...promptOutputTypes }));
    } catch { /* storage unavailable */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptOutputTypes]);
  const [isDropdownOpenn, setIsDropdownOpenn] = useState<string | null>(null);
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  // Map of prompt id → translated prompt_text (for current language)
  const [translatedTexts, setTranslatedTexts] = useState<Record<string, string>>({});
  // Map of prompt id → translated prompt_title (for current language)
  const [translatedTitles, setTranslatedTitles] = useState<Record<string, string>>({});
  const [docLoading, setLoading] = useState(false);
  const [, setShowCharts] = useState(false);
  type TableRow = {
    approval_status: 'pending' | 'approved' | 'rejected';
    id: string;
    table_name: string;
    table_description: string;
    files: {
      approval_status: 'pending' | 'approved' | 'rejected';
      id: string;
      month_year: string;
      filename: string;
      created_at: string;
    }[];
  };

  const [rows, setRows] = useState<TableRow[]>([]);

  // const loggedInUserEmail = localStorage.getItem('loggedInUserEmail');
  // const [data, setData] = useState([]);
  const [newPromptName, setNewPromptName] = useState("");
  const [promptHeader, setPromptHeader] = useState("");
  const [resultPromptHeader, setResultPromptHeader] = useState(""); // header shown in the Run result window
  const [expandedResultChart, setExpandedResultChart] = useState<ChartData | null>(null);
  const [error, setError] = useState<string | null>(null);
  // const [loadingManageTables, setLoadingManageTables] = useState(false);
  // const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isModallOpen, setIsModallOpen] = useState(false);

  // "+ CSV-Object": board-scoped CSV upload in three steps
  // 1) GET  /rbac/data-sources/board/{board_id}/upload-csv-url  -> session_url + gcs_path
  // 2) PUT  the file straight to GCS with session_url (no data through our backend)
  // 3) POST /rbac/data-sources/board/{board_id}/confirm-csv-upload (form) -> creates the records
  const [isCsvUploadModalOpen, setIsCsvUploadModalOpen] = useState(false);
  // "+ CSV-Object" shows only when "Enable CSV file upload" was ticked for this board
  const [csvObjectEnabled, setCsvObjectEnabled] = useState(true);
  useEffect(() => {
    const read = () => setCsvObjectEnabled(isCsvUploadEnabled(boardId));
    read();
    window.addEventListener("csv-upload-flag-changed", read);
    return () => window.removeEventListener("csv-upload-flag-changed", read);
  }, [boardId]);
  const [csvUploadFile, setCsvUploadFile] = useState<File | null>(null);
  const [isUploadingCsv, setIsUploadingCsv] = useState(false);
  const [stagedCsvUpload, setStagedCsvUpload] = useState<{ filename: string; gcsPath: string } | null>(null);
  const [isCsvApproveModalOpen, setIsCsvApproveModalOpen] = useState(false);
  const [approveSourceName, setApproveSourceName] = useState('');
  const [approveTableName, setApproveTableName] = useState('');
  const [approveTableDescription, setApproveTableDescription] = useState('');
  const [approveMonthYear, setApproveMonthYear] = useState('');
  const [isApprovingCsv, setIsApprovingCsv] = useState(false);
  type RunResult = {
    data: any;
    message: string[];
    table: {
      columns: string[];
      data: string[][];
    };
    charts: ChartData[];
  };

  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [translatedResultColumns, setTranslatedResultColumns] = useState<string[]>([]);
  const [translatedResultData, setTranslatedResultData] = useState<string[][]>([]);
  const [translatedResultMessages, setTranslatedResultMessages] = useState<string[]>([]);
  const [translatedPromptDisplay, setTranslatedPromptDisplay] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isRunningPrompt, setIsRunningPrompt] = useState(false); // a prompt is executing (drives the RunningPrompt card)
  // Lets the Stop button on the RunningPrompt card cancel the in-flight run request
  const runAbortRef = useRef<AbortController | null>(null);
  const handleStopRun = () => { runAbortRef.current?.abort(); };
  const [tableSortCol, setTableSortCol] = useState<number | null>(null);
  const [tableSortDir, setTableSortDir] = useState<'asc' | 'desc'>('asc');
  const [resultTableSearch, setResultTableSearch] = useState('');
  const [colWidths, setColWidths] = useState<number[]>([]);
  const [view,] = useState("manage-tables");
  const [isRunClicked, setIsRunClicked] = useState(false);
  const [hasReprompted, setHasReprompted] = useState(false);
  const [showPopup, setShowPopup] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [showImportExportModal, setShowImportExportModal] = useState(false);
  const [promptsReloadKey, setPromptsReloadKey] = useState(0); // bump to re-fetch prompts (Refresh button)
  const promptEnRef = useRef(''); // English original — always sent to API
  const [translatedPromptInput, setTranslatedPromptInput] = useState('');
  const isApplyingTranslation = useRef(false);

  useEffect(() => {
    const el = textareaRef.current;
    if (el && isModalOpen) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [translatedPromptInput, newPromptName, isModalOpen]);
  const promptDisplayRef = useRef<HTMLTextAreaElement | null>(null);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const getCurrentMonthYear = () => {
    const now = new Date();
    return `${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  };
  const [infoObjForm, setInfoObjForm] = useState({
    source_name: "",
    month_year: getCurrentMonthYear(),
    table_name: "",
    description: "",
    table_description: "",
  });
  const [infoObjFile, setInfoObjFile] = useState<File | null>(null);
  const [isCreatingInfoObj, setIsCreatingInfoObj] = useState(false);

  const [formData, setFormData] = useState({
    tableName: "",
    tableDescription: "",
  });
  const [editPromptId, setEditPromptId] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  // const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedPrompt, setSelectedPrompt] = useState("");
  const [isResultModalOpen, setIsResultModalOpen] = useState(false);
  useEffect(() => {
    const el = promptDisplayRef.current;
    if (el && isResultModalOpen) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [translatedPromptDisplay, selectedPrompt, isResultModalOpen]);
  const [, setLoadingPromptPlay] = useState<string | null>(null);
  const [loadingPromptsRepository,] = useState(false);
  // "" = still deciding: a board opens on Manage Prompts when it has prompts, otherwise on Master Data
  const [activeTab, setActiveTab] = useState("");
  const initialTabBoardRef = useRef<string | null>(null); // board still waiting for its first tab
  useEffect(() => {
    initialTabBoardRef.current = boardId;
    setActiveTab(boardId ? "" : "master");
  }, [boardId]);
  const [returnTab, setReturnTab] = useState("prompts"); // Tab to return to when closing result modal
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [editRow, setEditRow] = useState<TableRow | null>(null);
  const [, setDocId] = useState<string | null>(null);
  const [editRowId, setEditRowId] = useState<string | null>(null);
  const [editRowKey, setEditRowKey] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Record<string, Record<string, string>>>({});

  const [isOpen, setIsOpen] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  // const [comments, setComments] = useState<Comment[]>([]);

  // const [savedComments, setSavedComments] = useState<Comment[]>([]);
  const [currentPromptId, setCurrentPromptId] = useState<string | null>(null);


  const [promptsLoading, setPromptsLoading] = useState(false);
  const [showPromptsModal, setShowPromptsModal] = useState(false);
  const [currentPromptIndex, setCurrentPromptIndex] = useState(0);

  const [isUploadModalOpenMaster, setUploadModalOpenMaster] = useState(false);
  const [selectedFileMaster, setSelectedFileMaster] = useState<File | null>(null);
  const [itemss, setItemss] = useState<MasterDataItem[]>([]); // To store fetched items
  const [isLoadingMaster, setIsLoadingMaster] = useState(false);
  const [tableNameMaster, setTableNameMaster] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValuess, setEditValuess] = useState<Partial<MasterDataItem>>({});
  const [showTableModal, setShowTableModal] = useState(false);
  const [tables, setTables] = useState<MasterDataTable[]>([]);
  const [newTable, setNewTable] = useState({
    table_name: '',
    description: ''
  });
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingTable, setEditingTable] = useState<MasterDataTable | null>(null);
  const [editTableData, setEditTableData] = useState({
    table_name: '',
    description: ''
  });


  const [showDeleteModal, setShowDeleteModal] = useState(false);
  type MasterDataTable = { id: string; table_name: string; description?: string }; // Add/adjust this type as needed
  const [settingsToDelete, setSettingsToDelete] = useState<MasterDataTable | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [dropDownOpen, setDropDownOpen] = useState<Record<string, boolean>>({});
  const [loadingg, setLoadingg] = useState(false);
  const [errorr, setErrorr] = useState<string | null>(null);
  const [rowss, setRowss] = useState<MasterDataItem[]>([
    // {
    //   id: '1',
    //   fieldName: 'z.company_name',
    //   fieldDescription: 'z.company_description',
    //   fieldType: 'character',
    //   fieldLength: 'length',
    //   fieldValue: 'value'
    // }
  ]);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [emailData, setEmailData] = useState({ email: '', subject: '', message: '', tableOption: 'limited', reportType: '' });
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const [whatsappData, setWhatsappData] = useState({ phoneNumber: '', message: '', tableOption: 'limited', reportType: '' });
  const [showDropdown, setShowDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [activeScreenRole, setActiveScreenRole] = useState<'consultant' | 'cxo'>('consultant');

  useEffect(() => {
    // The board link that brought us here stamps which dashboard flavor it was
    // clicked from — trust that over a possibly stale localStorage value.
    const linkedRole = searchParams.get('screenRole');
    if (linkedRole === 'cxo' || linkedRole === 'consultant') {
      setActiveScreenRole(linkedRole);
      localStorage.setItem('activeScreenRole', linkedRole);
    } else if (pathname === '/CXO' || pathname === '/CXODemo') {
      setActiveScreenRole('cxo');
      localStorage.setItem('activeScreenRole', 'cxo');
    } else if (pathname === '/Container' || pathname === '/Consultant' || pathname === '/Dashboard') {
      setActiveScreenRole('consultant');
      localStorage.setItem('activeScreenRole', 'consultant');
    } else {
      const stored = localStorage.getItem('activeScreenRole') as 'consultant' | 'cxo' | null;
      setActiveScreenRole(stored || 'consultant');
    }
  }, [pathname, searchParams]);
  const currentDate = new Date();
  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`; // Format: YYYY-MM-DD
  });
  const [deleteConfirmation, setDeleteConfirmation] = useState<{
    isOpen: boolean;
    rowToDelete: TableRow | null;
  }>({
    isOpen: false,
    rowToDelete: null,
  });



  const [isViewTablesModalOpen, setIsViewTablesModalOpen] = useState(false);
  const [pgTables, setPgTables] = useState<any[]>([]);
  const [pgTablesLoading, setPgTablesLoading] = useState(false);
  const [pgDbInfo, setPgDbInfo] = useState<{ database_name: string; table_count: number } | null>(null);

  const [searchTermRepository, setSearchTermRepository] = useState("");


  const [isSavingInfoObject, setIsSavingInfoObject] = useState(false);
  const [isDeletingInfoObject, setIsDeletingInfoObject] = useState(false);

  // Filter repository prompts based on search term
  const filteredRepositoryPrompts = prompts.filter(prompt =>
    prompt.prompt_text.toLowerCase().includes(searchTermRepository.toLowerCase()) ||
    (prompt.user_name && prompt.user_name.toLowerCase().includes(searchTermRepository.toLowerCase()))
  );
  // const [prompts, setPrompts] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");

  const [filteredPrompt, setFilteredPrompt] = useState<Prompt[]>([]);


  const [showExportModal, setShowExportModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [filterStatusMap, setFilterStatusMap] = useState<Record<number, boolean>>({});


  // New states for approval functionality
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [showApprovalModal, setShowApprovalModal] = useState(false);
  const [selectedApprovalItem, setSelectedApprovalItem] = useState<{
    type: 'table' | 'file';
    id: string;
    tableId?: string;
    name: string;
  } | null>(null);
  const [approvalComment, setApprovalComment] = useState('');

  const [dataSources, setDataSources] = useState<any[]>([]);
  const [dataSourcesLoading, setDataSourcesLoading] = useState(false);

  const [selectedPgTable, setSelectedPgTable] = useState<any | null>(null);
  const [showAddDataSourceModal, setShowAddDataSourceModal] = useState(false);
  const [showTopBtn, setShowTopBtn] = useState(false);
  const [showMainTopBtn, setShowMainTopBtn] = useState(false);
  // The outer content wrapper below is `min-h-screen` (grows with content rather
  // than capping at the viewport), so the browser window scrolls, not the div —
  // track window scroll instead of relying on the div's own onScroll.
  useEffect(() => {
    const handleWindowScroll = () => setShowMainTopBtn(window.scrollY > 200);
    window.addEventListener('scroll', handleWindowScroll);
    return () => window.removeEventListener('scroll', handleWindowScroll);
  }, []);
  const [resultTab, setResultTab] = useState('message');
  const [columnMetadata, setColumnMetadata] = useState<any[]>([]);
  const [columnMetaLoading, setColumnMetaLoading] = useState(false);
  const [showColumnMeta, setShowColumnMeta] = useState(false);
  const [showSuggModal, setShowSuggModal] = useState(false);
  const [suggSelectedSource, setSuggSelectedSource] = useState<string>('');
  const [suggLoading, setSuggLoading] = useState(false);
  const [suggPrompts, setSuggPrompts] = useState<string[]>([]);
  const [addDataSourceForm, setAddDataSourceForm] = useState({
    source_name: "",
    description: "",
    row_limit: 100000,
  });
  const [isAddingDataSource, setIsAddingDataSource] = useState(false);
  const [data, setData] = useState<DocumentationItem[]>([]);

  const [deleteDataSourceConfirm, setDeleteDataSourceConfirm] = useState<{
    isOpen: boolean;
    source: any | null;
  }>({ isOpen: false, source: null });
  const [isDeletingDataSource, setIsDeletingDataSource] = useState(false);
  const [anyFilterEnabled, setAnyFilterEnabled] = useState<boolean | null>(null);
const [paramFilterMap, setParamFilterMap] = useState<Record<number, boolean>>({}); 

const fetchParamFilterStatuses = async () => {
  if (!boardId || dataSources.length === 0) return;
  try {
    const map: Record<number, boolean> = {};
    await Promise.allSettled(
      dataSources.map(async (ds) => {
        try {
          const res = await fetch(
            `${API_BASE_URL}/api/parameter-settings/data-source/${ds.id}/settings`,
            { headers: { "X-API-Key": EXCEL_API_KEY } }
          );
          if (!res.ok) return;
          const json = await res.json();
          const items: any[] = Array.isArray(json) ? json
            : Array.isArray(json.settings) ? json.settings
            : json.parameter_setting ? [json.parameter_setting]
            : json.id ? [json] : [];
          items.forEach((item: any) => {
            if (item.is_filter_enabled !== undefined) {
              map[Number(ds.id)] = Boolean(item.is_filter_enabled);
            }
          });
        } catch {}
      })
    );
    setParamFilterMap(map);
    setAnyFilterEnabled(Object.values(map).some(v => v === true));
  } catch {}
};

useEffect(() => {
  if (typeof window !== 'undefined' && !sessionStorage.getItem('currentUserData')) {
    router.replace('/Login');
  }
}, []);

// Auto-translate prompt_text AND prompt_title when language or prompts list changes
useEffect(() => {
  if (language === 'en' || prompts.length === 0) {
    setTranslatedTexts({});
    setTranslatedTitles({});
    return;
  }

  // Translate the main prompt_text (what's shown in cards)
  const texts = prompts.map((p) => p.prompt_text || '');
  translateBatch(texts, language).then((translated) => {
    const map: Record<string, string> = {};
    prompts.forEach((p, i) => { map[p.id] = translated[i] || texts[i]; });
    setTranslatedTexts(map);
  });

  // Also translate prompt_title (shown in the View Prompts drawer)
  const titles = prompts.map((p) => p.prompt_title || '');
  const hasAnyTitle = titles.some(t => t.trim() !== '');
  if (hasAnyTitle) {
    translateBatch(titles, language).then((translated) => {
      const map: Record<string, string> = {};
      prompts.forEach((p, i) => { if (p.prompt_title) map[p.id] = translated[i] || titles[i]; });
      setTranslatedTitles(map);
    });
  }
}, [language, prompts]);

// Debounce: auto-translate the prompt input textarea when language is not English
useEffect(() => {
  if (language === 'en') {
    setTranslatedPromptInput('');
    return;
  }
  const en = promptEnRef.current.trim();
  if (!en || isApplyingTranslation.current) return;

  const timer = setTimeout(() => {
    translateText(en, language).then(translated => {
      if (translated && translated !== en) {
        isApplyingTranslation.current = true;
        setTranslatedPromptInput(translated);
        setTimeout(() => { isApplyingTranslation.current = false; }, 100);
      }
    });
  }, 700);
  return () => clearTimeout(timer);
}, [newPromptName, language]);

// Translate run result (table columns, table data strings, messages, prompt display) when language or result changes
useEffect(() => {
  if (!runResult || language === 'en') {
    setTranslatedResultColumns([]);
    setTranslatedResultData([]);
    setTranslatedResultMessages([]);
    setTranslatedPromptDisplay('');
    return;
  }

  const columns = runResult.table?.columns ?? [];
  const messages: string[] = Array.isArray(runResult.message) ? runResult.message : (runResult.message ? [runResult.message as unknown as string] : []);
  const tableData = runResult.table?.data ?? [];
  const promptText = selectedPrompt || '';

  // Apply number formatting synchronously first; collect string cells for translation
  const formattedData: string[][] = tableData.map(row => [...row]);
  const stringCellCoords: { row: number; col: number }[] = [];
  const stringCellTexts: string[] = [];
  tableData.forEach((row, r) => {
    row.forEach((cell, c) => {
      const str = String(cell ?? '');
      if (!str) return;
      if (!isNaN(Number(str))) {
        formattedData[r][c] = formatNumber(str, language);
      } else {
        stringCellCoords.push({ row: r, col: c });
        stringCellTexts.push(str);
      }
    });
  });

  const allTexts = [...columns, ...messages, promptText, ...stringCellTexts];
  if (!allTexts.some(t => t.trim())) {
    setTranslatedResultData(formattedData);
    return;
  }

  translateBatch(allTexts, language).then(translated => {
    const colEnd = columns.length;
    const msgEnd = colEnd + messages.length;
    const promptIdx = msgEnd;
    const cellStart = promptIdx + 1;

    setTranslatedResultColumns(translated.slice(0, colEnd));
    setTranslatedResultMessages(translated.slice(colEnd, msgEnd));
    setTranslatedPromptDisplay(translated[promptIdx] || promptText);

    // Apply string translations on top of the already-number-formatted data
    stringCellCoords.forEach(({ row, col }, i) => {
      formattedData[row][col] = translated[cellStart + i] || tableData[row][col];
    });
    setTranslatedResultData(formattedData);
  });
}, [runResult, language, selectedPrompt]);

useEffect(() => {
  if (boardId) {
    fetchDataSources();
  }
}, [boardId]);

useEffect(() => {
  if (dataSources.length === 0) return;
  // Only needed on "prompts" (Manage Prompts) where the filter status badge is shown —
  // "parameter" (Manage ETL) doesn't render anyFilterEnabled/paramFilterMap at all;
  // ParameterSettings.tsx already fetches this same endpoint for that tab's own UI.
  if (activeTab !== "prompts") return;

  fetchParamFilterStatuses();
}, [dataSources, activeTab]);

  const fetchFilterStatuses = async () => {
  if (!boardId || dataSources.length === 0) return;
  try {
    const statusMap: Record<number, boolean> = {};
    await Promise.allSettled(
      dataSources.map(async (ds) => {
        const res = await fetch(
          `${API_BASE_URL}/main-boards/boards/data-sources/${ds.id}/settings`,
          { headers: { "X-API-Key": EXCEL_API_KEY } }
        );
        if (res.ok) {
          const json = await res.json();
          const items: any[] = Array.isArray(json) ? json : json.settings || [];
          items.forEach((item: any) => {
            if (item.is_filter_enabled !== undefined) {
              statusMap[Number(ds.id)] = Boolean(item.is_filter_enabled);
            }
          });
        }
      })
    );
    setFilterStatusMap(statusMap);
  } catch (e) {}
};


  const handleDeleteDataSource = async () => {
    if (!deleteDataSourceConfirm.source) return;

    let userId: string | null = null;
    let orgId: string | null = null;
    const currentUserData = sessionStorage.getItem("currentUserData");
    if (currentUserData) {
      try {
        const parsed = JSON.parse(currentUserData);
        userId = String(parsed.userId);
        orgId = parsed.orgId ? String(parsed.orgId) : null;
      } catch (e) { }
    }
    if (!userId) { toast.error("User session not found."); return; }

    setIsDeletingDataSource(true);
    try {
      const sourceId = deleteDataSourceConfirm.source.id;
      const deletedTableId = deleteDataSourceConfirm.source?.data_management_table_id;

      const response = await fetch(
        `${API_BASE_URL}/rbac/data-sources/${sourceId}/complete?user_id=${userId}&org_id=${orgId}`,
        {
          method: "DELETE",
          headers: { accept: "application/json", "X-API-Key": EXCEL_API_KEY },
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Failed to delete data source");

      // Update local state
      if (deletedTableId) {
        setRows(prev => prev.filter(r => String(r.id) !== String(deletedTableId)));

        // localStorage safety net for refresh
        const storageKey = `deleted_table_ids_board_${boardId}`;
        const existing: string[] = JSON.parse(localStorage.getItem(storageKey) || "[]");
        if (!existing.includes(String(deletedTableId))) {
          existing.push(String(deletedTableId));
          localStorage.setItem(storageKey, JSON.stringify(existing));
        }
      }

      toast.success(`Data source deleted! .`);
      await fetchDataSources();
      setDeleteDataSourceConfirm({ isOpen: false, source: null });

    } catch (error: any) {
      toast.error(`Failed: ${error.message}`);
    } finally {
      setIsDeletingDataSource(false);
    }
  };

  const handleAddPgTableAsDataSource = async () => {
    if (!selectedPgTable) return;

    let userId: string | null = null;
    let orgId: string | null = null;
    const currentUserData = sessionStorage.getItem("currentUserData");
    if (currentUserData) {
      try {
        const parsed = JSON.parse(currentUserData);
        userId = String(parsed.userId);
        orgId = parsed.orgId ? String(parsed.orgId) : null;
      } catch (e) {
        console.error("Failed to parse session:", e);
      }
    }

    if (!userId) {
      toast.error("User session not found. Please log in again.");
      return;
    }

    setIsAddingDataSource(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/rbac/data-sources/board/${boardId}/add-pg?user_id=${userId}&org_id=${orgId}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            accept: "application/json",
            "X-API-Key": EXCEL_API_KEY,
          },
          body: JSON.stringify({
            table_name: selectedPgTable.table_name,
            source_name: addDataSourceForm.source_name,
            description: addDataSourceForm.description,
            row_limit: addDataSourceForm.row_limit,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || data.message || "Failed to add data source");
      }

      toast.success(`Table "${selectedPgTable.table_name}" added as data source! (Slot ${data.slot_number}/${data.total_slots})`);
      fetchDataSources();
      setShowAddDataSourceModal(false);
      setIsViewTablesModalOpen(false);
      setSelectedPgTable(null);
      setAddDataSourceForm({ source_name: "", description: "", row_limit: 100000 });
    } catch (error: any) {
      console.error("Failed to add data source:", error);
      toast.error(`Failed: ${error.message}`);
    } finally {
      setIsAddingDataSource(false);
    }
  };




  const fetchDataSources = async () => {
    let userId: string | null = null;
    let orgId: string | null = null;
    const currentUserData = sessionStorage.getItem("currentUserData");
    if (currentUserData) {
      try {
        const parsed = JSON.parse(currentUserData);
        userId = String(parsed.userId);
        orgId = parsed.orgId ? String(parsed.orgId) : null;
      } catch (e) { }
    }

    if (!userId || !boardId) return;

    setDataSourcesLoading(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/rbac/data-sources/board/${boardId}?user_id=${userId}&org_id=${orgId}`,
        {
          headers: {
            accept: "application/json",
            "X-API-Key": EXCEL_API_KEY,
          },
        }
      );
      if (!response.ok) throw new Error("Failed to fetch data sources");
      const data = await response.json();
      setDataSources(data);
    } catch (error) {
      console.error("Failed to fetch data sources:", error);
    } finally {
      setDataSourcesLoading(false);
    }
  };

  // Call it when tables tab is active
  useEffect(() => {
    if (boardId) {
      fetchDataSources(); // ✅ always fetch, not just for tables tab
    }
  }, [boardId]);

  // ADD THIS NEW ONE:
useEffect(() => {
  // Only needed on "prompts" (Manage Prompts) where filterStatusMap is shown —
  // skip it on "tables" (Manage Tables) so that tab only fires add/get data-source calls.
  if (dataSources.length > 0 && activeTab === "prompts") {
    fetchFilterStatuses();
  }
}, [dataSources, activeTab]);


  // Add this helper function near your other helpers
  const getDatasetName = (prompt: Prompt): string | null => {
    // Direct field from API
    if (prompt.dataset_name) return prompt.dataset_name;

    // Cross-reference with dataSources using data_source_id
    if (prompt.data_source_id && dataSources.length > 0) {
      const match = dataSources.find(
        ds => ds.id === prompt.data_source_id || ds.data_source_id === prompt.data_source_id
      );
      if (match) return match.source_name || match.name;
    }

    return null;
  };


  // Export as TXT
  const downloadPromptsAsTXT = () => {
    const promptsToDownload = searchTerm ? filteredPrompts : prompts;

    if (promptsToDownload.length === 0) {
      toast.error("No prompts to download");
      return;
    }

    let textContent = "PROMPTS EXPORT\n";
    textContent += `Exported on: ${new Date().toLocaleString()}\n`;
    textContent += `Total Prompts: ${promptsToDownload.length}\n`;
    textContent += "=".repeat(80) + "\n\n";

    promptsToDownload.forEach((prompt, index) => {
      // textContent += `${index + 1}. ${prompt.prompt_title || 'Untitled Prompt'}\n`;
      // textContent += `-`.repeat(80) + "\n";
      textContent += `Prompt Text: ${prompt.prompt_text}\n`;
      // textContent += `Created By: ${prompt.user_name || prompt.created_by || 'Unknown'}\n`;
      // textContent += `Created At: ${new Date(prompt.created_at).toLocaleString()}\n`;
      // textContent += `Updated At: ${new Date(prompt.updated_at).toLocaleString()}\n`;
      textContent += "\n" + "=".repeat(80) + "\n\n";
    });

    const blob = new Blob([textContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `prompts_board_${boardId}_${new Date().toISOString().split('T')[0]}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast.success(`Downloaded ${promptsToDownload.length} prompts as TXT!`);
    setShowExportModal(false);
  };


  const handleSubmitMultipleFiles = async (e: { preventDefault: () => void; }) => {
    e.preventDefault();

    if (!selectedDate || selectedFiles.length === 0) {
      toast.error('Please select both date and files');
      return;
    }

    let userId: string | null = null;
    let orgId: string | null = null;
    const currentUserData = sessionStorage.getItem("currentUserData");
    if (currentUserData) {
      try {
        const parsed = JSON.parse(currentUserData);
        userId = parsed.userId ? String(parsed.userId) : null;
        orgId = parsed.orgId ? String(parsed.orgId) : null;
      } catch { /* ignore */ }
    }
    if (!userId) { toast.error("User session not found. Please log in again."); return; }
    if (!orgId) { toast.error("Could not determine your organization. Please log out and log back in."); return; }

    // The unified upload-csv endpoint creates the data-management-table, uploads the
    // file, and links it as a board data source in one call — reuse the existing
    // Info-Object's name/description (set when it was created via "+ Info-Object").
    const sourceRow = rows.find(r => String(r.id) === String(selectedTableId));
    const tableName = sourceRow?.table_name || 'Untitled Table';
    const tableDescription = sourceRow?.table_description || '';

    setIsUploading(true);
    try {
      for (const file of selectedFiles) {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('source_name', tableName);
        formData.append('month_year', selectedDate);
        formData.append('table_name', tableName);
        formData.append('description', tableDescription);
        formData.append('table_description', tableDescription);

        const response = await fetch(
          `${API_BASE_URL}/rbac/data-sources/board/${boardId}/upload-csv?user_id=${userId}&org_id=${orgId}`,
          {
            method: 'POST',
            headers: {
              'Accept': 'application/json',
              'X-API-Key': EXCEL_API_KEY,
              // Don't set Content-Type header - let browser set it with boundary
            },
            body: formData,
          }
        );

        if (!response.ok) {
          const errorText = await response.text();
          console.error('Error response:', errorText);
          throw new Error(`Upload failed: ${response.status} ${response.statusText}`);
        }
      }

      // upload-csv creates a brand-new data-management-table + data source from
      // scratch — it doesn't attach to the original pending Info-Object row that
      // "Upload File" was clicked on, which would otherwise be left behind as a
      // permanently-empty duplicate. Clean that original row up now that its
      // replacement exists.
      if (sourceRow) {
        try {
          const delResponse = await fetch(
            `${API_BASE_URL}/main-boards/boards/data-management-table/${sourceRow.id}`,
            { method: "DELETE", headers: { "X-API-Key": EXCEL_API_KEY } }
          );
          if (delResponse.ok) {
            setRows(prevRows => prevRows.filter(item => item.id !== sourceRow.id));
          }
        } catch (cleanupError) {
          console.error('Error cleaning up superseded Info-Object row:', cleanupError);
        }
      }

      toast.success("Files uploaded successfully!");
      handleCloseUploadModal();
    } catch (error) {
      console.error('Upload error:', error);
      toast.error('An unknown error occurred. Please try again later.');
    } finally {
      setIsUploading(false);
    }

    // After successful upload, refresh so the row shows up with its current
    // approval status (and Approve button, if still pending).
    await fetchDataSources(); // refresh approved sources
  };

  const handleViewTables = async () => {
    let userId: string | null = null;
    let orgId: string | null = null;

    // Read from sessionStorage (where login stores it)
    const currentUserData = sessionStorage.getItem("currentUserData");
    if (currentUserData) {
      try {
        const parsed = JSON.parse(currentUserData);
        userId = String(parsed.userId);
        orgId = parsed.orgId ? String(parsed.orgId) : null;
      } catch (e) {
        console.error("Failed to parse currentUserData from sessionStorage:", e);
      }
    }

    if (!userId) {
      toast.error("User session not found. Please log in again.");
      return;
    }

    setPgTablesLoading(true);
    setIsViewTablesModalOpen(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/rbac/data-sources/pg-tables/${boardId}?user_id=${userId}&org_id=${orgId}`,
        {
          headers: {
            accept: "application/json",
            "X-API-Key": EXCEL_API_KEY,
          },
        }
      );

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`API error: ${response.status} - ${errText}`);
      }

      const data = await response.json();
      // console.log("PG Tables API response:", data);
      setPgTables(data.tables || []);
      setPgDbInfo({
        database_name: data.database_name,
        table_count: data.table_count,
      });
    } catch (error) {
      console.error("Failed to fetch PG tables:", error);
      setPgTables([]);
    } finally {
      setPgTablesLoading(false);
    }
  };

  // Export as CSV
  const downloadPromptsAsCSV = () => {
    const promptsToDownload = searchTerm ? filteredPrompts : prompts;

    if (promptsToDownload.length === 0) {
      toast.error("No prompts to download");
      return;
    }

    const headers = ['No.', 'Prompt Text', 'Created By', 'Created At', 'Updated At'];

    const rows = promptsToDownload.map((prompt, index) => [
      index + 1,
      // `"${(prompt.prompt_title || 'Untitled').replace(/"/g, '""')}"`,
      `"${prompt.prompt_text.replace(/"/g, '""')}"`,
      `"${(prompt.user_name || prompt.created_by || 'Unknown').replace(/"/g, '""')}"`,
      new Date(prompt.created_at).toLocaleString(),
      new Date(prompt.updated_at).toLocaleString()
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `prompts_board_${boardId}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast.success(`Downloaded ${promptsToDownload.length} prompts as CSV!`);
    setShowExportModal(false);
  };

  // Minimal RFC4180-style CSV tokenizer — handles quoted fields with embedded
  // commas, newlines, and "" escaped quotes, which the exported file relies on
  // (e.g. `Created At` renders as `7/22/2026, 2:05:00 PM`, comma and all).
  const parseCsvRows = (content: string): string[][] => {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < content.length; i++) {
      const char = content[i];
      if (inQuotes) {
        if (char === '"') {
          if (content[i + 1] === '"') { field += '"'; i++; }
          else { inQuotes = false; }
        } else {
          field += char;
        }
      } else if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        row.push(field);
        field = '';
      } else if (char === '\n' || char === '\r') {
        if (char === '\r' && content[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += char;
      }
    }
    if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  };

  const handleImportPrompts = async (fileArg?: File) => {
    const file = fileArg ?? importFile;
    if (!file) {
      toast.error("Please select a file to import");
      return;
    }

    if (!boardId) {
      toast.error("Board ID is missing");
      return;
    }

    setIsImporting(true);

    try {
      const fileContent = await file.text();
      let promptsToImport: { prompt_text: string; prompt_title?: string }[] = [];

      // Parse based on file type
      if (file.name.endsWith('.csv')) {
        // Parse CSV — locate the "Prompt Text" (and optional "Title") columns by
        // header name so this doesn't depend on a fixed column order/count.
        const rows = parseCsvRows(fileContent);
        if (rows.length > 1) {
          const header = rows[0].map(h => h.trim().toLowerCase());
          const textIdx = header.findIndex(h => h.includes('prompt text') || h === 'prompt' || h.includes('text'));
          const titleIdx = header.findIndex(h => h.includes('title'));
          promptsToImport = rows.slice(1)
            .map(cols => {
              const text = (textIdx >= 0 ? cols[textIdx] : '')?.trim();
              if (!text) return null;
              const title = (titleIdx >= 0 ? cols[titleIdx] : '')?.trim();
              return { prompt_text: text, prompt_title: title || 'Imported Prompt' };
            })
            .filter((p): p is { prompt_text: string; prompt_title: string } => p !== null);
        }
      } else {
        // Parse TXT
        const sections = fileContent.split('='.repeat(80));
        promptsToImport = sections
          .slice(1) // Skip header
          .filter(section => section.trim())
          .map(section => {
            const titleMatch = section.match(/\d+\.\s*(.*?)\n/);
            const textMatch = section.match(/Prompt Text:\s*(.*?)\n/);

            if (textMatch) {
              return {
                prompt_title: titleMatch ? titleMatch[1].trim() : 'Imported Prompt',
                prompt_text: textMatch[1].trim()
              };
            }
            return null;
          })
          .filter((p): p is { prompt_text: string; prompt_title: string } => p !== null);
      }

      if (promptsToImport.length === 0) {
        toast.error("No valid prompts found in the file");
        setIsImporting(false);
        return;
      }

      // Get logged-in user info
      let loggedInUserName = localStorage.getItem('loggedInUserName') || 'Unknown User';

      // Import each prompt
      let successCount = 0;
      let failCount = 0;

      for (const prompt of promptsToImport) {
        try {
          const promptData = {
            board_id: boardId,
            prompt_text: prompt.prompt_text,
            prompt_title: prompt.prompt_title || 'Imported Prompt',
            prompt_out: "out_string",
            user_name: loggedInUserName,
            created_by: loggedInUserName
          };

          const response = await fetch(
            `${API_BASE_URL}/main-boards/boards/prompts/`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-API-Key": EXCEL_API_KEY
              },
              body: JSON.stringify(promptData),
            }
          );

          if (response.ok) {
            const newPrompt = await response.json();
            setPrompts(prev => [...prev, newPrompt]);
            successCount++;
          } else {
            failCount++;
          }
        } catch (error) {
          console.error("Error importing prompt:", error);
          failCount++;
        }
      }

      setIsImporting(false);
      setImportFile(null);
      setShowImportModal(false);

      if (successCount > 0) {
        toast.success(`Successfully imported ${successCount} prompt${successCount > 1 ? 's' : ''}!`);
      }
      if (failCount > 0) {
        toast.warning(`Failed to import ${failCount} prompt${failCount > 1 ? 's' : ''}`);
      }

    } catch (error) {
      console.error("Error reading file:", error);
      toast.error("Failed to read the import file");
      setIsImporting(false);
    }
  };

  const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || '';
  const EXCEL_API_KEY = process.env.NEXT_PUBLIC_API_KEY || '';

  const [mainBoardDisplayName, setMainBoardDisplayName] = useState<string>("");
  const [boardDisplayName, setBoardDisplayName] = useState<string>("");

  useEffect(() => {
    // Clear the previous board's names, then show the sidebar's names right away
    const apply = () => {
      const n = readBoardNames(mainBoardId, boardId);
      if (n.mainBoard) setMainBoardDisplayName(n.mainBoard);
      if (n.board) setBoardDisplayName(n.board);
    };
    setMainBoardDisplayName("");
    setBoardDisplayName("");
    apply();
    announceActiveBoard(boardId); // sidebar highlights this board
    window.addEventListener(BOARD_NAMES_EVENT, apply);

    // Backup: the per-user tree API (fills in anything the sidebar hasn't shared yet)
    if (mainBoardId && boardId) {
      let userId = "";
      try {
        const stored = sessionStorage.getItem("currentUserData");
        if (stored) { const d = JSON.parse(stored); userId = d.userId || d.user_id || d.id || ""; }
      } catch { /* */ }
      if (!userId) userId = localStorage.getItem("loggedInUserId") || "";
      if (userId) {
        fetch(`${API_BASE_URL}/main-boards/get_all_info_tree?user_id=${userId}`, {
          headers: { Accept: "application/json", "X-API-Key": EXCEL_API_KEY },
        })
          .then(r => r.ok ? r.json() : null)
          .then((data: Array<{ id?: string | number; main_board_id: string; name: string; boards: Record<string, { name: string; is_active: boolean }> }> | null) => {
            if (!Array.isArray(data)) return;
            const mb = data.find(m => String(m.main_board_id) === String(mainBoardId) || String(m.id) === String(mainBoardId));
            if (mb) {
              if (mb.name) setMainBoardDisplayName(prev => prev || mb.name);
              const board = mb.boards?.[boardId];
              if (board?.name) setBoardDisplayName(prev => prev || board.name);
            }
          })
          .catch(() => { /* silently fail */ });
      }
    }
    return () => window.removeEventListener(BOARD_NAMES_EVENT, apply);
  }, [mainBoardId, boardId]);

  // Add this useEffect to filter prompts based on search term
  useEffect(() => {
    if (!searchTerm.trim()) {
      setFilteredPrompt(prompts);
    } else {
      const query = searchTerm.toLowerCase();
      const filtered = prompts.filter(prompt =>
        (prompt.prompt_title && prompt.prompt_title.toLowerCase().includes(query)) ||
        (prompt.prompt_text && prompt.prompt_text.toLowerCase().includes(query))
      );
      setFilteredPrompt(filtered);
    }
  }, [prompts, searchTerm]);

  // Filter prompts based on search term
  const filteredPrompts = prompts.filter(prompt =>
    prompt.prompt_text.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (prompt.user_name && prompt.user_name.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  // Filter tables based on approval status
  const filteredTablesByApproval = rows.filter(row => {
    if (approvalFilter === 'all') return true;
    return row.approval_status === approvalFilter;
  });

  // Fetch user details from localStorage (Replace this with API call if needed)
  const [user, setUser] = useState({
    name: "",
    email: "",
    id: "",
    role: "",
    orgId: "",
  });
  // Name of the Role (group) the logged-in user's email belongs to — shown in the header.
  const [userRoleName, setUserRoleName] = useState<string | null>(null);

  // ── Account menu (name/email + Settings + Logout) — lives in the header now ──
  const [showAccountDropdown, setShowAccountDropdown] = useState(false);
  const accountDropdownRef = useRef<HTMLDivElement>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [passwordData, setPasswordData] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);



  // Fetch user details from localStorage inside useEffect
  useEffect(() => {
    const currentUserData = sessionStorage.getItem("currentUserData");
    if (currentUserData) {
      try {
        const parsed = JSON.parse(currentUserData);
        setUser({
          name: parsed.userName || "",
          email: parsed.email || "",
          id: String(parsed.userId) || "",
          role: parsed.userRole || "",
          orgId: parsed.orgId ? String(parsed.orgId) : "",
        });
      } catch (e) {
        console.error("Failed to parse user session:", e);
      }
    }
  }, []);

  // Resolve which Role (group) the logged-in user's email belongs to, so the
  // header can display it. Checks the org's groups, then each group's members,
  // for an email match — there is no direct "my role" endpoint.
  useEffect(() => {
    if (!user.orgId || !user.id || !user.email) return;
    let cancelled = false;
    const resolveUserRole = async () => {
      try {
        const groupsRes = await fetch(
          `${API_BASE_URL}/organizations/${user.orgId}/groups?requester_user_id=${user.id}`,
          { headers: { Accept: "application/json", "X-API-Key": EXCEL_API_KEY } },
        );
        if (!groupsRes.ok) return;
        const groups: { id: number; name: string }[] = await groupsRes.json();
        const targetEmail = user.email.trim().toLowerCase();
        for (const group of groups) {
          if (cancelled) return;
          const membersRes = await fetch(
            `${API_BASE_URL}/organizations/${user.orgId}/groups/${group.id}/members?requester_user_id=${user.id}`,
            { headers: { Accept: "application/json", "X-API-Key": EXCEL_API_KEY } },
          );
          if (!membersRes.ok) continue;
          const members: { user_email?: string | null }[] = await membersRes.json();
          if (members.some(m => (m.user_email || "").trim().toLowerCase() === targetEmail)) {
            if (!cancelled) setUserRoleName(group.name);
            return;
          }
        }
        if (!cancelled) setUserRoleName(null);
      } catch {
        // Silent — role badge is a supplementary display
      }
    };
    resolveUserRole();
    return () => { cancelled = true; };
  }, [user.orgId, user.id, user.email]);

  const handleLogout = () => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('currentUserData');
      ['loggedInUserEmail', 'loggedInUserId', 'loggedInUserRole', 'loggedInUserName', 'client_user_id'].forEach(k => localStorage.removeItem(k));
    }
    router.replace('/Login');
  };

  const handleSettingsClick = () => { setShowSettingsModal(true); setShowAccountDropdown(false); };

  const handlePasswordUpdate = async () => {
    if (!passwordData.currentPassword || !passwordData.newPassword || !passwordData.confirmPassword) {
      toast.error('Please fill in all password fields'); return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      toast.error('New password and confirm password do not match'); return;
    }
    if (passwordData.newPassword.length < 8) {
      toast.error('Password must be at least 8 characters long'); return;
    }
    setIsUpdatingPassword(true);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/change-password?user_id=${user.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': EXCEL_API_KEY },
        body: JSON.stringify({
          current_password: passwordData.currentPassword,
          new_password: passwordData.newPassword,
          confirm_password: passwordData.confirmPassword,
        }),
      });
      if (response.ok) {
        const result = await response.json();
        toast.success(result.message || 'Password updated successfully!');
        setShowSettingsModal(false);
        setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        const errorData = await response.json();
        toast.error(errorData.message || 'Failed to update password');
      }
    } catch {
      toast.error('An error occurred while updating password');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // Toggle dropdown visibility
  const toggleDropdown = () => {
    setShowDropdown(!showDropdown);
  };


  const toggleDropdowns = (id: SetStateAction<string | null>) => {
    setIsDropdownOpenn(isDropdownOpenn === id ? null : id);
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
      if (accountDropdownRef.current && !accountDropdownRef.current.contains(event.target as Node)) {
        setShowAccountDropdown(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);




  // Multiple file upload handler
  const handleMultipleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    setSelectedFiles(files);
  };




  const generatePPTBlob = async (includeTable: boolean | undefined, tableOption: string | undefined) => {
    try {
      // Convert parameters to match backend expectations
      const params = new URLSearchParams();
      params.append('include_charts', 'true');
      params.append('include_summary', 'true');

      // Ensure parameters are properly formatted
      if (includeTable !== undefined) {
        params.append('include_table', String(includeTable));
      }
      if (tableOption) {
        params.append('table_option', tableOption);
      }

      const response = await fetch(
        `http://localhost:8002/client-users/generate-ppt?${params.toString()}`,
        {
          method: 'GET',
          headers: {
            "X-API-Key": "xxAJf365FZZidPt496lk9M2XDbvQCMKevOSuBgx2k6BAjp3ALe4vLTjXtcmgatoQtvsSLED3lx7zEgyHcohd1Wa2iJWTlukzQTuauvTbGYjSgMtFq5AUQLuAcMW44mp",
          },
        }
      );

      if (!response.ok) {
        let errorDetails = `HTTP ${response.status}`;
        try {
          const errorData = await response.json();
          // Handle different error response formats
          if (typeof errorData === 'string') {
            errorDetails = errorData;
          } else if (errorData.detail) {
            errorDetails = errorData.detail;
          } else if (errorData.message) {
            errorDetails = errorData.message;
          } else if (errorData.errors) {
            errorDetails = Object.entries(errorData.errors)
              .map(([key, value]) => `${key}: ${value}`)
              .join(', ');
          } else {
            errorDetails = JSON.stringify(errorData);
          }
        } catch (e) {
          errorDetails = `Failed to parse error response (Status ${response.status})`;
        }
        throw new Error(errorDetails);
      }

      return await response.blob();
    } catch (error) {
      console.error('PPT generation failed:', error);
      const errorMessage = error instanceof Error ?
        error.message :
        typeof error === 'object' ?
          JSON.stringify(error, null, 2) :
          String(error);
      throw new Error(`PPT generation failed: ${errorMessage}`);
    }
  };


  const sendViaEmail = async (includeTable: boolean | undefined, tableOption: string | undefined) => {
    if (!emailData.email) {
      toast.error('Please enter a recipient email address');
      return;
    }
    setIsSendingEmail(true);
    try {
      // Generate PPT client-side using PptxGenJS (same as download, avoids CORS/backend issues)
      const pptBase64 = await downloadPPT(
        includeTable ?? true,
        tableOption ?? 'limited',
        true
      ) as string;

      if (!pptBase64) {
        throw new Error('Failed to generate PPT — please check that there is chart/table data available.');
      }

      // Send via Next.js API route (uses nodemailer server-side, no CORS)
      const response = await fetch('/api/send-report-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientEmail: emailData.email,
          subject: emailData.subject || 'Your Data Analysis Report',
          message: emailData.message || '',
          reportType: includeTable ? 'complete' : 'charts-only',
          tableOption: tableOption || 'limited',
          pptBase64,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        const errMsg = result.error || result.message || `HTTP ${response.status}`;
        if (errMsg.includes('OverQuota') || errMsg.includes('out of storage space')) {
          throw new Error("The recipient's email inbox is full. Please use a different email address.");
        }
        throw new Error(errMsg);
      }

      toast.success('Email sent successfully!');
    } catch (error) {
      console.error('Error sending email:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      toast.error(`Failed to send email: ${errorMessage}`);
    } finally {
      setIsSendingEmail(false);
      setShowEmailModal(false);
      setShowDownloadModal(false);
    }
  };


  const sendViaWhatsApp = async (includeTable: boolean | undefined, tableOption: string | undefined) => {
    if (!whatsappData.phoneNumber) {
      toast.error('Please enter a recipient WhatsApp number');
      return;
    }
    try {
      // Generate PPT client-side using PptxGenJS (same as download/email, avoids CORS/backend issues)
      const pptBase64 = await downloadPPT(
        includeTable ?? true,
        tableOption ?? 'limited',
        true
      ) as string;

      if (!pptBase64) {
        throw new Error('Failed to generate PPT — please check that there is chart/table data available.');
      }

      // Send via Next.js API route (calls Twilio's WhatsApp API server-side, no CORS)
      const response = await fetch('/api/send-report-whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: whatsappData.phoneNumber,
          message: whatsappData.message || '',
          reportType: includeTable ? 'complete' : 'charts-only',
          tableOption: tableOption || 'limited',
          pptBase64,
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || result.error || `HTTP ${response.status}`);
      }

      toast.success('WhatsApp message sent successfully!');
    } catch (error) {
      console.error('Error sending WhatsApp message:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      toast.error(`Failed to send WhatsApp message: ${errorMessage}`);
    } finally {
      setShowWhatsAppModal(false);
      setShowDownloadModal(false);
    }
  };



  const downloadPrompts = () => {
    // Get the prompts to download (use filtered if there's a search, otherwise all prompts)
    const promptsToDownload = searchTerm ? filteredPrompts : prompts;

    if (promptsToDownload.length === 0) {
      toast.error("No prompts to download");
      return;
    }

    // Format the prompts as text
    let textContent = "PROMPTS EXPORT\n";
    textContent += `Exported on: ${new Date().toLocaleString()}\n`;
    textContent += `Total Prompts: ${promptsToDownload.length}\n`;
    textContent += "=".repeat(80) + "\n\n";

    promptsToDownload.forEach((prompt, index) => {
      // textContent += `${index + 1}. ${prompt.prompt_title || 'Untitled Prompt'}\n`;
      // textContent += `-`.repeat(80) + "\n";
      textContent += `Prompt Text: ${prompt.prompt_text}\n`;
      // textContent += `Created By: ${prompt.user_name || prompt.created_by || 'Unknown'}\n`;
      // textContent += `Created At: ${new Date(prompt.created_at).toLocaleString()}\n`;
      // textContent += `Updated At: ${new Date(prompt.updated_at).toLocaleString()}\n`;
      textContent += "\n" + "=".repeat(80) + "\n\n";
    });


    //     const downloadPromptsAsCSV = () => {
    //   const promptsToDownload = searchTerm ? filteredPrompts : prompts;

    //   if (promptsToDownload.length === 0) {
    //     toast.error("No prompts to download");
    //     return;
    //   }

    //   // CSV headers
    //   const headers = ['No.', 'Title', 'Prompt Text', 'Created By', 'Created At', 'Updated At'];

    //   // Convert prompts to CSV rows
    //   const rows = promptsToDownload.map((prompt, index) => [
    //     index + 1,
    //     `"${(prompt.prompt_title || 'Untitled').replace(/"/g, '""')}"`,
    //     `"${prompt.prompt_text.replace(/"/g, '""')}"`,
    //     `"${(prompt.user_name || prompt.created_by || 'Unknown').replace(/"/g, '""')}"`,
    //     new Date(prompt.created_at).toLocaleString(),
    //     new Date(prompt.updated_at).toLocaleString()
    //   ]);

    //   // Combine headers and rows
    //   const csvContent = [
    //     headers.join(','),
    //     ...rows.map(row => row.join(','))
    //   ].join('\n');

    //   // Download
    //   const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    //   const url = URL.createObjectURL(blob);
    //   const link = document.createElement('a');
    //   link.href = url;
    //   link.download = `prompts_${new Date().toISOString().split('T')[0]}.csv`;
    //   document.body.appendChild(link);
    //   link.click();
    //   document.body.removeChild(link);
    //   URL.revokeObjectURL(url);

    //   toast.success(`Downloaded ${promptsToDownload.length} prompts as CSV!`);
    // };

    // Create blob and download
    const blob = new Blob([textContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `prompts_${new Date().toISOString().split('T')[0]}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast.success(`Downloaded ${promptsToDownload.length} prompts successfully!`);
  };


  // Add mainBoardId definition (replace with actual logic as needed)
  // const mainBoardId = searchParams.get("main_board_id") || ""; // or set a default/fallback value
  //view prompt button
  const handlePromptClick = (prompt: Prompt) => {
    setNewPromptName(prompt.prompt_text);
    promptEnRef.current = prompt.prompt_text;
    setPromptHeader(getPromptHeader(String(prompt.id)));
    setShowPromptsModal(false);
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  const handleViewPromptsClick = () => {
    setShowPromptsModal(true);
  };

  const handleGenerateSuggestions = async () => {
    if (!suggSelectedSource) return;
    setSuggLoading(true);
    setSuggPrompts([]);
    try {
      const res = await fetch(
        `${API_BASE_URL}/prompt-suggestions/source/${suggSelectedSource}`,
        { headers: { 'X-API-Key': EXCEL_API_KEY } }
      );
      if (!res.ok) { setSuggPrompts([]); return; }
      const data = await res.json();
      // API returns { suggestions_flat: [{prompt_text, category, ...}], suggestions_by_category: {...} }
      const flat: any[] = Array.isArray(data)
        ? data
        : (data.suggestions_flat || data.suggestions || data.prompts || data.data || []);
      const list: string[] = flat.map((s: any) =>
        typeof s === 'string' ? s : (s.prompt_text || s.suggestion || s.prompt || s.text || '')
      ).filter(Boolean);
      setSuggPrompts(list);
    } catch {
      setSuggPrompts([]);
    } finally {
      setSuggLoading(false);
    }
  };

  const handleSuggPromptClick = (text: string) => {
    promptEnRef.current = text;
    setNewPromptName(text);
    setTranslatedPromptInput('');
    setShowSuggModal(false);
    // Auto-expand textarea
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
        textareaRef.current.focus();
      }
    }, 50);
  };

  const handleCheckColumns = async () => {
    setShowColumnMeta(true);
    setColumnMetaLoading(true);
    setColumnMetadata([]);
    try {
      const parsed = JSON.parse(sessionStorage.getItem('currentUserData') || '{}');
      const userId = parsed.userId;
      const orgId = parsed.orgId;
      const res = await fetch(
        `${API_BASE_URL}/rbac/data-sources/board/${boardId}/metadata?user_id=${userId}&org_id=${orgId}`,
        { headers: { "X-API-Key": EXCEL_API_KEY } }
      );
      if (!res.ok) { setColumnMetadata([]); return; }
      const data = await res.json();
      setColumnMetadata(Array.isArray(data) ? data : (data.sources || data.data || []));
    } catch {
      setColumnMetadata([]);
    } finally {
      setColumnMetaLoading(false);
    }
  };

  const handleClosePromptsModal = () => {
    setSearchTerm('');
    setShowPromptsModal(false);
    setCurrentPromptIndex(0);
  };

  interface PromptSuggestion {
    prompt_text: string;
    category: string;
    difficulty: string;
    columns_used: string[];
    confidence: number;
  }

  const [showGenerateSourceModal, setShowGenerateSourceModal] = useState(false);
  const [selectedGenerateSourceId, setSelectedGenerateSourceId] = useState<string>('');
  const [generatedPromptIds, setGeneratedPromptIds] = useState<Set<string>>(new Set());
  const [isSavingGenerated, setIsSavingGenerated] = useState(false);

  // Load generated prompt IDs from localStorage when boardId is available
  useEffect(() => {
    if (!boardId) return;
    try {
      const stored = localStorage.getItem(`gen_prompt_ids_${boardId}`);
      setGeneratedPromptIds(stored ? new Set(JSON.parse(stored).map(String)) : new Set());
    } catch {}
  }, [boardId]);

  const handleGenerateAndSavePrompts = async (sourceId: string) => {
    if (!dataSources || dataSources.length === 0) {
      toast.error('No data source found. Please add a data source in Manage Tables first.');
      return;
    }
    const source = dataSources.find((ds: any) => String(ds.id) === String(sourceId));
    if (!source) {
      toast.error('Please select a data source.');
      return;
    }
    if (!boardId) {
      toast.error('Board ID is missing.');
      return;
    }
    setIsSavingGenerated(true);
    try {
      const res = await fetch(`${API_BASE_URL}/prompt-suggestions/source/${source.id}`, {
        headers: { Accept: 'application/json', 'X-API-Key': EXCEL_API_KEY },
      });
      if (!res.ok) throw new Error(`Error ${res.status}`);
      const data = await res.json();
      const byCategory: Record<string, PromptSuggestion[]> = data?.suggestions_by_category || {};
      const all: PromptSuggestion[] = Object.values(byCategory).flat();
      if (all.length === 0) {
        toast.info('No prompt suggestions returned.');
        return;
      }

      let loggedInUserName: string | null = null;
      try {
        const currentUserData = sessionStorage.getItem('currentUserData');
        if (currentUserData) {
          const userData = JSON.parse(currentUserData);
          loggedInUserName = userData.userName;
        }
      } catch {}
      if (!loggedInUserName) {
        loggedInUserName = localStorage.getItem('loggedInUserName');
      }
      if (!loggedInUserName) loggedInUserName = 'AI';

      const newIds: string[] = [];
      const savedPrompts: Prompt[] = [];
      for (const suggestion of all) {
        const promptData = {
          board_id: boardId,
          prompt_text: suggestion.prompt_text.trim(),
          prompt_out: 'out_string',
          user_name: loggedInUserName,
          created_by: loggedInUserName,
        };
        const saveRes = await fetch(`${API_BASE_URL}/main-boards/boards/prompts/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-Key': EXCEL_API_KEY },
          body: JSON.stringify(promptData),
        });
        if (saveRes.ok) {
          const saved: Prompt = await saveRes.json();
          savedPrompts.push(saved);
          newIds.push(String(saved.id));
        }
      }

      if (savedPrompts.length > 0) {
        setPrompts(prev => [...prev, ...savedPrompts]);
        setGeneratedPromptIds(prev => {
          const next = new Set(prev);
          newIds.forEach(id => next.add(id));
          try {
            localStorage.setItem(`gen_prompt_ids_${boardId}`, JSON.stringify([...next]));
          } catch {}
          return next;
        });
        toast.success(`${savedPrompts.length} generated prompt${savedPrompts.length > 1 ? 's' : ''} saved!`);
        setShowGenerateSourceModal(false);
        setSelectedGenerateSourceId('');
      }
    } catch {
      toast.error('Failed to generate and save prompts. Please try again.');
    } finally {
      setIsSavingGenerated(false);
    }
  };

  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentSaving, setCommentSaving] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<number | null>(null);
  const [commentsMap, setCommentsMap] = useState<Record<string, PromptComment[]>>({});
  const [isCommentOpen, setIsCommentOpen] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [commentText, setCommentText] = useState('');


  // Open comment modal and fetch comments for the prompt
  const handleCommentClick = async (promptId: string) => {
    setCurrentPromptId(promptId);
    setIsCommentOpen(true);
    setEditingCommentId(null);
    setCommentText('');
    await fetchComments(promptId);
  };


  // Fetch comments from API
  const fetchComments = async (promptId: string) => {
    try {
      setCommentsLoading(true);
      const response = await fetch(
        `${API_BASE_URL}/main-boards/boards/prompts/${promptId}/comments?order_by=created_at&order_dir=DESC`,
        {
          headers: {
            "Content-Type": "application/json",
            "X-API-Key": EXCEL_API_KEY,
          },
        }
      );
      if (!response.ok) throw new Error('Failed to fetch comments');
      const data = await response.json();

      // 👇 ADD THIS — check browser console to see actual field names
      // console.log('Comments API response:', JSON.stringify(data, null, 2));

      const comments: PromptComment[] = Array.isArray(data) ? data : data.comments || [];
      setCommentsMap(prev => ({ ...prev, [promptId]: comments }));
    } catch (error) {
      console.error('Error fetching comments:', error);
    } finally {
      setCommentsLoading(false);
    }
  };

  // Prompt headers are stored as a prompt comment prefixed with "Header: "
  const findHeaderComment = (promptId: string): PromptComment | undefined =>
    (commentsMap[promptId] || []).find(c => c.comment_text?.startsWith(PROMPT_HEADER_PREFIX));

  const getPromptHeader = (promptId: string): string =>
    findHeaderComment(promptId)?.comment_text.slice(PROMPT_HEADER_PREFIX.length) || '';

  // C / T / M output badges are stored server-side as a prompt comment ("Output: CT")
  // so they survive logout, another browser, or cleared storage.
  const outputSyncInFlight = useRef<Set<string>>(new Set());

  // Read them back whenever comments load
  useEffect(() => {
    const fromComments: Record<string, string> = {};
    Object.entries(commentsMap).forEach(([id, list]) => {
      const hit = (list || []).find(c => c.comment_text?.startsWith(PROMPT_OUTPUT_PREFIX));
      if (hit) fromComments[id] = hit.comment_text.slice(PROMPT_OUTPUT_PREFIX.length);
    });
    if (Object.keys(fromComments).length === 0) return;
    setPromptOutputTypes(prev => {
      const next = { ...fromComments, ...prev };
      return Object.keys(next).every(k => next[k] === prev[k]) && Object.keys(prev).length === Object.keys(next).length ? prev : next;
    });
  }, [commentsMap]);

  // Write new / changed badges for this board's prompts once their comments are loaded
  useEffect(() => {
    prompts.forEach(async (p) => {
      const id = String(p.id);
      const ot = promptOutputTypes[id];
      const list = commentsMap[id];
      if (!ot || list === undefined || outputSyncInFlight.current.has(id)) return;
      const existing = list.find(c => c.comment_text?.startsWith(PROMPT_OUTPUT_PREFIX));
      const text = PROMPT_OUTPUT_PREFIX + ot;
      if (existing?.comment_text === text) return;
      outputSyncInFlight.current.add(id);
      try {
        const response = await fetch(
          existing
            ? `${API_BASE_URL}/main-boards/boards/prompts/comments/${existing.id}?comment_text=${encodeURIComponent(text)}`
            : `${API_BASE_URL}/main-boards/boards/prompts/${id}/comments?comment_text=${encodeURIComponent(text)}`,
          { method: existing ? "PUT" : "POST", headers: { "Content-Type": "application/json", "X-API-Key": EXCEL_API_KEY } }
        );
        if (!response.ok) return;
        const data = await response.json();
        const saved: PromptComment = data.comment ?? data;
        setCommentsMap(prev => ({
          ...prev,
          [id]: existing
            ? (prev[id] || []).map(c => c.id === existing.id ? saved : c)
            : [saved, ...(prev[id] || [])]
        }));
      } catch { /* badge stays in local storage */ }
      finally { outputSyncInFlight.current.delete(id); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptOutputTypes, commentsMap, prompts]);

  const savePromptHeaderComment = async (promptId: string, header: string) => {
    const existing = findHeaderComment(promptId);
    const text = PROMPT_HEADER_PREFIX + header;
    if (existing?.comment_text === text) return;
    try {
      const response = await fetch(
        existing
          ? `${API_BASE_URL}/main-boards/boards/prompts/comments/${existing.id}?comment_text=${encodeURIComponent(text)}`
          : `${API_BASE_URL}/main-boards/boards/prompts/${promptId}/comments?comment_text=${encodeURIComponent(text)}`,
        {
          method: existing ? "PUT" : "POST",
          headers: {
            "Content-Type": "application/json",
            "X-API-Key": EXCEL_API_KEY,
          },
        }
      );
      if (!response.ok) throw new Error('Failed to save prompt header');
      const data = await response.json();
      const saved: PromptComment = data.comment ?? data;
      setCommentsMap(prev => ({
        ...prev,
        [promptId]: existing
          ? (prev[promptId] || []).map(c => c.id === existing.id ? saved : c)
          : [saved, ...(prev[promptId] || [])]
      }));
    } catch (error) {
      console.error('Error saving prompt header:', error);
      toast.error("Prompt saved, but the header could not be saved.");
    }
  };

  // Close comment modal
  const handleCloseComment = () => {
    setIsCommentOpen(false);
    setCommentText('');
    setEditingCommentId(null);
  };
  // Get comments for current prompt
  const getCurrentPromptComments = (): PromptComment[] => {
    if (!currentPromptId) return [];
    return (commentsMap[currentPromptId] || []).filter(c => !isInternalComment(c));
  };


  // Handle saving (create or update) a comment
  const handleSaveComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || !currentPromptId) return;

    try {
      setCommentSaving(true);

      if (editingCommentId !== null) {
        const response = await fetch(
          `${API_BASE_URL}/main-boards/boards/prompts/comments/${editingCommentId}?comment_text=${encodeURIComponent(commentText)}`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              "X-API-Key": EXCEL_API_KEY,
            },
          }
        );
        if (!response.ok) throw new Error('Failed to update comment');
        const data = await response.json();
        const updatedComment: PromptComment = data.comment; // ✅ unwrap from { success, comment }

        setCommentsMap(prev => ({
          ...prev,
          [currentPromptId]: (prev[currentPromptId] || []).map(c =>
            c.id === editingCommentId ? updatedComment : c // ✅ replace with actual API response
          )
        }));
        setEditingCommentId(null);
      } else {
        const response = await fetch(
          `${API_BASE_URL}/main-boards/boards/prompts/${currentPromptId}/comments?comment_text=${encodeURIComponent(commentText)}`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-API-Key": EXCEL_API_KEY,
            },
          }
        );
        if (!response.ok) throw new Error('Failed to create comment');
        const data = await response.json();
        const newComment: PromptComment = data.comment ?? data; // ✅ unwrap if wrapped

        setCommentsMap(prev => ({
          ...prev,
          [currentPromptId]: [newComment, ...(prev[currentPromptId] || [])] // ✅ shows immediately
        }));
      }

      setCommentText('');
    } catch (error) {
      console.error('Error saving comment:', error);
    } finally {
      setCommentSaving(false);
    }
  };


  const handleEditComment = (commentId: number) => {
    if (!currentPromptId) return;
    const commentToEdit = commentsMap[currentPromptId]?.find(c => c.id === commentId); // ✅ .id
    if (commentToEdit) {
      setCommentText(commentToEdit.comment_text);
      setEditingCommentId(commentId);
    }
  };

  // Handle deleting a comment
  const handleDeleteComment = async (commentId: number) => {
    if (!currentPromptId) return;
    try {
      setDeletingCommentId(commentId);
      const response = await fetch(
        `${API_BASE_URL}/main-boards/boards/prompts/comments/${commentId}`,
        {
          method: "DELETE",
          headers: { "X-API-Key": EXCEL_API_KEY },
        }
      );
      if (!response.ok) throw new Error('Failed to delete comment');

      setCommentsMap(prev => ({
        ...prev,
        [currentPromptId]: (prev[currentPromptId] || []).filter(c => c.id !== commentId) // ✅ .id
      }));
    } catch (error) {
      console.error('Error deleting comment:', error);
    } finally {
      setDeletingCommentId(null);
    }
  };

  // Format date for display
  const formatDate = (date: Date | string | number) => {
    if (!date) return '';
    return new Date(date).toLocaleString();
  };

  // Get comment count for a specific prompt
  const getCommentCount = (promptId: string): number => {
    return (commentsMap[promptId] || []).filter(c => !isInternalComment(c)).length;
  };


  // Toggle dropdown
  const handleToggleDropdown = (id: SetStateAction<string | null>) => {
    setExpandedRow(prev => (prev === id ? null : id as string));
    setIsOpen(!isOpen);
  };

  // const toggleDropdowns = (rowId: string | boolean | ((prevState: boolean) => boolean)) => {
  //   setIsDropdownOpenn(isDropdownOpenn === rowId ? null : rowId as string);
  // };

  const [items, setItems] = useState<Item[]>([]);
  const [newItemMode, setNewItemMode] = useState<boolean>(false);
  const [isNewItemDropdownOpen, setIsNewItemDropdownOpen] = useState<boolean>(false);


  const [dropdownRows, setDropdownRows] = useState<{ key: string; value: string }[]>([
    { key: '', value: '' },
  ]);

  const handleAddDropdownRow = () => {
    setDropdownRows([...dropdownRows, { key: '', value: '' }]);
  };

  const handleDropdownInputChange = (index: number, field: 'key' | 'value', value: string) => {
    const updatedRows = [...dropdownRows];
    updatedRows[index][field] = value; // Now TypeScript knows field is either 'key' or 'value'
    setDropdownRows(updatedRows);
  };

  const handleDeleteDropdownItem = (index: number) => {
    const updatedRows = dropdownRows.filter((_, i) => i !== index);
    setDropdownRows(updatedRows);
  };

  const handleEditDropdownItem = (index: number) => {
    // Logic to handle editing the dropdown row
    // console.log("Editing dropdown row at index:", index);
    // Example: Enable edit mode for the row or open a modal
  };

  // Mock functions for UI demonstration - these will be replaced with backend calls
  const handleAddItem = () => {
    // This will be replaced with your backend implementation
    setNewItemMode(false);
  };

  const handleEditItem = (id: number) => {
    // This will be replaced with your backend implementation
    // console.log(`Edit item with id: ${id}`);
  };

  const handleSaveItem = (id: number) => {
    // This will be replaced with your backend implementation
    // console.log(`Save item with id: ${id}`);
  };

  const handleDeleteItem = (id: number) => {
    // This will be replaced with your backend implementation
    // console.log(`Delete item with id: ${id}`);
  };





  const getPieData = (chart: ChartData) => {
    return {
      labels: chart.data_format.labels,
      datasets: [
        {
          // ✅ values is already flat for pie — cast safely
          data: chart.data_format.values as number[],
          backgroundColor: chart.data_format.labels.map(
            (_, idx) => CHART_COLORS[idx % CHART_COLORS.length]
          ),
          borderColor: '#fff',
          borderWidth: 2,
        },
      ],
    };
  };

  // Line charts get solid strokes + a light area fill (CHART_COLORS is pastel, made for bar/pie fills)
  const LINE_BORDER_COLORS = ['#3B82F6', '#14B8A6', '#8B5CF6', '#F59E0B', '#EF4444'];
  const LINE_FILL_COLORS = ['rgba(59,130,246,0.15)', 'rgba(20,184,166,0.15)', 'rgba(139,92,246,0.15)', 'rgba(245,158,11,0.15)', 'rgba(239,68,68,0.15)'];

  const getChartData = (chart: ChartData, type: 'bar' | 'line') => {
    const { values } = chart.data_format;
    // Backend sends `values` nested per category ([[..], [..]]) for true
    // multi-series charts, but flat ([..]) when there's only one series —
    // indexing a flat array with [i] grabs a single number, not the series.
    const isNested = Array.isArray(values) && Array.isArray(values[0]);
    return {
      labels: chart.data_format.labels,
      datasets: chart.data_format.categories.map((category, i) => ({
        label: category,
        data: isNested ? (values as number[][])[i] ?? [] : (values as number[]),
        backgroundColor: type === 'bar'
          ? chart.data_format.labels.map((_, idx) => CHART_COLORS[idx % CHART_COLORS.length])
          : LINE_FILL_COLORS[i % LINE_FILL_COLORS.length],
        borderColor: type === 'line' ? LINE_BORDER_COLORS[i % LINE_BORDER_COLORS.length] : CHART_COLORS[i % CHART_COLORS.length],
        borderWidth: 2,
        pointBackgroundColor: type === 'line' ? LINE_BORDER_COLORS[i % LINE_BORDER_COLORS.length] : undefined,
        pointBorderColor: type === 'line' ? '#fff' : undefined,
        pointBorderWidth: type === 'line' ? 2 : undefined,
        pointRadius: type === 'line' ? 4 : undefined,
        fill: type === 'line', // soft coloured area under each line
        tension: 0.3,
      })),
    };
  };

  const CHART_COLORS = [
    'rgba(54, 162, 235, 0.8)',
    'rgba(255, 99, 132, 0.8)',
    'rgba(75, 192, 192, 0.8)',
    'rgba(255, 206, 86, 0.8)',
    'rgba(153, 102, 255, 0.8)',
    'rgba(255, 159, 64, 0.8)',
    'rgba(199, 199, 199, 0.8)',
    'rgba(83, 102, 255, 0.8)',
    'rgba(40, 159, 64, 0.8)',
    'rgba(210, 99, 132, 0.8)',
  ];



  // const getRandomColor = () => {
  //   const hue = Math.floor(Math.random() * 360);
  //   return hsl(hue, 70, 60);
  // };

  // const onDrop = (acceptedFiles: SetStateAction<File | null>[]) => {
  //   // Handle file drop
  //   setSelectedFile(acceptedFiles[0]); // You can handle multiple files as well
  //   };

  const handleeOpenModal = () => {
    setIsModallOpen(true);
    setEditRow(null); // Reset editRow when opening modal for new entry
    setFormData({ tableName: "", tableDescription: "" }); // Reset form data
  };


  // ── "+ CSV-Object" flow ───────────────────────────────────────────────────
  const getCsvUserOrgIds = (): { userId: string | null; orgId: string | null } => {
    let userId: string | null = null;
    let orgId: string | null = null;
    try {
      const stored = sessionStorage.getItem("currentUserData");
      if (stored) {
        const parsed = JSON.parse(stored);
        userId = parsed.userId ? String(parsed.userId) : null;
        orgId = parsed.orgId ? String(parsed.orgId) : null;
      }
    } catch { /* */ }
    return { userId, orgId };
  };

  // The confirm API wants "MMYYYY" (e.g. "012024"), not "YYYY-MM-DD"
  const toCsvMonthYear = (isoDate: string) => {
    const [year, month] = isoDate.split("-");
    return `${month}${year}`;
  };

  const handleOpenCsvUploadModal = () => {
    setCsvUploadFile(null);
    setIsCsvUploadModalOpen(true);
  };

  const handleCloseCsvUploadModal = () => {
    setIsCsvUploadModalOpen(false);
    setCsvUploadFile(null);
  };

  const handleSelectCsvUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;
    setCsvUploadFile(file);
  };

  // Step 1 (get the upload session URL) + Step 2 (PUT the file straight to GCS)
  const handleUploadCsv = async () => {
    if (!csvUploadFile) { toast.error("Please choose a CSV file."); return; }
    const { userId, orgId } = getCsvUserOrgIds();
    if (!userId || !orgId || !boardId) { toast.error("Missing user/org/board context."); return; }

    setIsUploadingCsv(true);
    try {
      const urlQs = new URLSearchParams({ filename: csvUploadFile.name, user_id: userId, org_id: orgId });
      const urlRes = await fetch(
        `${API_BASE_URL}/rbac/data-sources/board/${boardId}/upload-csv-url?${urlQs.toString()}`,
        { headers: { Accept: "application/json", "X-API-Key": EXCEL_API_KEY } }
      );
      if (!urlRes.ok) {
        const errText = await urlRes.text();
        throw new Error(errText || `Failed to start upload (${urlRes.status})`);
      }
      const { gcs_path, session_url, content_type } = await urlRes.json();

      // Step 2 -- PUT the bytes directly to storage.googleapis.com.
      // GCS's finalize response can lack the CORS header, so the browser may report
      // this as failed even though the file was written. Step 3 re-reads the file
      // server-side, so it is the real check -- here we only log the error.
      if (session_url) {
        try {
          const putRes = await fetch(session_url, {
            method: "PUT",
            headers: { "Content-Type": content_type || csvUploadFile.type || "text/csv" },
            body: csvUploadFile,
          });
          if (!putRes.ok) throw new Error(`Upload to storage failed (HTTP ${putRes.status})`);
        } catch (putError) {
          console.warn(`PUT to storage for "${csvUploadFile.name}" was blocked/failed in the browser -- continuing to confirm, which verifies the file.`, putError);
        }
      }

      toast.success(`"${csvUploadFile.name}" uploaded -- fill in the details to finish.`);
      setStagedCsvUpload({ filename: csvUploadFile.name, gcsPath: gcs_path });
      setApproveSourceName(csvUploadFile.name);
      setApproveTableName(csvUploadFile.name);
      setApproveTableDescription(csvUploadFile.name);
      setApproveMonthYear(new Date().toISOString().slice(0, 10));
      handleCloseCsvUploadModal();
      setIsCsvApproveModalOpen(true);
    } catch (error) {
      console.error("CSV upload error:", error);
      toast.error(error instanceof Error ? error.message : "Failed to upload file.");
    } finally {
      setIsUploadingCsv(false);
    }
  };

  const handleCloseCsvApproveModal = () => {
    setIsCsvApproveModalOpen(false);
    setStagedCsvUpload(null);
    setApproveSourceName("");
    setApproveTableName("");
    setApproveTableDescription("");
    setApproveMonthYear("");
  };

  // Step 3 -- confirm-csv-upload creates the table + data source records
  const handleConfirmCsvUpload = async (e: { preventDefault: () => void }) => {
    e.preventDefault();
    if (!stagedCsvUpload) return;
    if (!approveSourceName.trim()) { toast.error("Source Name is required."); return; }
    if (!approveTableName.trim()) { toast.error("Table Name is required."); return; }
    if (!approveMonthYear) { toast.error("Please select a month/year."); return; }

    const { userId, orgId } = getCsvUserOrgIds();
    if (!userId || !orgId || !boardId) { toast.error("Missing user/org/board context."); return; }

    setIsApprovingCsv(true);
    const loadingToast = toast.loading("Creating CSV-Object...");
    try {
      const confirmQs = new URLSearchParams({ user_id: userId, org_id: orgId });
      const body = new URLSearchParams({
        source_name: approveSourceName,
        month_year: toCsvMonthYear(approveMonthYear),
        table_name: approveTableName,
        filename: stagedCsvUpload.filename,
        gcs_path: stagedCsvUpload.gcsPath,
      });
      if (approveTableDescription) body.set("table_description", approveTableDescription);

      const confirmRes = await fetch(
        `${API_BASE_URL}/rbac/data-sources/board/${boardId}/confirm-csv-upload?${confirmQs.toString()}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "X-API-Key": EXCEL_API_KEY,
          },
          body: body.toString(),
        }
      );
      if (!confirmRes.ok) {
        const errText = await confirmRes.text();
        throw new Error(errText || `Failed to confirm upload (${confirmRes.status})`);
      }
      toast.dismiss(loadingToast);
      toast.success("CSV-Object created!");
      handleCloseCsvApproveModal();
      await fetchDataSources();
    } catch (error) {
      console.error("Confirm CSV upload error:", error);
      toast.dismiss(loadingToast);
      toast.error(error instanceof Error ? error.message : "Failed to create CSV-Object.");
    } finally {
      setIsApprovingCsv(false);
    }
  };

  const handleeCloseModal = () => {
    setIsModallOpen(false);
    setEditRow(null);
    setFormData({ tableName: "", tableDescription: "" });
    setInfoObjForm({ source_name: "", month_year: getCurrentMonthYear(), table_name: "", description: "", table_description: "" });
    setInfoObjFile(null);
  };

  const handleCreateInfoObject = async () => {
    if (!infoObjForm.source_name || !infoObjForm.month_year || !infoObjForm.table_name || !infoObjFile) {
      toast.error("Please fill all required fields and select a CSV file.");
      return;
    }
    let userId: string | null = null;
    let orgId: string | null = null;
    const currentUserData = sessionStorage.getItem("currentUserData");
    if (currentUserData) {
      try {
        const parsed = JSON.parse(currentUserData);
        userId = String(parsed.userId);
        orgId = parsed.orgId ? String(parsed.orgId) : null;
      } catch {}
    }
    if (!userId) { toast.error("User session not found."); return; }

    setIsCreatingInfoObj(true);
    const fd = new FormData();
    fd.append("file", infoObjFile);
    fd.append("source_name", infoObjForm.source_name);
    fd.append("month_year", infoObjForm.month_year);
    fd.append("table_name", infoObjForm.table_name);
    if (infoObjForm.description) fd.append("description", infoObjForm.description);
    if (infoObjForm.table_description) fd.append("table_description", infoObjForm.table_description);

    try {
      const res = await fetch(
        `${API_BASE_URL}/rbac/data-sources/board/${boardId}/upload-csv?user_id=${userId}&org_id=${orgId}`,
        { method: "POST", headers: { accept: "application/json", "X-API-Key": EXCEL_API_KEY }, body: fd }
      );
      const data = await res.json();
      if (res.ok) {
        toast.success(`Data source "${infoObjForm.source_name}" created! (Slot ${data.slot_number ?? ""})`);
        fetchDataSources();
        handleeCloseModal();
      } else {
        toast.error(typeof data.detail === "string" ? data.detail : data.message || `Error ${res.status}`);
      }
    } catch (e: any) {
      toast.error(`Network error: ${e.message}`);
    } finally {
      setIsCreatingInfoObj(false);
    }
  };

  const downloadExcel = () => {
    if (!runResult?.table || runResult.table.data.length === 0) {
      toast.error("No data to download.");
      return;
    }

    // Create a worksheet
    const ws = XLSX.utils.aoa_to_sheet([runResult.table.columns, ...runResult.table.data]);

    // Create a workbook and add the worksheet
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Table Data");

    // Write the workbook and trigger download
    const excelBuffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const data = new Blob([excelBuffer], { type: "application/octet-stream" });
    saveAs(data, "table_data.xlsx");
  };


  // IMPLEMENT THIS DIRECTLY INSTEAD OF USING PREVIOUS SOLUTIONS


  // The problem is likely in how event listeners are attached or the modal is created.
  // This is a simpler implementation that should work reliably.

  // This is your existing PPT download function, modified to work with React
  // This is your fixed PPT download function with clean prompt handling
  const downloadPPT = async (includeTableData = true, tableRowOption = 'limited', returnAsBase64 = false): Promise<string | void> => {
    // console.log(`Downloading PPT with includeTableData=${includeTableData}, tableOption=${tableRowOption}`);

    try {
      // Create PptxGenJS instance
      let ppt = new PptxGenJS();

      // Set presentation properties for metadata
      ppt.author = "Data Analysis Tool";
      ppt.company = "Your Company Name";
      ppt.subject = "Data Analysis Results";
      ppt.title = "Insight Analysis Report";

      // Define a professional theme color scheme
      const THEME = {
        primary: "2B579A", // Dark blue
        secondary: "4472C4", // Accent blue
        accent1: "ED7D31", // Orange
        accent2: "70AD47", // Green
        accent3: "5B9BD5", // Light blue
        background: "FFFFFF", // White
        text: "2F3542", // Dark gray
        headerBackground: "F2F2F2" // Light gray
      };

      // Define slide masters
      ppt.defineSlideMaster({
        title: "MASTER_SLIDE",
        background: { color: THEME.background },
        margin: [0.5, 0.25, 0.5, 0.25],
        slideNumber: { x: 0.5, y: "95%", fontFace: "Arial", fontSize: 8, color: "666666" },
        objects: [
          { rect: { x: 0, y: 0, w: "100%", h: 0.6, fill: { color: THEME.primary } } },
          { rect: { x: 0, y: "97%", w: "100%", h: 0.2, fill: { color: THEME.primary } } }
        ]
      });

      ppt.defineSlideMaster({
        title: "CLEAN_MASTER_SLIDE",
        background: { color: THEME.background },
        margin: [0.5, 0.25, 0.5, 0.25],
        slideNumber: { x: 0.5, y: "95%", fontFace: "Arial", fontSize: 8, color: "666666" }
      });

      // Helper function to clean and extract actual user prompts/queries
      const cleanPromptText = (text: string) => {
        if (!text) return '';

        // Remove analysis plans, methodology sections, and other non-prompt content
        const cleaningPatterns = [
          /### \d+\.\s*\*\*.*?\*\*[\s\S]*?(?=###|\n\n|$)/g, // Remove ### sections with methodology
          /### \*\*.*?\*\*[\s\S]*?(?=###|\n\n|$)/g, // Remove ### sections
          /To analyze.*?(?=What is|How does|What are|\n\n|$)/g, // Remove "To analyze..." explanations
          /Here's a detailed plan:[\s\S]*?(?=What is|How does|What are|\n\n|$)/g, // Remove detailed plans
          /\*\*Expected Outcome\*\*[\s\S]*$/g, // Remove expected outcome sections
          /\*\*Execution Steps\*\*[\s\S]*$/g, // Remove execution steps
          /By following this approach[\s\S]*$/g, // Remove methodology conclusions
          /- The dataset contains[\s\S]*?(?=What is|How does|What are|\n\n|$)/g // Remove dataset descriptions
        ];

        let cleaned = text;
        cleaningPatterns.forEach(pattern => {
          cleaned = cleaned.replace(pattern, '');
        });

        // Extract only question-like prompts (starting with What, How, etc.)
        const questionPattern = /(What is|What are|How does|How many|Which|Where|When|Why|Display|Show|Calculate|Find|Analyze|List)[^?]*\?/gi;
        const questions = cleaned.match(questionPattern);

        if (questions && questions.length > 0) {
          return questions.join('\n\n');
        }

        // If no questions found, try to extract simple prompts (first sentence or line)
        const lines = cleaned.split('\n').filter(line => line.trim().length > 0);
        const firstMeaningfulLine = lines.find(line =>
          line.trim().length > 10 &&
          !line.includes('###') &&
          !line.toLowerCase().includes('analysis') &&
          !line.toLowerCase().includes('approach') &&
          !line.toLowerCase().includes('methodology')
        );

        return firstMeaningfulLine || cleaned.substring(0, 200).trim();
      };

      // Helper function to split text across slides
      const addTextAcrossSlides = (text: string | string[], title: string, options = {}) => {
        const maxCharsPerSlide = 800;

        if (!text || (Array.isArray(text) ? text.length === 0 : text.length === 0)) return;

        // Split text into chunks
        const textChunks = [];
        let currentText = Array.isArray(text) ? text.join("\n") : String(text);

        while (currentText.length > 0) {
          if (currentText.length <= maxCharsPerSlide) {
            textChunks.push(currentText);
            break;
          }

          let breakPoint = currentText.lastIndexOf('\n', maxCharsPerSlide);
          if (breakPoint === -1 || breakPoint < maxCharsPerSlide * 0.5) {
            breakPoint = currentText.lastIndexOf('. ', maxCharsPerSlide);
            if (breakPoint === -1 || breakPoint < maxCharsPerSlide * 0.4) {
              breakPoint = currentText.lastIndexOf(' ', maxCharsPerSlide);
            }
          }

          if (breakPoint === -1) breakPoint = maxCharsPerSlide;

          textChunks.push(currentText.substring(0, breakPoint));
          currentText = currentText.substring(breakPoint).trim();
        }

        // Create slides for each chunk
        const totalSlides = textChunks.length;
        textChunks.forEach((chunk, index) => {
          const slide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });

          slide.addText(`${title}${totalSlides > 1 ? ` (${index + 1}/${totalSlides})` : ''}`, {
            x: 0.5,
            y: 0.7,
            fontSize: 20,
            fontFace: "Arial",
            color: THEME.primary,
            bold: true,
            align: "left"
          });

          slide.addText(chunk, {
            x: 0.5,
            y: 1.3,
            w: 8.5,
            h: 5.0,
            fontSize: 13,
            fontFace: "Arial",
            color: THEME.text,
            wrap: true,
            breakLine: true,
            valign: "top",
            lineSpacing: 16,
            ...options
          });

          if (index < totalSlides - 1) {
            slide.addText("Continued on next slide...", {
              x: 0.5,
              y: 6.5,
              fontSize: 10,
              fontFace: "Arial",
              italic: true,
              color: "666666",
            });
          }
        });
      };

      // Title slide
      const titleSlide = ppt.addSlide({ masterName: "MASTER_SLIDE" });
      titleSlide.addText("Insights Analysis Report", {
        x: 0.5,
        y: 2.0,
        fontFace: "Arial",
        fontSize: 36,
        color: THEME.primary,
        bold: true,
        align: "center"
      });

      titleSlide.addText("Generated on " + new Date().toLocaleDateString(), {
        x: 0.5,
        y: 3.0,
        fontFace: "Arial",
        fontSize: 18,
        color: THEME.text,
        align: "center"
      });

      // Prompt slide — use whichever prompt is currently active
      const activePromptText = (newPromptName && newPromptName.trim()) || (selectedPrompt && selectedPrompt.trim()) || "";
      if (activePromptText.length > 0) {
        const promptSlide = ppt.addSlide({ masterName: "MASTER_SLIDE" });

        // Slide heading (sits on the blue master header bar)
        promptSlide.addText("Current Prompt", {
          x: 0.5, y: 0.12, w: 8.5,
          fontFace: "Arial", fontSize: 20,
          color: "FFFFFF", bold: true, align: "left",
        });

        // Sub-label below the bar
        promptSlide.addText("Query entered by the user", {
          x: 0.5, y: 0.78, w: 8.5,
          fontFace: "Arial", fontSize: 11,
          color: "888888", italic: true, align: "left",
        });

        // Prompt text box with light blue fill — height adapts to text length
        const estimatedLines = Math.ceil(activePromptText.length / 80);
        const boxHeight = Math.min(Math.max(estimatedLines * 0.35 + 0.4, 1.0), 4.5);

        promptSlide.addText(activePromptText, {
          x: 0.5, y: 1.15, w: 8.5, h: boxHeight,
          fontFace: "Arial", fontSize: 15,
          color: THEME.text,
          fill: { color: "EEF2FF" },
          line: { color: "4472C4", pt: 1 },
          wrap: true, valign: "middle",
          align: "left",
          lineSpacing: 22,
          margin: [10, 14, 10, 14],
        });
      }

      // Rest of your existing code for table data slides...
      // Add table data slides (only if includeTableData is true)
      if (includeTableData && runResult?.table && runResult.table.data.length > 0) {
        try {
          // Get columns from runResult.table
          const columns = runResult.table.columns;

          // Prepare table header with styling
          const tableHeader = columns.map(col => ({
            text: col,
            fontFace: "Arial",
            bold: true,
            fill: THEME.headerBackground,
            color: THEME.primary,
            fontSize: 11,
          }));

          // IMPORTANT: Determine data to display based on the tableRowOption
          let dataToDisplay;
          if (tableRowOption === 'all') {
            // console.log(`Using ALL ${runResult.table.data.length} rows from data`);
            dataToDisplay = runResult.table.data;
          } else {
            // Use limited data (default 20 rows)
            const limitRows = Math.min(20, runResult.table.data.length);
            // console.log(`Using LIMITED ${limitRows} rows from data`);
            dataToDisplay = runResult.table.data.slice(0, limitRows);
          }

          // Check if we need to use horizontal column splitting
          const COLUMNS_PER_SLIDE_THRESHOLD = 8; // Adjust this threshold as needed

          if (columns.length > COLUMNS_PER_SLIDE_THRESHOLD) {
            // We have many columns, use horizontal splitting approach
            // console.log(`Table has ${columns.length} columns, using horizontal splitting`);

            // First, add a column navigator slide
            const navSlide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });

            navSlide.addText("Table Data Overview", {
              x: 0.5,
              y: 0.7,
              fontSize: 20,
              fontFace: "Arial",
              color: THEME.primary,
              bold: true,
              align: "left"
            });

            navSlide.addText(
              `This table contains ${columns.length} columns and has been organized across multiple slides for better readability.`,
              {
                x: 0.5,
                y: 1.3,
                w: 8.5,
                fontSize: 14,
                fontFace: "Arial",
                color: THEME.text,
                wrap: true
              }
            );

            // Determine how many columns to show per slide
            const columnsPerSlide = 8; // Adjust based on readability
            const totalColumnSlides = Math.ceil(columns.length / columnsPerSlide);

            // Show column distribution in a cleaner format
            let columnDistText = `Data is organized as follows:\n\n`;
            for (let i = 0; i < totalColumnSlides; i++) {
              const startCol = i * columnsPerSlide;
              const endCol = Math.min(startCol + columnsPerSlide, columns.length);
              columnDistText += `• Slide ${i + 1}: Columns ${startCol + 1}-${endCol}\n`;
            }

            navSlide.addText(columnDistText, {
              x: 0.5,
              y: 2.0,
              w: 8.5,
              h: 4.0,
              fontSize: 12,
              fontFace: "Arial",
              color: THEME.text,
              wrap: true,
              breakLine: true,
              valign: "top"
            });

            // Create slides for each column group
            for (let colSlideIndex = 0; colSlideIndex < totalColumnSlides; colSlideIndex++) {
              // Calculate column range for this slide
              const startCol = colSlideIndex * columnsPerSlide;
              const endCol = Math.min(startCol + columnsPerSlide, columns.length);
              const currentColumnSet = columns.slice(startCol, endCol);

              // Get table header for this subset of columns
              const partialTableHeader = currentColumnSet.map(col => ({
                text: col,
                fontFace: "Arial",
                bold: true,
                fill: THEME.headerBackground,
                color: THEME.primary,
                fontSize: 11,
              }));

              // Determine rows per slide - can fit more rows with fewer columns
              const rowsPerSlide = Math.min(15, dataToDisplay.length);

              // Calculate number of row slides needed for this column group
              const rowSlidesNeeded = Math.ceil(dataToDisplay.length / rowsPerSlide);

              // Create slides for each row chunk
              for (let rowSlideIndex = 0; rowSlideIndex < rowSlidesNeeded; rowSlideIndex++) {
                const startRow = rowSlideIndex * rowsPerSlide;
                const endRow = Math.min(startRow + rowsPerSlide, dataToDisplay.length);

                // Format current chunk of data for only these columns
                const currentRows = dataToDisplay.slice(startRow, endRow).map(row =>
                  row.slice(startCol, endCol).map(cell => ({
                    text: String(cell || ''), // Convert to string to handle non-string data
                    fontFace: "Arial",
                    fontSize: 10,
                    color: THEME.text
                  }))
                );

                // Create slide
                let tableSlide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });

                // Add title showing which part of the table this is
                tableSlide.addText(
                  `Table Data - Columns ${startCol + 1}-${endCol}`,
                  {
                    x: 0.5,
                    y: 0.5,
                    fontSize: 18,
                    fontFace: "Arial",
                    color: THEME.primary,
                    bold: true,
                    align: "left"
                  }
                );

                // Add subtitle showing row range
                tableSlide.addText(
                  `Rows ${startRow + 1}-${endRow} of ${dataToDisplay.length}`,
                  {
                    x: 0.5,
                    y: 1.0,
                    fontSize: 14,
                    fontFace: "Arial",
                    color: THEME.secondary
                  }
                );

                // Combine header with data
                const formattedData = [partialTableHeader, ...currentRows];

                // Calculate optimal column widths for this subset
                const availableWidth = 8.5;
                const colWidth = availableWidth / currentColumnSet.length;

                // Add table to slide with properly sized columns
                tableSlide.addTable(formattedData, {
                  x: 0.5,
                  y: 1.4,
                  w: availableWidth,
                  border: { pt: 0.5, color: "CFCFCF" },
                  colW: currentColumnSet.map(() => colWidth), // Proper width for visible columns
                  rowH: Array(formattedData.length).fill(0.3),
                  fill: { color: "FFFFFF" },
                  valign: "middle",
                  align: "center", // Center alignment for better readability
                  fontSize: 10,
                  autoPage: true // Automatically paginate table rows if needed
                });

                // Add navigation hints
                let navText = "";

                if (rowSlideIndex < rowSlidesNeeded - 1) {
                  navText += "• More rows on next slide";
                }

                if (colSlideIndex < totalColumnSlides - 1) {
                  if (navText) navText += " • ";
                  navText += "More columns on following slides";
                }

                if (navText) {
                  tableSlide.addText(navText, {
                    x: 0.5,
                    y: 6.5,
                    fontSize: 10,
                    fontFace: "Arial",
                    italic: true,
                    color: "666666"
                  });
                }
              }
            }
          } else {
            // For tables with fewer columns, use the original row-based pagination approach
            // Determine rows per slide based on number of columns
            const rowsPerSlide = Math.max(10, Math.min(10, Math.floor(20 / columns.length)));

            // Calculate number of slides needed for rows
            const totalSlides = Math.ceil(dataToDisplay.length / rowsPerSlide);

            // Create a slide for each chunk of data
            for (let slideIndex = 0; slideIndex < totalSlides; slideIndex++) {
              const startRow = slideIndex * rowsPerSlide;
              const endRow = Math.min(startRow + rowsPerSlide, dataToDisplay.length);

              let tableSlide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });

              // Add descriptive title with pagination info
              tableSlide.addText(`Table Data (${slideIndex + 1}/${totalSlides})`, {
                x: 0.5,
                y: 0.7,
                fontSize: 20,
                fontFace: "Arial",
                color: THEME.primary,
                bold: true,
                align: "left"
              });

              // Format current chunk of data
              const currentRows = dataToDisplay.slice(startRow, endRow).map(row =>
                row.map(cell => ({
                  text: String(cell || ''), // Convert to string to handle non-string data
                  fontFace: "Arial",
                  fontSize: 10,
                  color: THEME.text
                }))
              );

              // Combine header with data
              const formattedData = [tableHeader, ...currentRows];

              // Add table to slide
              tableSlide.addTable(formattedData, {
                x: 0.5,
                y: 1.3,
                w: 8.5,
                border: { pt: 0.5, color: "CFCFCF" },
                colW: columns.map(() => 8.5 / columns.length), // Distribute width evenly
                rowH: Array(formattedData.length).fill(0.3),
                fill: { color: "FFFFFF" },
                valign: "middle"
              });

              // Add navigation info with appropriate message based on the option
              let rowInfoText = "";
              if (tableRowOption === 'all') {
                rowInfoText = `Showing rows ${startRow + 1} to ${endRow} of ${dataToDisplay.length} total rows`;
              } else {
                rowInfoText = `Showing rows ${startRow + 1} to ${endRow} of 20 ${runResult.table.data.length > 20 ? `(limited from ${runResult.table.data.length} total rows)` : ''}`;
              }

              tableSlide.addText(rowInfoText, {
                x: 0.5,
                y: 6.5,
                fontSize: 10,
                fontFace: "Arial",
                italic: true,
                color: "666666",
              });
            }
          }
        } catch (error) {
          console.error("Error creating table slides:", error);
          const errorSlide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });
          const errorMessage = error instanceof Error ? error.message : "Unknown error";
          errorSlide.addText(`Could not display table data: ${errorMessage}`, {
            x: 0.5,
            y: 2.0,
            fontSize: 12,
            fontFace: "Arial",
            color: "FF0000",
          });
        }
      }

      // Add chart slides if available
     if (runResult?.charts && runResult.charts.length > 0) {
  const chartsGrid = document.getElementById('modal-charts-grid');
  const canvases = chartsGrid
    ? chartsGrid.querySelectorAll("canvas")
    : document.querySelectorAll("canvas");

  runResult.charts.forEach((chart, index) => {
    let slide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });

    // ✅ Title
    slide.addText(chart.chart_type.toUpperCase() + " Chart", {
      x: 0.5,
      y: 0.7,
      fontSize: 20,
      fontFace: "Arial",
      color: THEME.primary,
      bold: true,
      align: "left"
    });

    // ✅ Chart Image
    const canvas = canvases[index] as HTMLCanvasElement;

    if (canvas) {
      const imgData = canvas.toDataURL("image/png", 1.0);

      slide.addImage({
        data: imgData,
        x: 0.5,
        y: 1.3,
        w: 4.5,
        h: 3.5
      });
    } else {
      // ✅ fallback if chart not found
      slide.addText("Chart not available", {
        x: 0.5,
        y: 2,
        fontSize: 14,
        color: "FF0000"
      });
    }

    // ✅ INSIGHTS (cleaned)
    if (chart.insight?.length) {
      slide.addText("Key Insights:", {
        x: 5.5,
        y: 1.3,
        fontSize: 14,
        fontFace: "Arial",
        color: THEME.primary,
        bold: true,
      });

      const maxInsights = Math.min(6, chart.insight.length);

      chart.insight.slice(0, maxInsights).forEach((insight, i) => {
        const text =
          insight.length > 80 ? insight.substring(0, 77) + "..." : insight;

        slide.addText(text, {
          x: 5.5,
          y: 1.7 + i * 0.4,
          w: 3.5,
          fontSize: 11,
          bullet: true,
          color: THEME.text,
        });
      });

      // ✅ Extra slide for remaining insights
      if (chart.insight.length > maxInsights) {
        const extraSlide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });

        extraSlide.addText("Additional Insights", {
          x: 0.5,
          y: 0.7,
          fontSize: 20,
          bold: true,
          color: THEME.primary
        });

        chart.insight.slice(maxInsights).forEach((insight, i) => {
          extraSlide.addText(insight, {
            x: 0.5,
            y: 1.3 + i * 0.4,
            w: 8.5,
            fontSize: 12,
            bullet: true,
          });
        });
      }
    }
  });
}

      // Generate proper filename based on options
      let fileName = "Analysis_Report";
      if (!includeTableData) {
        fileName += "_Charts_Only";
      } else if (tableRowOption === 'all') {
        fileName += "_All_Data";
      } else {
        fileName += "_Limited_Data";
      }
      fileName += ".pptx";

      // Save or return as base64
      if (returnAsBase64) {
        return await ppt.write({ outputType: 'base64' }) as string;
      } else {
        ppt.writeFile({ fileName: fileName });
      }
    } catch (error) {
      console.error("An error occurred:", error);
      if (returnAsBase64) throw error;
    }
  };


  // React component for the download button with modal
  // const DownloadPPTButton = () => {
  //   const [showModal, setShowModal] = useState(false);

  //   const handleDownloadClick = () => {
  //     setShowModal(true);
  //   };
  // };

  // Alternative approach - if you're using a different selector or button
  // You can uncomment and modify this code as needed:
  /*
  const setupAlternativeButton = () => {
    const downloadButton = document.querySelector('.download-button');
    if (downloadButton) {
      downloadButton.addEventListener('click', showDownloadOptions);
    }
  };
  setupAlternativeButton();
  */

  // Save changes
  // const handleEditClicks = async (id: string, boardId: any) => {
  //   if (!id || !boardId) {
  //     console.error("Missing parameters:", { id, boardId });
  //     alert("Error: Missing required parameters. Please check.");
  //     return;
  //   }

  //   try {
  //     const updatedData = {
  //       board_id: boardId,
  //       configuration_details: JSON.stringify(editValues), // Ensure it's a string
  //       name: "Dataset used.csv", // Add the missing 'name' field
  //     };

  //     console.log("Payload being sent:", JSON.stringify(updatedData, null, 2));

  //     const response = await fetch(
  //       `https://llm-backend-lcrqhjywba-uc.a.run.app/main-boards/boards/ai-documentation/${id}`,
  //       {
  //         method: "PUT",
  //         headers: {
  //           "Content-Type": "application/json",
  //         },
  //         body: JSON.stringify(updatedData),
  //       }
  //     );

  //     if (!response.ok) {
  //       const errorData = await response.json();
  //       console.error("Error details:", errorData);
  //       alert(`Error: ${JSON.stringify(errorData)}`);
  //       return;
  //     }

  //     const result = await response.json();
  //     console.log("Update successful:", result);

  //     setData((prevData) =>
  //       prevData.map((item) =>
  //         item.id === id
  //           ? { ...item, configuration_details: { ...editValues } }
  //           : item
  //       )
  //     );
  //     setEditRowId(null);
  //   } catch (error) {
  //     console.error("Network or unexpected error:", error);
  //     alert(
  //       "A network or unexpected error occurred. Check the console for details."
  //     );
  //   }
  // };







  // useEffect(() => {
  //   const fetchData = async () => {
  //     try {
  //       // Fetch the AI Documentation data from the API
  //       const response = await axios.get(
  //         `http://localhost:8002/main-boards/boards/ai-documentation/`,
  //         {
  //           headers: {
  //             "X-API-Key": "xxAJf365FZZidPt496lk9M2XDbvQCMKevOSuBgx2k6BAjp3ALe4vLTjXtcmgatoQtvsSLED3lx7zEgyHcohd1Wa2iJWTlukzQTuauvTbGYjSgMtFq5AUQLuAcMW44mp",
  //           },
  //         }
  //       );

  //       // Log fetched data for debugging
  //       console.log("Fetched Data:", response.data);

  //       // Filter the data to only include entries with the specific boardId passed dynamically
  //       const filteredData = response.data.filter(
  //         (item: { board_id: string }) => String(item.board_id) === String(boardId)
  //       );

  //       // Log filtered data for debugging
  //       console.log("Filtered Data:", filteredData);

  //       // Set the filtered data
  //       setData(filteredData);
  //       setLoading(false);
  //     } catch (error) {
  //       console.error("Error fetching the AI documentation:", error);
  //       setLoading(false);
  //     }
  //   };

  //   // Only call fetchData if boardId exists
  //   if (boardId) {
  //     fetchData();
  //   } else {
  //     // If boardId does not exist, fetch all data or handle accordingly
  //     // Uncomment the following line if you want to fetch all data when no boardId
  //     // fetchData();
  //   }
  // }, [boardId]);


  // Sorted table rows derived from runResult (or translated version)
  const sortedTableData = (() => {
    let rows = (translatedResultData.length > 0 ? translatedResultData : runResult?.table?.data) ?? [];
    const q = resultTableSearch.trim().toLowerCase();
    if (q) {
      rows = rows.filter((row: any[]) => row.some(cell => String(cell ?? '').toLowerCase().includes(q)));
    }
    if (tableSortCol === null) return rows;
    return [...rows].sort((a, b) => {
      const av = a[tableSortCol] ?? '';
      const bv = b[tableSortCol] ?? '';
      const an = parseFloat(av as string);
      const bn = parseFloat(bv as string);
      const cmp = !isNaN(an) && !isNaN(bn) ? an - bn : String(av).localeCompare(String(bv));
      return tableSortDir === 'asc' ? cmp : -cmp;
    });
  })();

  const handleColSort = (idx: number) => {
    if (tableSortCol === idx) setTableSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setTableSortCol(idx); setTableSortDir('asc'); }
  };

  const startColResize = (colIdx: number, startX: number) => {
    const startWidth = colWidths[colIdx] || 120;
    const onMove = (e: MouseEvent) => {
      const newWidth = Math.max(40, startWidth + e.clientX - startX);
      setColWidths(prev => { const next = [...prev]; next[colIdx] = newWidth; return next; });
    };
    const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const fetchData = useCallback(async () => {
    if (!boardId || !user?.id || !user?.orgId) return;

    setLoading(true);
    try {
      // RBAC-aware endpoint — the old /main-boards/... one only resolved for the
      // board's owner/creator, so shared (non-owner) users like an EDITOR always
      // got an empty result here even though they have legitimate board access.
      const response = await axios.get(
        `${API_BASE_URL}/rbac/ai-documentation/board/${boardId}/all`,
        {
          params: { user_id: user?.id, org_id: user?.orgId },
          headers: {
            "Content-Type": "application/json",
            "X-API-Key": EXCEL_API_KEY,
          },
        }
      );

      // console.log("Fetched Documentation:", response.data);
      // API returns { board_id, board_name, sources: [...] }
      setData(response.data.sources || []);
    } catch (error) {
      console.error("Error fetching AI documentation:", error);
    } finally {
      setLoading(false);
    }
  }, [boardId, user?.id, user?.orgId]);

  // 2️⃣ useEffect declared AFTER fetchData ✅
  useEffect(() => {
    if (activeTab === "documentation") {
      fetchData();
    }
  }, [activeTab, fetchData]);

  const [isListening, setIsListening] = useState(false);

const handleVoiceInput = () => {
const SpeechRecognition =
  (window as any).SpeechRecognition ||
  (window as any).webkitSpeechRecognition;

  if (!SpeechRecognition) {
    alert("Speech Recognition not supported in this browser");
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = "en-IN"; // change if needed
  recognition.interimResults = false;

  recognition.start();
  setIsListening(true);

  recognition.onresult = (event: { results: { transcript: any; }[][]; }) => {
    const transcript = event.results[0][0].transcript;
    setNewPromptName((prev) => prev + " " + transcript);
  };

  recognition.onerror = () => {
    setIsListening(false);
  };

  recognition.onend = () => {
    setIsListening(false);
  };
};


  const handleSaveClicks = async (id: string, boardId: string | null) => {
    if (!id || !boardId) {
      console.error("Missing parameters:", { id, boardId });
      toast.error("Error: Missing required parameters.");
      return;
    }

    try {
      // Find the source to get its current data
      const source = data.find((s) => s.id === id);
      if (!source) return;

      // Build updated configuration_details from editValues
      const updatedDetails: Record<string, string> = {};
      source.columns.forEach((col) => {
        updatedDetails[col.column_name] =
          editValues[id]?.[col.column_name] ?? col.description;
      });

      const payload = {
        board_id: parseInt(boardId),
        column_count: source.columns.length,
        configuration_details: JSON.stringify(updatedDetails), // stringified as per API
        data_source_id: source.data_source_id,
        name: source.source_name,
        source_type: source.source_type,
      };

      // console.log("PUT payload:", payload);

      const response = await fetch(
        `${API_BASE_URL}/main-boards/boards/ai-documentation/${id}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            "X-API-Key": EXCEL_API_KEY,
          },
          body: JSON.stringify(payload),
        }
      );

      if (!response.ok) {
        const errorData = await response.json();
        console.error("Error details:", errorData);
        toast.error(`Error: ${JSON.stringify(errorData)}`);
        return;
      }

      const result = await response.json();
      // console.log("Update successful:", result);

      // Update local state — apply edited descriptions back into columns
      setData((prevData) =>
        prevData.map((item) => {
          if (item.id !== id) return item;
          return {
            ...item,
            columns: item.columns.map((col) => ({
              ...col,
              description:
                editValues[id]?.[col.column_name] ?? col.description,
            })),
          };
        })
      );

      // Clear edit state
      setEditRowId(null);
      setEditRowKey(null);
      setEditValues((prev) => {
        const updated = { ...prev };
        delete updated[id];
        return updated;
      });

      toast.success("Documentation updated successfully!");
    } catch (error) {
      console.error("Network or unexpected error:", error);
      toast.error("A network error occurred. Check the console for details.");
    }
  };




  // const handleInputChange = (e) => {
  //   setNewPromptName(e.target.value);

  //   // Auto-adjust height based on content
  //   const textarea = textareaRef.current;
  //   if (textarea) {
  //     textarea.style.height = "auto"; // Reset height
  //     textarea.style.height = textarea.scrollHeight + "px"; // Set height to scrollHeight
  //   }
  // };

  // const getPieData = (fallbackData = { labels: [], datasets: [{ data: [], backgroundColor: [] }] }) => {
  //   if (!runResult || !runResult.table) return fallbackData;

  //   const { columns, data } = runResult.table;
  //   const categoryIndex = columns.indexOf("Category");
  //   const billingIndex = columns.indexOf("Total Billing Amount");

  //   if (categoryIndex === -1 || billingIndex === -1) return fallbackData;

  //   const categoryTotals: { [key: string]: number } = {};

  //   data.forEach((row) => {
  //     const category = row[categoryIndex];
  //     const billing = parseFloat(row[billingIndex]) || 0;
  //     categoryTotals[category] = (categoryTotals[category] || 0) + billing;
  //   });

  //   return {
  //     labels: Object.keys(categoryTotals),
  //     datasets: [
  //       {
  //         data: Object.values(categoryTotals),
  //         backgroundColor: Object.keys(categoryTotals).map(() => getRandomColor()),
  //       },
  //     ],
  //   };
  // };


  // const getChartData = (type: "bar" | "line"): ChartData<"bar" | "line", number[], string> | null => {
  //   if (!runResult || !runResult.table) return null;

  //   const { columns, data } = runResult.table;
  //   const categoryIndex = columns.indexOf("Category");
  //   const billingIndex = columns.indexOf("Total Billing Amount");
  //   const patientIndex = columns.indexOf("Total Patient Count");

  //   if (categoryIndex === -1 || billingIndex === -1 || patientIndex === -1) return null;

  //   const labels = data.map((row) => row[categoryIndex]);
  //   const billingData = data.map((row) => parseFloat(row[billingIndex]) || 0);
  //   const patientData = data.map((row) => parseInt(row[patientIndex]) || 0);

  //   return {
  //     labels,
  //     datasets: [
  //       {
  //         type,
  //         label: "Total Billing Amount",
  //         data: billingData,
  //         backgroundColor: labels.map(() => getRandomColor()),
  //       },
  //       {
  //         type,
  //         label: "Total Patient Count",
  //         data: patientData,
  //         backgroundColor: labels.map(() => getRandomColor()),
  //       },
  //     ],
  //   } as ChartData<typeof type, number[], string>;
  // };



  // const getRandomColor = () => {
  //   const hue = Math.floor(Math.random() * 360);
  //   return hsl(hue, 70, 60);
  // };


  // Fetch table data for the specific board
  // get_all_tables_with_files call removed — Manage Tables no longer fetches rows.


  useEffect(() => {

    const fetchPrompts = async () => {
      if (!boardId) return;

      setIsLoading(true);
      setError(null);
      const startTime = performance.now(); // Start timer

      try {
        const response = await fetch(
          `${API_BASE_URL}/main-boards/boards/prompts/boards/${boardId}`,
          {
            headers: {
              "X-API-Key": EXCEL_API_KEY
            },
          }
        );

        const endTime = performance.now(); // End timer
        // console.log(`API Response Time: ${(endTime - startTime).toFixed(2)} ms`);

        if (!response.ok) {
          throw new Error("Failed to fetch prompts");
        }

        const data: Prompt[] = await response.json();
        // console.log("Fetched prompts data:", data);

        setPrompts(data);

        // First load of this board: pick the opening tab
        if (initialTabBoardRef.current === boardId) {
          initialTabBoardRef.current = null;
          setActiveTab(prev => (prev === "" ? (data.length > 0 ? "prompts" : "master") : prev));
        }

        // Reload generatedPromptIds right here so G1 labels always show
        // even after login/logout or CXO navigation
        try {
          const genStored = localStorage.getItem(`gen_prompt_ids_${boardId}`);
          if (genStored) {
            setGeneratedPromptIds(new Set(JSON.parse(genStored).map(String)));
          }
        } catch { /* keep existing */ }

        // Auto-fetch comment counts for all prompts so badges show immediately
        const commentEntries = await Promise.all(
          data.map(async (p: Prompt) => {
            try {
              const res = await fetch(
                `${API_BASE_URL}/main-boards/boards/prompts/${p.id}/comments?order_by=created_at&order_dir=DESC`,
                { headers: { "Content-Type": "application/json", "X-API-Key": EXCEL_API_KEY } }
              );
              if (!res.ok) return [p.id, []];
              const cData = await res.json();
              const comments: PromptComment[] = Array.isArray(cData) ? cData : cData.comments || [];
              return [p.id, comments];
            } catch {
              return [p.id, []];
            }
          })
        );
        setCommentsMap(Object.fromEntries(commentEntries));
      } catch (error) {
        setError(error instanceof Error ? error.message : "An unknown error occurred");
        console.error("Error fetching prompts:", error);
        if (initialTabBoardRef.current === boardId) {
          initialTabBoardRef.current = null;
          setActiveTab(prev => (prev === "" ? "master" : prev));
        }
      } finally {
        setIsLoading(false);
      }
    };


    fetchPrompts();
  }, [boardId, promptsReloadKey]);

  const handleRunnPrompt = async (promptText: string, promptId?: string) => {
    setIsLoading(true); setIsRunningPrompt(true);

    if (!promptText.trim()) {
      toast.error("Please enter a valid prompt.");
      setIsLoading(false); setIsRunningPrompt(false);
      return null; // ✅ return null on early exit
    }

    if (!boardId) {
      toast.error("Board ID is required to run the prompt.");
      setIsLoading(false); setIsRunningPrompt(false);
      return null;
    }

    try {
      const url = new URL(`${API_BASE_URL}/main-boards/boards/prompts/run_prompt_v5?`);
      url.searchParams.append("input_text", promptText);
      url.searchParams.append("board_id", boardId);
      url.searchParams.append("user_name", "");
      url.searchParams.append("use_cache", "true");

      runAbortRef.current = new AbortController();
      const response = await axios.post(url.href, {
        input_text: promptText,
        board_id: boardId,
        user_name: " ",
        use_cache: true,
      }, {
        headers: { "X-API-Key": EXCEL_API_KEY },
        signal: runAbortRef.current?.signal,
      });

      if (response?.data) {
        setRunResult(response.data);
        setTableSortCol(null); setTableSortDir('asc'); setColWidths([]); setResultTableSearch('');

      if (promptId) {
  const hasCharts = (response.data.charts ?? []).length > 0;
  const hasTable = response.data.table?.columns?.length > 0;
  const hasMessage = (response.data.message?.length ?? 0) > 0;
  const parts: string[] = [];
  if (hasCharts) parts.push('C');
  if (hasTable) parts.push('T');
  if (hasMessage) parts.push('M');
  const outputType = parts.length > 0 ? parts.join('') : null;
  if (outputType) {
    setPromptOutputTypes(prev => ({ ...prev, [promptId]: outputType }));
  }
  // setPromptRunInfo(prev => ({
  //   ...prev,
  //   [promptId]: {
  //     sourceName: response.data.source_name ?? null,
  //     filteredVersion: response.data.filtered_version ?? null,
  //   }
  // }));
}

        return response.data; // ✅ return the actual data
      }
      return null;

    } catch (error) {
      if (axios.isCancel(error)) { toast.info("Prompt stopped."); return null; }
      if (axios.isAxiosError(error)) {
        toast.error(`Error: ${error.response?.data?.message || error.message}`);
      } else {
        toast.error("An unexpected error occurred.");
      }
      return null;
    } finally {
      setIsLoading(false); setIsRunningPrompt(false);
    }
  };

  const handlePlayClick = async (prompt: Prompt) => {
    setLoadingPromptPlay(prompt.id);
    const promptText = prompt.prompt_text;
    setSelectedPrompt(promptText);
    setResultPromptHeader(getPromptHeader(String(prompt.id)));
    setReturnTab(activeTab); // remember which tab triggered the play

    try {
      const data = await handleRunnPrompt(promptText, prompt.id); // ✅ use returned data

      if (data) {
        setIsResultModalOpen(true);

        // ✅ Determine active tab from returned data directly (not from stale state)
        const hasCharts = (data.charts ?? []).length > 0;
        const hasTable = data.table?.columns?.length > 0;
        const hasMessage = data.message?.length > 0;

        if (hasCharts && hasTable) {
          setResultTab('charts');
        } else if (hasCharts) {
          setResultTab('charts');
        } else if (hasTable) {
          setResultTab('table');
        } else if (hasMessage) {
          setResultTab('message');
        }
      }
    } catch (error) {
      console.error("Error running prompt", error);
    } finally {
      setLoadingPromptPlay(null);
    }
  };

  // const handleOpenModal = () => {
  //   setIsModalOpen(true);
  //   setEditRow(null); // Reset editRow when opening modal for new entry
  //   setFormData({ tableName: "", tableDescription: "" }); // Reset form data
  // };


  // Function to open the modal
  const handleOpenUploadModal = (id: SetStateAction<string | null>) => {
    setSelectedTableId(id); // Set the selected table ID
    setIsUploadModalOpen(true); // Open the modal
  };


  const handleChange = (e: { target: { name: string; value: string; }; }) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };



  const handleRunPrompt = async () => {
    setShowColumnMeta(false);

    // if (!hasReprompted) {
    //   // Show popup if user hasn't clicked reprompt first
    //   setShowPopup(true);
    //   return;
    // }

    setIsLoading(true); setIsRunningPrompt(true);
    setIsRunClicked(true); // Set to true when Run is clicked

    // Use English original for API — never send translated text to backend
    const apiPromptText = promptEnRef.current.trim() || newPromptName.trim();

    // Validate input
    if (!apiPromptText) {
      console.error("Error: Prompt cannot be empty");
      toast.error("Please enter a valid prompt.");
      setIsLoading(false); setIsRunningPrompt(false);
      return;
    }

    if (!boardId) {
      console.error("Error: Board ID is missing");
      toast.error("Board ID is required to run the prompt.");
      setIsLoading(false); setIsRunningPrompt(false);
      return;
    }

    try {
      const url = new URL(
        `${API_BASE_URL}/main-boards/boards/prompts/run_prompt_v5?`
      );

      // Append parameters
      url.searchParams.append("input_text", apiPromptText);
      url.searchParams.append("board_id", boardId);
      url.searchParams.append("user_name", "");
      url.searchParams.append("use_cache", "true");

      // console.log("Making request to:", url.href);

      // Make the POST request with Axios
      runAbortRef.current = new AbortController();
      const response = await axios.post(
        url.href,
        {
          input_text: apiPromptText,
          board_id: boardId,
          user_name: "",
          use_cache: true,
        },
        {
          headers: {
            "X-API-Key": EXCEL_API_KEY
          },
          signal: runAbortRef.current?.signal,
        }
      );

      // Process the API response
      if (response?.data) {
        // console.log("Prompt run successfully:", response.data);
        setRunResult(response.data); // Set the result to display it
        setTableSortCol(null); setTableSortDir('asc'); setColWidths([]); setResultTableSearch('');

        const hasCharts = (response.data.charts ?? []).length > 0;
        const hasTable = response.data.table?.columns?.length > 0;
        const hasMessage = (response.data.message?.length ?? 0) > 0;
        const parts2: string[] = [];
        if (hasCharts) parts2.push('C');
        if (hasTable) parts2.push('T');
        if (hasMessage) parts2.push('M');
        const outputType = parts2.length > 0 ? parts2.join('') : null;
        if (outputType && editPromptId) {
          setPromptOutputTypes(prev => ({ ...prev, [editPromptId]: outputType }));
        }
        // Determine the default active tab
        if (hasCharts && hasTable) {
          setResultTab("charts");
        } else if (hasTable) {
          setResultTab("table");
        } else if (hasCharts) {
          setResultTab("charts");
        } else if (hasMessage) {
          setResultTab("message");
        }

        // console.log("Active Tab:", activeTab);

        // Check if the user asked for charts
        const chartKeywords = ["chart", "visualization"];
        const responseDetails = response.data.detail?.toLowerCase() || "";
        // console.log("Response Details:", responseDetails); // Debugging

        // Determine if charts are needed based on prompt or response details
        const shouldShowCharts =
          chartKeywords.some((keyword) =>
            newPromptName.toLowerCase().includes(keyword)
          ) ||
          chartKeywords.some((keyword) => responseDetails.includes(keyword));

        // console.log("Should Show Charts:", shouldShowCharts); // Debugging
        setShowCharts(shouldShowCharts); // Display the chart if applicable
      } else {
        console.warn("Warning: API returned no data.");
        toast.error("No data was returned from the server.");
      }
    } catch (error: unknown) {
      if (axios.isCancel(error)) { toast.info("Prompt stopped."); return; }
      // Handle errors based on error type
      if (axios.isAxiosError(error)) {
        console.error("Axios Error:", error.response?.data || error.message);
        toast.error(
          `Server Error (${error.response?.status || "Unknown"}): ${error.response?.data?.message || error.message || "An error occurred"
          }`
        );
      } else if (error instanceof Error) {
        console.error("Error:", error.message);
        toast.error(`Error: ${error.message}`);
      } else {
        console.error("Unknown Error:", error);
        toast.error("An unknown error occurred. Please try again later.");
      }
    } finally {
      setIsLoading(false); setIsRunningPrompt(false); // Reset loading state after API call (success or error)
    }
  };
  // const closePopup = () => {
  //   setShowPopup(false);
  // };


  const handleRePrompt = async () => {
    // setHasReprompted(true);
    setIsLoading(true); // Start loading
    try {
      // Make the API request to get a new prompt
      const response = await axios.post(
        `${API_BASE_URL}/main-boards/boards/prompts/re_prompt?`,
        null, // No request body
        {
          params: {
            input_text: newPromptName,
            board_id: boardId,
          },
          headers: {
            'X-API-Key': EXCEL_API_KEY,
          },
        }
      );

      // console.log('API Response:', response.data);

      // Assuming the new prompt name is in response.data.newPromptName
      const fetchedPromptName = response.data.newPromptName || response.data;

      // Update the state with the fetched prompt
      setNewPromptName(fetchedPromptName);

      // Focus the textarea after fetching the prompt
      if (textareaRef.current) {
        textareaRef.current.focus(); // Focus works now with correct typing
      }
    } catch (error: unknown) {
      // Type guard for AxiosError or Error
      if (axios.isAxiosError(error)) {
        // Axios-specific error
        console.error('Axios Error:', error.response?.data || error.message);
        toast.error(
          `Server Error (${error.response?.status || 'Unknown'}): ${error.response?.data?.message || error.message || 'An error occurred'
          }`
        );
      } else if (error instanceof Error) {
        // Generic JavaScript Error
        console.error('Error:', error.message);
        toast.error(`Error: ${error.message}`);
      } else {
        // Unknown error type
        console.error('Unknown Error:', error);
        toast.error('An unknown error occurred. Please try again later.');
      }
    } finally {
      setIsLoading(false); // Stop loading regardless of success or failure
    }
  };



  const handleDeletes = async (row: TableRow) => {
    // Show confirmation modal instead of window.confirm
    setDeleteConfirmation({
      isOpen: true,
      rowToDelete: row,
    });
  };

  const confirmDelete = async () => {
    if (!deleteConfirmation.rowToDelete) return;

    const row = deleteConfirmation.rowToDelete;
    setIsDeletingInfoObject(true);
    const loadingToast = toast.loading(`Deleting "${row.table_name}"...`);

    try {
      const response = await fetch(
        `${API_BASE_URL}/main-boards/boards/data-management-table/${row.id}`,
        {
          method: "DELETE",
          headers: {
            "X-API-Key": EXCEL_API_KEY
          },
        }
      );

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.message || "Failed to delete");
      }

      setRows((prevRows) => prevRows.filter((item) => item.id !== row.id));
      toast.dismiss(loadingToast);
      toast.success(`Info-Object "${row.table_name}" deleted successfully!`);
    } catch (error: any) {
      console.error("Error deleting table:", error);
      toast.dismiss(loadingToast);
      toast.error(`Failed to delete: ${error.message}`);
    } finally {
      setIsDeletingInfoObject(false);
      setDeleteConfirmation({
        isOpen: false,
        rowToDelete: null,
      });
    }
  };

  const cancelDelete = () => {
    setDeleteConfirmation({
      isOpen: false,
      rowToDelete: null,
    });
  };




  const handleEdit = (rowId: TableRow) => {
    setEditRow(rowId); // Set the row to edit
    setFormData({
      tableName: rowId.table_name,
      tableDescription: rowId.table_description,
    }); // Fill the form with row data
    setIsModallOpen(true); // Open the modal
  };



  const handleEditPrompt = (prompt: Prompt) => {
    setEditPromptId(prompt.id);
    setNewPromptName(prompt.prompt_text);
    setPromptHeader(getPromptHeader(String(prompt.id)));
    setIsModalOpen(true);
  };


  const handleDeletePrompt = async (promptId: string) => {
    // Show confirmation toast with custom buttons
    const confirmToast = toast(
      ({ closeToast }) => (
        <div>
          <p style={{ marginBottom: '15px', color: '#333' }}>
            Are you sure you want to delete this prompt? This action cannot be undone.
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <button
              onClick={() => {
                closeToast();
                performDelete(promptId);
              }}
              style={{
                backgroundColor: '#dc3545',
                color: 'white',
                border: 'none',
                padding: '8px 16px',
                borderRadius: '4px',
                cursor: 'pointer'
              }}
            >
              Delete
            </button>
            <button
              onClick={closeToast}
              style={{
                backgroundColor: '#6c757d',
                color: 'white',
                border: 'none',
                padding: '8px 16px',
                borderRadius: '4px',
                cursor: 'pointer'
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ),
      {
        position: "top-center",
        autoClose: false,
        hideProgressBar: true,
        closeOnClick: false,
        pauseOnHover: true,
        draggable: false,
        closeButton: false,
      }
    );
  };

  const performDelete = async (promptId: string) => {

    try {
      const response = await fetch(
        `${API_BASE_URL}/main-boards/boards/prompts/${promptId}`,
        {
          method: "DELETE",
          headers: {
            "X-API-Key": EXCEL_API_KEY
          },
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      // Show success toast message
      toast.success("Prompt deleted successfully!", {
        position: "bottom-center",
        autoClose: 3000, // Close after 3 seconds
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        progress: undefined,
        theme: "colored",
      });

      // Update the prompts list
      setPrompts(prompts.filter((prompt) => prompt.id !== promptId));
    } catch (error) {
      console.error("Failed to delete prompt:", error);
      // Show error toast message
      toast.error("Failed to delete prompt. Please try again.", {
        position: "bottom-center",
        autoClose: 3000, // Close after 3 seconds
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        progress: undefined,
        theme: "colored",
      });
    }
  };

  const handleSavePrompt = async () => {
    if (!promptHeader.trim()) {
      toast.error("Please add header to save");
      return;
    }
    setIsLoading(true); // Set loading to true when saving starts
    // Input validation
    if (!newPromptName.trim()) {
      toast.error("Prompt cannot be empty!");
      setIsLoading(false); // Reset loading state
      return;
    }
    // if (newPromptName.length > 255) {
    //   alert("Prompt must be between 1 and 255 characters.");
    //   return;
    // }
    if (!boardId) {
      toast.error("Error: boardId is missing.");
      setIsLoading(false); // Reset loading state
      return;
    }

    // Retrieve the logged-in user's data from sessionStorage (as set in login)
    let loggedInUserName = null;
    let loggedInUserId = null;

    try {
      const currentUserData = sessionStorage.getItem('currentUserData');
      if (currentUserData) {
        const userData = JSON.parse(currentUserData);
        loggedInUserName = userData.userName;
        loggedInUserId = userData.userId;
      }
    } catch (error) {
      console.error("Error parsing user data from sessionStorage:", error);
    }

    // Fallback to localStorage if sessionStorage doesn't have the data
    if (!loggedInUserName) {
      loggedInUserName = localStorage.getItem('loggedInUserName');
      loggedInUserId = localStorage.getItem('loggedInUserId');
    }

    // Final validation
    if (!loggedInUserName || loggedInUserName.trim() === "" || loggedInUserName === "Unknown User") {
      toast.error("Error: User name is missing in localStorage. Please log in again.");
      setIsLoading(false); // Reset loading state
      return;
    }

    // console.log("Logged-in User:", loggedInUserName);
    // console.log("User ID:", loggedInUserId);

    // Prepare request body
    const promptData = {
      board_id: boardId,
      prompt_text: newPromptName.trim(),
      prompt_out: "out_string", // Default value as per the API example
      user_name: loggedInUserName, // Use the logged-in user's name
      created_by: loggedInUserName
    };
    // console.log("Prompt Data:", promptData);

    // Determine the URL and method based on edit mode
    const url = editPromptId
      ? `${API_BASE_URL}/main-boards/boards/prompts/${editPromptId}` // Update endpoint
      : `${API_BASE_URL}/main-boards/boards/prompts/`; // Create endpoint

    const method = editPromptId ? "PUT" : "POST";

    try {
      const response = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": EXCEL_API_KEY
        },
        body: JSON.stringify(promptData),
      });

      // Handle response
      if (!response.ok) {
        const errorData = await response.json();
        toast.error(`Failed to save prompt: ${errorData.message || "Unknown error"}`);
        setIsLoading(false); // Reset loading state
        return;
      }

      const newPromptData = await response.json();
      // console.log("API Response Data:", newPromptData);

      // Update the prompts state
      setPrompts((prevPrompts) =>
        editPromptId
          ? prevPrompts.map((prompt) =>
            prompt.id === editPromptId
              ? { ...prompt, ...newPromptData }  // Spread both objects to preserve all fields
              : prompt
          )
          : [...prevPrompts, newPromptData]
      );

      // Store output type badge for the saved prompt ID
      const savedId = String(editPromptId || newPromptData.id || '');
      if (savedId && runResult) {
        const parts: string[] = [];
        if ((runResult.charts ?? []).length > 0) parts.push('C');
        if ((runResult.table?.columns?.length ?? 0) > 0) parts.push('T');
        if ((runResult.message?.length ?? 0) > 0) parts.push('M');
        const ot = parts.join('');
        if (ot) setPromptOutputTypes(prev => ({ ...prev, [savedId]: ot }));
      }

      // Header is saved through the prompt comments API
      if (savedId) await savePromptHeaderComment(savedId, promptHeader.trim());

      toast.success(editPromptId ? "Prompt updated successfully!" : "Prompt saved successfully!");

      // Close modal and reset state
      setIsModalOpen(false);
      setNewPromptName("");
      setPromptHeader("");
      setEditPromptId(null);

      // Redirect to "Manage Prompts" tab
      setActiveTab("prompts"); // Redirect to the "prompts" tab
    } catch (error) {
      console.error("Network Error:", error);
      toast.error("Network error: Failed to save the prompt.");
    } finally {
      setIsLoading(false); // Reset loading state after the operation
    }
    // Redirect to Manage Prompts page

  };



  // conle.log("Board ID:", boardId);
  // console.log("Table ID:", tableId);


  // const handleToggleDropdown = (id: string) => {
  //   setExpandedRow(expandedRow === id ? null : id);
  // };

  // Function to close the modal
  // Handle modal close
  const handleCloseUploadModal = () => {
    setIsUploadModalOpen(false);
    setSelectedFiles([]);
    setSelectedDate('');
    setSelectedTableId(null);
  };



  const handleChanges = (id: string, key: string, value: string) => {
    setEditValues((prevValues) => ({
      ...prevValues,
      [id]: {
        ...prevValues[id],
        [key]: value
      }
    }));
  };


  // Handle date change
  const handleDateChange = (e: { target: { value: SetStateAction<string>; }; }) => {
    setSelectedDate(e.target.value);
  };



  const handleSubmit = async (e: { preventDefault: () => void }) => {
    e.preventDefault();

    if (!formData.tableName || formData.tableName.length > 255) {
      toast.error("Table Name must be between 1 and 255 characters");
      return;
    }

    const tableData = {
      board_id: boardId,
      table_name: formData.tableName,
      table_description: formData.tableDescription,
      table_column_type_detail: "",
    };

    setIsSavingInfoObject(true);
    const loadingToast = toast.loading(editRow ? "Updating Info-Object..." : "Creating Info-Object...");

    try {
      const response = editRow
        ? await fetch(
          `${API_BASE_URL}/main-boards/boards/data-management-table/${editRow.id}`,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              "X-API-Key": EXCEL_API_KEY
            },
            body: JSON.stringify(tableData),
          }
        )
        : await fetch(
          `${API_BASE_URL}/main-boards/boards/data-management-table/create`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-API-Key": EXCEL_API_KEY
            },
            body: JSON.stringify(tableData),
          }
        );

      if (!response.ok) {
        const errorData = await response.json();
        console.error("Error details:", errorData);
        throw new Error(errorData.message || "Failed to save or update table");
      }

      const newTableData = await response.json();

      if (editRow) {
        setRows((prevRows: TableRow[]) =>
          prevRows.map((row: TableRow) =>
            row.id === editRow.id ? newTableData : row
          )
        );


        setDataSources(prev =>
          prev.map(source =>
            String(source.data_management_table_id) === String(editRow.id)
              ? {
                ...source,
                source_name: formData.tableName,
                description: formData.tableDescription,
              }
              : source
          )
        );

        // await fetchDataSources();
        toast.dismiss(loadingToast);
        toast.success("Info-Object updated successfully!");
      } else {
        setRows((prevRows) => [...prevRows, newTableData]);
        toast.dismiss(loadingToast);
        toast.success("Info-Object created successfully!");
      }

      setIsModallOpen(false);
      setFormData({ tableName: "", tableDescription: "" });
      setEditRow(null);
    } catch (error: any) {
      console.error("Error saving or updating table:", error);
      toast.dismiss(loadingToast);
      toast.error(`Failed: ${error.message}`);
    } finally {
      setIsSavingInfoObject(false);
    }
  };

  const getApprovalBadge = (status?: 'pending' | 'approved' | 'rejected') => {
    if (!status) return null;

    const badges = {
      pending: { color: 'bg-yellow-100 text-yellow-800', text: 'Pending' },
      approved: { color: 'bg-green-100 text-green-800', text: 'Approved' },
      rejected: { color: 'bg-red-100 text-red-800', text: 'Rejected' }
    };

    const badge = badges[status];
    return (
      <span className={`px-2 py-1 text-xs font-semibold rounded-full ${badge.color}`}>
        {badge.text}
      </span>
    );
  };



  // ── Result chart cards (shared by the Run modal and the card Run result) ──
  const resultChartTitle = (type: string) =>
    type === 'pie' ? 'Pie Chart' : type === 'bar' ? 'Bar Chart' : type === 'line' ? 'Line Chart' : 'Chart';

  const renderResultChartGraphic = (chart: ChartData, large = false) => {
    const fontSize = large ? 13 : 11;
    if (chart.chart_type === 'pie') {
      return (
        <Pie
          data={getPieData(chart)}
         
          options={{ maintainAspectRatio: false, plugins: { legend: { display: true, position: 'top', labels: { font: { size: fontSize }, boxWidth: 12 } } } }}
        />
      );
    }
    const options = {
      maintainAspectRatio: false,
      layout: { padding: { top: 22, left: 8, right: 8 } },
      plugins: { legend: { display: true, position: 'top' as const, labels: { font: { size: fontSize }, boxWidth: 12 } } },
      scales: {
        y: { beginAtZero: true, ticks: { font: { size: fontSize } }, grid: { color: '#f0f0f0' } },
        x: { ticks: { font: { size: large ? 12 : 10 }, maxRotation: 45, autoSkip: true }, grid: { display: false } },
      },
    };
    if (chart.chart_type === 'bar') return <Bar data={getChartData(chart, 'bar')} options={options} />;
    if (chart.chart_type === 'line') return <Line data={getChartData(chart, 'line')} options={options} />;
    return null;
  };

  const renderResultChartInsights = (chart: ChartData, fill = false) =>
    chart.insight && chart.insight.length > 0 ? (
      <div className={`mt-3 px-4 py-3 bg-blue-50/70 rounded-xl border-l-4 border-blue-500 text-sm text-slate-700 ${fill ? 'flex-1' : ''}`}>
        <p className="font-semibold mb-1">Insights:</p>
        <ul className="list-disc pl-5 space-y-0.5">
          {chart.insight.map((ins, i) => <li key={i}>{ins}</li>)}
        </ul>
      </div>
    ) : null;

  const renderResultChartCard = (chart: ChartData, index: number) => {
    if (!['pie', 'bar', 'line'].includes(chart.chart_type)) return null;
    return (
      <div key={`${chart.chart_type}-${index}`} className="h-full bg-white border border-gray-200 rounded-2xl p-4 shadow-sm flex flex-col min-w-0">
        <div className="relative mb-2">
          <h5 className="text-base font-semibold text-center text-slate-800">{resultChartTitle(chart.chart_type)}</h5>
          <button
            onClick={() => setExpandedResultChart(chart)}
            className="absolute right-0 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
            title="Expand"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
        <div style={{ height: '260px', position: 'relative' }} className="flex-shrink-0">
          {renderResultChartGraphic(chart)}
        </div>
        {/* Insights stretch so every card in a row ends at the same height */}
        {renderResultChartInsights(chart, true)}
      </div>
    );
  };

  // Charts the expanded view can step through with the arrows
  const expandableResultCharts = (runResult?.charts ?? []).filter((c: ChartData) => ['pie', 'bar', 'line'].includes(c.chart_type));
  const expandedChartPos = expandedResultChart ? expandableResultCharts.indexOf(expandedResultChart) : -1;
  const stepExpandedChart = (dir: 1 | -1) => {
    if (expandableResultCharts.length < 2 || expandedChartPos < 0) return;
    const next = (expandedChartPos + dir + expandableResultCharts.length) % expandableResultCharts.length;
    setExpandedResultChart(expandableResultCharts[next]);
  };

  const handleCloseModal = () => {
    setNewPromptName("");
    setPromptHeader("");
    setEditPromptId(null);
    setIsModalOpen(false);
    setShowTopBtn(false);
    setActiveTab("prompts");
    setRunResult(null); // Clear the result data
    setShowCharts(false); // Reset chart visibility
    setIsRunClicked(false); // Reset to hide the tabs
    // Reset the flag that controls visibility of results

  };



  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  if (!boardId) {
    return (
      <div className="flex-1 overflow-y-auto bg-gray-200 rounded-2xl shadow-lg border border-gray-200 min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-md border border-gray-100 p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 flex items-center justify-center mx-auto mb-5">
            <Sparkles className="w-8 h-8 text-blue-500" />
          </div>
          <h1 className="text-xl font-bold text-gray-800 mb-2">Welcome to GBusiness AI Solution</h1>
          <p className="text-sm text-gray-500 mb-6">
            To get started, create a mainboard or pick one from the sidebar.
          </p>

          <div className="space-y-3 text-left">
            <div className="flex items-start gap-3 p-3 rounded-xl bg-blue-50/60 border border-blue-100">
              <div className="w-8 h-8 rounded-lg bg-blue-500 text-white flex items-center justify-center flex-shrink-0">
                <LayoutGrid className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-800">No mainboard yet?</p>
                <p className="text-xs text-gray-500">Click <span className="font-semibold text-blue-600">+ Create Main Board</span> in the sidebar to set one up.</p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-xl bg-gray-50 border border-gray-100">
              <div className="w-8 h-8 rounded-lg bg-gray-400 text-white flex items-center justify-center flex-shrink-0">
                <MousePointerClick className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-800">Already have one?</p>
                <p className="text-xs text-gray-500">Select a mainboard from the sidebar to continue.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (


    <div
      id="group-container-main-scroll"
      className="flex-1 overflow-y-auto bg-gray-200 rounded-2xl shadow-lg border border-gray-200 min-h-screen"
    >
      <header className="bg-white p-3 shadow-sm">
        <div className="flex justify-end items-center gap-2 max-w-screen-xl mx-auto">
          {/* Role badge — the group the logged-in user's email belongs to */}
          {userRoleName && (
            <span className="flex items-center gap-1.5 text-sm font-medium text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-md">
              <Users className="w-3.5 h-3.5" />
              {userRoleName}
            </span>
          )}

          {/* Language Selector */}
          <LanguageSelector />

          {/* Role dropdown showing current screen */}
          <div className="relative">
            <button
              onClick={toggleDropdown}
              className="flex items-center gap-2 text-gray-700 hover:bg-gray-50 px-3 py-1.5 rounded-md transition-colors border border-gray-200 text-sm"
            >
              <span className="text-sm font-medium">
                {activeScreenRole === 'cxo' ? t('header.cxoRole') : t('header.consultantRole')}
              </span>
              <svg
                className={`w-3 h-3 transition-transform ${showDropdown ? 'rotate-180' : ''}`}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </button>

            {/* Dropdown Menu */}
            {showDropdown && (
              <div
                ref={dropdownRef}
                className="absolute right-0 mt-2 w-44 bg-white border border-gray-200 rounded-lg shadow-lg py-1 z-50"
              >
                <button
                  onClick={() => {
                    localStorage.setItem('activeScreenRole', 'consultant');
                    setActiveScreenRole('consultant');
                    setShowDropdown(false);
                    router.push('/Container');
                  }}
                  className={`w-full text-left block px-4 py-2 text-sm ${activeScreenRole === 'consultant' ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700 hover:bg-gray-50'}`}
                >
                  {t('header.consultantRole')}
                </button>
                <button
                  onClick={() => {
                    localStorage.setItem('activeScreenRole', 'cxo');
                    setActiveScreenRole('cxo');
                    setShowDropdown(false);
                    router.push('/CXO');
                  }}
                  className={`w-full text-left block px-4 py-2 text-sm ${activeScreenRole === 'cxo' ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700 hover:bg-gray-100'}`}
                >
                  {t('header.cxoRole')}
                </button>
              </div>
            )}
          </div>

          {/* Account menu — avatar/name pill, opens name+email+Settings+Logout */}
          <div className="relative" ref={accountDropdownRef}>
            <button
              onClick={() => setShowAccountDropdown(v => !v)}
              className="flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-full border border-gray-200 hover:bg-gray-50 transition-colors"
            >
              <div className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-semibold flex-shrink-0">
                {user.name ? user.name.charAt(0).toUpperCase() : <UserIcon className="w-3.5 h-3.5" />}
              </div>
              <span className="text-sm font-medium text-gray-800">{user.name || 'Account'}</span>
              {showAccountDropdown ? <ChevronUpIcon className="w-3.5 h-3.5 text-gray-400" /> : <ChevronDownIcon className="w-3.5 h-3.5 text-gray-400" />}
            </button>

            {showAccountDropdown && (
              <div className="absolute right-0 mt-2 w-72 bg-white border border-gray-200 rounded-xl shadow-lg z-50 overflow-hidden">
                <div className="flex items-center gap-3 px-4 py-3.5">
                  <div className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center text-sm font-semibold flex-shrink-0">
                    {user.name ? user.name.charAt(0).toUpperCase() : <UserIcon className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">{user.name || 'N/A'}</p>
                    <p className="text-xs text-gray-500 truncate">{user.email || 'N/A'}</p>
                  </div>
                </div>
                <div className="border-t border-gray-100">
                  <button onClick={handleSettingsClick} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 transition-colors">
                    <Settings className="w-4 h-4 text-gray-500" /><span>Settings</span>
                  </button>
                  <button onClick={handleLogout} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50 transition-colors">
                    <LogOut className="w-4 h-4" /><span>Logout</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ── Settings / Change Password Modal ── */}
      {showSettingsModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full mx-4 overflow-hidden">
            <div className="flex justify-between items-center px-5 py-4 border-b border-gray-200">
              <h2 className="text-base font-bold text-gray-900">Change Password</h2>
              <button onClick={() => { setShowSettingsModal(false); setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' }); }} className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-all duration-200">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              {([
                { label: 'Current Password', key: 'currentPassword' as const, show: showCurrentPassword, toggle: () => setShowCurrentPassword(!showCurrentPassword) },
                { label: 'New Password', key: 'newPassword' as const, show: showNewPassword, toggle: () => setShowNewPassword(!showNewPassword) },
                { label: 'Confirm New Password', key: 'confirmPassword' as const, show: showConfirmPassword, toggle: () => setShowConfirmPassword(!showConfirmPassword) },
              ]).map(({ label, key, show, toggle }) => (
                <div key={key}>
                  <label className="block text-xs font-semibold text-gray-700 mb-1.5">{label}</label>
                  <div className="relative">
                    <input type={show ? "text" : "password"} value={passwordData[key]} onChange={e => setPasswordData({ ...passwordData, [key]: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 pr-9" placeholder={`Enter ${label.toLowerCase()}`} />
                    <button type="button" onClick={toggle} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700">
                      {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t bg-gray-50">
              <button onClick={() => { setShowSettingsModal(false); setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' }); }} disabled={isUpdatingPassword} className="px-4 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50">Cancel</button>
              <button onClick={handlePasswordUpdate} disabled={isUpdatingPassword} className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 flex items-center gap-1.5">
                {isUpdatingPassword ? (<><div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white" />Updating...</>) : 'Update Password'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* <header className="bg-white border-b p-4 flex justify-between items-center shadow-md">
        <h1 className="text-xl font-semibold">Sales Analysis Board</h1>
        <div className="flex items-center gap-4 ml-auto">
          <div className="flex items-center gap-2">
            <User className="text-black w-5 h-5" /> 
            <span className="text-black">{loggedInUserEmail}</span> 
          </div>
          <Settings className="text-gray-900 w-5 h-5" /> 
        </div>
      </header> */}

      <div className="sticky top-0 bg-gray-200 z-10 border-b border-gray-200">
        <div className="w-full">
          <div className="max-w-[1400px] mx-auto px-3 py-2">
            {/* Tab Navigation */}
            <div className="bg-white rounded-xl shadow-md px-2 py-1.5 mb-3 border border-gray-200">

              {/* Board breadcrumb */}
              {(mainBoardDisplayName || boardDisplayName) && (
                <div className="flex items-center gap-1.5 px-2 pt-1.5 pb-1 mb-1 border-b border-gray-100 text-xs">
                  <span className="font-semibold text-gray-700 truncate max-w-[160px]" title={mainBoardDisplayName}>{mainBoardDisplayName}</span>
                  {mainBoardDisplayName && boardDisplayName && <span className="text-gray-400 flex-shrink-0">›</span>}
                  <span className="font-semibold text-blue-600 truncate max-w-[160px]" title={boardDisplayName}>{boardDisplayName}</span>
                </div>
              )}

              {/* Desktop: horizontal tabs */}
              <div className="hidden md:flex items-center gap-2 p-1 pb-2.5 overflow-x-auto tabs-scroll">
                {[
                  { key: "master",          label: t("tabs.masterData"),        Icon: Layers },
                  { key: "tables",          label: t("tabs.manageTables"),      Icon: Table2 },
                  { key: "documentation",   label: t("tabs.aiDocumentation"),   Icon: FileText },
                  { key: "prompts",         label: t("tabs.managePrompts"),     Icon: MessageCircle },
                  { key: "repository",      label: t("tabs.promptsRepository"), Icon: FolderOpen },
                  { key: "parameter",       label: "Manage Filter",             Icon: Filter },
                  // { key: "parameter",  label: t("tabs.parameterSettings") },
                  // { key: "timeline",   label: t("tabs.timelineSettings") },
                  // { key: "kpi",           label: t("tabs.kpiUpdates") },
                  { key: "transactionData", label: "Transaction Data",          Icon: ReceiptText },
                  { key: "forecast",        label: "Forecast",                  Icon: ChartLine },
                  { key: "report",          label: t("tabs.reports"),           Icon: ChartColumn },
                ].filter((tab) => !(hideUsRestrictedTabs && (tab.key === "report" || tab.key === "kpi" || tab.key === "transactionData"))).map(({ key, label, Icon }) => (
                  <button
                    key={key}
                    className={`flex-shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-full font-medium transition-all duration-200 text-xs whitespace-nowrap ${activeTab === key
                      ? "bg-blue-600 text-white shadow-sm"
                      : "bg-gray-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                      }`}
                    onClick={() => setActiveTab(key)}
                  >
                    <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                    {label}
                  </button>
                ))}
                <button
                  className={`flex-shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-full font-medium transition-all duration-200 text-xs whitespace-nowrap ${activeTab === "doctodata"
                    ? "bg-blue-600 text-white shadow-sm"
                    : "bg-gray-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700"
                    }`}
                  onClick={() => setActiveTab("doctodata")}
                >
                  <FileScan className="w-3.5 h-3.5 flex-shrink-0" />
                  Doc To Data
                </button>
                {!hideUsRestrictedTabs && <LiveData />}
              </div>

              {/* Mobile: dropdown */}
              <div className="md:hidden">
                <button
                  className="w-full flex items-center justify-between px-3 py-2 bg-gray-100 rounded-lg text-xs font-semibold text-gray-700 border border-gray-200"
                  onClick={() => setIsMobileMenuOpen((prev) => !prev)}
                >
                  <span>
                    {[
                      { key: "master",        label: t("tabs.masterData") },
                      { key: "tables",        label: t("tabs.manageTables") },
                      { key: "documentation", label: t("tabs.aiDocumentation") },
                      { key: "prompts",       label: t("tabs.managePrompts") },
                      { key: "repository",    label: t("tabs.promptsRepository") },

                      // { key: "tally",      label: "Manage ETL" },

                      // { key: "parameter",  label: t("tabs.parameterSettings") },
                      // { key: "timeline",   label: t("tabs.timelineSettings") },
                      // { key: "kpi",           label: t("tabs.kpiUpdates") },
                      { key: "transactionData", label: "Transaction Data" },
                      { key: "forecast",      label: "Forecast" },
                      { key: "report",        label: t("tabs.reports") },
                      { key: "doctodata",     label: "Doc To Data" },
                    ].filter((tab) => !(hideUsRestrictedTabs && (tab.key === "report" || tab.key === "kpi" || tab.key === "transactionData"))).find((tab) => tab.key === activeTab)?.label ?? t("header.selectScreen")}
                  </span>
                  <span className="ml-2 text-gray-400 text-xs">{isMobileMenuOpen ? "▲" : "▼"}</span>
                </button>

                {isMobileMenuOpen && (
                  <div className="mt-1 bg-white border border-gray-200 rounded-lg shadow-md z-50">
                    <div className="p-1.5 space-y-0.5 max-h-52 overflow-y-auto">
                      {[
                        { key: "master",        label: t("tabs.masterData") },
                        { key: "tables",        label: t("tabs.manageTables") },
                        { key: "documentation", label: t("tabs.aiDocumentation") },
                        { key: "prompts",       label: t("tabs.managePrompts") },
                        { key: "repository",    label: t("tabs.promptsRepository") },

                        // { key: "tally",      label: "Manage ETL" },

                        // { key: "parameter",  label: t("tabs.parameterSettings") },
                        // { key: "timeline",   label: t("tabs.timelineSettings") },
                        // { key: "kpi",           label: t("tabs.kpiUpdates") },
                        { key: "transactionData", label: "Transaction Data" },
                        { key: "forecast",      label: "Forecast" },
                        { key: "report",        label: t("tabs.reports") },
                        { key: "doctodata",     label: "Doc To Data" },
                      ].filter((tab) => !(hideUsRestrictedTabs && (tab.key === "report" || tab.key === "kpi" || tab.key === "transactionData"))).map((tab) => (
                        <button
                          key={tab.key}
                          className={`w-full text-left px-3 py-2 rounded-md transition-colors text-xs ${activeTab === tab.key
                            ? "bg-blue-50 text-blue-600 font-semibold"
                            : "text-gray-700 hover:bg-gray-100"
                            }`}
                          onClick={() => {
                            setActiveTab(tab.key);
                            setIsMobileMenuOpen(false);
                          }}
                        >
                          <div className="flex items-center justify-between">
                            <span>{tab.label}</span>
                            {activeTab === tab.key && <span className="text-blue-500 text-xs">✓</span>}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

            </div>
          </div>
        </div>


        {activeTab === "prompts" && (
          <div className="w-full">
            {/* Header */}
            <div className="w-full">
              <div className="max-w-[1400px] mx-auto px-3 pt-1 pb-2">
                <div className="flex flex-nowrap gap-3 items-center overflow-x-auto p-0.5">

                  {/* Search */}
                  <div className="relative flex-1 min-w-[180px]">
                    <input
                      type="text"
                      placeholder={t("prompts.search")}
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full py-2.5 pl-5 pr-10 bg-white border border-gray-200 rounded-full focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                    />
                    {searchTerm ? (
                      <button
                        onClick={() => setSearchTerm("")}
                        className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : (
                      <Search className="absolute right-4 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                    )}
                  </div>

                  {/* Buttons */}
                  <button
                    className="flex-shrink-0 inline-flex items-center gap-2 py-2.5 px-5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors text-sm font-semibold whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                    onClick={() => {
                      if (isViewer && !isEditorOrAnalyst) return;
                      setIsRunClicked(false);
                      setRunResult(null);
                      setNewPromptName('');
                      setPromptHeader('');
                      setResultTab('message');
                      setShowTopBtn(false);
                      setIsModalOpen(true);
                    }}
                    disabled={isViewer && !isEditorOrAnalyst}
                  >
                    {t("prompts.newPrompts")}
                  </button>

                  <button
                    className={`flex-shrink-0 py-2.5 px-5 rounded-xl text-sm font-semibold whitespace-nowrap flex items-center gap-2 transition-colors ${
                      isViewer
                        ? 'bg-gray-300 text-gray-500 cursor-not-allowed opacity-40'
                        : 'bg-blue-50 text-blue-700 border border-blue-100 hover:bg-blue-100 disabled:opacity-60'
                    }`}
                    onClick={() => {
                      if (isViewer) return;
                      setSelectedGenerateSourceId(dataSources.length === 1 ? String(dataSources[0].id) : '');
                      setShowGenerateSourceModal(true);
                    }}
                    disabled={isViewer || isSavingGenerated}
                    title={isViewer ? 'View only' : 'Generate AI prompts'}
                  >
                    {isSavingGenerated ? (
                      <><span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin inline-block" /> {t("prompts.generating")}</>
                    ) : (
                      <><WandSparkles className="w-4 h-4" /> {t("prompts.promptsSuggestion").replace(/^✨\s*/, "")}</>
                    )}
                  </button>

                  <button
                    className="flex-shrink-0 py-2.5 px-5 bg-white text-blue-700 border-2 border-blue-600 rounded-xl hover:bg-blue-50 transition-colors text-sm font-semibold whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                    onClick={() => !isViewer && setShowImportExportModal(true)}
                    disabled={isViewer}
                  >
                    Import / Export
                  </button>
                  <button
                    className="flex-shrink-0 w-11 h-11 flex items-center justify-center bg-white text-blue-600 border-2 border-blue-100 rounded-xl hover:border-blue-400 hover:bg-blue-50 transition-colors"
                    onClick={() => setPromptsReloadKey(k => k + 1)}
                    title="Refresh"
                  >
                    <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>
            </div>

            {/* Cards Grid */}
            <div className="w-full">
              <div className="max-w-[1400px] mx-auto px-3 py-3">
                {isLoading && (isRunningPrompt ? <RunningPrompt onStop={handleStopRun} /> : <CardGridSkeleton />)}
                {!isLoading && filteredPrompts.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 auto-rows-fr">
                    {filteredPrompts.map((prompt, _idx, arr) => {
                      const gIds = generatedPromptIds;
                      const gCount = arr.slice(0, arr.indexOf(prompt)).filter(p => gIds.has(String(p.id))).length + 1;
                      const nCount = arr.slice(0, arr.indexOf(prompt)).filter(p => !gIds.has(String(p.id))).length + 1;
                      const isGenerated = gIds.has(String(prompt.id));
                      const label = isGenerated ? `G${gCount}` : `${nCount}`;
                      const datasetName = getDatasetName(prompt);
                      const outputType = promptOutputTypes[prompt.id];
                      const runInfo = promptRunInfo[prompt.id];
                      const displayName = runInfo?.sourceName || datasetName;
                      const filteredVersion = runInfo?.filteredVersion;
                      // Per-source filter status wins; fall back to the board-wide flag.
                      const sourceFilter = prompt.data_source_id ? filterStatusMap[prompt.data_source_id] : undefined;
                      const filterOn = sourceFilter !== undefined ? sourceFilter : anyFilterEnabled;
                      const header = getPromptHeader(String(prompt.id));

                      return (
                        <div
                          key={prompt.id}
                          className={`prompt-card bg-white border rounded-2xl p-4 transition-all duration-200 hover:shadow-md hover:border-blue-500 hover:ring-1 hover:ring-blue-500 flex flex-col min-w-0 ${isGenerated ? 'border-blue-300' : 'border-gray-200'}`}
                        >
                          {/* Number + category + title */}
                          <div className="flex-grow min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`flex-shrink-0 min-w-[2rem] h-8 px-1.5 rounded-full flex items-center justify-center text-sm font-bold ${isGenerated ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-600'}`}>
                                {label}
                              </span>
                              {header && (
                                <span className="min-w-0 flex-1 truncate px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-sm font-semibold" title={header}>
                                  {header}
                                </span>
                              )}
                            </div>
                            {displayName && (
                              <p className="mt-2 text-xs font-bold tracking-wider uppercase text-blue-600 truncate" title={displayName}>{displayName}</p>
                            )}
                            <h3
                              className="mt-2 text-sm font-semibold text-slate-800 leading-snug min-h-[2.75em]"
                              style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word' }}
                              title={prompt.prompt_text}
                            >
                              {translatedTexts[prompt.id] || prompt.prompt_text}
                            </h3>
                          </div>

                          {/* Meta */}
                          <div className="mt-2 text-xs text-slate-500 space-y-0.5">
                            <p className="truncate">
                              {t('prompts.createdBy')}: {prompt.user_name && prompt.user_name !== "undefined" ? prompt.user_name : ""}
                            </p>
                            <div className="flex items-center justify-between gap-2">
                              <p className="whitespace-nowrap">
                                {t('prompts.updated')}: {new Date(prompt.updated_at || prompt.created_at).toLocaleDateString()}
                              </p>
                            {/* Output type: Chart / Table / Message */}
                            {outputType && (
                              <div className="flex gap-1 flex-shrink-0">
                                {outputType.includes('C') && (
                                  <span className="w-5 h-5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 text-[9px] font-bold flex items-center justify-center" title="Chart">C</span>
                                )}
                                {outputType.includes('T') && (
                                  <span className="w-5 h-5 rounded-full bg-green-50 text-green-700 border border-green-200 text-[9px] font-bold flex items-center justify-center" title="Table">T</span>
                                )}
                                {outputType.includes('M') && (
                                  <span className="w-5 h-5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[9px] font-bold flex items-center justify-center" title="Message">M</span>
                                )}
                              </div>
                            )}
                            </div>
                          </div>

                          {/* Badges */}
                          <div className="mt-1.5 flex items-center justify-end gap-1.5 flex-wrap">
                            {runInfo && (
                              <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${filteredVersion ? 'bg-violet-50 text-violet-700' : 'bg-amber-50 text-amber-700'}`}>
                                {filteredVersion ? `🔀 ${filteredVersion.toUpperCase()}` : '📊 Actual Data'}
                              </span>
                            )}
                            {filterOn !== null && filterOn !== undefined && (
                              <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${filterOn ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${filterOn ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                                {filterOn ? t('prompts.filterOn') : t('prompts.filterOff')}
                              </span>
                            )}
                          </div>

                          <hr className="my-2 border-t border-gray-100" />

                          {/* Actions */}
                          <div className="flex items-center justify-between">
                            <button
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 border border-transparent rounded-lg text-xs font-semibold hover:bg-blue-100 hover:border-blue-600 hover:ring-1 hover:ring-blue-600 transition-all"
                              onClick={() => handlePlayClick(prompt)}
                              title="Run"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" /> Run
                            </button>
                            <div className="flex items-center gap-1">
                              <button
                                className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                onClick={() => !(isViewer && !isEditorOrAnalyst) && handleEditPrompt(prompt)}
                                title="Edit"
                                disabled={isViewer && !isEditorOrAnalyst}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                onClick={() => !isViewer && handleDeletePrompt(prompt.id)}
                                title="Delete"
                                disabled={isViewer}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                              <button
                                className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors relative"
                                onClick={() => handleCommentClick(prompt.id)}
                                title="Comments"
                              >
                                <MessageCircle className="w-4 h-4" />
                                {getCommentCount(prompt.id) > 0 && (
                                  <span className="absolute top-0.5 right-0.5 bg-blue-600 text-white text-[9px] rounded-full h-4 min-w-[1rem] px-1 flex items-center justify-center leading-none">
                                    {getCommentCount(prompt.id)}
                                  </span>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Empty state */}
                {!isLoading && filteredPrompts.length === 0 && (
                  <div className="text-center py-8">
                    <p className="text-gray-500 text-xs">
                      {searchTerm ? t("prompts.noPromptsFound", { term: searchTerm }) : t("prompts.noPromptsAvailable")}
                    </p>
                    {searchTerm && (
                      <button
                        onClick={() => setSearchTerm("")}
                        className="mt-3 text-blue-500 hover:text-blue-700 text-xs"
                      >
                        Clear search
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Expanded result chart */}
        {expandedResultChart && (
          <div
            className="fixed inset-0 z-[200] bg-black/50 flex items-center justify-center p-4 outline-none"
            onClick={() => setExpandedResultChart(null)}
            tabIndex={-1}
            ref={(el) => el?.focus()}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') stepExpandedChart(-1);
              else if (e.key === 'ArrowRight') stepExpandedChart(1);
              else if (e.key === 'Escape') setExpandedResultChart(null);
            }}
          >
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-6xl max-h-[92vh] overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold text-slate-800">
                  {resultChartTitle(expandedResultChart.chart_type)}
                  {expandableResultCharts.length > 1 && expandedChartPos >= 0 && (
                    <span className="ml-2 text-sm font-medium text-slate-400">{expandedChartPos + 1} / {expandableResultCharts.length}</span>
                  )}
                </h3>
                <button onClick={() => setExpandedResultChart(null)} className="p-1 text-slate-400 hover:text-slate-600" title="Close">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="relative">
                <div style={{ height: '65vh', position: 'relative' }} className={expandableResultCharts.length > 1 ? 'mx-12' : ''}>
                  {renderResultChartGraphic(expandedResultChart, true)}
                </div>
                {expandableResultCharts.length > 1 && (
                  <>
                    <button
                      onClick={() => stepExpandedChart(-1)}
                      className="absolute left-0 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white border border-blue-200 text-blue-600 shadow-sm flex items-center justify-center hover:bg-blue-50 transition-colors"
                      title="Previous chart"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => stepExpandedChart(1)}
                      className="absolute right-0 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white border border-blue-200 text-blue-600 shadow-sm flex items-center justify-center hover:bg-blue-50 transition-colors"
                      title="Next chart"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
              </div>
              {renderResultChartInsights(expandedResultChart)}
            </div>
          </div>
        )}

        {/* Import / Export chooser */}
        {showImportExportModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 px-4" onClick={() => setShowImportExportModal(false)}>
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-7" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between mb-5">
                <h3 className="text-xl font-semibold text-slate-800">Import / Export Prompts</h3>
                <button onClick={() => setShowImportExportModal(false)} className="text-slate-400 hover:text-slate-600" title="Close">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-3">
                <button
                  onClick={() => { setShowImportExportModal(false); setImportFile(null); setShowImportModal(true); }}
                  className="w-full flex items-center gap-4 p-4 text-left border border-gray-200 rounded-xl hover:border-blue-400 hover:bg-blue-50/40 transition-colors"
                >
                  <span className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center flex-shrink-0">
                    <FileUp className="w-5 h-5" />
                  </span>
                  <span>
                    <span className="block text-base font-semibold text-slate-800">Import Prompts</span>
                    <span className="block text-sm text-slate-500">Bring in prompts from a .csv or .txt file</span>
                  </span>
                </button>
                <button
                  onClick={() => { setShowImportExportModal(false); setShowExportModal(true); }}
                  disabled={prompts.length === 0}
                  title={prompts.length === 0 ? "This board has no prompts to export yet" : undefined}
                  className="w-full flex items-center gap-4 p-4 text-left border border-gray-200 rounded-xl hover:border-green-400 hover:bg-green-50/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:border-gray-200 disabled:hover:bg-transparent"
                >
                  <span className="w-12 h-12 rounded-full bg-green-50 text-green-600 flex items-center justify-center flex-shrink-0">
                    <FileSpreadsheet className="w-5 h-5" />
                  </span>
                  <span>
                    <span className="block text-base font-semibold text-slate-800">Export Prompts</span>
                    <span className="block text-sm text-slate-500">Save this board&apos;s prompts as .csv or .txt</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Import Modal */}
        {showImportModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg shadow-xl w-full max-w-md mx-4 p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-semibold text-gray-800">Import Prompts</h3>
                <button onClick={() => { setShowImportModal(false); setImportFile(null); }} className="text-gray-400 hover:text-gray-600">
                  <FaTimes size={16} />
                </button>
              </div>

              <p className="text-xs text-gray-500 mb-4">Select a <strong>.csv</strong> or <strong>.txt</strong> file exported from this app to import prompts into the current board.</p>

              <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-blue-400 hover:bg-blue-50 transition-colors mb-4">
                <input
                  type="file"
                  accept=".csv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) setImportFile(e.target.files[0]);
                  }}
                />
                {importFile ? (
                  <div className="text-center px-3">
                    <p className="text-sm font-medium text-green-600 break-all">{importFile.name}</p>
                    <p className="text-xs text-gray-400 mt-1">{(importFile.size / 1024).toFixed(1)} KB — click to change</p>
                  </div>
                ) : (
                  <div className="text-center">
                    <svg className="w-8 h-8 text-gray-400 mx-auto mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                    </svg>
                    <p className="text-xs text-gray-500">Click to select a <span className="font-semibold">.csv</span> or <span className="font-semibold">.txt</span> file</p>
                  </div>
                )}
              </label>

              <div className="flex gap-3">
                <button
                  onClick={() => { setShowImportModal(false); setImportFile(null); }}
                  className="flex-1 py-2 px-4 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 text-sm font-medium transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleImportPrompts(importFile ?? undefined)}
                  disabled={!importFile || isImporting}
                  className="flex-1 py-2 px-4 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium transition-colors"
                >
                  {isImporting ? 'Importing...' : 'Import'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Export Modal */}
        {showExportModal && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-semibold">Export Prompts</h3>
                <button
                  onClick={() => setShowExportModal(false)}
                  className="text-gray-500 hover:text-gray-700"
                >
                  <FaTimes size={20} />
                </button>
              </div>

              <p className="text-gray-600 mb-6">
                Choose the format to export {searchTerm ? filteredPrompts.length : prompts.length} prompt{(searchTerm ? filteredPrompts.length : prompts.length) > 1 ? 's' : ''}:
              </p>

              <div className="flex gap-3">
                <button
                  onClick={downloadPromptsAsTXT}
                  className="flex-1 py-3 px-4 bg-blue-500 text-white rounded-md hover:bg-blue-600 transition-colors font-medium"
                >
                  Export as TXT
                </button>

                <button
                  onClick={downloadPromptsAsCSV}
                  className="flex-1 py-3 px-4 bg-green-500 text-white rounded-md hover:bg-green-600 transition-colors font-medium"
                >
                  Export as CSV
                </button>

                <button
                  onClick={() => setShowExportModal(false)}
                  className="flex-1 py-3 px-4 bg-gray-300 text-gray-700 rounded-md hover:bg-gray-400 transition-colors font-medium"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === "repository" && (
          <div className="w-full">
            {/* Search bar */}
            <div className="w-full">
              <div className="max-w-[1400px] mx-auto px-3 pt-3 pb-1">
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Search prompts..."
                    value={searchTermRepository}
                    onChange={(e) => setSearchTermRepository(e.target.value)}
                    className="w-full py-3 pl-5 pr-11 bg-white border border-gray-200 rounded-full shadow-sm text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-400"
                  />
                  {searchTermRepository ? (
                    <button
                      onClick={() => setSearchTermRepository("")}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                      </svg>
                    </button>
                  ) : (
                    <div className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clipRule="evenodd" />
                      </svg>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Grid */}
            <div className="w-full">
              <div className="max-w-[1400px] mx-auto px-3 py-3">
                {isLoading && (isRunningPrompt ? <RunningPrompt onStop={handleStopRun} /> : <CardGridSkeleton />)}
                {!isLoading && filteredRepositoryPrompts.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 auto-rows-fr">
                    {filteredRepositoryPrompts.map((prompt, index) => {
                      const isGenerated = generatedPromptIds.has(String(prompt.id));
                      const gCount = filteredRepositoryPrompts.slice(0, index).filter(p => generatedPromptIds.has(String(p.id))).length + 1;
                      const nCount = filteredRepositoryPrompts.slice(0, index).filter(p => !generatedPromptIds.has(String(p.id))).length + 1;
                      const label = isGenerated ? `G${gCount}` : `${nCount}`;
                      const header = getPromptHeader(String(prompt.id));
                      const ot = promptOutputTypes[prompt.id];
                      return (
                      <div
                        key={prompt.id}
                        className={`prompt-card bg-white border rounded-2xl p-4 transition-all duration-200 hover:shadow-md hover:border-blue-500 hover:ring-1 hover:ring-blue-500 flex flex-col min-w-0 cursor-pointer ${isGenerated ? 'border-blue-300' : 'border-gray-200'}`}
                        onClick={() => handlePlayClick(prompt)}
                        title="Click to run"
                      >
                        {/* Number + header pill */}
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`flex-shrink-0 min-w-[2rem] h-8 px-1.5 rounded-full flex items-center justify-center text-sm font-bold ${isGenerated ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-600'}`}>
                            {label}
                          </span>
                          {header && (
                            <span className="min-w-0 flex-1 truncate px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-sm font-semibold" title={header}>
                              {header}
                            </span>
                          )}
                        </div>

                        {/* Prompt text */}
                        <h3
                          className="mt-2 text-sm font-semibold text-slate-800 leading-snug min-h-[4.125em] flex-grow"
                          style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word' }}
                          title={prompt.prompt_text}
                        >
                          &quot;{translatedTexts[prompt.id] || prompt.prompt_text}&quot;
                        </h3>

                        <hr className="my-3 border-t border-gray-100" />

                        {/* Meta + output type */}
                        <div className="text-xs text-slate-500 space-y-0.5">
                          <p className="truncate">
                            {t('prompts.createdBy')}: {prompt.user_name && prompt.user_name !== "undefined" ? prompt.user_name : ""}
                          </p>
                          <div className="flex items-center justify-between gap-2">
                            <p className="whitespace-nowrap">{t('prompts.updated')}: {new Date(prompt.updated_at || prompt.created_at).toLocaleDateString()}</p>
                            {ot && (
                              <div className="flex gap-1 flex-shrink-0">
                                {ot.includes('C') && <span className="w-5 h-5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 text-[9px] font-bold flex items-center justify-center" title="Chart">C</span>}
                                {ot.includes('T') && <span className="w-5 h-5 rounded-full bg-green-50 text-green-700 border border-green-200 text-[9px] font-bold flex items-center justify-center" title="Table">T</span>}
                                {ot.includes('M') && <span className="w-5 h-5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[9px] font-bold flex items-center justify-center" title="Message">M</span>}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                ) : !isLoading ? (
                  <div className="text-center py-8">
                    <p className="text-gray-500 text-xs">
                      {searchTermRepository
                        ? `No prompts found for "${searchTermRepository}"`
                        : "No repository prompts available"}
                    </p>
                    {searchTermRepository && (
                      <button
                        onClick={() => setSearchTermRepository("")}
                        className="mt-3 text-blue-500 hover:text-blue-700 text-xs"
                      >
                        Clear search
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}

        {isCommentOpen && (
          <div className="fixed inset-0 flex items-center justify-center z-50">
            <div className="absolute inset-0 bg-black bg-opacity-50" onClick={handleCloseComment} />
            <div className="bg-white w-96 max-w-md rounded-lg shadow-lg z-10 relative">
              <div className="p-4 border-b flex justify-between items-center">
                <h3 className="text-sm font-medium">
                  {editingCommentId !== null ? 'Edit Comment' : 'Comments'}
                </h3>
                <button onClick={handleCloseComment} className="text-gray-500 hover:text-gray-700">
                  <FaTimes size={14} />
                </button>
              </div>

              {/* Comments List */}
              {commentsLoading ? (
                <div className="px-4 py-6 text-center text-sm text-gray-500">Loading comments...</div>
              ) : getCurrentPromptComments().length > 0 && !editingCommentId ? (
                <div className="px-4 py-2 max-h-60 overflow-y-auto">
                  {getCurrentPromptComments().map((comment) => (
                    <div key={comment.id} className="border-b pb-2 mb-2 last:border-0">
                      <div className="flex justify-between items-start">
                        <p className="text-sm text-gray-800">{comment.comment_text}</p>
                        <div className="flex gap-2 ml-2 shrink-0">
                          <button
                            onClick={() => handleEditComment(comment.id)}
                            className="text-blue-600 hover:text-blue-800"
                            title="Edit"
                            disabled={deletingCommentId === comment.id}
                          >
                            <FaEdit size={12} />
                          </button>
                          <button
                            onClick={() => handleDeleteComment(comment.id)}
                            className="text-red-600 hover:text-red-800 disabled:opacity-40"
                            title="Delete"
                            disabled={deletingCommentId === comment.id}
                          >
                            {deletingCommentId === comment.id ? (
                              <span className="text-[10px]">...</span>
                            ) : (
                              <FaTrash size={12} />
                            )}
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-gray-500 mt-1">
                        {comment.is_edited  /* ✅ use is_edited flag from API */
                          ? `Edited: ${formatDate(comment.updated_at)}`
                          : `Added: ${formatDate(comment.created_at)}`}
                      </p>
                    </div>
                  ))}
                </div>
              ) : !editingCommentId ? (
                <div className="px-4 py-4 text-center text-sm text-gray-400">No comments yet.</div>
              ) : null}

              {/* Add / Edit Form */}
              <form onSubmit={handleSaveComment} className="p-3">
                <textarea
                  className="w-full p-2 border rounded-md mb-3 h-24 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-blue-500"
                  placeholder="Enter your comment here..."
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  disabled={commentSaving}
                  required
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (editingCommentId !== null) {
                        setEditingCommentId(null);
                        setCommentText('');
                      } else {
                        handleCloseComment();
                      }
                    }}
                    disabled={commentSaving}
                    className="px-3 py-1 text-xs border rounded-md text-gray-700 hover:bg-gray-100 disabled:opacity-40"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={commentSaving || commentText.trim() === ''}
                    className="px-3 py-1 text-xs bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed min-w-[60px]"
                  >
                    {commentSaving
                      ? (editingCommentId !== null ? 'Updating...' : 'Saving...')
                      : (editingCommentId !== null ? 'Update' : 'Save')
                    }
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* {comments.length > 0 && (
          <div className="mt-4 border-t pt-3">
            <h4 className="text-sm font-medium mb-2">Comments:</h4>
            <ul className="space-y-2">
              {comments.map(comment => (
                <li key={comment.id} className="text-sm bg-gray-50 p-2 rounded">
                  <p>{comment.text}</p>
                  <p className="text-xs text-gray-500 mt-1">
                    {new Date(comment.createdAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )} */}

        {isResultModalOpen && runResult && (
          <div
            id="result-modal-scroll"
            className="fixed inset-0 z-50 bg-white overflow-y-auto"
            style={{scrollbarWidth:'auto', scrollbarColor:'#93c5fd #f1f1f1'}}
            onScroll={(e) => setShowTopBtn((e.currentTarget.scrollTop > 200))}
          >
            <div className="w-full p-4 relative">
              <div className="result-modal">
                <div className="result-modal-content">
                  {/* Header row */}
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-2xl font-bold text-slate-800">Prompt</h3>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => { setIsResultModalOpen(false); setShowTopBtn(false); setActiveTab(returnTab); }}
                        className="px-5 py-2 text-sm font-semibold text-blue-600 border border-blue-300 rounded-full hover:bg-blue-50 transition-colors whitespace-nowrap"
                      >
                        ← Back
                      </button>
                      {/* <button
                        onClick={() => { setRunResult(null); setSelectedPrompt(""); setActiveTab("message"); }}
                        className="px-3 py-1.5 text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded-md transition-colors border border-red-200"
                      >
                        Clear
                      </button> */}
                      <button
                        className="close-btn p-1 text-slate-400 hover:text-slate-600"
                        onClick={() => { setIsResultModalOpen(false); setShowTopBtn(false); setActiveTab(returnTab); }}
                        title="Close"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  {/* Prompt header (saved as a prompt comment) */}
                  {resultPromptHeader && (
                    <span className="inline-block mb-3 px-4 py-1.5 rounded-full bg-blue-50 text-blue-700 text-sm font-semibold">
                      {resultPromptHeader}
                    </span>
                  )}
                  <textarea
                    ref={promptDisplayRef}
                    value={translatedPromptDisplay || selectedPrompt || ""}
                    readOnly
                    rows={1}
                    className="block w-full px-5 py-3.5 border-2 border-blue-300 rounded-xl text-base bg-blue-50/50 text-slate-800 resize-none focus:outline-none overflow-hidden"
                  />
                  <div className="h-5" />
                  {/* <h3 className="text-base font-semibold mt-4 mb-2">Run Result</h3> */}
                  <div className="run-results">
                    {/* Tab buttons + Download Excel in one row */}
                    <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                      <div className="tabs inline-flex items-center gap-1 p-1 bg-gray-100 rounded-full">
                        {['message', 'table', 'charts'].map((tab) => {
                          const hasData =
                            tab === 'message' ? (runResult?.message?.length ?? 0) > 0 :
                            tab === 'table'   ? (runResult?.table?.columns?.length ?? 0) > 0 :
                                                (runResult?.charts?.length ?? 0) > 0;
                          return (
                            <button
                              key={tab}
                              onClick={() => hasData && setResultTab(tab)}
                              disabled={!hasData}
                              className={`px-5 py-2 rounded-full text-sm font-semibold transition-colors whitespace-nowrap ${
                            !hasData
                              ? 'text-gray-400 cursor-not-allowed opacity-60'
                              : resultTab === tab
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-slate-700 hover:bg-white'
                          }`}
                            >
                              {tab.charAt(0).toUpperCase() + tab.slice(1)}
                            </button>
                          );
                        })}
                      </div>

                      {resultTab === 'table' && runResult?.table && runResult.table.columns?.length > 0 && (
                        <div className="relative flex-1 min-w-[160px] max-w-md">
                          <FaSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" size={12} />
                          <input
                            type="text"
                            value={resultTableSearch}
                            onChange={(e) => setResultTableSearch(e.target.value)}
                            placeholder="Search table…"
                            className="w-full pl-8 pr-8 py-1.5 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-400"
                          />
                          {resultTableSearch && (
                            <button
                              onClick={() => setResultTableSearch('')}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                            >
                              <FaTimes size={11} />
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex gap-2">
                        {resultTab === 'table' && runResult?.table && runResult.table.columns?.length > 0 && (
                          <button
                            onClick={downloadExcel}
                            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-semibold whitespace-nowrap shadow-sm"
                          >
                            <ArrowDown className="w-4 h-4" /> Download as Excel
                          </button>
                        )}
                        {resultTab === 'charts' && (runResult?.charts ?? []).length > 0 && (
                          <button
                            onClick={() => setShowDownloadModal(true)}
                            className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-semibold whitespace-nowrap shadow-sm"
                          >
                            <ArrowDown className="w-4 h-4" /> Download as PPT
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Tab Content */}
                    <div className="tab-content">
                      {resultTab === 'message' && (
                        <div>
                          {runResult?.message?.length > 0 ? (
                            <p className="text-sm text-black-700 whitespace-pre-wrap p-4">{translatedResultMessages.length > 0 ? translatedResultMessages : runResult.message}</p>
                          ) : (
                            <div className="flex flex-col items-center justify-center py-16 text-black-400">
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mb-3 text-black-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                              </svg>
                              <p className="text-sm font-medium text-black-500">No message found</p>
                              <p className="text-xs mt-1 text-black-400">This prompt did not return any message.</p>
                            </div>
                          )}
                        </div>
                      )}

                     {resultTab === 'table' && (
                        <div className="table-tab">
                          {runResult?.table && runResult.table.columns?.length > 0 ? (
                            <div className="max-h-[520px] overflow-auto border border-gray-300 rounded" style={{scrollbarWidth:'auto', scrollbarColor:'#93c5fd #f1f1f1'}}>
                              <table style={{ tableLayout: 'fixed', borderCollapse: 'collapse', width: 'max-content', minWidth: '100%' }}>
                                <thead className="bg-gray-100 sticky top-0 z-10">
                                  <tr>
                                    {runResult.table.columns.map((col, idx) => (
                                      <th
                                        key={`col-header-${idx}-${col}`}
                                        style={{ width: colWidths[idx] || 200, minWidth: 100, position: 'relative', userSelect: 'none', boxSizing: 'border-box' }}
                                        className="border-b border-r border-gray-300 text-left text-sm font-semibold text-gray-700 cursor-pointer hover:bg-gray-200"
                                        onClick={() => handleColSort(idx)}
                                      >
                                        <span className="flex items-center gap-1 px-2 py-2 overflow-hidden">
                                          <span className="truncate">{translatedResultColumns[idx] || col}</span>
                                          {tableSortCol === idx && (
                                            <span className="flex-shrink-0 text-blue-500 text-xs">
                                              {tableSortDir === 'asc' ? '▲' : '▼'}
                                            </span>
                                          )}
                                        </span>
                                        <span
                                          onMouseDown={e => { e.preventDefault(); e.stopPropagation(); startColResize(idx, e.clientX); }}
                                          onClick={e => e.stopPropagation()}
                                          style={{ position: 'absolute', right: 0, top: '15%', bottom: '15%', width: 4, cursor: 'col-resize', borderRight: '2px solid #9ca3af' }}
                                        />
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {sortedTableData.length > 0 ? (
                                    sortedTableData.map((row, rowIdx) => (
                                      <tr key={rowIdx} className={rowIdx % 2 === 0 ? 'bg-white hover:bg-blue-50' : 'bg-gray-50 hover:bg-blue-50'}>
                                        {row.map((cell, cellIdx) => (
                                          <td key={cellIdx} style={{ width: colWidths[cellIdx] || 200, maxWidth: colWidths[cellIdx] || 200, overflow: 'hidden', textOverflow: 'ellipsis', boxSizing: 'border-box', whiteSpace: 'nowrap' }} className="px-2 py-2 border-b border-r border-gray-100 text-sm text-gray-700">
                                            {cell}
                                          </td>
                                        ))}
                                      </tr>
                                    ))
                                  ) : (
                                    <tr>
                                      <td colSpan={runResult.table.columns.length} className="text-center p-2 text-gray-400">No data available.</td>
                                    </tr>
                                  )}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center justify-center py-16 text-black-500">
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mb-3 text-black-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 10h18M3 14h18M10 4v16M6 4h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2z" />
                              </svg>
                              <p className="text-sm font-medium text-black-500">No table found</p>
                              <p className="text-xs mt-1 text-black-500">This prompt did not return any tabular data.</p>
                            </div>
                          )}
                        </div>
                      )}

                     {resultTab === 'charts' && (
                        <div className="charts-tab">
                          {(runResult?.charts ?? []).length > 0 ? (
                            <>

                              <div className="flex justify-end">
                                {/* <button
                                  onClick={() => setShowDownloadModal(true)}
                                  className="mb-4 px-4 py-2 bg-blue-500 text-white rounded-md"
                                >
                                  Download as PPTee
                                </button> */}
                                {showDownloadModal && (
                                  <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
                                    <div className="bg-white p-4 rounded-lg shadow-xl max-w-md w-full">
                                      <h3 className="text-lg font-bold text-blue-700 mb-2">Download Report Options</h3>
                                      <p className="font-bold text-sm mb-1">Charts Only:</p>
                                      <p className="text-sm mb-3">Please select the type of report you would like to download:</p>
                                      <div className="grid grid-cols-3 gap-2">
                                        <button
                                          onClick={() => {
                                            setShowDownloadModal(false);
                                            downloadPPT(false, 'limited');
                                          }}
                                          className="py-1.5 bg-blue-600 text-white rounded font-medium hover:bg-blue-700 transition-colors text-sm"
                                        >
                                          Download
                                        </button>
                                        <button
                                          onClick={() => {
                                            const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                            const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                            setEmailData(prev => ({
                                              ...prev,
                                              reportType: 'complete',
                                              tableOption: selectedOption
                                            }));
                                            setShowEmailModal(true);
                                          }}
                                          className="py-1.5 bg-green-600 text-white rounded font-medium hover:bg-green-700 transition-colors text-sm"
                                        >
                                          Send via Email
                                        </button>
                                        {/* <button
                                          onClick={() => {
                                            const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                            const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                            setWhatsappData(prev => ({
                                              ...prev,
                                              reportType: 'complete',
                                              tableOption: selectedOption
                                            }));
                                            setShowWhatsAppModal(true);
                                          }}
                                          className="py-1.5 bg-[#25D366] text-white rounded font-medium hover:bg-[#1ebe5d] transition-colors text-sm flex items-center justify-center gap-1"
                                        >
                                          <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                                        </button> */}
                                      </div>

                                      <div className="border-t border-gray-200 pt-3 mb-3">
                                        <p className="font-bold text-sm mb-1">Include table data in report:</p>

                                        <div className="space-y-1 mb-3">
                                          <div className="flex items-center">
                                            <input
                                              type="radio"
                                              id="limitedRows"
                                              name="tableRows"
                                              value="limited"
                                              defaultChecked
                                              className="mr-2"
                                            />
                                            <label htmlFor="limitedRows">First 20 rows only</label>
                                          </div>

                                          <div className="flex items-center">
                                            <input
                                              type="radio"
                                              id="allRows"
                                              name="tableRows"
                                              value="all"
                                              className="mr-2"
                                            />
                                            <label htmlFor="allRows">All table rows</label>
                                          </div>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2">
                                          <button
                                            onClick={() => {
                                              const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                              const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                              setShowDownloadModal(false);
                                              downloadPPT(true, selectedOption);
                                            }}
                                            className="py-1.5 bg-blue-600 text-white rounded font-medium hover:bg-blue-700 transition-colors text-sm"
                                          >
                                            Download
                                          </button>
                                          <button
                                            onClick={() => {
                                              const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                              const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                              setEmailData(prev => ({
                                                ...prev,
                                                reportType: 'complete',
                                                tableOption: selectedOption
                                              }));
                                              setShowEmailModal(true);
                                            }}
                                            className="py-1.5 bg-green-600 text-white rounded font-medium hover:bg-green-700 transition-colors text-sm"
                                          >
                                            Send via Email
                                          </button>
                                          {/* <button
                                            onClick={() => {
                                              const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                              const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                              setWhatsappData(prev => ({
                                                ...prev,
                                                reportType: 'complete',
                                                tableOption: selectedOption
                                              }));
                                              setShowWhatsAppModal(true);
                                            }}
                                            className="py-1.5 bg-[#25D366] text-white rounded font-medium hover:bg-[#1ebe5d] transition-colors text-sm flex items-center justify-center gap-1"
                                          >
                                            <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                                          </button> */}
                                        </div>
                                      </div>

                                      <button
                                        onClick={() => setShowDownloadModal(false)}
                                        className="w-full py-1.5 text-sm bg-gray-200 text-gray-800 rounded border border-gray-300"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {/* Email Modal */}
                                {showEmailModal && (
                                  <div
                                    className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center"
                                    style={{ zIndex: 9999 }}
                                  >
                                    <div className="bg-white p-3 rounded-lg shadow-xl max-w-sm w-full mx-4">
                                      <h3 className="text-base font-bold text-green-700 mb-1.5">Send Report via Email</h3>

                                      <div className="mb-2 p-1.5 bg-blue-50 border-l-4 border-blue-400 rounded">
                                        <p className="text-xs text-blue-800">
                                          <strong>Report Type:</strong> {emailData.reportType === 'charts-only' ? 'Charts Only' : 'Complete Report'}
                                          {emailData.reportType === 'complete' && (
                                            <><br /><strong>Table Data:</strong> {emailData.tableOption === 'all' ? 'All rows' : 'First 20 rows only'}</>
                                          )}
                                        </p>
                                      </div>

                                      <form className="space-y-2">
                                        <div>
                                          <label htmlFor="recipientEmail" className="block text-xs font-medium text-gray-700 mb-0.5">
                                            Recipient Email Address *
                                          </label>
                                          <input
                                            type="email"
                                            id="recipientEmail"
                                            value={emailData.email}
                                            onChange={(e) => setEmailData(prev => ({ ...prev, email: e.target.value }))}
                                            className="w-full px-2 py-1 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
                                            placeholder="recipient@example.com"
                                            required
                                          />
                                        </div>

                                        <div>
                                          <label htmlFor="emailSubject" className="block text-xs font-medium text-gray-700 mb-0.5">
                                            Subject
                                          </label>
                                          <input
                                            type="text"
                                            id="emailSubject"
                                            value={emailData.subject}
                                            onChange={(e) => setEmailData(prev => ({ ...prev, subject: e.target.value }))}
                                            className="w-full px-2 py-1 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
                                            placeholder="Data Analysis Report"
                                          />
                                        </div>

                                        <div>
                                          <label htmlFor="emailMessage" className="block text-xs font-medium text-gray-700 mb-0.5">
                                            Additional Message (Optional)
                                          </label>
                                          <textarea
                                            id="emailMessage"
                                            value={emailData.message}
                                            onChange={(e) => setEmailData(prev => ({ ...prev, message: e.target.value }))}
                                            rows={1}
                                            className="w-full px-2 py-1 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent resize-none"
                                            placeholder="Enter any additional message..."
                                          />
                                        </div>

                                        <div className="bg-yellow-50 border-l-4 border-yellow-400 p-1.5 rounded">
                                          <div className="flex">
                                            <div className="flex-shrink-0">
                                              <svg className="h-3.5 w-3.5 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                                                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                              </svg>
                                            </div>
                                            <div className="ml-1.5">
                                              <p className="text-[11px] leading-tight text-yellow-700">
                                                This will open your default email client. The report file will need to be manually attached.
                                              </p>
                                            </div>
                                          </div>
                                        </div>

                                        <div className="flex gap-2 pt-0.5">
                                          <button
                                            type="button"
                                            disabled={isSendingEmail}
                                            onClick={() => {
                                              if (!emailData.email) {
                                                toast.error('Please enter a recipient email address');
                                                return;
                                              }
                                              const includeTable = emailData.reportType === 'complete';
                                              const tableOption = emailData.tableOption || 'limited';
                                              sendViaEmail(includeTable, tableOption);
                                            }}
                                            className="flex-1 py-1.5 text-sm bg-green-600 text-white rounded font-medium hover:bg-green-700 transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                          >
                                            {isSendingEmail && (
                                              <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24" fill="none">
                                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                              </svg>
                                            )}
                                            {isSendingEmail ? 'Sending...' : 'Send Email'}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={isSendingEmail}
                                            onClick={() => {
                                              setShowEmailModal(false);
                                              setEmailData({ email: '', subject: '', message: '', tableOption: 'limited', reportType: '' });
                                            }}
                                            className="flex-1 py-1.5 text-sm bg-gray-200 text-gray-800 rounded border border-gray-300 hover:bg-gray-300 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      </form>
                                    </div>
                                  </div>
                                )}

                                {/* WhatsApp Modal */}
                                {showWhatsAppModal && (
                                  <div
                                    className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center"
                                    style={{ zIndex: 9999 }}
                                  >
                                    <div className="bg-white p-6 rounded-lg shadow-xl max-w-lg w-full mx-4">
                                      <h3 className="text-xl font-bold text-[#25D366] mb-4">Send Report via WhatsApp</h3>

                                      <div className="mb-4 p-3 bg-blue-50 border-l-4 border-blue-400 rounded">
                                        <p className="text-sm text-blue-800">
                                          <strong>Report Type:</strong> {whatsappData.reportType === 'charts-only' ? 'Charts Only' : 'Complete Report'}
                                          {whatsappData.reportType === 'complete' && (
                                            <><br /><strong>Table Data:</strong> {whatsappData.tableOption === 'all' ? 'All rows' : 'First 20 rows only'}</>
                                          )}
                                        </p>
                                      </div>

                                      <form className="space-y-4">
                                        <div>
                                          <label htmlFor="whatsappNumber" className="block text-sm font-medium text-gray-700 mb-1">
                                            Recipient WhatsApp Number *
                                          </label>
                                          <input
                                            type="tel"
                                            id="whatsappNumber"
                                            value={whatsappData.phoneNumber}
                                            onChange={(e) => setWhatsappData(prev => ({ ...prev, phoneNumber: e.target.value }))}
                                            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#25D366] focus:border-transparent"
                                            placeholder="+919876543210"
                                            required
                                          />
                                          <p className="mt-1 text-xs text-gray-400">Include the country code, e.g. +91 for India.</p>
                                        </div>

                                        <div>
                                          <label htmlFor="whatsappMessage" className="block text-sm font-medium text-gray-700 mb-1">
                                            Additional Message (Optional)
                                          </label>
                                          <textarea
                                            id="whatsappMessage"
                                            value={whatsappData.message}
                                            onChange={(e) => setWhatsappData(prev => ({ ...prev, message: e.target.value }))}
                                            rows={4}
                                            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#25D366] focus:border-transparent"
                                            placeholder="Enter any additional message..."
                                          />
                                        </div>

                                        <div className="bg-yellow-50 border-l-4 border-yellow-400 p-3 rounded">
                                          <div className="flex">
                                            <div className="flex-shrink-0">
                                              <svg className="h-5 w-5 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                                                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                              </svg>
                                            </div>
                                            <div className="ml-3">
                                              <p className="text-sm text-yellow-700">
                                                The report will be sent as a WhatsApp document attachment to this number via our WhatsApp Business integration.
                                              </p>
                                            </div>
                                          </div>
                                        </div>

                                        <div className="flex gap-3 pt-2">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (!whatsappData.phoneNumber) {
                                                toast.error('Please enter a recipient WhatsApp number');
                                                return;
                                              }
                                              const includeTable = whatsappData.reportType === 'complete';
                                              const tableOption = whatsappData.tableOption || 'limited';
                                              sendViaWhatsApp(includeTable, tableOption);
                                            }}
                                            className="flex-1 py-2 bg-[#25D366] text-white rounded font-medium hover:bg-[#1ebe5d] transition-colors"
                                          >
                                            Send WhatsApp
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setShowWhatsAppModal(false);
                                              setWhatsappData({ phoneNumber: '', message: '', tableOption: 'limited', reportType: '' });
                                            }}
                                            className="flex-1 py-2 bg-gray-200 text-gray-800 rounded border border-gray-300 hover:bg-gray-300 transition-colors"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      </form>
                                    </div>
                                  </div>
                                )}
                              </div>
                              {/* <p className="text-center">Charts will be displayed here.</p> */}

                              {/* Flex container for charts */}
                              <div className="mt-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                                {runResult.charts && runResult.charts.map((chart: ChartData, index: number) => renderResultChartCard(chart, index))}
                              </div>
                            </>
                          ) : (
                            // ✅ Empty state
                            <div className="flex flex-col items-center justify-center py-16 text-black-400">
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mb-3 text-black-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                              </svg>
                              <p className="text-sm font-medium text-black-500">No charts found</p>
                              <p className="text-xs mt-1 text-black-400">This prompt did not return any chart data.</p>
                            </div>
                          )}
                        </div>

                      )}



                      {/* Modal */}

                    </div>
                  </div>
                </div>
              </div>

              {/* Scroll to Top button — only after scrolling 200px */}
              {showTopBtn && (
                <button
                  onClick={() => {
                    const el = document.getElementById('result-modal-scroll');
                    if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="fixed bottom-6 right-6 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2 rounded-full shadow-lg z-[60] transition-all"
                >
                  ↑ Top
                </button>
              )}
            </div>
          </div>

        )}

        {/* Background work outside the skeleton-covered views: slim top progress bar instead of a full-screen spinner */}
        {isLoading && !isModalOpen && activeTab !== "prompts" && activeTab !== "repository" && (
          <div className="fixed top-0 left-0 right-0 h-1 z-[100] bg-blue-600 animate-pulse" />
        )}

        {activeTab === "tables" && (
          <div className="max-w-[1400px] mx-auto px-3 py-2 sm:py-4">
            {/* Header */}
            <div className="flex flex-col gap-2 mb-3 sm:flex-row sm:justify-between sm:items-center sm:mb-4">
              {/* Title + slot indicators */}
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-semibold text-gray-700">Data Sources</h2>
                {dataSources.length > 0 && (
                  <>
                    <span className="text-xs text-gray-400">
                      ({dataSources.length}/{dataSources[0]?.total_slots || 4} slots)
                    </span>
                    <div className="flex items-center gap-1">
                      {Array.from({ length: dataSources[0]?.total_slots || 4 }, (_, i) => {
                        const filled = dataSources.find(s => s.slot_number === i + 1);
                        return (
                          <div
                            key={i}
                            className={`w-5 h-1.5 rounded-full ${filled ? "bg-blue-500" : "bg-gray-200"}`}
                            title={filled ? `Slot ${i + 1}: ${filled.source_name}` : `Slot ${i + 1}: Empty`}
                          />
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* Action buttons */}
              <div className="flex gap-2 flex-wrap">
                <button
                  onClick={fetchDataSources}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-600 bg-white border-2 border-blue-600 rounded-lg hover:bg-blue-50 whitespace-nowrap"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  Refresh
                </button>
                <button
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                  onClick={() => !isViewer && handleViewTables()}
                  disabled={isViewer}
                >
                  + PG Table
                </button>
                {csvObjectEnabled && (
                  <button
                    className="px-4 py-2 bg-slate-900 hover:bg-black text-white font-semibold rounded-lg text-xs whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
                    onClick={() => !isViewer && handleOpenCsvUploadModal()}
                    disabled={isViewer}
                  >
                    + CSV-Object
                  </button>
                )}
              </div>
            </div>

            {/* Table container */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
              {dataSourcesLoading ? (
                <RowsSkeleton rows={4} cols={5} />
              ) : (
                <div className="overflow-x-auto w-full">
                  <table className="min-w-[560px] w-full divide-y divide-gray-100">
                    <thead className="bg-blue-600">
                      <tr>
                        <th className="px-3 py-3 text-left text-xs font-bold text-white uppercase w-12">Slot</th>
                        <th className="px-3 py-3 text-left text-xs font-bold text-white uppercase">Name</th>
                        <th className="px-3 py-3 text-left text-xs font-bold text-white uppercase hidden sm:table-cell">Description</th>
                        <th className="px-3 py-3 text-left text-xs font-bold text-white uppercase w-20">Type</th>
                        <th className="px-3 py-3 text-left text-xs font-bold text-white uppercase w-20">Status</th>
                        <th className="px-3 py-3 text-center text-xs font-bold text-white uppercase">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-100">

                      {/* Approved data sources */}
                      {dataSources.map((source) => {
                        const matchedRow = source.source_type === "csv"
                          ? rows.find(r => String(r.id) === String(source.data_management_table_id))
                          : null;
                        const isExpanded = isDropdownOpenn === String(source.id);

                        return (
                          <React.Fragment key={`source-${source.id}`}>
                            <tr className="hover:bg-gray-50">
                              <td className="px-3 py-3">
                                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-blue-100 text-blue-700 text-xs font-bold">
                                  {source.slot_number}
                                </span>
                              </td>
                              <td className="px-3 py-3 text-sm font-medium text-gray-800 max-w-[140px] truncate" title={source.source_name}>
                                {source.source_name}
                              </td>
                              <td className="px-3 py-3 text-sm text-gray-600 max-w-[160px] truncate hidden sm:table-cell" title={source.description}>
                                {source.description || "—"}
                              </td>
                              <td className="px-3 py-3">
                                <span className={`inline-block px-2.5 py-0.5 text-xs font-semibold rounded-full whitespace-nowrap ${source.source_type === "table_data"
                                  ? "bg-purple-100 text-purple-700"
                                  : "bg-green-100 text-green-700"
                                  }`}>
                                  {source.source_type_display}
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-green-100 text-green-700">
                                  Active
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <div className="flex justify-center items-center gap-2 flex-wrap">
                                  {source.source_type === "csv" && matchedRow && (
                                    <button
                                      onClick={() => !isViewer && handleOpenUploadModal(matchedRow.id)}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 disabled:opacity-40 disabled:cursor-not-allowed"
                                      title="Upload File"
                                      disabled={isViewer}
                                    >
                                      <FaFileUpload size={12} /> Upload
                                    </button>
                                  )}
                                  {source.source_type === "csv" && matchedRow && (
                                    <button
                                      onClick={() => !isViewer && handleEdit(matchedRow)}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-blue-50 text-blue-600 border border-blue-200 hover:bg-blue-100 disabled:opacity-40 disabled:cursor-not-allowed"
                                      title="Edit"
                                      disabled={isViewer}
                                    >
                                      <FaPen size={11} /> Edit
                                    </button>
                                  )}
                                  <button
                                    onClick={() => !isViewer && setDeleteDataSourceConfirm({ isOpen: true, source })}
                                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed"
                                    title="Delete"
                                    disabled={isViewer}
                                  >
                                    <FaTrash size={11} /> Delete
                                  </button>
                                  {source.source_type === "csv" && matchedRow && (
                                    <button
                                      onClick={() => toggleDropdowns(String(source.id))}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-white text-gray-800 border border-gray-200 hover:bg-gray-50"
                                      title={isExpanded ? "Collapse" : "View Files"}
                                    >
                                      {isExpanded ? <FaCaretUp size={12} /> : <FaCaretDown size={12} />} Files
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>

                            {/* Expanded files for approved source */}
                            {isExpanded && matchedRow && (
                              <tr>
                                <td colSpan={6} className="px-0 py-0 bg-gray-50">
                                  <div className="px-4 py-3">
                                    <p className="text-xs font-semibold text-gray-500 uppercase mb-2">Uploaded Files</p>
                                    <div className="overflow-x-auto">
                                      <table className="min-w-full divide-y divide-gray-200 text-xs">
                                        <thead className="bg-gray-100">
                                          <tr>
                                            <th className="px-3 py-2 text-left text-xs font-medium text-gray-600 uppercase">File Name</th>
                                            <th className="px-3 py-2 text-left text-xs font-medium text-gray-600 uppercase">Created On</th>
                                          </tr>
                                        </thead>
                                        <tbody className="bg-white divide-y divide-gray-200">
                                          {matchedRow.files && matchedRow.files.length > 0 ? (
                                            matchedRow.files.map((file) => (
                                              <tr key={file.id} className="hover:bg-gray-50">
                                                <td className="px-3 py-2 text-gray-700 max-w-[150px] truncate">{file.filename}</td>
                                                <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{new Date(file.created_at).toLocaleDateString()}</td>
                                              </tr>
                                            ))
                                          ) : (
                                            <tr>
                                              <td colSpan={2} className="px-3 py-3 text-center text-gray-400 text-xs">
                                                No files uploaded yet
                                              </td>
                                            </tr>
                                          )}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}

                      {/* Pending / unapproved info-objects */}
                      {rows
                        .filter(row => {
                          if (row.approval_status && row.approval_status !== 'pending') return false;
                          const alreadyLinked = dataSources.some(
                            s => String(s.data_management_table_id) === String(row.id)
                          );
                          return !alreadyLinked;
                        })
                        .map((row) => {
                          const isExpanded = isDropdownOpenn === String(row.id);
                          return (
                            <React.Fragment key={`pending-${row.id}`}>
                              <tr className="hover:bg-yellow-50 bg-yellow-25">
                                <td className="px-3 py-3">
                                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-yellow-100 text-yellow-700 text-xs font-bold">
                                    —
                                  </span>
                                </td>
                                <td className="px-3 py-3 text-sm font-medium text-gray-800 max-w-[140px] truncate" title={row.table_name}>
                                  {row.table_name}
                                </td>
                                <td className="px-3 py-3 text-sm text-gray-600 max-w-[160px] truncate hidden sm:table-cell" title={row.table_description}>
                                  {row.table_description}
                                </td>
                                <td className="px-3 py-3">
                                  <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-green-100 text-green-700">
                                    CSV
                                  </span>
                                </td>
                                <td className="px-3 py-3">
                                  <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-yellow-100 text-yellow-700">
                                    Pending
                                  </span>
                                </td>
                                <td className="px-3 py-3">
                                  <div className="flex justify-center items-center gap-2 flex-wrap">
                                    <button
                                      onClick={() => !isViewer && handleOpenUploadModal(row.id)}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 disabled:opacity-40 disabled:cursor-not-allowed"
                                      title="Upload File"
                                      disabled={isViewer}
                                    >
                                      <FaFileUpload size={12} /> Upload
                                    </button>
                                    <button
                                      onClick={() => !isViewer && handleEdit(row)}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-blue-50 text-blue-600 border border-blue-200 hover:bg-blue-100 disabled:opacity-40 disabled:cursor-not-allowed"
                                      title="Edit"
                                      disabled={isViewer}
                                    >
                                      <FaPen size={11} /> Edit
                                    </button>
                                    <button
                                      onClick={() => !isViewer && handleDeletes(row)}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 disabled:opacity-40 disabled:cursor-not-allowed"
                                      title="Delete"
                                      disabled={isViewer}
                                    >
                                      <FaTrash size={11} /> Delete
                                    </button>
                                    <button
                                      onClick={() => toggleDropdowns(String(row.id))}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full bg-white text-gray-800 border border-gray-200 hover:bg-gray-50"
                                      title={isExpanded ? "Collapse" : "View Files"}
                                    >
                                      {isExpanded ? <FaCaretUp size={12} /> : <FaCaretDown size={12} />} Files
                                    </button>
                                  </div>
                                </td>
                              </tr>

                              {/* Expanded files for pending */}
                              {isExpanded && (
                                <tr>
                                  <td colSpan={6} className="px-0 py-0 bg-gray-50">
                                    <div className="px-4 py-3">
                                      <p className="text-xs font-semibold text-gray-500 uppercase mb-2">Uploaded Files</p>
                                      <div className="overflow-x-auto">
                                        <table className="min-w-full divide-y divide-gray-200 text-xs">
                                          <thead className="bg-gray-100">
                                            <tr>
                                              <th className="px-3 py-2 text-left text-xs font-medium text-gray-600 uppercase">File Name</th>
                                              <th className="px-3 py-2 text-left text-xs font-medium text-gray-600 uppercase">Created On</th>
                                            </tr>
                                          </thead>
                                          <tbody className="bg-white divide-y divide-gray-200">
                                            {row.files && row.files.length > 0 ? (
                                              row.files.map((file) => (
                                                <tr key={file.id} className="hover:bg-gray-50">
                                                  <td className="px-3 py-2 text-gray-700 max-w-[150px] truncate">{file.filename}</td>
                                                  <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{new Date(file.created_at).toLocaleDateString()}</td>
                                                </tr>
                                              ))
                                            ) : (
                                              <tr>
                                                <td colSpan={2} className="px-3 py-3 text-center text-gray-400 text-xs">
                                                  No files uploaded yet. Click Upload above.
                                                </td>
                                              </tr>
                                            )}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}

                      {/* Empty state */}
                      {dataSources.length === 0 && rows.filter(r => !r.approval_status || r.approval_status === 'pending').length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-xs text-gray-500">
                            No data sources yet. Use "+ PG Table" or "+ CSV-Object" to add.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* ── Delete Data Source Modal ── */}
            {deleteDataSourceConfirm.isOpen && deleteDataSourceConfirm.source && (
              <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 px-4">
                <div className="bg-white rounded-lg p-5 w-full max-w-md shadow-xl">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-base font-semibold text-gray-800">Delete Data Source</h3>
                    <button
                      onClick={() => setDeleteDataSourceConfirm({ isOpen: false, source: null })}
                      className="text-gray-400 hover:text-gray-600"
                    >
                      <FaTimes />
                    </button>
                  </div>
                  <div className="mb-4 p-3 bg-red-50 border border-red-100 rounded-md">
                    <p className="text-sm text-gray-700 mb-1">You are about to delete:</p>
                    <p className="font-semibold text-gray-900 text-sm">{deleteDataSourceConfirm.source.source_name}</p>
                    <p className="text-xs text-gray-500 mt-1">
                      Slot {deleteDataSourceConfirm.source.slot_number} · {deleteDataSourceConfirm.source.source_type_display}
                      {deleteDataSourceConfirm.source.pg_table_name && ` · ${deleteDataSourceConfirm.source.pg_table_name}`}
                    </p>
                  </div>
                  <p className="text-xs text-red-600 mb-5">
                    ⚠️ This also deletes associated AI documentation. This action cannot be undone.
                  </p>
                  <div className="flex justify-end gap-3">
                    <button
                      onClick={() => setDeleteDataSourceConfirm({ isOpen: false, source: null })}
                      className="px-3 py-2 border border-gray-300 rounded-md text-xs text-gray-700 hover:bg-gray-50"
                      disabled={isDeletingDataSource}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleDeleteDataSource}
                      disabled={isDeletingDataSource}
                      className="px-3 py-2 bg-red-600 hover:bg-red-700 text-white rounded-md text-xs font-medium flex items-center gap-2"
                    >
                      {isDeletingDataSource ? (
                        <>
                          <svg className="animate-spin h-3.5 w-3.5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                          </svg>
                          Deleting...
                        </>
                      ) : (
                        <><FaTrash size={11} /> Delete</>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── Delete Info-Object Confirmation Modal ── */}
            {deleteConfirmation.isOpen && (
              <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 px-4">
                <div className="bg-white rounded-lg p-5 w-full max-w-md shadow-xl">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-base font-semibold">Confirm Deletion</h3>
                    <button
                      onClick={cancelDelete}
                      className="text-gray-500 hover:text-gray-700"
                      disabled={isDeletingInfoObject}
                    >
                      <FaTimes />
                    </button>
                  </div>
                  <p className="text-sm mb-6">
                    Are you sure you want to delete the Info-Object "
                    <span className="font-semibold">{deleteConfirmation.rowToDelete?.table_name}</span>"?
                    This action cannot be undone.
                  </p>
                  <div className="flex justify-end gap-3">
                    <button
                      onClick={cancelDelete}
                      disabled={isDeletingInfoObject}
                      className="px-3 py-2 border border-gray-300 rounded-md text-xs hover:bg-gray-50 disabled:bg-gray-100 disabled:cursor-not-allowed"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={confirmDelete}
                      disabled={isDeletingInfoObject}
                      className="px-3 py-2 bg-red-600 text-white rounded-md text-xs hover:bg-red-700 disabled:bg-red-300 disabled:cursor-not-allowed flex items-center gap-2"
                    >
                      {isDeletingInfoObject ? (
                        <>
                          <svg className="animate-spin h-3.5 w-3.5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                          </svg>
                          Deleting...
                        </>
                      ) : 'Delete'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── View PG Tables Modal ── */}
            {isViewTablesModalOpen && (
              <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 px-3">
                <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl mx-auto flex flex-col max-h-[90vh]">
                  {/* Header */}
                  <div className="flex justify-between items-start px-4 py-3 border-b flex-shrink-0">
                    <div>
                      <h3 className="text-base font-semibold text-gray-800">PostgreSQL Tables</h3>
                      {pgDbInfo && (
                        <p className="text-xs text-gray-500 mt-0.5">
                          DB: <span className="font-medium">{pgDbInfo.database_name}</span>
                          &nbsp;·&nbsp;
                          <span className="font-medium">{pgDbInfo.table_count}</span> tables
                          &nbsp;·&nbsp;
                          <span className="text-blue-600 font-medium">Click +Add to Insert</span>
                        </p>
                      )}
                    </div>
                    <button onClick={() => setIsViewTablesModalOpen(false)} className="text-gray-400 hover:text-gray-600 ml-2">
                      <FaTimes size={16} />
                    </button>
                  </div>

                  {/* Body */}
                  <div className="p-3 overflow-y-auto flex-1">
                    {pgTablesLoading ? (
                      <RowsSkeleton rows={5} cols={3} />
                    ) : pgTables.length === 0 ? (
                      <p className="text-center text-gray-500 text-sm py-8">No tables found in this database.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="min-w-[420px] w-full divide-y divide-gray-200 text-xs">
                          <thead className="bg-gray-50">
                            <tr>
                              <th className="px-3 py-2 text-left text-xs font-medium text-gray-600 uppercase">#</th>
                              <th className="px-3 py-2 text-left text-xs font-medium text-gray-600 uppercase">Table Name</th>
                              <th className="px-3 py-2 text-left text-xs font-medium text-gray-600 uppercase hidden sm:table-cell">Size</th>
                              <th className="px-3 py-2 text-center text-xs font-medium text-gray-600 uppercase">Action</th>
                            </tr>
                          </thead>
                          <tbody className="bg-white divide-y divide-gray-200">
                            {pgTables.map((table, index) => (
                              <tr key={table.table_name} className="hover:bg-blue-50 transition-colors">
                                <td className="px-3 py-2 text-gray-400">{index + 1}</td>
                                <td className="px-3 py-2 font-medium text-gray-800 max-w-[420px] truncate" title={table.table_name}>{table.table_name}</td>
                                <td className="px-3 py-2 text-gray-600 hidden sm:table-cell">{table.size}</td>
                                <td className="px-3 py-2 text-center">
                                  <button
                                    onClick={() => {
                                      setSelectedPgTable(table);
                                      setAddDataSourceForm({
                                        source_name: table.table_name,
                                        description: "",
                                        row_limit: 500000,
                                      });
                                      setShowAddDataSourceModal(true);
                                    }}
                                    className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-md transition-colors"
                                  >
                                    + Add
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="flex justify-end px-4 py-3 border-t flex-shrink-0">
                    <button
                      onClick={() => setIsViewTablesModalOpen(false)}
                      className="px-3 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md text-xs"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── Add as Data Source Modal ── */}
            {showAddDataSourceModal && selectedPgTable && (
              <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-[60] px-3">
                <div className="bg-white rounded-lg shadow-xl w-full max-w-md mx-auto">
                  {/* Header */}
                  <div className="flex justify-between items-center px-4 py-3 border-b">
                    <h3 className="text-base font-semibold text-gray-800">Add as Data Source</h3>
                    <button
                      onClick={() => {
                        setShowAddDataSourceModal(false);
                        setSelectedPgTable(null);
                      }}
                      className="text-gray-400 hover:text-gray-600"
                    >
                      <FaTimes size={16} />
                    </button>
                  </div>

                  {/* Form */}
                  <div className="px-4 py-4 space-y-3">
                    {/* Selected Table (read-only) */}
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        Selected Table <span className="text-red-500">*</span>
                      </label>
                      <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-200 rounded-md flex-wrap">
                        <span className="text-blue-700 font-medium text-xs">{selectedPgTable.table_name}</span>
                        <span className="text-xs text-gray-500">
                          ({selectedPgTable.row_count.toLocaleString()} rows · {selectedPgTable.column_count} cols · {selectedPgTable.size})
                        </span>
                      </div>
                    </div>

                    {/* Source Name */}
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        Source Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={addDataSourceForm.source_name}
                        onChange={(e) => setAddDataSourceForm(prev => ({ ...prev, source_name: e.target.value }))}
                        placeholder="e.g. ledger_data"
                        className="w-full px-3 py-2 border border-gray-300 rounded-md text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    {/* Description */}
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">
                        Description <span className="text-red-500">*</span>
                      </label>
                      <textarea
                        value={addDataSourceForm.description}
                        onChange={(e) => setAddDataSourceForm(prev => ({ ...prev, description: e.target.value }))}
                        placeholder="e.g. Ledger transactions for financial analysis"
                        rows={3}
                        className="w-full px-3 py-2 border border-gray-300 rounded-md text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="flex justify-end gap-2 px-4 py-3 border-t">
                    <button
                      onClick={() => {
                        setShowAddDataSourceModal(false);
                        setSelectedPgTable(null);
                      }}
                      className="px-3 py-2 border border-gray-300 rounded-md text-xs text-gray-700 hover:bg-gray-50"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleAddPgTableAsDataSource}
                      disabled={isAddingDataSource || !addDataSourceForm.source_name || !addDataSourceForm.description}
                      className={`px-3 py-2 rounded-md text-xs text-white font-medium transition-colors ${isAddingDataSource || !addDataSourceForm.source_name || !addDataSourceForm.description
                        ? "bg-blue-300 cursor-not-allowed"
                        : "bg-blue-600 hover:bg-blue-700"
                        }`}
                    >
                      {isAddingDataSource ? (
                        <span className="flex items-center gap-1.5">
                          <svg className="animate-spin h-3.5 w-3.5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                          </svg>
                          Adding...
                        </span>
                      ) : "Add Data Source"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── Upload Files Modal ── */}
            {isUploadModalOpen && (
              <div className="fixed inset-0 bg-gray-600 bg-opacity-50 flex items-center justify-center z-50 px-3">
                <div className="bg-white rounded-lg shadow-lg w-full max-w-sm p-4">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-base font-semibold">Upload Files</h3>
                    <button onClick={handleCloseUploadModal} className="text-gray-400 hover:text-gray-500">
                      <FaTimes />
                    </button>
                  </div>

                  <form onSubmit={handleSubmitMultipleFiles} className="space-y-4">
                    <div>
                      <label className="block text-gray-700 text-xs font-bold mb-1.5" htmlFor="datePicker">
                        Select Date:
                      </label>
                      <input
                        type="date"
                        id="datePicker"
                        name="date"
                        value={selectedDate}
                        onChange={handleDateChange}
                        className="border rounded w-full py-2 px-3 text-gray-700 text-xs focus:outline-none focus:ring-2 focus:ring-blue-400"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-gray-700 text-xs font-bold mb-1.5">
                        Select Files (Multiple):
                      </label>
                      <div className="border-2 border-dashed border-gray-300 rounded-lg p-4 text-center cursor-pointer hover:border-blue-500 transition-colors">
                        <input
                          id="fileInput"
                          name="files"
                          type="file"
                          multiple
                          onChange={handleMultipleFileSelect}
                          className="hidden"
                          accept=".csv,.xlsx,.xls"
                        />
                        <label htmlFor="fileInput" className="cursor-pointer">
                          <FaUpload className="text-gray-500 mx-auto mb-2" size={20} />
                          <p className="text-xs text-gray-600 mb-1">
                            {selectedFiles.length > 0
                              ? `${selectedFiles.length} file(s) selected`
                              : 'Click or drag files to upload'}
                          </p>
                          {selectedFiles.length > 0 && (
                            <div className="mt-2 text-xs text-left max-h-24 overflow-y-auto">
                              {selectedFiles.map((file, index) => (
                                <div key={index} className="text-blue-600 truncate">• {file.name}</div>
                              ))}
                            </div>
                          )}
                        </label>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleCloseUploadModal}
                        className="px-3 py-2 border border-gray-300 rounded-md text-xs hover:bg-gray-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isUploading || selectedFiles.length === 0}
                        className={`px-3 py-2 bg-blue-500 text-white rounded-md text-xs hover:bg-blue-600 focus:outline-none ${isUploading || selectedFiles.length === 0 ? 'opacity-75 cursor-not-allowed' : ''
                          }`}
                      >
                        {isUploading ? (
                          <span className="flex items-center gap-1.5">
                            <svg className="animate-spin h-3.5 w-3.5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                            </svg>
                            Uploading...
                          </span>
                        ) : `Upload${selectedFiles.length > 0 ? ` (${selectedFiles.length})` : ''}`}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* ── Create / Edit Info-Object Modal ── */}
            {isModallOpen && (
              <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 px-3">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
                  {/* Header */}
                  <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                    <div>
                      <h3 className="text-base font-bold text-gray-800">
                        {editRow ? 'Edit Info-Object' : 'Upload Data Source'}
                      </h3>
                      <p className="text-xs text-gray-400 mt-0.5">
                        {editRow ? 'Update name and description' : 'Upload a CSV file to create a new data source'}
                      </p>
                    </div>
                    <button onClick={handleeCloseModal} className="text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-100">
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  </div>

                  {editRow ? (
                    /* Edit mode — keep existing simple form */
                    <form onSubmit={handleSubmit} className="px-6 py-4 space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Name</label>
                        <input type="text" name="tableName" value={formData.tableName} onChange={handleChange} required disabled={isSavingInfoObject}
                          className="border border-gray-200 rounded-lg w-full py-2 px-3 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-gray-50" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">Description</label>
                        <input type="text" name="tableDescription" value={formData.tableDescription} onChange={handleChange} disabled={isSavingInfoObject}
                          className="border border-gray-200 rounded-lg w-full py-2 px-3 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-gray-50" />
                      </div>
                      <div className="flex gap-2 pt-2">
                        <button type="submit" disabled={isSavingInfoObject}
                          className={`flex-1 text-white text-xs font-bold py-2 px-4 rounded-lg focus:outline-none flex items-center justify-center gap-2 ${isSavingInfoObject ? 'bg-blue-300 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700'}`}>
                          {isSavingInfoObject ? 'Updating...' : 'Update'}
                        </button>
                        <button type="button" onClick={handleeCloseModal} disabled={isSavingInfoObject}
                          className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold py-2 px-4 rounded-lg focus:outline-none">
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    /* Create mode — unified CSV upload */
                    <div className="px-6 py-4 space-y-3 max-h-[70vh] overflow-y-auto">
                      {/* CSV File upload */}
                      <div>
                        <label className="block text-xs font-semibold text-gray-600 mb-1">CSV File <span className="text-red-500">*</span></label>
                        <label className={`flex items-center gap-3 border-2 border-dashed rounded-xl px-4 py-3 cursor-pointer transition-colors ${infoObjFile ? 'border-green-400 bg-green-50' : 'border-gray-200 hover:border-blue-400 hover:bg-blue-50'}`}>
                          <svg className={`w-5 h-5 flex-shrink-0 ${infoObjFile ? 'text-green-500' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                          </svg>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-gray-700 truncate">{infoObjFile ? infoObjFile.name : 'Click to choose CSV file'}</p>
                            <p className="text-[10px] text-gray-400">{infoObjFile ? `${(infoObjFile.size / 1024).toFixed(1)} KB` : 'Only .csv files supported'}</p>
                          </div>
                          <input type="file" accept=".csv" className="hidden" onChange={e => setInfoObjFile(e.target.files?.[0] ?? null)} />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-gray-600 mb-1">Source Name <span className="text-red-500">*</span></label>
                          <input
                            type="text"
                            value={infoObjForm.source_name}
                            onChange={e => setInfoObjForm(p => ({ ...p, source_name: e.target.value, table_name: e.target.value }))}
                            placeholder="e.g. Sales Report Jan"
                            className="border border-gray-200 rounded-lg w-full py-2 px-3 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-gray-600 mb-1">Month / Year <span className="text-red-500">*</span></label>
                          <input
                            type="month"
                            value={infoObjForm.month_year
                              ? (() => { const [m, y] = infoObjForm.month_year.split('/'); return y && m ? `${y}-${m.padStart(2,'0')}` : ''; })()
                              : ''}
                            onChange={e => {
                              const [y, m] = (e.target.value || '').split('-');
                              setInfoObjForm(p => ({ ...p, month_year: y && m ? `${m}/${y}` : '' }));
                            }}
                            className="border border-gray-200 rounded-lg w-full py-2 px-3 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
                          />
                        </div>
                      </div>

                      <div className="flex gap-2 pt-2">
                        <button onClick={handleCreateInfoObject} disabled={isCreatingInfoObj}
                          className={`flex-1 text-white text-xs font-bold py-2.5 px-4 rounded-lg flex items-center justify-center gap-2 ${isCreatingInfoObj ? 'bg-green-300 cursor-not-allowed' : 'bg-green-600 hover:bg-green-700'}`}>
                          {isCreatingInfoObj ? (
                            <><svg className="animate-spin h-3.5 w-3.5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" /></svg> Uploading...</>
                          ) : 'Upload & Create'}
                        </button>
                        <button onClick={handleeCloseModal} disabled={isCreatingInfoObj}
                          className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold py-2.5 px-4 rounded-lg">
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── CSV-Object step 1: pick a file; Upload runs upload-csv-url + PUT to GCS ── */}
            {isCsvUploadModalOpen && (
              <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 px-3">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
                  <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                    <div>
                      <h3 className="text-base font-bold text-gray-800">Upload CSV</h3>
                      <p className="text-xs text-gray-400 mt-0.5">Pick a file — you&apos;ll fill in details next</p>
                    </div>
                    <button onClick={handleCloseCsvUploadModal} className="text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-100">
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  </div>

                  <div className="px-6 py-4 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Select File:</label>
                      <div className={`border-2 border-dashed rounded-lg p-4 text-center transition-colors ${isUploadingCsv ? 'border-gray-200' : 'border-gray-300 hover:border-blue-500 cursor-pointer'}`}>
                        <input
                          id="csvUploadFileInput"
                          type="file"
                          onChange={handleSelectCsvUploadFile}
                          className="hidden"
                          accept=".csv"
                          disabled={isUploadingCsv}
                        />
                        <label htmlFor="csvUploadFileInput" className={isUploadingCsv ? 'cursor-not-allowed' : 'cursor-pointer'}>
                          {isUploadingCsv ? (
                            <svg className="animate-spin h-5 w-5 text-blue-500 mx-auto mb-2" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                            </svg>
                          ) : (
                            <FaUpload className="text-gray-500 mx-auto mb-2" size={18} />
                          )}
                          <p className="text-xs text-gray-600">
                            {isUploadingCsv ? `Uploading ${csvUploadFile?.name}…` : 'Click to choose a file'}
                          </p>
                        </label>
                      </div>
                      <p className="mt-1.5 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">CSV files only.</p>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Filename:</label>
                      <div className="border border-gray-200 rounded-lg w-full py-2 px-3 text-xs bg-gray-50 truncate">
                        {csvUploadFile ? <span className="text-blue-600">{csvUploadFile.name}</span> : <span className="text-gray-400">No file selected yet</span>}
                      </div>
                    </div>
                    <div className="flex gap-2 pt-2">
                      <button type="button" onClick={handleUploadCsv} disabled={!csvUploadFile || isUploadingCsv}
                        className={`flex-1 text-white text-xs font-bold py-2 px-4 rounded-lg focus:outline-none flex items-center justify-center gap-2 ${!csvUploadFile || isUploadingCsv ? 'bg-blue-300 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700'}`}>
                        {isUploadingCsv ? 'Uploading...' : 'Upload'}
                      </button>
                      <button type="button" onClick={handleCloseCsvUploadModal} disabled={isUploadingCsv}
                        className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold py-2 px-4 rounded-lg focus:outline-none">
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ── CSV-Object step 3: details; Upload runs confirm-csv-upload ── */}
            {isCsvApproveModalOpen && stagedCsvUpload && (
              <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 px-3">
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
                  <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                    <div>
                      <h3 className="text-base font-bold text-gray-800">Approve CSV Upload</h3>
                      <p className="text-xs text-gray-400 mt-0.5">Fill in the details to finish</p>
                    </div>
                    <button onClick={handleCloseCsvApproveModal} className="text-gray-400 hover:text-gray-600 p-1 rounded-full hover:bg-gray-100">
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  </div>

                  <form onSubmit={handleConfirmCsvUpload} className="px-6 py-4 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Filename</label>
                      <div className="border border-gray-200 rounded-lg w-full py-2 px-3 text-xs bg-gray-50 truncate text-gray-500">
                        {stagedCsvUpload.filename}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Month</label>
                      <div className="border border-gray-200 rounded-lg w-full py-2 px-3 text-xs bg-gray-50 truncate text-gray-500">
                        {approveMonthYear
                          ? new Date(`${approveMonthYear}T00:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1">Table Description (optional)</label>
                      <input type="text" value={approveTableDescription} onChange={(e) => setApproveTableDescription(e.target.value)} disabled={isApprovingCsv}
                        placeholder="Describe this table"
                        className="border border-gray-200 rounded-lg w-full py-2 px-3 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:bg-gray-50" />
                    </div>
                    <div className="flex gap-2 pt-2">
                      <button type="submit" disabled={isApprovingCsv}
                        className={`flex-1 text-white text-xs font-bold py-2 px-4 rounded-lg focus:outline-none flex items-center justify-center gap-2 ${isApprovingCsv ? 'bg-blue-300 cursor-not-allowed' : 'bg-blue-600 hover:bg-blue-700'}`}>
                        {isApprovingCsv ? 'Uploading...' : 'Upload'}
                      </button>
                      <button type="button" onClick={handleCloseCsvApproveModal} disabled={isApprovingCsv}
                        className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold py-2 px-4 rounded-lg focus:outline-none">
                        Cancel
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}


        {activeTab === "documentation" && (
          <div className="w-full">
            <div className="max-w-[1400px] mx-auto px-3 py-4">

              {/* Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-5">
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 px-5 py-4">
                  <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Total Sources</p>
                  <p className="text-3xl font-bold text-blue-600 mt-1">{data.length}</p>
                </div>
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 px-5 py-4">
                  <p className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Total Columns</p>
                  <p className="text-3xl font-bold text-green-600 mt-1">
                    {data.reduce((acc, src) => acc + (src.columns?.length || 0), 0)}
                  </p>
                </div>
              </div>

              {/* AI Documentation Table */}
              <div className="bg-white rounded-xl shadow-sm overflow-hidden border border-gray-200 mb-4">

                {/* Table Header */}
                <div className="px-5 py-3 flex items-center justify-between">
                  <h3 className="text-base font-semibold text-slate-800">AI Documentation</h3>
                  <button
                    onClick={fetchData}
                    className="text-sm font-medium text-blue-600 hover:text-blue-800 flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="min-w-full">
                    <thead className="bg-blue-500">
                      <tr>
                        <th className="w-10 px-4 py-3"></th>
                        <th className="px-4 py-3 text-left text-sm font-bold text-white uppercase tracking-wide whitespace-nowrap">Source Name</th>
                        <th className="px-4 py-3 text-left text-sm font-bold text-white uppercase tracking-wide whitespace-nowrap">Type</th>
                        <th className="px-4 py-3 text-left text-sm font-bold text-white uppercase tracking-wide whitespace-nowrap">Columns</th>
                        <th className="px-4 py-3 text-center text-sm font-bold text-white uppercase tracking-wide whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-100">
                      {docLoading && data.length === 0 ? (
                        <tr><td colSpan={5} className="p-0"><RowsSkeleton rows={4} cols={4} /></td></tr>
                      ) : data.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-10 text-center">
                            <p className="text-slate-400 text-sm">No data available for this board.</p>
                          </td>
                        </tr>
                      ) : (
                        data.map((source) => {
                          const isExpanded = expandedRow === source.id;
                          return (
                            <React.Fragment key={source.id}>
                              <tr className={`transition-colors ${isExpanded ? "bg-blue-50/60" : "hover:bg-gray-50"}`}>
                                {/* Status dot */}
                                <td className="px-4 py-3 text-center">
                                  <div className="w-2.5 h-2.5 rounded-full bg-green-500 mx-auto"></div>
                                </td>

                                {/* Source name */}
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center flex-shrink-0">
                                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4" />
                                      </svg>
                                    </div>
                                    <p className="text-base font-semibold text-slate-800 whitespace-nowrap">{source.source_name}</p>
                                  </div>
                                </td>

                                {/* Type badge */}
                                <td className="px-4 py-3">
                                  <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-semibold whitespace-nowrap ${source.source_type === "table_data"
                                    ? "bg-purple-100 text-purple-700"
                                    : "bg-green-100 text-green-700"
                                    }`}>
                                    {source.source_type === "table_data" ? "Table" : source.source_type}
                                  </span>
                                </td>

                                {/* Column count */}
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <span className="text-base text-blue-600">
                                    <span className="font-semibold">{source.columns?.length || 0}</span> cols
                                  </span>
                                </td>

                                {/* Expand button */}
                                <td className="px-4 py-3 text-center">
                                  <button
                                    onClick={() => setExpandedRow(isExpanded ? null : source.id)}
                                    className={`inline-flex items-center gap-1 px-5 py-2 rounded-full text-sm font-semibold whitespace-nowrap border transition-colors ${isExpanded
                                      ? "bg-blue-50 text-blue-700 border-blue-300 hover:bg-blue-100"
                                      : "bg-white text-blue-600 border-blue-300 hover:bg-blue-50"
                                      }`}
                                  >
                                    {isExpanded
                                      ? <><MdArrowDropUp size={18} /> Collapse</>
                                      : <><MdArrowDropDown size={18} /> View Columns</>}
                                  </button>
                                </td>
                              </tr>

                              {/* Expanded columns */}
                              {isExpanded && (
                                <tr className="bg-blue-50/40">
                                  <td colSpan={5} className="px-0 py-0">
                                    <div className="px-6 py-5">
                                      <div className="flex items-center justify-between mb-4">
                                        <h4 className="text-base font-semibold text-slate-800">
                                          Column Documentation — {source.source_name}
                                        </h4>
                                        <span className="text-sm text-slate-500 bg-white px-3 py-1 rounded-full border border-gray-200">
                                          {source.columns?.length || 0} columns
                                        </span>
                                      </div>

                                      <div className="rounded-xl overflow-hidden border border-gray-200 shadow-sm">
                                        <table className="min-w-full bg-white">
                                          <thead>
                                            <tr className="bg-blue-500">
                                              <th className="px-4 py-3 text-left text-sm font-bold text-white uppercase w-12">#</th>
                                              <th className="px-4 py-3 text-left text-sm font-bold text-white uppercase w-64 whitespace-nowrap">Column Name</th>
                                              <th className="px-4 py-3 text-left text-sm font-bold text-white uppercase">Description</th>
                                              <th className="px-4 py-3 text-center text-sm font-bold text-white uppercase w-32">Edit</th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-gray-100">
                                            {source.columns && source.columns.length > 0 ? (
                                              source.columns.map((col: DocumentationColumn, colIdx: number) => {
                                                const isEditingCol =
                                                  editRowId === source.id &&
                                                  editRowKey === col.column_name;
                                                return (
                                                  <tr key={colIdx} className="hover:bg-gray-50">
                                                    <td className="px-4 py-3 text-sm text-slate-400">{colIdx + 1}</td>
                                                    <td className="px-4 py-3">
                                                      <span className="inline-flex items-center px-2.5 py-1.5 rounded-md bg-gray-100 text-sm font-mono text-slate-700 border border-gray-200 whitespace-nowrap">
                                                        {col.column_name}
                                                      </span>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                      {isEditingCol ? (
                                                        <input
                                                          type="text"
                                                          value={
                                                            editValues[source.id]?.[col.column_name] ??
                                                            col.description
                                                          }
                                                          onChange={(e) =>
                                                            handleChanges(source.id, col.column_name, e.target.value)
                                                          }
                                                          className="w-full border border-blue-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                                                          autoFocus
                                                        />
                                                      ) : (
                                                        <span className="text-sm text-slate-600">
                                                          {col.description || (
                                                            <span className="text-slate-300 italic">No description</span>
                                                          )}
                                                        </span>
                                                      )}
                                                    </td>
                                                    <td className="px-4 py-3 text-center">
                                                      {isEditingCol ? (
                                                        <button
                                                          onClick={() => handleSaveClicks(source.id, boardId)}
                                                          className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-full whitespace-nowrap"
                                                        >
                                                          <FiSave size={13} /> Save
                                                        </button>
                                                      ) : (
                                                        <button
                                                          onClick={() => {
                                                            if (isViewer) return;
                                                            setEditRowId(source.id);
                                                            setEditRowKey(col.column_name);
                                                            setEditValues((prev) => ({
                                                              ...prev,
                                                              [source.id]: {
                                                                ...(prev[source.id] || {}),
                                                                [col.column_name]: col.description,
                                                              },
                                                            }));
                                                          }}
                                                          disabled={isViewer}
                                                          className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-sm font-semibold rounded-full border whitespace-nowrap transition-colors ${isViewer ? 'bg-gray-50 text-gray-300 border-gray-200 cursor-not-allowed opacity-40' : 'bg-white text-blue-600 border-blue-300 hover:bg-blue-50'}`}
                                                        >
                                                          <FaPen size={11} /> Edit
                                                        </button>
                                                      )}
                                                    </td>
                                                  </tr>
                                                );
                                              })
                                            ) : (
                                              <tr>
                                                <td colSpan={4} className="px-4 py-6 text-center text-sm text-slate-400 italic">
                                                  No columns documented yet.
                                                </td>
                                              </tr>
                                            )}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* Modal for Editing Table Details */}
        {isModalOpen && (
          <div className="modal-overlays" style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0, 0, 0, 0.5)" }}>
            <div className="modals" style={{ backgroundColor: "#fff", margin: "50px auto", padding: "20px", width: "400px", borderRadius: "8px" }}>
              <form onSubmit={handleSubmit}>
                <div className="form-group">
                  <label>Table Name</label>
                  <input
                    type="text"
                    name="tableName"
                    value={formData.tableName}
                    onChange={handleChange}
                    required
                    style={{ padding: "8px", width: "100%", borderRadius: "4px", border: "1px solid #ccc" }}
                  />
                </div>
                <div className="form-group">
                  <label>Table Description</label>
                  <input
                    type="text"
                    name="tableDescription"
                    value={formData.tableDescription}
                    onChange={handleChange}
                    required
                    style={{ padding: "8px", width: "100%", borderRadius: "4px", border: "1px solid #ccc" }}
                  />
                </div>
                <div className="modal-actionss" style={{ display: "flex", justifyContent: "space-between", marginTop: "20px" }}>
                  <button type="submit" className="save-btns" style={{ padding: "8px 16px", backgroundColor: "#007bff", color: "#fff", border: "none", borderRadius: "4px" }}>
                    Save
                  </button>
                  <button
                    type="button"
                    className="close-btns"
                    onClick={handleCloseModal}
                    style={{
                      padding: "8px 16px",
                      backgroundColor: "#6c757d",
                      color: "#fff",
                      border: "none",
                      borderRadius: "4px",
                      cursor: "pointer",
                    }}
                  >
                    Close
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {isModalOpen && showTopBtn && (
          <button
            onClick={() => {
              const el = document.getElementById('run-prompt-scroll');
              if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="fixed bottom-6 right-6 z-[100] bg-blue-500 hover:bg-blue-600 text-white px-4 py-2 rounded-full shadow-lg text-sm font-medium transition-colors"
          >
            ↑ Top
          </button>
        )}

        {isModalOpen && (
          <div className="fixed inset-0 bg-white z-50 flex flex-col overflow-hidden">

            {/* ── Header ── */}
            <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-gray-100 bg-white flex-shrink-0">
              <div className="flex items-center gap-3 flex-wrap">
                <h2 className="text-xl font-bold text-slate-800">{t('runPrompt.title')}</h2>
                {anyFilterEnabled !== null && (
                  <span className={`inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full font-semibold border ${
                    anyFilterEnabled
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-gray-100 text-slate-500 border-gray-200"
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${
                      anyFilterEnabled ? "bg-emerald-500 animate-pulse" : "bg-gray-400"
                    }`} />
                    {t('runPrompt.parameterFilter')}: {anyFilterEnabled ? t('runPrompt.on') : t('runPrompt.off')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={handleCloseModal}
                  className="px-5 py-2 text-sm font-semibold text-blue-600 border border-blue-300 rounded-full hover:bg-blue-50 transition-colors whitespace-nowrap"
                >
                  {t('runPrompt.back')}
                </button>
                <button
                  onClick={() => { setNewPromptName(""); promptEnRef.current = ""; setPromptHeader(""); setRunResult(null); setIsRunClicked(false); }}
                  className="px-5 py-2 text-sm font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-full transition-colors whitespace-nowrap"
                >
                  {t('runPrompt.clear')}
                </button>
                <button
                  onClick={handleCloseModal}
                  className="p-1 text-slate-400 hover:text-slate-600"
                  title="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* ── Scrollable Body ── */}
            <div id="run-prompt-scroll" className="flex-1 overflow-y-auto px-5 py-4" style={{scrollbarWidth:'thin', scrollbarColor:'#93c5fd #f1f1f1'}} onScroll={(e) => setShowTopBtn(e.currentTarget.scrollTop > 200)}>

              {/* Prompt header — required to save; stored as a prompt comment */}
              <div className="relative">
                <input
                  type="text"
                  value={promptHeader}
                  maxLength={PROMPT_HEADER_MAX}
                  onChange={(e) => setPromptHeader(e.target.value)}
                  placeholder="Prompt header"
                  className="w-full pl-4 pr-20 py-2.5 border-2 border-blue-200 rounded-xl text-sm bg-blue-50/50 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">
                  {promptHeader.length} / {PROMPT_HEADER_MAX}
                </span>
              </div>

              {/* Textarea */}
              <div className="relative mt-3 border-2 border-blue-200 rounded-xl bg-blue-50/50 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100">
                <textarea
                  className="block w-full px-4 pt-3 pb-12 bg-transparent rounded-xl text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none resize-none overflow-hidden min-h-[160px]"
                  placeholder={t('runPrompt.placeholder')}
                  value={translatedPromptInput || newPromptName}
                  maxLength={PROMPT_TEXT_MAX}
                  rows={6}
                  ref={textareaRef}
                  onChange={(e) => {
                    const text = e.target.value;
                    promptEnRef.current = text;
                    setNewPromptName(text);
                    setTranslatedPromptInput('');
                    const el = e.target;
                    el.style.height = 'auto';
                    el.style.height = `${el.scrollHeight}px`;
                  }}
                />
                <button
                  onClick={() => { setShowSuggModal(true); setSuggPrompts([]); setSuggSelectedSource(''); }}
                  className="absolute bottom-6 right-3 inline-flex items-center gap-1.5 px-3.5 py-1 bg-blue-600 text-white rounded-full text-xs font-semibold shadow-sm hover:bg-blue-700 transition-colors whitespace-nowrap"
                >
                  <WandSparkles className="w-3.5 h-3.5" /> Generate Prompt
                </button>
                <span className="absolute bottom-1.5 right-4 text-xs text-slate-400 pointer-events-none">
                  {(translatedPromptInput || newPromptName).length} / {PROMPT_TEXT_MAX}
                </span>
              </div>

              {/* Column panel (left) + action buttons (right) */}
              <div className="mt-3 flex flex-col-reverse lg:flex-row lg:items-start gap-3">
                {/* ── Column Metadata ── */}
                {showColumnMeta && (
                  <div className="lg:flex-1 lg:max-w-[52%] min-w-0 rounded-2xl border-2 border-blue-200 bg-blue-50/40 p-4">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2 text-blue-700">
                        <Table2 className="w-4 h-4" />
                        <span className="text-sm font-bold uppercase tracking-wide">Columns</span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-xs font-bold leading-none">
                          {columnMetadata.reduce((n: number, src: any) => n + (Array.isArray(src.columns) ? src.columns.length : 0), 0)}
                        </span>
                      </div>
                      <button onClick={() => setShowColumnMeta(false)} className="p-1 text-blue-400 hover:text-blue-700" title="Close">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {columnMetaLoading ? (
                      <ChipsSkeleton />
                    ) : columnMetadata.length === 0 ? (
                      <p className="text-sm text-slate-400 text-center py-4 italic">No data sources found.</p>
                    ) : (
                      <div className="space-y-3 max-h-72 overflow-y-auto pr-1" style={{ scrollbarWidth: 'thin' }}>
                        {columnMetadata.map((source: any, sIdx: number) => {
                          const sourceName = source.source_name || source.table_name || source.name || `Source ${sIdx + 1}`;
                          const cols: any[] = Array.isArray(source.columns) ? source.columns : [];
                          return (
                            <div key={sIdx}>
                              <p className="text-sm font-semibold text-blue-600 mb-2">{sourceName}</p>
                              <div className="flex flex-wrap gap-2">
                                {cols.map((col: any, cIdx: number) => {
                                  const colName = typeof col === 'string' ? col : (col.column_name || col.name || `col_${cIdx}`);
                                  const dataType = typeof col === 'object' ? (col.data_type || col.type || '') : '';
                                  return (
                                    <span
                                      key={cIdx}
                                      className="inline-flex items-center px-4 py-1.5 bg-white text-blue-700 border border-blue-200 rounded-full text-sm font-semibold"
                                      title={dataType || undefined}
                                    >
                                      {colName}
                                    </span>
                                  );
                                })}
                                {cols.length === 0 && (
                                  <span className="text-sm text-slate-400 italic">No columns</span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

              <div className="flex flex-wrap justify-end items-center gap-3 lg:ml-auto">
                <button
                  onClick={handleVoiceInput}
                  title="Click to speak"
                  className={`w-10 h-10 flex items-center justify-center rounded-full border transition-colors ${isListening ? 'bg-green-500 border-green-500 text-white' : 'bg-white border-blue-300 text-blue-600 hover:bg-blue-50'}`}
                >
                  <FiMic className="text-xl" />
                </button>
                <button className={`inline-flex items-center gap-2 px-5 py-2 rounded-full text-sm font-semibold transition-colors whitespace-nowrap ${showColumnMeta ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-blue-50 text-blue-700 hover:bg-blue-100'}`} onClick={() => (showColumnMeta ? setShowColumnMeta(false) : handleCheckColumns())}>
                  <Table2 className="w-4 h-4" /> View Columns
                </button>
                <button className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-blue-50 text-blue-700 text-sm font-semibold hover:bg-blue-100 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed" onClick={handleViewPromptsClick}>
                  {t('runPrompt.viewPrompts')}
                </button>
                <button className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-blue-50 text-blue-700 text-sm font-semibold hover:bg-blue-100 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed" onClick={handleRePrompt} disabled={isLoading}>
                  {t('runPrompt.reprompt')}
                </button>
                <button
                  onClick={handleRunPrompt}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors whitespace-nowrap disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed"
                  disabled={!newPromptName.trim() || isLoading}
                >
                  <Play className="w-3.5 h-3.5 fill-current" /> {t('runPrompt.run')}
                </button>
                <button onClick={handleSavePrompt} className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors whitespace-nowrap disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed" disabled={isLoading || !newPromptName.trim()}>
                  {t('runPrompt.save')}
                </button>
              </div>
              </div>

              {/* Loading spinner */}
              {isRunningPrompt ? <div className="mt-4"><RunningPrompt onStop={handleStopRun} /></div> : isLoading && <ResultSkeleton />}

              {/* ── Run Results ── */}
              {isRunClicked && runResult && (
                <div className="mt-3">

                  {/* All buttons in one single row */}
                  <div className="flex items-center gap-2 mb-3 w-full flex-wrap">
                    <div className="inline-flex items-center gap-1 p-1 bg-gray-100 rounded-full">
                    {['message', 'table', 'charts'].map((tab) => {
                      const hasData =
                        tab === 'message' ? (runResult?.message?.length ?? 0) > 0 :
                        tab === 'table'   ? (runResult?.table?.columns?.length ?? 0) > 0 :
                                            (runResult?.charts?.length ?? 0) > 0;
                      return (
                        <button
                          key={tab}
                          onClick={() => hasData && setResultTab(tab)}
                          disabled={!hasData}
                          className={`px-5 py-2 rounded-full text-sm font-semibold transition-colors whitespace-nowrap ${
                            !hasData
                              ? 'text-gray-400 cursor-not-allowed opacity-60'
                              : resultTab === tab
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-slate-700 hover:bg-white'
                          }`}
                        >
                          {tab.charAt(0).toUpperCase() + tab.slice(1)}
                        </button>
                      );
                    })}
                    </div>

                    {resultTab === 'table' && runResult?.table && runResult.table.columns?.length > 0 && (
                      <div className="relative flex-1 min-w-[140px] max-w-sm">
                        <FaSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" size={11} />
                        <input
                          type="text"
                          value={resultTableSearch}
                          onChange={(e) => setResultTableSearch(e.target.value)}
                          placeholder="Search table…"
                          className="w-full pl-8 pr-7 py-1 text-xs border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-400"
                        />
                        {resultTableSearch && (
                          <button
                            onClick={() => setResultTableSearch('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                          >
                            <FaTimes size={10} />
                          </button>
                        )}
                      </div>
                    )}

                    <div className="ml-auto flex gap-2">
                      {resultTab === 'table' && runResult?.table && runResult.table.columns?.length > 0 && (
                        <button
                          onClick={downloadExcel}
                          className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-semibold whitespace-nowrap shadow-sm"
                        >
                          <ArrowDown className="w-4 h-4" /> Download as Excel
                        </button>
                      )}
                      {resultTab === 'charts' && (runResult?.charts ?? []).length > 0 && (
                        <button
                          onClick={() => setShowDownloadModal(true)}
                          className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-semibold whitespace-nowrap shadow-sm"
                        >
                          <ArrowDown className="w-4 h-4" /> Download as PPT
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Tab Content */}
                  <div className="tab-content">

                    {/* Message Tab */}
                  {resultTab === 'message' && (
                        <div>
                          {runResult?.message?.length > 0 ? (
                            <p className="text-sm text-black-700 whitespace-pre-wrap p-4">{translatedResultMessages.length > 0 ? translatedResultMessages : runResult.message}</p>
                          ) : (
                            <div className="flex flex-col items-center justify-center py-16 text-black-400">
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mb-3 text-black-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                              </svg>
                              <p className="text-sm font-medium text-black-500">No message found</p>
                              <p className="text-xs mt-1 text-black-400">This prompt did not return any message.</p>
                            </div>
                          )}
                        </div>
                      )}

                    {/* Table Tab */}
                 {resultTab === 'table' && (
                        <div className="table-tab">
                          {runResult?.table && runResult.table.columns?.length > 0 ? (
                            <div className="overflow-auto max-h-96 border border-gray-300 rounded" style={{scrollbarWidth:'auto', scrollbarColor:'#93c5fd #f1f1f1'}}>
                              <table style={{ tableLayout: 'fixed', borderCollapse: 'collapse', width: 'max-content', minWidth: '100%' }}>
                                <thead className="bg-gray-100 sticky top-0 z-10">
                                  <tr>
                                    {runResult.table.columns.map((col, idx) => (
                                      <th
                                        key={`col-header-${idx}-${col}`}
                                        style={{ width: colWidths[idx] || 150, minWidth: 60, position: 'relative', userSelect: 'none', boxSizing: 'border-box' }}
                                        className="border-b border-r border-gray-300 text-left text-sm font-semibold text-gray-700 cursor-pointer hover:bg-gray-200"
                                        onClick={() => handleColSort(idx)}
                                      >
                                        <span className="flex items-center gap-1 px-2 py-2 overflow-hidden">
                                          <span className="truncate">{translatedResultColumns[idx] || col}</span>
                                          {tableSortCol === idx && (
                                            <span className="flex-shrink-0 text-blue-500 text-xs">
                                              {tableSortDir === 'asc' ? '▲' : '▼'}
                                            </span>
                                          )}
                                        </span>
                                        <span
                                          onMouseDown={e => { e.preventDefault(); e.stopPropagation(); startColResize(idx, e.clientX); }}
                                          onClick={e => e.stopPropagation()}
                                          style={{ position: 'absolute', right: 0, top: '15%', bottom: '15%', width: 4, cursor: 'col-resize', borderRight: '2px solid #9ca3af' }}
                                        />
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {sortedTableData.length > 0 ? (
                                    sortedTableData.map((row, rowIdx) => (
                                      <tr key={rowIdx} className={rowIdx % 2 === 0 ? 'bg-white hover:bg-blue-50' : 'bg-gray-50 hover:bg-blue-50'}>
                                        {row.map((cell, cellIdx) => (
                                          <td key={cellIdx} style={{ width: colWidths[cellIdx] || 200, maxWidth: colWidths[cellIdx] || 200, overflow: 'hidden', textOverflow: 'ellipsis', boxSizing: 'border-box', whiteSpace: 'nowrap' }} className="px-2 py-2 border-b border-r border-gray-100 text-sm text-gray-700">
                                            {cell}
                                          </td>
                                        ))}
                                      </tr>
                                    ))
                                  ) : (
                                    <tr>
                                      <td colSpan={runResult.table.columns.length} className="text-center p-2 text-gray-400">No data available.</td>
                                    </tr>
                                  )}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center justify-center py-16 text-black-500">
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mb-3 text-black-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 10h18M3 14h18M10 4v16M6 4h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2z" />
                              </svg>
                              <p className="text-sm font-medium text-black-500">No table found</p>
                              <p className="text-xs mt-1 text-black-500">This prompt did not return any tabular data.</p>
                            </div>
                          )}
                        </div>
                      )}

                    {/* Charts Tab */}
                 {resultTab === 'charts' && (
                        <div className="charts-tab">
                          {(runResult?.charts ?? []).length > 0 ? (
                            <>
                              <div>
                                {showDownloadModal && (
                                  <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
                                    <div className="bg-white p-4 rounded-lg shadow-xl max-w-md w-full">
                                      <h3 className="text-lg font-bold text-blue-700 mb-2">Download Report Options</h3>
                                      <p className="font-bold text-sm mb-1">Charts Only:</p>
                                      <p className="text-sm mb-3">Please select the type of report you would like to download:</p>
                                      <div className="grid grid-cols-3 gap-2">
                                        <button
                                          onClick={() => {
                                            setShowDownloadModal(false);
                                            downloadPPT(false, 'limited');
                                          }}
                                          className="py-1.5 bg-blue-600 text-white rounded font-medium hover:bg-blue-700 transition-colors text-sm"
                                        >
                                          Download
                                        </button>
                                        <button
                                          onClick={() => {
                                            const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                            const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                            setEmailData(prev => ({
                                              ...prev,
                                              reportType: 'complete',
                                              tableOption: selectedOption
                                            }));
                                            setShowEmailModal(true);
                                          }}
                                          className="py-1.5 bg-green-600 text-white rounded font-medium hover:bg-green-700 transition-colors text-sm"
                                        >
                                          Send via Email
                                        </button>
                                        <button
                                          onClick={() => {
                                            const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                            const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                            setWhatsappData(prev => ({
                                              ...prev,
                                              reportType: 'complete',
                                              tableOption: selectedOption
                                            }));
                                            setShowWhatsAppModal(true);
                                          }}
                                          className="py-1.5 bg-[#25D366] text-white rounded font-medium hover:bg-[#1ebe5d] transition-colors text-sm flex items-center justify-center gap-1"
                                        >
                                          <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                                        </button>
                                      </div>

                                      <div className="border-t border-gray-200 pt-3 mb-3">
                                        <p className="font-bold text-sm mb-1">Include table data in report:</p>

                                        <div className="space-y-1 mb-3">
                                          <div className="flex items-center">
                                            <input
                                              type="radio"
                                              id="limitedRows"
                                              name="tableRows"
                                              value="limited"
                                              defaultChecked
                                              className="mr-2"
                                            />
                                            <label htmlFor="limitedRows">First 20 rows only</label>
                                          </div>

                                          <div className="flex items-center">
                                            <input
                                              type="radio"
                                              id="allRows"
                                              name="tableRows"
                                              value="all"
                                              className="mr-2"
                                            />
                                            <label htmlFor="allRows">All table rows</label>
                                          </div>
                                        </div>
                                        <div className="grid grid-cols-3 gap-2">
                                          <button
                                            onClick={() => {
                                              const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                              const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                              setShowDownloadModal(false);
                                              downloadPPT(true, selectedOption);
                                            }}
                                            className="py-1.5 bg-blue-600 text-white rounded font-medium hover:bg-blue-700 transition-colors text-sm"
                                          >
                                            Download
                                          </button>
                                          <button
                                            onClick={() => {
                                              const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                              const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                              setEmailData(prev => ({
                                                ...prev,
                                                reportType: 'complete',
                                                tableOption: selectedOption
                                              }));
                                              setShowEmailModal(true);
                                            }}
                                            className="py-1.5 bg-green-600 text-white rounded font-medium hover:bg-green-700 transition-colors text-sm"
                                          >
                                            Send via Email
                                          </button>
                                          <button
                                            onClick={() => {
                                              const selectedOptionElement = document.querySelector('input[name="tableRows"]:checked');
                                              const selectedOption = selectedOptionElement ? (selectedOptionElement as HTMLInputElement).value : 'limited';
                                              setWhatsappData(prev => ({
                                                ...prev,
                                                reportType: 'complete',
                                                tableOption: selectedOption
                                              }));
                                              setShowWhatsAppModal(true);
                                            }}
                                            className="py-1.5 bg-[#25D366] text-white rounded font-medium hover:bg-[#1ebe5d] transition-colors text-sm flex items-center justify-center gap-1"
                                          >
                                            <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                                          </button>
                                        </div>
                                      </div>

                                      <button
                                        onClick={() => setShowDownloadModal(false)}
                                        className="w-full py-1.5 text-sm bg-gray-200 text-gray-800 rounded border border-gray-300"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {/* Email Modal */}
                                {showEmailModal && (
                                  <div
                                    className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center"
                                    style={{ zIndex: 9999 }}
                                  >
                                    <div className="bg-white p-3 rounded-lg shadow-xl max-w-sm w-full mx-4">
                                      <h3 className="text-base font-bold text-green-700 mb-1.5">Send Report via Email</h3>

                                      <div className="mb-2 p-1.5 bg-blue-50 border-l-4 border-blue-400 rounded">
                                        <p className="text-xs text-blue-800">
                                          <strong>Report Type:</strong> {emailData.reportType === 'charts-only' ? 'Charts Only' : 'Complete Report'}
                                          {emailData.reportType === 'complete' && (
                                            <><br /><strong>Table Data:</strong> {emailData.tableOption === 'all' ? 'All rows' : 'First 20 rows only'}</>
                                          )}
                                        </p>
                                      </div>

                                      <form className="space-y-2">
                                        <div>
                                          <label htmlFor="recipientEmail" className="block text-xs font-medium text-gray-700 mb-0.5">
                                            Recipient Email Address *
                                          </label>
                                          <input
                                            type="email"
                                            id="recipientEmail"
                                            value={emailData.email}
                                            onChange={(e) => setEmailData(prev => ({ ...prev, email: e.target.value }))}
                                            className="w-full px-2 py-1 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
                                            placeholder="recipient@example.com"
                                            required
                                          />
                                        </div>

                                        <div>
                                          <label htmlFor="emailSubject" className="block text-xs font-medium text-gray-700 mb-0.5">
                                            Subject
                                          </label>
                                          <input
                                            type="text"
                                            id="emailSubject"
                                            value={emailData.subject}
                                            onChange={(e) => setEmailData(prev => ({ ...prev, subject: e.target.value }))}
                                            className="w-full px-2 py-1 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
                                            placeholder="Data Analysis Report"
                                          />
                                        </div>

                                        <div>
                                          <label htmlFor="emailMessage" className="block text-xs font-medium text-gray-700 mb-0.5">
                                            Additional Message (Optional)
                                          </label>
                                          <textarea
                                            id="emailMessage"
                                            value={emailData.message}
                                            onChange={(e) => setEmailData(prev => ({ ...prev, message: e.target.value }))}
                                            rows={1}
                                            className="w-full px-2 py-1 text-sm border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent resize-none"
                                            placeholder="Enter any additional message..."
                                          />
                                        </div>

                                        <div className="bg-yellow-50 border-l-4 border-yellow-400 p-1.5 rounded">
                                          <div className="flex">
                                            <div className="flex-shrink-0">
                                              <svg className="h-3.5 w-3.5 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                                                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                              </svg>
                                            </div>
                                            <div className="ml-1.5">
                                              <p className="text-[11px] leading-tight text-yellow-700">
                                                This will open your default email client. The report file will need to be manually attached.
                                              </p>
                                            </div>
                                          </div>
                                        </div>

                                        <div className="flex gap-2 pt-0.5">
                                          <button
                                            type="button"
                                            disabled={isSendingEmail}
                                            onClick={() => {
                                              if (!emailData.email) {
                                                toast.error('Please enter a recipient email address');
                                                return;
                                              }
                                              const includeTable = emailData.reportType === 'complete';
                                              const tableOption = emailData.tableOption || 'limited';
                                              sendViaEmail(includeTable, tableOption);
                                            }}
                                            className="flex-1 py-1.5 text-sm bg-green-600 text-white rounded font-medium hover:bg-green-700 transition-colors disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                          >
                                            {isSendingEmail && (
                                              <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24" fill="none">
                                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                              </svg>
                                            )}
                                            {isSendingEmail ? 'Sending...' : 'Send Email'}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={isSendingEmail}
                                            onClick={() => {
                                              setShowEmailModal(false);
                                              setEmailData({ email: '', subject: '', message: '', tableOption: 'limited', reportType: '' });
                                            }}
                                            className="flex-1 py-1.5 text-sm bg-gray-200 text-gray-800 rounded border border-gray-300 hover:bg-gray-300 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      </form>
                                    </div>
                                  </div>
                                )}

                                {/* WhatsApp Modal */}
                                {showWhatsAppModal && (
                                  <div
                                    className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center"
                                    style={{ zIndex: 9999 }}
                                  >
                                    <div className="bg-white p-6 rounded-lg shadow-xl max-w-lg w-full mx-4">
                                      <h3 className="text-xl font-bold text-[#25D366] mb-4">Send Report via WhatsApp</h3>

                                      <div className="mb-4 p-3 bg-blue-50 border-l-4 border-blue-400 rounded">
                                        <p className="text-sm text-blue-800">
                                          <strong>Report Type:</strong> {whatsappData.reportType === 'charts-only' ? 'Charts Only' : 'Complete Report'}
                                          {whatsappData.reportType === 'complete' && (
                                            <><br /><strong>Table Data:</strong> {whatsappData.tableOption === 'all' ? 'All rows' : 'First 20 rows only'}</>
                                          )}
                                        </p>
                                      </div>

                                      <form className="space-y-4">
                                        <div>
                                          <label htmlFor="whatsappNumber" className="block text-sm font-medium text-gray-700 mb-1">
                                            Recipient WhatsApp Number *
                                          </label>
                                          <input
                                            type="tel"
                                            id="whatsappNumber"
                                            value={whatsappData.phoneNumber}
                                            onChange={(e) => setWhatsappData(prev => ({ ...prev, phoneNumber: e.target.value }))}
                                            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#25D366] focus:border-transparent"
                                            placeholder="+919876543210"
                                            required
                                          />
                                          <p className="mt-1 text-xs text-gray-400">Include the country code, e.g. +91 for India.</p>
                                        </div>

                                        <div>
                                          <label htmlFor="whatsappMessage" className="block text-sm font-medium text-gray-700 mb-1">
                                            Additional Message (Optional)
                                          </label>
                                          <textarea
                                            id="whatsappMessage"
                                            value={whatsappData.message}
                                            onChange={(e) => setWhatsappData(prev => ({ ...prev, message: e.target.value }))}
                                            rows={4}
                                            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#25D366] focus:border-transparent"
                                            placeholder="Enter any additional message..."
                                          />
                                        </div>

                                        <div className="bg-yellow-50 border-l-4 border-yellow-400 p-3 rounded">
                                          <div className="flex">
                                            <div className="flex-shrink-0">
                                              <svg className="h-5 w-5 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                                                <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                                              </svg>
                                            </div>
                                            <div className="ml-3">
                                              <p className="text-sm text-yellow-700">
                                                The report will be sent as a WhatsApp document attachment to this number via our WhatsApp Business integration.
                                              </p>
                                            </div>
                                          </div>
                                        </div>

                                        <div className="flex gap-3 pt-2">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (!whatsappData.phoneNumber) {
                                                toast.error('Please enter a recipient WhatsApp number');
                                                return;
                                              }
                                              const includeTable = whatsappData.reportType === 'complete';
                                              const tableOption = whatsappData.tableOption || 'limited';
                                              sendViaWhatsApp(includeTable, tableOption);
                                            }}
                                            className="flex-1 py-2 bg-[#25D366] text-white rounded font-medium hover:bg-[#1ebe5d] transition-colors"
                                          >
                                            Send WhatsApp
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setShowWhatsAppModal(false);
                                              setWhatsappData({ phoneNumber: '', message: '', tableOption: 'limited', reportType: '' });
                                            }}
                                            className="flex-1 py-2 bg-gray-200 text-gray-800 rounded border border-gray-300 hover:bg-gray-300 transition-colors"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      </form>
                                    </div>
                                  </div>
                                )}
                              </div>
                              {/* Charts grid compact */}
                              <div id="modal-charts-grid" className="mt-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                                {runResult.charts && runResult.charts.map((chart: ChartData, index: number) => renderResultChartCard(chart, index))}
                              </div>
                            </>
                          ) : (
                            // ✅ Empty state
                            <div className="flex flex-col items-center justify-center py-16 text-black-400">
                              <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 mb-3 text-black-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                              </svg>
                              <p className="text-sm font-medium text-black-500">No charts found</p>
                              <p className="text-xs mt-1 text-black-400">This prompt did not return any chart data.</p>
                            </div>
                          )}
                        </div>

                      )}

                  </div>
                </div>
              )}

            </div>
          </div>
        )}


        {activeTab === "doctodata" && <DocumentExtraction />}

        {activeTab === "" && <div className="mt-4"><CardGridSkeleton count={10} /></div>}

        {activeTab === "master" && (
          <ExcelTableComponent boardId={boardId} />
        )}




        {/* {isUploadModalOpenMaster && (
          <div className="fixed inset-0 bg-gray-600 bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 w-full max-w-md">
              <h3 className="text-lg font-medium mb-4">Upload Dataset</h3>
              
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Table Name
                </label>
                <input
                  type="text"
                  name="tableNameMaster"
                  value={tableNameMaster}
                  onChange={(e) => setTableNameMaster(e.target.value)}
                  required
                  className="block w-full text-sm text-gray-500
            file:mr-4 file:py-2 file:px-4
            file:rounded-md file:border-0
            file:text-sm file:font-semibold
            file:bg-blue-50 file:text-blue-700
            hover:file:bg-blue-100"
                />
              </div>

              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Select File
                </label>
                <input
                  type="file"
                  accept=".csv,.xlsx,.json"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      setSelectedFileMaster(e.target.files[0]);
                    } else {
                      setSelectedFileMaster(null);
                    }
                  }}
                  className="block w-full text-sm text-gray-500
            file:mr-4 file:py-2 file:px-4
            file:rounded-md file:border-0
            file:text-sm file:font-semibold
            file:bg-blue-50 file:text-blue-700
            hover:file:bg-blue-100"
                />
              </div>

              <div className="flex justify-end space-x-3">
                <button
                  onClick={() => {
                    setUploadModalOpenMaster(false);
                    setTableNameMaster(''); 
                  }}
                  className="px-4 py-2 border border-gray-300 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleFileUpload}
                  disabled={!selectedFileMaster || !tableNameMaster}
                  className={`px-4 py-2 rounded-md text-sm font-medium text-white ${!selectedFileMaster || !tableNameMaster ? 'bg-blue-300' : 'bg-blue-600 hover:bg-blue-700'
                    }`}
                >
                  Upload
                </button>
              </div>
            </div>
          </div>
        )} */}



        {/* Prompts Modal (Second Modal) */}
        {showPromptsModal && (
          <>
            {/* Backdrop */}
            <div className="fixed inset-0 bg-black/10 z-[70]" onClick={handleClosePromptsModal} />
            {/* Right-side drawer — chat-bubble cards, same design as the CXO page */}
            <div className="fixed top-0 right-0 h-full w-full sm:w-[500px] bg-white border-l border-gray-200 shadow-2xl z-[80] flex flex-col">
              {/* Header */}
              <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-gray-200 flex-shrink-0">
                <div>
                  <h4 className="text-xl font-bold text-slate-800">Prompts</h4>
                  <p className="text-sm text-slate-500 mt-0.5">{prompts.length} prompt{prompts.length !== 1 ? 's' : ''} saved</p>
                </div>
                <button onClick={handleClosePromptsModal} className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100" title="Close">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Search */}
              <div className="px-6 py-4 flex-shrink-0">
                <div className="relative">
                  <input
                    type="text"
                    placeholder={t('prompts.search')}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    autoFocus
                    className="w-full pl-4 pr-9 py-3 text-sm bg-white border-2 border-blue-200 rounded-xl outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-600/10 placeholder:text-slate-400"
                  />
                  {searchTerm ? (
                    <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" title="Clear">
                      <X className="w-4 h-4" />
                    </button>
                  ) : (
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  )}
                </div>
              </div>

              {/* Prompt list */}
              <div className="flex-1 overflow-y-auto px-6 pb-6 pt-1" style={{scrollbarWidth:'thin', scrollbarColor:'#93c5fd #f1f1f1'}}>
                {promptsLoading ? (
                  <RowsSkeleton rows={5} cols={2} />
                ) : error ? (
                  <p className="text-xs text-red-500 p-2">{error}</p>
                ) : filteredPrompts.length === 0 ? (
                  <div className="text-center py-8 text-sm text-slate-400">
                    {searchTerm ? t('prompts.noPromptsFound', { term: searchTerm }) : t('prompts.noPromptsBoard')}
                    {searchTerm && <button onClick={() => setSearchTerm('')} className="block mx-auto mt-2 text-blue-600 hover:underline">{t('runPrompt.clearSearch')}</button>}
                  </div>
                ) : (
                  <div className="space-y-7">
                    {filteredPrompts.map((prompt, index) => {
                      const gIds = generatedPromptIds;
                      const arr = filteredPrompts;
                      const isGenerated = gIds.has(String(prompt.id));
                      const gCount = arr.slice(0, index).filter(p => gIds.has(String(p.id))).length + 1;
                      const nCount = arr.slice(0, index).filter(p => !gIds.has(String(p.id))).length + 1;
                      const label = isGenerated ? `G${gCount}` : `${nCount}`;
                      const outputType = promptOutputTypes[prompt.id];
                      const header = getPromptHeader(String(prompt.id)) || translatedTitles[prompt.id] || prompt.prompt_title || '';
                      const text = translatedTexts[prompt.id] || prompt.prompt_text;
                      const isSelected = !!newPromptName.trim() && newPromptName.trim() === prompt.prompt_text.trim();
                      return (
                        <div key={prompt.id || index} className="relative pl-1 pb-3">
                          {/* Chat-bubble card — zooms in slightly on hover */}
                          <div
                            onClick={() => handlePromptClick(prompt)}
                            className={`relative rounded-2xl px-5 py-4 cursor-pointer transition-all duration-200 hover:scale-[1.03] hover:shadow-lg origin-left ${isSelected ? 'bg-blue-600 text-white shadow-md' : 'bg-[#EEF4FF] hover:bg-[#E3ECFD]'}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <h4 className={`text-base font-semibold leading-snug ${isSelected ? 'text-white' : 'text-slate-800'}`}>{header || text}</h4>
                              {outputType && (
                                <div className="flex gap-1 flex-shrink-0">
                                  {outputType.includes('C') && <span className="w-5 h-5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 text-[9px] font-bold flex items-center justify-center" title="Charts">C</span>}
                                  {outputType.includes('T') && <span className="w-5 h-5 rounded-full bg-green-50 text-green-700 border border-green-200 text-[9px] font-bold flex items-center justify-center" title="Table">T</span>}
                                  {outputType.includes('M') && <span className="w-5 h-5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[9px] font-bold flex items-center justify-center" title="Message">M</span>}
                                </div>
                              )}
                            </div>
                            {header && (
                              <p className={`text-sm mt-1.5 line-clamp-3 leading-relaxed ${isSelected ? 'text-blue-50' : 'text-slate-500'}`}>{text}</p>
                            )}
                            <div className={`flex items-center justify-between gap-2 mt-3 text-xs ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>
                              <span className="truncate">Created by {prompt.user_name && prompt.user_name !== "undefined" ? prompt.user_name : 'Unknown'}</span>
                              <span className={`font-semibold flex-shrink-0 ${isSelected ? 'text-white' : 'text-blue-600'}`}>{isSelected ? 'In use' : 'Use prompt'}</span>
                            </div>
                            {/* bubble tail */}
                            <span className={`absolute -bottom-2 left-10 w-4 h-4 rotate-45 ${isSelected ? 'bg-blue-600' : 'bg-[#EEF4FF]'}`} />
                          </div>
                          {/* number badge, bottom-left */}
                          <div className={`absolute -bottom-1 -left-1 w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold border-2 border-white shadow-sm ${isSelected ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 ring-1 ring-gray-200'}`}>
                            {label}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* ── Prompt Suggestion Modal ── */}
        {showSuggModal && (
          <>
            <div className="fixed inset-0 bg-black bg-opacity-30 z-[70]" onClick={() => setShowSuggModal(false)} />
            <div className="fixed top-0 right-0 h-full w-80 bg-white shadow-2xl z-[80] flex flex-col">
              {/* Header */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
                <div className="flex items-center gap-2">
                  <span className="text-violet-600">✨</span>
                  <span className="font-semibold text-sm text-gray-800">Prompt Suggestions</span>
                </div>
                <button onClick={() => setShowSuggModal(false)} className="text-gray-400 hover:text-gray-700 text-xl leading-none">×</button>
              </div>

              {/* Source selector + Generate */}
              <div className="px-4 py-3 border-b border-gray-100 space-y-2">
                <label className="text-xs font-medium text-gray-600">Select Data Source</label>
                <select
                  value={suggSelectedSource}
                  onChange={e => { setSuggSelectedSource(e.target.value); setSuggPrompts([]); }}
                  className="w-full px-3 py-1.5 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-violet-400 bg-white"
                >
                  <option value="">-- Choose a source --</option>
                  {dataSources.map((ds: any) => (
                    <option key={ds.id} value={String(ds.id)}>
                      {ds.source_name || ds.name || `Source ${ds.id}`}
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleGenerateSuggestions}
                  disabled={!suggSelectedSource || suggLoading}
                  className="w-full py-1.5 bg-violet-600 text-white text-xs font-semibold rounded-md hover:bg-violet-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {suggLoading ? (
                    <span className="flex items-center justify-center gap-1.5">
                      <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin inline-block" />
                      Generating...
                    </span>
                  ) : 'Generate'}
                </button>
              </div>

              {/* Suggestions list */}
              <div className="flex-1 overflow-y-auto px-3 py-2" style={{ scrollbarWidth: 'thin', scrollbarColor: '#8b5cf6 #f1f1f1' }}>
                {suggLoading ? null : suggPrompts.length === 0 && suggSelectedSource ? (
                  <p className="text-xs text-gray-400 text-center py-8 italic">Click Generate to load suggestions.</p>
                ) : suggPrompts.length === 0 ? (
                  <p className="text-xs text-gray-400 text-center py-8 italic">Select a source to get started.</p>
                ) : (
                  <div className="space-y-2">
                    {suggPrompts.map((text, idx) => (
                      <div
                        key={idx}
                        onClick={() => handleSuggPromptClick(text)}
                        className="p-3 bg-white border border-gray-200 rounded-lg cursor-pointer hover:border-violet-400 hover:shadow-sm transition-all"
                      >
                        <div className="flex items-start gap-2">
                          <span className="flex-shrink-0 w-5 h-5 rounded-full bg-violet-100 text-violet-700 text-[10px] font-bold flex items-center justify-center mt-0.5">{idx + 1}</span>
                          <p className="text-xs text-gray-700 leading-relaxed">{text}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* Generate Prompt — Select Data Source Modal */}
        {showGenerateSourceModal && (
          <div className="fixed inset-0 bg-black/50 z-[80] flex items-center justify-center p-4" onClick={() => !isSavingGenerated && setShowGenerateSourceModal(false)}>
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
                <span className="font-semibold text-sm text-gray-800">Generate Prompts</span>
                <button
                  onClick={() => !isSavingGenerated && setShowGenerateSourceModal(false)}
                  className="text-gray-400 hover:text-gray-700 text-xl leading-none"
                >
                  ×
                </button>
              </div>

              <div className="px-4 py-4">
                <p className="text-xs text-gray-500 mb-3">Choose a data source to generate AI prompt suggestions for. Generated prompts are saved automatically and labeled G1, G2, …</p>

                {dataSources.length === 0 ? (
                  <p className="text-xs text-red-500">No data source found. Please add a data source in Manage Tables first.</p>
                ) : (
                  <select
                    value={selectedGenerateSourceId}
                    onChange={(e) => setSelectedGenerateSourceId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-400 text-gray-800"
                  >
                    <option value="" disabled>Select a data source…</option>
                    {dataSources.map((ds: any) => (
                      <option key={ds.id} value={ds.id}>{ds.source_name}</option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex justify-end gap-2 px-4 py-3 border-t border-gray-100">
                <button
                  onClick={() => setShowGenerateSourceModal(false)}
                  disabled={isSavingGenerated}
                  className="px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleGenerateAndSavePrompts(selectedGenerateSourceId)}
                  disabled={!selectedGenerateSourceId || isSavingGenerated}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-purple-600 rounded-md hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                >
                  {isSavingGenerated && <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin inline-block" />}
                  {isSavingGenerated ? 'Generating...' : 'Generate'}
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === "timeline" && (
          <TimelineSettings boardId={boardId ?? ""} />
        )}

        {/* {activeTab === "parameters" && (
          <ParameterSettings boardId={boardId ?? ""} />
        )} */}

   

       {activeTab === "parameter" && (
  <ManageParameterSetting 
    boardId={boardId ?? ""} 
    dataSources={dataSources}  
    onFilterToggle={fetchParamFilterStatuses}  // ← add this
  />
)}
        

        {activeTab === "tally" && (
          <TallySetting />
        )}

        {activeTab === "kpi" && !hideUsRestrictedTabs && (
          <KpiUpdates />
        )}

        {activeTab === "transactionData" && !hideUsRestrictedTabs && (
          <TransactionData />
        )}

        {activeTab === "forecast" && <Forecast />}

        {activeTab === "report" && !hideUsRestrictedTabs && (
          <ReportComponent />
        )}

      </div>

      {/* Scroll to Top button — only after scrolling 200px down the page */}
      {showMainTopBtn && (
        <button
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-6 right-6 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2 rounded-full shadow-lg z-[60] transition-all"
        >
          ↑ Top
        </button>
      )}
    </div >
  );

}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <GroupContainerPage />
    </Suspense>
  );
}

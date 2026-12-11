"use client";

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import LanguageSelector from '../components/LanguageSelector';
import { useLanguage } from '../context/LanguageContext';
import { translateBatch, formatNumber } from '../utils/translateService';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import type { ChartData as ChartJsData } from 'chart.js';
import { Bar, Line, Pie } from 'react-chartjs-2';
import { useRouter } from 'next/navigation';
import { Menu, X, Settings, BarChart2, FileText, PieChart, TrendingUp, Database, Users, LayoutDashboard, BookOpen, Play, ChevronRight, ChevronLeft, ChevronUp, ChevronDown, ChevronsUpDown, LogOut, Eye, EyeOff, Maximize2, Search, MessageCircle, Sparkles, User as UserIcon, FileSpreadsheet, MessageSquare, Mail } from 'lucide-react';
import { Bricolage_Grotesque, DM_Sans } from 'next/font/google';
import KPIDashboard from '../Dashboard/page';
import dynamic from 'next/dynamic';
import RunningPrompt from '../components/RunningPrompt';

const LiveDataModal = dynamic(
  () => import('../components/LiveData').then(mod => ({ default: mod.LiveDataModal })),
  { ssr: false }
);
import Image from 'next/image';
import loginImage from '../assets/logo.jpg';
import { FiMic } from "react-icons/fi";
import PptxGenJS from "pptxgenjs";
import { saveAs } from 'file-saver';
import * as XLSX from 'xlsx';


ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  ArcElement,
  Tooltip,
  Legend,
  Filler
);

// Fonts scoped to this page: Bricolage Grotesque for headings, DM Sans for body.
const bricolage = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-bricolage', display: 'swap' });
const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans', display: 'swap' });

const PROMPT_HEADER_MAX = 100;
const COMPOSER_MAX_HEIGHT = 240;
const TABLE_PAGE_SIZE = 20;

// Prompt headers are kept client-side, keyed by prompt id (the prompts API has no header field).
const PROMPT_HEADERS_KEY = 'prompt_headers';
const readPromptHeaders = (): Record<string, string> => {
  try { return JSON.parse(localStorage.getItem(PROMPT_HEADERS_KEY) || '{}'); } catch { return {}; }
};
const getPromptHeaderText = (id: string): string => readPromptHeaders()[id] || '';
const savePromptHeaderText = (id: string, header: string) => {
  try { localStorage.setItem(PROMPT_HEADERS_KEY, JSON.stringify({ ...readPromptHeaders(), [id]: header })); } catch { /* storage unavailable */ }
};

const isNumericCell = (v: unknown) => {
  const s = String(v ?? '').replace(/,/g, '').trim();
  return s !== '' && !isNaN(Number(s));
};

interface Board {
  name: string;
  is_active: boolean;
  path?: string;
}

interface MainBoard {
  main_board_id: string;
  name: string;
  boards: {
    [key: string]: Board;
  };
}

interface DemoMainBoard { id: number; name: string; }
interface DemoBoard { id: number; name: string; main_board_id: number; is_active?: boolean; }

interface Prompt {
  prompt_text: string;
  id: string;
  prompt_title: string;
  prompt_content: string;
  user_name: string;
  created_at: string;
}

interface UserData {
  email: string;
  userId: string;
  userRole: string;
  userName: string;
}

export default function CXO() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [boardNameMap, setBoardNameMap] = useState<Record<string, string>>({});
  const [translatedCxoTexts, setTranslatedCxoTexts] = useState<Record<string, string>>({});
  const [translatedCxoTitles, setTranslatedCxoTitles] = useState<Record<string, string>>({});
  const [navItems, setNavItems] = useState<MainBoard[]>([]);
  const [selectedMainBoardId, setSelectedMainBoardId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showBoardModal, setShowBoardModal] = useState(false);
  const [showPromptsModal, setShowPromptsModal] = useState(false);
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [promptsLoading, setPromptsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [boardCheckLoading, setBoardCheckLoading] = useState<string | null>(null);
  const [, setCurrentPromptIndex] = useState(0);
  const [newPromptName, setNewPromptName] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [activeTab, setActiveTab] = useState("prompts");
  const [cxoView, setCxoView] = useState<"home" | "dashboard" | "livedata">("home");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [, setShowCharts] = useState(false);
  const [isRunClicked, setIsRunClicked] = useState(false);
  const router = useRouter();
  const [showDropdown, setShowDropdown] = useState(false);
  const [showBoardDropdown, setShowBoardDropdown] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [orgLogoUrl, setOrgLogoUrl] = useState<string | null>(null);
  const [orgId, setOrgId] = useState<number | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  // ── Settings / Change Password modal — opened from the account menu ──
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [passwordData, setPasswordData] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  const [userData, setUserData] = useState<UserData>({
    email: "",
    userId: "",
    userRole: "",
    userName: "",
  });
  const [isMounted, setIsMounted] = useState(false);
  // US-based users don't get the Dashboard / Live Data tiles or sidebar entries.
  const [hideUsRestrictedTabs, setHideUsRestrictedTabs] = useState(false);

  interface ChartData {
    chart_type: string;
    data_format: ChartDataFormat;
    insight?: string[];
  }

  interface ChartDataFormat {
    labels?: string[];
    categories?: string[];
    values?: number[] | number[][];
    isStacked?: boolean;
  }

  type RunResult = {
    message: string[];
    table: { columns: string[]; data: string[][] };
    charts: ChartData[];
  };

  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [translatedCxoResultColumns, setTranslatedCxoResultColumns] = useState<string[]>([]);
  const [translatedCxoResultData, setTranslatedCxoResultData] = useState<string[][]>([]);
  const [translatedCxoResultMessages, setTranslatedCxoResultMessages] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filteredPrompt, setFilteredPrompt] = useState<Prompt[]>([]);
  // Track which prompt IDs are AI-generated (loaded from localStorage, same key as Container page)
  const [cxoGeneratedPromptIds, setCxoGeneratedPromptIds] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<{ id: number; message: string; type: 'error' | 'info' | 'success' }[]>([]);

  const showToast = (message: string, type: 'error' | 'info' | 'success' = 'error') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000);
  };

  const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL;
  const EXCEL_API_KEY = process.env.NEXT_PUBLIC_API_KEY || '';


  const scrollRef = useRef<HTMLDivElement>(null);
  const [isListening, setIsListening] = useState(false);
  const [activeMainBoardInSidebar, setActiveMainBoardInSidebar] = useState<string | null>(null);
  const [noPromptsBoard, setNoPromptsBoard] = useState<string | null>(null);
  const [demoMainBoards, setDemoMainBoards] = useState<DemoMainBoard[]>([]);
  const [demoBoards, setDemoBoards] = useState<DemoBoard[]>([]);
  const [isDemoRefOpen, setIsDemoRefOpen] = useState(false);
  const [activeDemoMainBoard, setActiveDemoMainBoard] = useState<string | null>(null);
  const [isDemoLoading, setIsDemoLoading] = useState(false);

  // Prompt count per sub-board, so each tile can show "N prompts"
  const [boardPromptCounts, setBoardPromptCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!selectedMainBoardId) return;
    const mb = navItems.find(i => i.main_board_id === selectedMainBoardId);
    if (!mb) return;
    Object.entries(mb.boards ?? {}).filter(([, b]) => b.is_active).forEach(async ([bid]) => {
      try {
        const res = await fetch(`${API_BASE_URL}/main-boards/boards/prompts/boards/${bid}`, { headers: { "X-API-Key": EXCEL_API_KEY } });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data)) setBoardPromptCounts(prev => ({ ...prev, [bid]: data.length }));
      } catch { /* count is optional */ }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMainBoardId, navItems]);

  useEffect(() => {
    if (!activeDemoMainBoard) return;
    const mbId = parseInt(activeDemoMainBoard);
    demoBoards.filter(b => b.main_board_id === mbId).forEach(async (board) => {
      try {
        const res = await fetch(`${API_BASE_URL}/demo/prompts/board/${mbId}/${board.id}`, { headers: { "X-API-Key": EXCEL_API_KEY } });
        if (!res.ok) return;
        const data = await res.json();
        const list = Array.isArray(data) ? data : (data.data ?? data.items ?? []);
        if (Array.isArray(list)) setBoardPromptCounts(prev => ({ ...prev, [String(board.id)]: list.length }));
      } catch { /* count is optional */ }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDemoMainBoard, demoBoards]);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [selectedPrompt, setSelectedPrompt] = useState<Prompt | null>(null);
  const [isDemoBoard, setIsDemoBoard] = useState(false);
  const [isRunningPrompt, setIsRunningPrompt] = useState(false); // a prompt is executing (drives the RunningPrompt card)
  // Lets the Stop button on the RunningPrompt card cancel the in-flight run request
  const runAbortRef = useRef<AbortController | null>(null);
  const handleStopRun = () => { runAbortRef.current?.abort(); };

  // Prompt headers are saved by Container as a prompt comment ("Header: …");
  // load them for the open board so cards and the header box can show them.
  const PROMPT_HEADER_PREFIX = 'Header: ';
  const [commentHeaders, setCommentHeaders] = useState<Record<string, string>>({});
  const headerFor = (id: string): string => commentHeaders[id] || getPromptHeaderText(id);

  useEffect(() => {
    if (isDemoBoard || prompts.length === 0) return;
    let cancelled = false;
    Promise.all(prompts.map(async (p) => {
      try {
        const res = await fetch(`${API_BASE_URL}/main-boards/boards/prompts/${p.id}/comments?order_by=created_at&order_dir=DESC`, { headers: { "X-API-Key": EXCEL_API_KEY } });
        if (!res.ok) return null;
        const data = await res.json();
        const list: { comment_text?: string }[] = Array.isArray(data) ? data : (data.comments ?? []);
        const hit = list.find(c => c.comment_text?.startsWith(PROMPT_HEADER_PREFIX));
        return hit ? [String(p.id), hit.comment_text!.slice(PROMPT_HEADER_PREFIX.length)] as const : null;
      } catch { return null; }
    })).then(entries => {
      if (cancelled) return;
      const found = Object.fromEntries(entries.filter((e): e is readonly [string, string] => e !== null));
      if (Object.keys(found).length) setCommentHeaders(prev => ({ ...prev, ...found }));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompts, isDemoBoard]);
  const [selectedDemoBoardId, setSelectedDemoBoardId] = useState<number | null>(null);
  const [demoBoardName, setDemoBoardName] = useState('');
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [showWhatsappModal, setShowWhatsappModal] = useState(false);
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [whatsappReportType, setWhatsappReportType] = useState<'charts-only' | 'complete'>('charts-only');
  const [whatsappTableOption, setWhatsappTableOption] = useState('limited');
  const [isSendingWhatsapp, setIsSendingWhatsapp] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [emailData, setEmailData] = useState({
    email: '',
    subject: 'Your Data Analysis Report',
    message: '',
    reportType: 'charts' as 'charts' | 'complete',
    tableOption: 'limited' as 'limited' | 'all',
  });
  const [homeSection, setHomeSection] = useState<"mainboard" | "demo" | null>(null);
  const [promptHeader, setPromptHeader] = useState('');
  const [tableFilter, setTableFilter] = useState('');
  const [tableSort, setTableSort] = useState<{ col: number; dir: 'asc' | 'desc' } | null>(null);
  const [tablePage, setTablePage] = useState(0);
  const [expandedChartIndex, setExpandedChartIndex] = useState<number | null>(null);

  const runButtonRef = useRef<HTMLButtonElement>(null);

  // Composer starts one line tall and grows with its content up to COMPOSER_MAX_HEIGHT.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_HEIGHT)}px`;
    el.style.overflowY = el.scrollHeight > COMPOSER_MAX_HEIGHT ? 'auto' : 'hidden';
  }, [newPromptName, showBoardModal]);

  // Reset table view state whenever a new result arrives.
  useEffect(() => { setTableFilter(''); setTableSort(null); setTablePage(0); setExpandedChartIndex(null); }, [runResult]);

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
  

  const handleResultsScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setShowScrollTop(el.scrollTop > 200);
  };

  const handleScrollTop = () => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (!searchTerm.trim()) {
      setFilteredPrompt(prompts);
    } else {
      const query = searchTerm.toLowerCase();
      setFilteredPrompt(prompts.filter(p =>
        (p.prompt_title && p.prompt_title.toLowerCase().includes(query)) ||
        (p.prompt_text && p.prompt_text.toLowerCase().includes(query))
      ));
    }
  }, [prompts, searchTerm]);

  const filteredPrompts = prompts.filter(p =>
    p.prompt_text.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (p.user_name && p.user_name.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  useEffect(() => {
    if (typeof window !== 'undefined' && !sessionStorage.getItem('currentUserData')) {
      router.replace('/Login');
    }
  }, []);

  useEffect(() => { setIsMounted(true); }, []);

  useEffect(() => {
    if (!isMounted) return;
    setIsDemoLoading(true);
    Promise.all([fetchDemoMainBoards(), fetchDemoBoards()]).finally(() => setIsDemoLoading(false));
  }, [isMounted]);

  useEffect(() => {
    if (!isMounted || typeof window === 'undefined') return;
    try {
      const sessionData = sessionStorage.getItem('currentUserData');
      if (sessionData) {
        const p = JSON.parse(sessionData);
        setUserData({ email: p.email || "", userId: p.userId || "", userRole: p.userRole || "", userName: p.userName || "" });
        setHideUsRestrictedTabs(p.country === 'United States');
        return;
      }
      const local = {
        email: localStorage.getItem('loggedInUserEmail') || "",
        userId: localStorage.getItem('loggedInUserId') || "",
        userRole: localStorage.getItem('loggedInUserRole') || "",
        userName: localStorage.getItem('loggedInUserName') || "",
      };
      if (local.userId) setUserData(local);
    } catch (e) { console.error('Error loading user data:', e); }
  }, [isMounted]);

  useEffect(() => {
    if (!isMounted || !userData.userId) return;
    const fetchNavItems = async () => {
      try {
        setLoading(true);
        // Get orgId from session
        let orgId: string | null = null;
        try {
          const sd = sessionStorage.getItem('currentUserData');
          if (sd) orgId = String(JSON.parse(sd).orgId || '');
        } catch {}
        const url = orgId
          ? `${API_BASE_URL}/rbac/main-boards/info-tree?user_id=${userData.userId}&org_id=${orgId}`
          : `${API_BASE_URL}/rbac/main-boards/info-tree?user_id=${userData.userId}`;
        const res = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json', "X-API-Key": EXCEL_API_KEY },
        });
        if (res.ok) {
          const raw = await res.json();
          const list: any[] = Array.isArray(raw) ? raw : (raw?.items ?? raw?.main_boards ?? raw?.data ?? []);
          // Normalize boards array → object keyed by board_id
          const normalized: MainBoard[] = list.map((mb: any) => {
            const boards: { [key: string]: Board } = {};
            if (Array.isArray(mb.boards)) {
              mb.boards.forEach((b: any) => {
                const bId = String(b.board_id ?? b.id ?? Math.random());
                boards[bId] = { name: b.name ?? b.board_name ?? '', is_active: b.is_active ?? true, path: b.path };
              });
            } else if (mb.boards && typeof mb.boards === 'object') {
              Object.assign(boards, mb.boards);
            }
            return { ...mb, main_board_id: String(mb.main_board_id ?? mb.id ?? ''), name: mb.name ?? '', boards };
          });
          setNavItems(normalized);
        } else {
          setError(`Failed to fetch data: ${res.statusText}`);
        }
      } catch (e) {
        setError('Failed to load data. Please try again.');
      } finally { setLoading(false); }
    };
    fetchNavItems();
  }, [isMounted, userData.userId]);

  useEffect(() => {
    if (!isMounted) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setShowDropdown(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isMounted]);

  // Resolve org_id from session (logo is organization-scoped — shared across every
  // member of the org — see /api/org-logo/*, which replaces the old per-user /api/logo/*).
  useEffect(() => {
    if (!isMounted || !userData.userId) return;
    try {
      const sd = sessionStorage.getItem('currentUserData');
      const d = sd ? JSON.parse(sd) : {};
      const id = d.orgId ?? d.org_id ?? d.organizationId ?? d.organization_id;
      if (id) { setOrgId(Number(id)); return; }
    } catch { /* ignore */ }
    setOrgId(0);
  }, [isMounted, userData.userId]);

  useEffect(() => {
    if (!isMounted || !orgId || orgId <= 0) return;
    const fetchOrgLogo = async () => {
      try {
        const cached = localStorage.getItem(`org_logo_cache_${orgId}`);
        if (cached) {
          const d = JSON.parse(cached);
          if (d.orgId === orgId && d.localUrl) setOrgLogoUrl(d.localUrl);
        }
        const metaRes = await fetch(`${API_BASE_URL}/api/org-logo/${orgId}`, {
          headers: { Accept: 'application/json', 'X-API-Key': EXCEL_API_KEY },
        });
        if (!metaRes.ok) return;
        const meta = await metaRes.json();
        if (meta?.success !== true || meta?.logo == null) return;
        const blobRes = await fetch(`${API_BASE_URL}/api/org-logo/${orgId}/view`, {
          headers: { 'X-API-Key': EXCEL_API_KEY },
        });
        if (blobRes.ok) {
          const blob = await blobRes.blob();
          if (blob.size > 0 && blob.type.startsWith('image/')) setOrgLogoUrl(URL.createObjectURL(blob));
        }
      } catch { /* keep cached */ }
    };
    fetchOrgLogo();
  }, [isMounted, orgId]);

  const handleRunPrompt = async () => {
    setIsLoading(true);
    setIsRunningPrompt(true);
    setIsRunClicked(true);
    runAbortRef.current = new AbortController();
    const signal = runAbortRef.current.signal;
    if (!newPromptName?.trim()) { showToast("Please enter a valid prompt.", 'info'); setIsLoading(false); setIsRunningPrompt(false); return; }
    try {
      if (isDemoBoard && selectedDemoBoardId !== null) {
        const url = new URL(`${API_BASE_URL}/demo/prompts/${selectedDemoBoardId}/run`);
        url.searchParams.append("input_text", newPromptName.trim());
        url.searchParams.append("use_cache", "true");
        const response = await axios.post(url.href, null, { headers: { "X-API-Key": EXCEL_API_KEY }, signal });
        if (response?.data) {
          setRunResult(response.data);
          if (response.data.charts?.length > 0) setActiveTab("charts");
          else if (response.data.table?.columns?.length > 0) setActiveTab("table");
          else if (response.data.message?.length > 0) setActiveTab("message");
        } else { showToast("No data returned from the server."); }
      } else {
        if (!selectedBoardId) { showToast("Board ID is required.", 'info'); setIsLoading(false); setIsRunningPrompt(false); return; }
        const url = new URL(`${API_BASE_URL}/main-boards/boards/prompts/run_prompt_v5?`);
        url.searchParams.append("input_text", newPromptName.trim());
        url.searchParams.append("board_id", selectedBoardId);
        url.searchParams.append("user_name", userData.userName || "Unknown User");
        url.searchParams.append("use_cache", "true");
        const response = await axios.post(url.href,
          { input_text: newPromptName.trim(), board_id: selectedBoardId, user_name: userData.userName || "Unknown User", use_cache: true },
          { headers: { "X-API-Key": EXCEL_API_KEY }, signal }
        );
        if (response?.data) {
          setRunResult(response.data);
          if (response.data.charts?.length > 0) setActiveTab("charts");
          else if (response.data.table?.columns?.length > 0) setActiveTab("table");
          else if (response.data.message?.length > 0) setActiveTab("message");
          setShowCharts(["chart","visualization"].some(k => newPromptName.toLowerCase().includes(k)));
        } else { showToast("No data was returned from the server."); }
      }
    } catch (error: unknown) {
      if (axios.isCancel(error)) showToast("Prompt stopped.", 'info');
      else if (axios.isAxiosError(error)) showToast(`Server Error (${error.response?.status || "Unknown"}): ${error.response?.data?.message || error.message}`);
      else if (error instanceof Error) showToast(`Error: ${error.message}`);
      else showToast("An unknown error occurred.");
    } finally { setIsLoading(false); setIsRunningPrompt(false); }
  };

  useEffect(() => {
    const fetchPrompts = async () => {
      if (!selectedBoardId) return;
      setPromptsLoading(true);
      setError(null);
      try {
        const res = await fetch(`${API_BASE_URL}/main-boards/boards/prompts/boards/${selectedBoardId}`, { headers: { "X-API-Key": EXCEL_API_KEY } });
        if (!res.ok) throw new Error(`Failed to fetch prompts: ${res.status} ${res.statusText}`);
        const data = await res.json();
        if (!Array.isArray(data)) { setPrompts([]); throw new Error("Invalid response format"); }
        setPrompts(data);
        // Load generated prompt IDs from localStorage so G1 labels show in View Prompts modal
        try {
          const genStored = localStorage.getItem(`gen_prompt_ids_${selectedBoardId}`);
          setCxoGeneratedPromptIds(genStored ? new Set(JSON.parse(genStored).map(String)) : new Set());
        } catch { setCxoGeneratedPromptIds(new Set()); }
      } catch (e) {
        setError(e instanceof Error ? e.message : "An unknown error occurred");
      } finally { setPromptsLoading(false); }
    };
    fetchPrompts();
  }, [selectedBoardId]);

  // Auto-translate all board names when language or navItems changes
  useEffect(() => {
    if (language === 'en' || navItems.length === 0) {
      setBoardNameMap({});
      return;
    }
    const allNames: string[] = [];
    navItems.forEach(item => {
      allNames.push(item.name);
      Object.values(item.boards).forEach(board => {
        if (board.is_active) allNames.push(board.name);
      });
    });
    const unique = [...new Set(allNames)];
    translateBatch(unique, language).then(translated => {
      const map: Record<string, string> = {};
      unique.forEach((name, i) => { map[name] = translated[i] || name; });
      setBoardNameMap(map);
    });
  }, [language, navItems]);

  // Auto-translate prompt text and titles when language or prompts change
  useEffect(() => {
    if (language === 'en' || prompts.length === 0) {
      setTranslatedCxoTexts({});
      setTranslatedCxoTitles({});
      return;
    }
    const texts = prompts.map(p => p.prompt_text || '');
    translateBatch(texts, language).then(translated => {
      const map: Record<string, string> = {};
      prompts.forEach((p, i) => { map[p.id] = translated[i] || texts[i]; });
      setTranslatedCxoTexts(map);
    });
    const titles = prompts.map(p => p.prompt_title || '');
    if (titles.some(t => t.trim() !== '')) {
      translateBatch(titles, language).then(translated => {
        const map: Record<string, string> = {};
        prompts.forEach((p, i) => { if (p.prompt_title) map[p.id] = translated[i] || titles[i]; });
        setTranslatedCxoTitles(map);
      });
    }
  }, [language, prompts]);

  // Translate run result when language or runResult changes
  useEffect(() => {
    if (!runResult || language === 'en') {
      setTranslatedCxoResultColumns([]);
      setTranslatedCxoResultData([]);
      setTranslatedCxoResultMessages([]);
      return;
    }
    const columns = runResult.table?.columns ?? [];
    const messages: string[] = Array.isArray(runResult.message) ? runResult.message : (runResult.message ? [runResult.message as unknown as string] : []);
    const tableData = runResult.table?.data ?? [];

    // Format numbers synchronously; collect strings for translation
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

    const allTexts = [...columns, ...messages, ...stringCellTexts];
    if (!allTexts.some(t => t.trim())) {
      setTranslatedCxoResultData(formattedData);
      return;
    }

    translateBatch(allTexts, language).then(translated => {
      const colEnd = columns.length;
      const msgEnd = colEnd + messages.length;
      setTranslatedCxoResultColumns(translated.slice(0, colEnd));
      setTranslatedCxoResultMessages(translated.slice(colEnd, msgEnd));
      stringCellCoords.forEach(({ row, col }, i) => {
        formattedData[row][col] = translated[msgEnd + i] || tableData[row][col];
      });
      setTranslatedCxoResultData(formattedData);
    });
  }, [runResult, language]);

  // Also reload cxoGeneratedPromptIds when selectedBoardId changes (handles modal open without re-fetch)
  useEffect(() => {
    if (!selectedBoardId) { setCxoGeneratedPromptIds(new Set()); return; }
    try {
      const genStored = localStorage.getItem(`gen_prompt_ids_${selectedBoardId}`);
      setCxoGeneratedPromptIds(genStored ? new Set(JSON.parse(genStored).map(String)) : new Set());
    } catch { setCxoGeneratedPromptIds(new Set()); }
  }, [selectedBoardId]);

  const handleMainBoardClick = (id: string) => setSelectedMainBoardId(id);
  const handleBackClick = () => { setActiveTab("prompts"); setSelectedMainBoardId(null); };
  const handleBoardClick = async (id: string) => {
    setBoardCheckLoading(id);
    setNoPromptsBoard(null);
    setRunResult(null);
    setNewPromptName('');
    setPromptHeader('');
    setSelectedPrompt(null);
    setIsRunClicked(false);
    try {
      const res = await fetch(`${API_BASE_URL}/main-boards/boards/prompts/boards/${id}`, { headers: { "X-API-Key": EXCEL_API_KEY } });
      if (!res.ok) { setNoPromptsBoard(id); showToast("No prompts available in this board.", 'info'); return; }
      const data = await res.json();
      if (!Array.isArray(data) || data.length === 0) { setNoPromptsBoard(id); showToast("No prompts available in this board.", 'info'); return; }
      setPrompts(data);
      setActiveTab("prompts");
      setSelectedBoardId(id);
      setShowBoardModal(true);
    } catch {
      setNoPromptsBoard(id);
      showToast("No prompts available in this board.", 'info');
    } finally {
      setBoardCheckLoading(null);
    }
  };
  const handleDemoBoardClick = async (boardId: number, mainBoardId: number, boardName: string) => {
    setBoardCheckLoading(String(boardId));
    setRunResult(null);
    setNewPromptName('');
    setPromptHeader('');
    setSelectedPrompt(null);
    setIsRunClicked(false);
    setNoPromptsBoard(null);
    try {
      const res = await fetch(`${API_BASE_URL}/demo/prompts/board/${mainBoardId}/${boardId}`, { headers: { "X-API-Key": EXCEL_API_KEY } });
      if (!res.ok) { showToast("Failed to load demo board prompts."); return; }
      const data = await res.json();
      const promptsList: Prompt[] = Array.isArray(data) ? data : (data.data ?? data.items ?? []);
      if (promptsList.length === 0) { showToast("No prompts available in this board.", 'info'); return; }
      setPrompts(promptsList);
      setActiveTab("prompts");
      setIsDemoBoard(true);
      setSelectedDemoBoardId(boardId);
      setDemoBoardName(boardName);
      setSelectedBoardId(null);
      setShowBoardModal(true);
    } catch { showToast("Error loading demo board."); }
    finally { setBoardCheckLoading(null); }
  };

  const handleCloseBoardModal = () => {
    setShowBoardModal(false); setSelectedBoardId(null); setActiveTab("prompts");
    setSelectedPrompt(null); setNewPromptName(''); setPromptHeader(''); setIsRunClicked(false); setRunResult(null);
    setIsDemoBoard(false); setSelectedDemoBoardId(null); setDemoBoardName('');
    setShowBoardDropdown(false); setShowPromptsModal(false);
  };
  const handleViewPromptsClick = () => setShowPromptsModal(true);
  const handleClosePromptsModal = () => { setShowPromptsModal(false); setCurrentPromptIndex(0); setSearchTerm(''); };
  const handlePromptClick = (prompt: Prompt) => {
    setNewPromptName(prompt.prompt_text);
    setPromptHeader(headerFor(String(prompt.id)) || prompt.prompt_title || '');
    setSelectedPrompt(prompt);
    setShowPromptsModal(false);
    textareaRef.current?.focus();
  };

  const selectedMainBoard = navItems.find(i => i.main_board_id === selectedMainBoardId)
    ?? navItems.find(i => selectedBoardId != null && selectedBoardId in i.boards);

  const handleLogout = () => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('currentUserData');
      ['loggedInUserEmail','loggedInUserId','loggedInUserRole','loggedInUserName','client_user_id'].forEach(k => localStorage.removeItem(k));
    }
    router.replace('/Login');
  };

  const handleSettingsClick = () => { setShowSettingsModal(true); setShowDropdown(false); };

  const handlePasswordUpdate = async () => {
    if (!passwordData.currentPassword || !passwordData.newPassword || !passwordData.confirmPassword) {
      showToast('Please fill in all password fields', 'error'); return;
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      showToast('New password and confirm password do not match', 'error'); return;
    }
    if (passwordData.newPassword.length < 8) {
      showToast('Password must be at least 8 characters long', 'error'); return;
    }
    setIsUpdatingPassword(true);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/change-password?user_id=${userData.userId}`, {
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
        showToast(result.message || 'Password updated successfully!', 'info');
        setShowSettingsModal(false);
        setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        const errorData = await response.json();
        showToast(errorData.message || 'Failed to update password', 'error');
      }
    } catch {
      showToast('An error occurred while updating password', 'error');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const toggleMobileMenu = () => setIsMobileMenuOpen(!isMobileMenuOpen);

  const fetchDemoMainBoards = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/demo/main-boards`, { headers: { accept: "application/json", "X-API-Key": EXCEL_API_KEY } });
      if (res.ok) { const json = await res.json(); setDemoMainBoards(Array.isArray(json) ? json : (json.data ?? [])); }
    } catch {}
  };
  const fetchDemoBoards = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/demo/boards`, { headers: { accept: "application/json", "X-API-Key": EXCEL_API_KEY } });
      if (res.ok) { const json = await res.json(); setDemoBoards(Array.isArray(json) ? json : (json.data ?? [])); }
    } catch {}
  };
  const toggleDemoRef = () => {
    const opening = !isDemoRefOpen;
    setIsDemoRefOpen(opening);
    setActiveDemoMainBoard(null);
    if (opening) {
      setIsDemoLoading(true);
      Promise.all([fetchDemoMainBoards(), fetchDemoBoards()]).finally(() => setIsDemoLoading(false));
      setCxoView("home");
      setHomeSection("demo");
    }
  };

  const downloadExcel = () => {
    if (!runResult?.table || runResult.table.data.length === 0) { showToast("No data to download.", 'info'); return; }
    const ws = XLSX.utils.aoa_to_sheet([runResult.table.columns, ...runResult.table.data]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Table Data");
    const excelBuffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const data = new Blob([excelBuffer], { type: "application/octet-stream" });
    saveAs(data, "table_data.xlsx");
  };

  // returnBase64=true builds the same deck but returns it (for Send Email) instead of downloading.
  const downloadPPT = async (includeTableData = true, tableRowOption = 'limited', returnBase64 = false): Promise<string | void> => {
    try {
      let ppt = new PptxGenJS();
      ppt.author = "Data Analysis Tool";
      ppt.subject = "Data Analysis Results";
      ppt.title = "Insight Analysis Report";

      const THEME = {
        primary: "2B579A", secondary: "4472C4", accent1: "ED7D31",
        accent2: "70AD47", accent3: "5B9BD5", background: "FFFFFF",
        text: "2F3542", headerBackground: "F2F2F2"
      };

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

      // Title slide
      const titleSlide = ppt.addSlide({ masterName: "MASTER_SLIDE" });
      titleSlide.addText("Insights Analysis Report", { x: 0.5, y: 2.0, fontFace: "Arial", fontSize: 36, color: THEME.primary, bold: true, align: "center" });
      titleSlide.addText("Generated on " + new Date().toLocaleDateString(), { x: 0.5, y: 3.0, fontFace: "Arial", fontSize: 18, color: THEME.text, align: "center" });

      // Prompt slide
      if (newPromptName.trim()) {
        const promptSlide = ppt.addSlide({ masterName: "MASTER_SLIDE" });
        promptSlide.addText("Current Prompt", { x: 0.5, y: 0.12, w: 8.5, fontFace: "Arial", fontSize: 20, color: "FFFFFF", bold: true, align: "left" });
        promptSlide.addText("Query entered by the user", { x: 0.5, y: 0.78, w: 8.5, fontFace: "Arial", fontSize: 11, color: "888888", italic: true, align: "left" });
        const estimatedLines = Math.ceil(newPromptName.trim().length / 80);
        const boxHeight = Math.min(Math.max(estimatedLines * 0.35 + 0.4, 1.0), 4.5);
        promptSlide.addText(newPromptName.trim(), { x: 0.5, y: 1.15, w: 8.5, h: boxHeight, fontFace: "Arial", fontSize: 15, color: THEME.text, fill: { color: "EEF2FF" }, line: { color: "4472C4", pt: 1 }, wrap: true, valign: "middle", align: "left", lineSpacing: 22, margin: [10, 14, 10, 14] });
      }

      // Table data slides
      if (includeTableData && runResult?.table && runResult.table.data.length > 0) {
        try {
          const columns = runResult.table.columns;
          const tableHeader = columns.map(col => ({ text: col, fontFace: "Arial", bold: true, fill: THEME.headerBackground, color: THEME.primary, fontSize: 11 }));
          const dataToDisplay = tableRowOption === 'all' ? runResult.table.data : runResult.table.data.slice(0, 20);
          const COLUMNS_PER_SLIDE_THRESHOLD = 8;

          if (columns.length > COLUMNS_PER_SLIDE_THRESHOLD) {
            const columnsPerSlide = 8;
            const totalColumnSlides = Math.ceil(columns.length / columnsPerSlide);
            for (let colSlideIndex = 0; colSlideIndex < totalColumnSlides; colSlideIndex++) {
              const startCol = colSlideIndex * columnsPerSlide;
              const endCol = Math.min(startCol + columnsPerSlide, columns.length);
              const currentColumnSet = columns.slice(startCol, endCol);
              const partialTableHeader = currentColumnSet.map(col => ({ text: col, fontFace: "Arial", bold: true, fill: THEME.headerBackground, color: THEME.primary, fontSize: 11 }));
              const rowsPerSlide = 15;
              const rowSlidesNeeded = Math.ceil(dataToDisplay.length / rowsPerSlide);
              for (let rowSlideIndex = 0; rowSlideIndex < rowSlidesNeeded; rowSlideIndex++) {
                const startRow = rowSlideIndex * rowsPerSlide;
                const endRow = Math.min(startRow + rowsPerSlide, dataToDisplay.length);
                const currentRows = dataToDisplay.slice(startRow, endRow).map(row => row.slice(startCol, endCol).map(cell => ({ text: String(cell || ''), fontFace: "Arial", fontSize: 10, color: THEME.text })));
                const tableSlide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });
                tableSlide.addText(`Table Data - Columns ${startCol + 1}-${endCol}`, { x: 0.5, y: 0.5, fontSize: 18, fontFace: "Arial", color: THEME.primary, bold: true });
                tableSlide.addText(`Rows ${startRow + 1}-${endRow} of ${dataToDisplay.length}`, { x: 0.5, y: 1.0, fontSize: 14, fontFace: "Arial", color: THEME.secondary });
                const availableWidth = 8.5;
                const colWidth = availableWidth / currentColumnSet.length;
                tableSlide.addTable([partialTableHeader, ...currentRows], { x: 0.5, y: 1.4, w: availableWidth, border: { pt: 0.5, color: "CFCFCF" }, colW: currentColumnSet.map(() => colWidth), rowH: Array(currentRows.length + 1).fill(0.3), fill: { color: "FFFFFF" }, valign: "middle", align: "center", fontSize: 10, autoPage: true });
              }
            }
          } else {
            const rowsPerSlide = 10;
            const totalSlides = Math.ceil(dataToDisplay.length / rowsPerSlide);
            for (let slideIndex = 0; slideIndex < totalSlides; slideIndex++) {
              const startRow = slideIndex * rowsPerSlide;
              const endRow = Math.min(startRow + rowsPerSlide, dataToDisplay.length);
              const currentRows = dataToDisplay.slice(startRow, endRow).map(row => row.map(cell => ({ text: String(cell || ''), fontFace: "Arial", fontSize: 10, color: THEME.text })));
              const tableSlide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });
              tableSlide.addText(`Table Data (${slideIndex + 1}/${totalSlides})`, { x: 0.5, y: 0.7, fontSize: 20, fontFace: "Arial", color: THEME.primary, bold: true });
              tableSlide.addTable([tableHeader, ...currentRows], { x: 0.5, y: 1.3, w: 8.5, border: { pt: 0.5, color: "CFCFCF" }, colW: columns.map(() => 8.5 / columns.length), rowH: Array(currentRows.length + 1).fill(0.3), fill: { color: "FFFFFF" }, valign: "middle" });
              const rowInfoText = tableRowOption === 'all'
                ? `Showing rows ${startRow + 1} to ${endRow} of ${dataToDisplay.length} total rows`
                : `Showing rows ${startRow + 1} to ${endRow} of 20 ${runResult.table.data.length > 20 ? `(limited from ${runResult.table.data.length} total rows)` : ''}`;
              tableSlide.addText(rowInfoText, { x: 0.5, y: 6.5, fontSize: 10, fontFace: "Arial", italic: true, color: "666666" });
            }
          }
        } catch (error) {
          console.error("Error creating table slides:", error);
        }
      }

      // Chart slides — capture canvas images
      if (runResult?.charts && runResult.charts.length > 0) {
        const chartsGrid = document.getElementById('cxo-charts-grid');
        const canvases = chartsGrid ? chartsGrid.querySelectorAll("canvas") : document.querySelectorAll("canvas");

        runResult.charts.forEach((chart, index) => {
          const slide = ppt.addSlide({ masterName: "CLEAN_MASTER_SLIDE" });
          slide.addText(chart.chart_type.toUpperCase() + " Chart", { x: 0.5, y: 0.7, fontSize: 20, fontFace: "Arial", color: THEME.primary, bold: true, align: "left" });
          const canvas = canvases[index] as HTMLCanvasElement;
          if (canvas) {
            const imgData = canvas.toDataURL("image/png", 1.0);
            slide.addImage({ data: imgData, x: 0.5, y: 1.3, w: 4.5, h: 3.5 });
          } else {
            slide.addText("Chart not available", { x: 0.5, y: 2, fontSize: 14, color: "FF0000" });
          }
          if (chart.insight?.length) {
            slide.addText("Key Insights:", { x: 5.5, y: 1.3, fontSize: 14, fontFace: "Arial", color: THEME.primary, bold: true });
            const maxInsights = Math.min(6, chart.insight.length);
            chart.insight.slice(0, maxInsights).forEach((insight, i) => {
              const text = insight.length > 80 ? insight.substring(0, 77) + "..." : insight;
              slide.addText(text, { x: 5.5, y: 1.7 + i * 0.4, w: 3.5, fontSize: 11, bullet: true, color: THEME.text });
            });
          }
        });
      }

      let fileName = "CXO_Report";
      if (!includeTableData) fileName += "_Charts_Only";
      else if (tableRowOption === 'all') fileName += "_All_Data";
      else fileName += "_Limited_Data";
      fileName += ".pptx";
      if (returnBase64) return (await ppt.write({ outputType: 'base64' })) as string;
      await ppt.writeFile({ fileName });
    } catch (e) {
      console.error(e);
      if (returnBase64) throw e;
    }
  };

  const sendViaWhatsapp = async () => {
    const digitsOnly = whatsappPhone.replace(/[^0-9]/g, '');
    if (!digitsOnly) {
      showToast('Please enter a phone number');
      return;
    }
    if (digitsOnly.length < 10) {
      showToast('Please enter a valid phone number with country code');
      return;
    }
    setIsSendingWhatsapp(true);
    try {
      // Generate PPT client-side using PptxGenJS (same as download/email, avoids CORS/backend issues)
      const pptBase64 = await downloadPPT(
        whatsappReportType === 'complete',
        whatsappTableOption,
        true
      ) as string;

      if (!pptBase64) {
        throw new Error('Failed to generate PPT — please check that there is chart/table data available.');
      }

      const response = await fetch('/api/send-report-whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: digitsOnly, pptBase64 }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || result.error || `HTTP ${response.status}`);
      }

      showToast('Report sent via WhatsApp successfully!', 'success');
      setWhatsappPhone('');
    } catch (error) {
      console.error('Error sending WhatsApp message:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      showToast(`Failed to send via WhatsApp: ${errorMessage}`);
    } finally {
      setIsSendingWhatsapp(false);
      setShowWhatsappModal(false);
      setShowDownloadModal(false);
    }
  };

  const sendViaEmail = async () => {
    const recipient = emailData.email.trim();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      showToast('Please enter a valid recipient email address.');
      return;
    }
    setIsSendingEmail(true);
    try {
      const includeTable = emailData.reportType === 'complete';
      const pptBase64 = await downloadPPT(includeTable, emailData.tableOption, true);
      if (!pptBase64) throw new Error('Failed to generate the PPT report.');
      const res = await fetch('/api/send-report-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientEmail: recipient,
          subject: emailData.subject || 'Your Data Analysis Report',
          message: emailData.message || '',
          reportType: includeTable ? 'complete' : 'charts-only',
          tableOption: emailData.tableOption,
          pptBase64,
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        const errMsg = result.error || result.message || `HTTP ${res.status}`;
        if (String(errMsg).includes('OverQuota') || String(errMsg).includes('out of storage space')) {
          throw new Error("The recipient's inbox is full. Please use a different email address.");
        }
        throw new Error(errMsg);
      }
      showToast('Email sent successfully!', 'success');
      setShowEmailModal(false);
    } catch (err) {
      showToast(`Failed to send email: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleRePrompt = async () => {
    setIsLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/main-boards/boards/prompts/re_prompt`, null, {
        params: { input_text: newPromptName, board_id: selectedBoardId },
        headers: { "X-API-Key": EXCEL_API_KEY },
      });
      setNewPromptName(res.data.newPromptName || res.data);
      textareaRef.current?.focus();
    } catch (error) {
      if (axios.isAxiosError(error)) showToast(`Server Error (${error.response?.status || 'Unknown'}): ${error.response?.data?.message || error.message}`);
      else if (error instanceof Error) showToast(`Error: ${error.message}`);
      else showToast('An unknown error occurred.');
    } finally { setIsLoading(false); }
  };

  const handleSavePrompt = async () => {
    if (!promptHeader.trim()) { showToast('Please give the prompt header.', 'info'); return; }
    if (!newPromptName.trim()) { showToast('Prompt cannot be empty!'); return; }
    if (!selectedBoardId) { showToast('Error: board is not selected.'); return; }
    setIsLoading(true);
    try {
      let loggedInUserName: string | null = null;
      try {
        const stored = sessionStorage.getItem('currentUserData');
        if (stored) { const d = JSON.parse(stored); loggedInUserName = d.userName; }
      } catch {}
      if (!loggedInUserName) loggedInUserName = localStorage.getItem('loggedInUserName');
      if (!loggedInUserName || loggedInUserName.trim() === '' || loggedInUserName === 'Unknown User') {
        showToast('Error: User name missing. Please log in again.'); setIsLoading(false); return;
      }
      const response = await fetch(`${API_BASE_URL}/main-boards/boards/prompts/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': EXCEL_API_KEY },
        body: JSON.stringify({ board_id: selectedBoardId, prompt_text: newPromptName.trim(), prompt_out: 'out_string', user_name: loggedInUserName, created_by: loggedInUserName }),
      });
      if (!response.ok) {
        const err = await response.json();
        showToast(`Failed to save prompt: ${err.message || 'Unknown error'}`); setIsLoading(false); return;
      }
      const newPromptData = await response.json();
      if (newPromptData?.id != null) {
        const newId = String(newPromptData.id);
        const header = promptHeader.trim();
        savePromptHeaderText(newId, header);
        setCommentHeaders(prev => ({ ...prev, [newId]: header }));
        try {
          await fetch(`${API_BASE_URL}/main-boards/boards/prompts/${newId}/comments?comment_text=${encodeURIComponent(PROMPT_HEADER_PREFIX + header)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-API-Key': EXCEL_API_KEY },
          });
        } catch { /* header still kept locally */ }
      }
      setPrompts(prev => [...prev, newPromptData]);
      showToast('Prompt saved successfully!', 'info');
    } catch (error) {
      showToast('Network error: Failed to save the prompt.');
    } finally { setIsLoading(false); }
  };

  if (!isMounted || loading) return <div className="flex items-center justify-center h-screen text-sm text-gray-500">Loading...</div>;

  if (!userData.userId) return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="text-center">
        <h2 className="text-base font-semibold mb-3">Authentication Required</h2>
        <p className="mb-3 text-sm text-gray-600">Please log in to access this page.</p>
        <button onClick={() => router.push('/')} className="bg-blue-600 text-white px-3 py-1.5 rounded text-sm hover:bg-blue-700">Go to Login</button>
      </div>
    </div>
  );

  const CHART_COLORS = [
    '#2563EB',
    '#E8527C',
    '#14A59B',
    'rgba(255, 206, 86, 0.8)',
    'rgba(153, 102, 255, 0.8)',
    'rgba(255, 159, 64, 0.8)',
    'rgba(199, 199, 199, 0.8)',
    'rgba(83, 102, 255, 0.8)',
    'rgba(40, 159, 64, 0.8)',
    'rgba(210, 99, 132, 0.8)',
  ];

  const getPieData = (chartData: ChartData) => {
    if (!chartData?.data_format) return { labels: [], datasets: [{ data: [], backgroundColor: [] }] };
    const { labels = [], values = [] } = chartData.data_format;
    return {
      labels,
      datasets: [{
        data: values as number[],
        backgroundColor: labels.map((_, idx) => CHART_COLORS[idx % CHART_COLORS.length]),
        borderColor: '#fff',
        borderWidth: 2,
      }],
    };
  };

  const getChartData = (chartData: ChartData, type: "bar" | "line") => {
    if (!chartData?.data_format) return { labels: [], datasets: [] };
    const { labels = [], categories, values = [] } = chartData.data_format;
    // Backend sends `values` nested per category ([[..], [..]]) for true
    // multi-series charts, but flat ([..]) when there's only one series.
    const isNested = Array.isArray(values) && Array.isArray((values as number[][])[0]);
    return {
      labels,
      datasets: (categories || []).map((cat, i) => {
        const data = isNested ? ((values as number[][])[i] ?? []) : (values as number[]);
        if (type === 'line') {
          // First series gets the soft blue area fill; extra series stay as plain lines.
          const isPrimary = i === 0;
          return {
            label: cat,
            data,
            borderColor: isPrimary ? '#2563EB' : CHART_COLORS[i % CHART_COLORS.length],
            backgroundColor: isPrimary
              ? (ctx: { chart: ChartJS }) => {
                  const { ctx: c, chartArea } = ctx.chart;
                  if (!chartArea) return 'rgba(37,99,235,0.18)';
                  const g = c.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
                  g.addColorStop(0, 'rgba(37,99,235,0.32)');
                  g.addColorStop(1, 'rgba(37,99,235,0.04)');
                  return g;
                }
              : CHART_COLORS[i % CHART_COLORS.length],
            pointBackgroundColor: isPrimary ? '#2563EB' : CHART_COLORS[i % CHART_COLORS.length],
            borderWidth: 2,
            fill: isPrimary,
            tension: 0.35,
          };
        }
        return {
          label: cat,
          data,
          backgroundColor: labels.map((_, idx) => CHART_COLORS[idx % CHART_COLORS.length]),
          borderColor: CHART_COLORS[i % CHART_COLORS.length],
          borderWidth: 0,
          borderRadius: 6,
        };
      }),
    };
  };

  const renderChart = (chart: ChartData) => {
    const legend = { display: true, position: 'bottom' as const, labels: { usePointStyle: true, boxWidth: 8, padding: 14 } };
    const scales = {
      x: { grid: { display: false } },
      y: { beginAtZero: true, grid: { color: '#EEF2FA' } },
    };
    if (chart.chart_type === 'pie') return <Pie data={getPieData(chart)} options={{ maintainAspectRatio: false, plugins: { legend } }} />;
    if (chart.chart_type === 'bar') return <Bar data={getChartData(chart, 'bar')} options={{ maintainAspectRatio: false, plugins: { legend }, scales }} />;
    if (chart.chart_type === 'line') return <Line data={getChartData(chart, 'line') as ChartJsData<'line'>} options={{ maintainAspectRatio: false, plugins: { legend }, scales }} />;
    return null;
  };

  const cardIconStyles = [
    { Icon: BarChart2,      iconColor: 'text-orange-400',  bg: 'bg-orange-50',  textColor: 'text-orange-500', hoverBorder: 'hover:border-orange-400 hover:ring-1 hover:ring-orange-400'  },
    { Icon: FileText,       iconColor: 'text-purple-400',  bg: 'bg-purple-50',  textColor: 'text-purple-500', hoverBorder: 'hover:border-purple-400 hover:ring-1 hover:ring-purple-400'  },
    { Icon: PieChart,       iconColor: 'text-blue-400',    bg: 'bg-blue-50',    textColor: 'text-blue-500', hoverBorder: 'hover:border-blue-400 hover:ring-1 hover:ring-blue-400'    },
    { Icon: TrendingUp,     iconColor: 'text-green-400',   bg: 'bg-green-50',   textColor: 'text-green-500', hoverBorder: 'hover:border-green-400 hover:ring-1 hover:ring-green-400'   },
    { Icon: Database,       iconColor: 'text-rose-400',    bg: 'bg-rose-50',    textColor: 'text-rose-500', hoverBorder: 'hover:border-rose-400 hover:ring-1 hover:ring-rose-400'    },
    { Icon: Users,          iconColor: 'text-indigo-400',  bg: 'bg-indigo-50',  textColor: 'text-indigo-500', hoverBorder: 'hover:border-indigo-400 hover:ring-1 hover:ring-indigo-400'  },
    { Icon: LayoutDashboard,iconColor: 'text-teal-400',    bg: 'bg-teal-50',    textColor: 'text-teal-500', hoverBorder: 'hover:border-teal-400 hover:ring-1 hover:ring-teal-400'    },
    { Icon: BookOpen,       iconColor: 'text-amber-400',   bg: 'bg-amber-50',   textColor: 'text-amber-500', hoverBorder: 'hover:border-amber-400 hover:ring-1 hover:ring-amber-400'   },
  ];


  return (
    <div className={`cxo-root ${bricolage.variable} ${dmSans.variable} flex h-screen overflow-hidden bg-[#F5F8FD]`}>
      <style>{`
        .cxo-root { font-family: var(--font-dm-sans), system-ui, sans-serif; }
        .cxo-root h1, .cxo-root h2, .cxo-root h3, .cxo-root h4, .cxo-root h5, .cxo-heading { font-family: var(--font-bricolage), system-ui, sans-serif; }
        .cxo-sidebar-nav::-webkit-scrollbar { width: 4px; }
        .cxo-sidebar-nav::-webkit-scrollbar-track { background: #e5e7eb; border-radius: 4px; }
        .cxo-sidebar-nav::-webkit-scrollbar-thumb { background: #3b82f6; border-radius: 4px; }
        .cxo-sidebar-nav::-webkit-scrollbar-thumb:hover { background: #2563eb; }
      `}</style>

      {/* Sidebar */}
      <div className={`hidden md:flex flex-col bg-white border-r border-gray-200 flex-shrink-0 transition-all duration-300 overflow-hidden ${isSidebarCollapsed ? 'w-14' : 'w-60'}`}>
        {/* Logo + collapse button row */}
        <div className="flex items-center justify-between px-3 py-4 border-b border-[#DCE5F5] flex-shrink-0">
          {!isSidebarCollapsed && (
            <div className="flex-1 flex items-center justify-center">
              {orgLogoUrl ? (
                <img src={orgLogoUrl} alt="Logo" width={160} height={56} className="max-h-14 w-auto object-contain" />
              ) : (
                <div className="h-14 w-32 bg-gray-200 animate-pulse rounded" />
              )}
            </div>
          )}
          <button
            onClick={() => setIsSidebarCollapsed(v => !v)}
            className="flex items-center justify-center w-7 h-7 rounded border border-gray-300 bg-white hover:bg-gray-100 transition-colors flex-shrink-0 ml-auto"
          >
            <ChevronRight className={`w-4 h-4 text-gray-600 transition-transform duration-300 ${isSidebarCollapsed ? '' : 'rotate-180'}`} />
          </button>
        </div>

        {/* Nav items */}
        <nav className="cxo-sidebar-nav flex-1 py-2 px-2 flex flex-col gap-1 overflow-y-auto" style={{ scrollbarWidth: 'thin', scrollbarColor: '#3b82f6 #e5e7eb' }}>
          {/* Search bar */}
          {!isSidebarCollapsed && (
            <div className="relative mb-2">
              <input type="text" placeholder={t('sidebar.searchBoards')} value={sidebarSearch}
                onChange={e => setSidebarSearch(e.target.value)}
                className="w-full py-1.5 pl-3 pr-7 text-xs border border-gray-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-400 bg-white" />
              {sidebarSearch && (
                <button onClick={() => setSidebarSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs">×</button>
              )}
            </div>
          )}

          {/* search highlight helper */}
          {(() => {
            const q = sidebarSearch.trim().toLowerCase();
            const hl = (text: string) => {
              if (!q) return <span>{text}</span>;
              const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
              return (
                <span>
                  {parts.map((p, i) =>
                    p.toLowerCase() === q
                      ? <mark key={i} className="bg-yellow-200 text-yellow-900 rounded-sm px-0.5 not-italic">{p}</mark>
                      : p
                  )}
                </span>
              );
            };

            // compute visible items based on search
            const dashboardVisible = !hideUsRestrictedTabs && (!q || 'dashboard'.includes(q));
            const liveDataVisible = !hideUsRestrictedTabs && (!q || 'live data'.includes(q));
            const demoMbFiltered = demoMainBoards.filter(mb => {
              if (!q) return true;
              if (mb.name.toLowerCase().includes(q)) return true;
              return demoBoards.some(b => b.main_board_id === mb.id && b.name.toLowerCase().includes(q));
            });
            const demoSectionVisible = !q || 'demo reference'.includes(q) || demoMbFiltered.length > 0;
            const navFiltered = navItems.filter(item => {
              if (!q) return true;
              if (item.name.toLowerCase().includes(q)) return true;
              return Object.values(item.boards).some(b => b.is_active && b.name.toLowerCase().includes(q));
            });

            return (
              <>
                {/* ── Dashboard ── */}
                {/* {dashboardVisible && (
                  <button
                    onClick={() => setCxoView("dashboard")}
                    title="Dashboard"
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${cxoView === "dashboard" ? "bg-blue-500 text-white" : "text-gray-700 hover:bg-blue-100"}`}
                  >
                    <span className="w-3 h-3 flex-shrink-0" />
                    <LayoutDashboard className="w-4 h-4 flex-shrink-0" />
                    {!isSidebarCollapsed && <span className="ml-0.5">{hl("Dashboard")}</span>}
                  </button>
                )} */}

                {/* ── Live Data ── */}
                {liveDataVisible && (
                  <button
                    onClick={() => setCxoView("livedata")}
                    title="Live Data"
                    className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${isSidebarCollapsed ? 'justify-center' : ''} ${cxoView === "livedata" ? "bg-blue-500 text-white" : "text-gray-700 hover:bg-blue-100"}`}
                  >
                    {!isSidebarCollapsed && <span className="w-3 h-3 flex-shrink-0" />}
                    <Database className="w-4 h-4 flex-shrink-0" />
                    {!isSidebarCollapsed && <span className="ml-0.5">{hl("Live Data")}</span>}
                  </button>
                )}

                {/* ── Demo Reference ── */}
                {/* {demoSectionVisible && (
                  <div>
                    <button
                      onClick={toggleDemoRef}
                      title="Demo Reference"
                      className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${isDemoRefOpen || q ? "bg-blue-500 text-white" : "text-gray-700 hover:bg-blue-100"}`}
                    >
                      <ChevronRight className={`w-3 h-3 flex-shrink-0 transition-transform duration-200 ${isDemoRefOpen || q ? "rotate-90" : ""}`} />
                      <Database className="w-4 h-4 flex-shrink-0" />
                      {!isSidebarCollapsed && <span className="ml-0.5">{hl("Demo Reference")}</span>}
                    </button>
                    {(isDemoRefOpen || !!q) && !isSidebarCollapsed && (
                      <div className="ml-3 mt-0.5 space-y-0.5">
                        {isDemoLoading ? (
                          <div className="text-xs text-gray-400 px-3 py-1">Loading...</div>
                        ) : demoMbFiltered.map(mb => {
                          const mbId = String(mb.id);
                          const mbMatches = mb.name.toLowerCase().includes(q);
                          const boardsForMb = demoBoards.filter(b => {
                            if (b.main_board_id !== mb.id) return false;
                            if (!q) return true;
                            return mbMatches || b.name.toLowerCase().includes(q);
                          });
                          const isExpMb = activeDemoMainBoard === mbId || (!!q && boardsForMb.some(b => b.name.toLowerCase().includes(q)));
                          return (
                            <div key={mbId}>
                              <button
                                onClick={() => setActiveDemoMainBoard(prev => prev === mbId ? null : mbId)}
                                className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${isExpMb ? "bg-blue-400 text-white" : "text-gray-700 hover:bg-blue-50"}`}
                              >
                                <ChevronRight className={`w-3 h-3 flex-shrink-0 transition-transform duration-200 ${isExpMb ? "rotate-90" : ""}`} />
                                <span className="truncate">{hl(mb.name)}</span>
                              </button>
                              {isExpMb && (
                                <div className="ml-5 mt-0.5 space-y-0.5">
                                  {boardsForMb.length === 0
                                    ? <div className="text-xs text-gray-400 px-2 py-1">No boards</div>
                                    : boardsForMb.map(board => (
                                        <button key={board.id}
                                          onClick={() => handleDemoBoardClick(board.id, mb.id, board.name)}
                                          disabled={boardCheckLoading === String(board.id)}
                                          className={`w-full text-left px-2 py-1.5 rounded text-xs transition-colors disabled:opacity-50 ${q && board.name.toLowerCase().includes(q) ? 'bg-yellow-50 text-yellow-900 hover:bg-yellow-100' : 'text-gray-600 hover:bg-blue-50 hover:text-blue-700'}`}
                                        >
                                          {boardCheckLoading === String(board.id)
                                            ? <span className="flex items-center gap-1"><span className="animate-spin inline-block w-3 h-3 border-b border-blue-600 rounded-full" />Loading...</span>
                                            : hl(board.name)}
                                        </button>
                                      ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )} */}

                {/* ── Mainboards (tree) ── */}
                {navFiltered.map(item => {
                  const mbId = item.main_board_id;
                  const mbMatches = item.name.toLowerCase().includes(q);
                  const activeBoards = Object.entries(item.boards).filter(([, b]) => {
                    if (!b.is_active) return false;
                    if (!q) return true;
                    return mbMatches || b.name.toLowerCase().includes(q);
                  });
                  const hasMatchingBoard = activeBoards.some(([, b]) => b.name.toLowerCase().includes(q));
                  const isExpMb = activeMainBoardInSidebar === mbId || (!!q && hasMatchingBoard);
                  return (
                    <div key={mbId}>
                      <button
                        onClick={() => setActiveMainBoardInSidebar(prev => prev === mbId ? null : mbId)}
                        title={item.name}
                        className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium transition-colors ${isSidebarCollapsed ? 'justify-center' : ''} ${isExpMb ? "bg-blue-500 text-white" : "text-gray-700 hover:bg-blue-100"}`}
                      >
                        {!isSidebarCollapsed && (
                          <ChevronRight className={`w-3 h-3 flex-shrink-0 transition-transform duration-200 ${isExpMb ? "rotate-90" : ""}`} />
                        )}
                        <BarChart2 className="w-4 h-4 flex-shrink-0" />
                        {!isSidebarCollapsed && <span className="ml-0.5 truncate">{hl(boardNameMap[item.name] || item.name)}</span>}
                      </button>
                      {isExpMb && !isSidebarCollapsed && (
                        <div className="ml-5 mt-0.5 space-y-0.5">
                          {activeBoards.length === 0
                            ? <div className="text-xs text-gray-400 px-2 py-1">No boards</div>
                            : activeBoards.map(([boardId, board]) => (
                                <button key={boardId}
                                  onClick={() => handleBoardClick(boardId)}
                                  disabled={boardCheckLoading === boardId}
                                  className={`w-full text-left px-2 py-1.5 rounded text-xs transition-colors disabled:opacity-50 ${q && board.name.toLowerCase().includes(q) ? 'bg-yellow-50 text-yellow-900 hover:bg-yellow-100' : 'text-gray-600 hover:bg-blue-50 hover:text-blue-700'}`}
                                >
                                  {boardCheckLoading === boardId
                                    ? <span className="flex items-center gap-1"><span className="animate-spin inline-block w-3 h-3 border-b border-blue-600 rounded-full" />Loading...</span>
                                    : hl(boardNameMap[board.name] || board.name)}
                                </button>
                              ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            );
          })()}

        </nav>
      </div>

      {/* Mobile sidebar overlay */}
      {isMobileMenuOpen && (
        <div className="md:hidden fixed inset-0 bg-black bg-opacity-50 z-40" onClick={toggleMobileMenu} />
      )}

      {/* Mobile sidebar */}
      <div className={`md:hidden fixed top-0 left-0 h-full bg-gray-200 z-50 transition-transform duration-300 w-60 ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="p-3">
          <div className="flex justify-between items-center mb-3">
            {orgLogoUrl
              ? <img src={orgLogoUrl} alt="Logo" className="h-14 object-contain" />
              : <Image src={loginImage} alt="Logo" width={130} height={56} className="rounded-md object-contain" />}
            <button onClick={toggleMobileMenu} className="p-1.5"><X className="w-5 h-5" /></button>
          </div>
          <nav className="mt-3 space-y-1.5">
            <button
              onClick={() => { setCxoView("home"); setSelectedMainBoardId(null); toggleMobileMenu(); }}
              className={`w-full text-left py-2 px-3 text-sm rounded ${cxoView === "home" ? "bg-blue-100 text-blue-700 font-medium" : "text-gray-700 hover:bg-gray-300"}`}
            >
              {t('header.home')}
            </button>
            <a href="/Container" className="block py-2 px-3 text-blue-600 text-sm hover:bg-gray-300 rounded">{t('header.consultant')}</a>
            <button onClick={handleLogout} className="w-full py-2 px-3 bg-blue-600 hover:bg-red-500 rounded text-white text-sm text-left">{t('header.logout')}</button>
          </nav>
        </div>
      </div>

      {/* Main area */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* Header */}
        <header className="bg-white border-b border-gray-200 px-5 py-2.5 flex items-center gap-4 w-full z-30 sticky top-0">
          {/* Mobile menu */}
          <button className="md:hidden" onClick={toggleMobileMenu}><Menu className="w-5 h-5 text-gray-600" /></button>

          {/* Panel tabs — CXO is the active one */}
          <nav className="flex-1 flex justify-center gap-8 self-stretch">
            <a href="/Container" className="flex items-center text-sm font-medium text-slate-500 border-b-2 border-transparent hover:text-[#2563EB] transition-colors">{t('header.consultant')}</a>
            <a href="/CXO" className="flex items-center text-sm font-semibold text-[#2563EB] border-b-2 border-[#2563EB]">{t('header.cxo')}</a>
          </nav>

          {/* Language selector + User info + settings */}
          <div className="flex items-center gap-3 flex-shrink-0">
            {/* Language Selector */}
            <LanguageSelector />

            {/* Account menu — avatar/name pill, opens name+email+Settings+Logout */}
            <div className="relative" ref={dropdownRef}>
              <button
                onClick={() => setShowDropdown(v => !v)}
                className="flex items-center gap-2.5 pl-1.5 pr-2 py-1 rounded-full hover:bg-[#E8EFFD] transition-colors"
              >
                <div className="w-8 h-8 rounded-full bg-[#2563EB] text-white flex items-center justify-center text-xs font-semibold flex-shrink-0">
                  {userData.userName ? userData.userName.charAt(0).toUpperCase() : <UserIcon className="w-3.5 h-3.5" />}
                </div>
                <span className="hidden sm:flex flex-col items-start leading-tight text-left max-w-[180px]">
                  <span className="text-sm font-semibold text-slate-800 truncate max-w-full">{userData.userName || 'Account'}</span>
                  <span className="text-xs text-slate-500 truncate max-w-full">{userData.email}</span>
                </span>
                <span className="w-8 h-8 rounded-full border border-[#DCE5F5] bg-white flex items-center justify-center text-slate-500" title="Settings">
                  <Settings className="w-4 h-4" />
                </span>
              </button>
              {showDropdown && (
                <div className="absolute right-0 mt-2 w-72 bg-white border border-[#DCE5F5] rounded-2xl shadow-lg z-50 overflow-hidden">
                  <div className="flex items-center gap-3 px-4 py-3.5">
                    <div className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center text-sm font-semibold flex-shrink-0">
                      {userData.userName ? userData.userName.charAt(0).toUpperCase() : <UserIcon className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">{userData.userName || 'N/A'}</p>
                      <p className="text-xs text-gray-500 truncate">{userData.email || 'N/A'}</p>
                    </div>
                  </div>
                  <div className="border-t border-gray-100">
                    <button onClick={handleSettingsClick} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 transition-colors">
                      <Settings className="w-4 h-4 text-gray-500" /><span>Settings</span>
                    </button>
                    <button onClick={handleLogout} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50 transition-colors">
                      <LogOut className="w-4 h-4" /><span>{t('header.logout')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Content */}
        <div className="flex-1 overflow-auto p-8">
          {cxoView === "dashboard" && !hideUsRestrictedTabs ? (
            <>
              <div className="mb-4">
                <button onClick={() => setCxoView("home")}
                  className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-600 border border-blue-400 rounded-md hover:bg-blue-50 transition-colors">
                  {t('header.back')}
                </button>
              </div>
              <KPIDashboard />
            </>
          ) : cxoView === "livedata" && !hideUsRestrictedTabs ? (
            <LiveDataModal onClose={() => setCxoView("home")} />
          ) : (
            <div className="p-6">

              {/* ── Sub-navigation: Mainboard boards ── */}
              {selectedMainBoardId ? (
                <>
                  <div className="flex items-center gap-3 mb-5">
                    <button onClick={() => setSelectedMainBoardId(null)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-600 border border-blue-400 rounded-md hover:bg-blue-50 transition-colors">
                      ← Back
                    </button>
                    <h2 className="text-sm font-bold text-gray-700">
                      {(() => { const n = navItems.find(i => i.main_board_id === selectedMainBoardId)?.name ?? "Boards"; return boardNameMap[n] || n; })()}
                    </h2>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 pb-3">
                    {Object.entries(navItems.find(i => i.main_board_id === selectedMainBoardId)?.boards ?? {})
                      .filter(([, b]) => b.is_active)
                      .map(([bid, board], idx) => {
                        const style = cardIconStyles[idx % cardIconStyles.length];
                        const isChecking = boardCheckLoading === bid;
                        return (
                          <button key={bid} onClick={() => handleBoardClick(bid)} disabled={isChecking}
                            className={`group bg-white border border-gray-200 rounded-xl p-6 flex flex-col items-center gap-3 shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 w-full disabled:opacity-50 ${style.hoverBorder}`}>
                            <div className={`w-16 h-16 rounded-full ${style.bg} flex items-center justify-center`}>
                              {isChecking ? <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600" /> : <style.Icon className={`w-8 h-8 ${style.iconColor}`} />}
                            </div>
                            <span className={`text-sm font-semibold text-center ${style.textColor}`}>{boardNameMap[board.name] || board.name}</span>
                            {boardPromptCounts[bid] !== undefined && (
                              <span className="text-xs text-gray-400 -mt-2">{boardPromptCounts[bid]} prompt{boardPromptCounts[bid] !== 1 ? 's' : ''}</span>
                            )}
                            <span className={`text-xs font-bold ${style.textColor} opacity-0 group-hover:opacity-100 transition-opacity -mt-1`}>Open board →</span>
                          </button>
                        );
                      })}
                  </div>
                </>

              ) : activeDemoMainBoard ? (
                /* ── Sub-navigation: Demo boards ── */
                <>
                  <div className="flex items-center gap-3 mb-5">
                    <button onClick={() => setActiveDemoMainBoard(null)}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-600 border border-blue-400 rounded-md hover:bg-blue-50 transition-colors">
                      ← Back
                    </button>
                    <h2 className="text-sm font-bold text-gray-700">
                      {demoMainBoards.find(m => String(m.id) === activeDemoMainBoard)?.name ?? "Demo Boards"}
                    </h2>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 pb-3">
                    {demoBoards.filter(b => b.main_board_id === parseInt(activeDemoMainBoard)).map((board, idx) => {
                      const style = cardIconStyles[idx % cardIconStyles.length];
                      const isChecking = boardCheckLoading === String(board.id);
                      return (
                        <button key={board.id}
                          onClick={() => handleDemoBoardClick(board.id, parseInt(activeDemoMainBoard), board.name)}
                          disabled={isChecking}
                          className={`group bg-white border border-gray-200 rounded-xl p-6 flex flex-col items-center gap-3 shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 w-full disabled:opacity-50 ${style.hoverBorder}`}>
                          <div className={`w-16 h-16 rounded-full ${style.bg} flex items-center justify-center`}>
                            {isChecking ? <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600" /> : <style.Icon className={`w-8 h-8 ${style.iconColor}`} />}
                          </div>
                          <span className={`text-sm font-semibold text-center ${style.textColor}`}>{board.name}</span>
                          {boardPromptCounts[String(board.id)] !== undefined && (
                            <span className="text-xs text-gray-400 -mt-2">{boardPromptCounts[String(board.id)]} prompt{boardPromptCounts[String(board.id)] !== 1 ? 's' : ''}</span>
                          )}
                          <span className={`text-xs font-bold ${style.textColor} opacity-0 group-hover:opacity-100 transition-opacity -mt-1`}>Open board →</span>
                        </button>
                      );
                    })}
                  </div>
                </>

              ) : (
                <>
                  <div className="mb-6">
                    <h1 className="text-3xl font-bold text-gray-900 mb-1.5">
                      Welcome back, <span className="text-blue-600">{t('header.cxoRole')}</span>
                    </h1>
                    <p className="text-base text-gray-500">Pick a board below to continue your work.</p>
                  </div>

                  {/* ── Combined home: all tiles in one flat 4-column grid ── */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 pb-3">

                  {/* Dashboard */}
                  {/* {!hideUsRestrictedTabs && (
                    <button
                      onClick={() => setCxoView("dashboard")}
                      className="bg-white border border-gray-200 rounded-xl p-6 flex flex-col items-center gap-3 hover:shadow-md hover:border-teal-200 transition-all w-full"
                    >
                      <div className="w-16 h-16 rounded-full bg-teal-50 flex items-center justify-center">
                        <LayoutDashboard className="w-8 h-8 text-teal-400" />
                      </div>
                      <span className="text-sm font-semibold text-center text-teal-500">Dashboard</span>
                    </button>
                  )} */}

                  {/* Live Data */}
                  {!hideUsRestrictedTabs && (
                    <button
                      onClick={() => setCxoView("livedata")}
                      className="group bg-white border border-gray-200 rounded-xl p-6 flex flex-col items-center gap-3 shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 w-full hover:border-blue-400 hover:ring-1 hover:ring-blue-400"
                    >
                      <div className="w-16 h-16 rounded-full bg-blue-50 flex items-center justify-center">
                        <Database className="w-8 h-8 text-blue-400" />
                      </div>
                      <span className="text-sm font-semibold text-center text-blue-500">Live Data</span>
                      <span className="text-xs text-gray-400 -mt-2">Real-time reports</span>
                      <span className="text-xs font-bold text-blue-500 opacity-0 group-hover:opacity-100 transition-opacity -mt-1">Open board →</span>
                    </button>
                  )}

                  {/* Demo Reference tiles */}
                  {isDemoLoading ? (
                    <>{[0, 1].map(i => (
                      <div key={i} className="bg-white border border-gray-100 rounded-xl p-6 flex flex-col items-center gap-3">
                        <div className="w-16 h-16 rounded-full bg-slate-200/80 animate-pulse" />
                        <div className="h-3.5 w-2/3 rounded-full bg-slate-200/80 animate-pulse" />
                        <div className="h-3 w-1/3 rounded-full bg-slate-200/80 animate-pulse" />
                      </div>
                    ))}</>
                  ) : (
                    demoMainBoards.map((mb, idx) => {
                      const style = cardIconStyles[(idx + 4) % cardIconStyles.length];
                      return (
                        <button key={mb.id} onClick={() => setActiveDemoMainBoard(String(mb.id))}
                          className={`group bg-white border border-gray-200 rounded-xl p-6 flex flex-col items-center gap-3 shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 w-full ${style.hoverBorder}`}>
                          <div className={`w-16 h-16 rounded-full ${style.bg} flex items-center justify-center`}>
                            <style.Icon className={`w-8 h-8 ${style.iconColor}`} />
                          </div>
                          <span className={`text-sm font-semibold text-center ${style.textColor}`}>{mb.name}</span>
                          {(() => { const n = demoBoards.filter(b => b.main_board_id === mb.id).length; return <span className="text-xs text-gray-400 -mt-2">{n} sub board{n !== 1 ? 's' : ''}</span>; })()}
                          <span className={`text-xs font-bold ${style.textColor} opacity-0 group-hover:opacity-100 transition-opacity -mt-1`}>Open board →</span>
                        </button>
                      );
                    })
                  )}

                  {/* Mainboard tiles */}
                  {loading ? (
                    <>{[0, 1].map(i => (
                      <div key={i} className="bg-white border border-gray-100 rounded-xl p-6 flex flex-col items-center gap-3">
                        <div className="w-16 h-16 rounded-full bg-slate-200/80 animate-pulse" />
                        <div className="h-3.5 w-2/3 rounded-full bg-slate-200/80 animate-pulse" />
                        <div className="h-3 w-1/3 rounded-full bg-slate-200/80 animate-pulse" />
                      </div>
                    ))}</>
                  ) : (
                    navItems.map((item, idx) => {
                      const style = cardIconStyles[idx % cardIconStyles.length];
                      return (
                        <button key={item.main_board_id} onClick={() => setSelectedMainBoardId(item.main_board_id)}
                          className={`group bg-white border border-gray-200 rounded-xl p-6 flex flex-col items-center gap-3 shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all duration-200 w-full ${style.hoverBorder}`}>
                          <div className={`w-16 h-16 rounded-full ${style.bg} flex items-center justify-center`}>
                            <style.Icon className={`w-8 h-8 ${style.iconColor}`} />
                          </div>
                          <span className={`text-sm font-semibold text-center ${style.textColor}`}>{boardNameMap[item.name] || item.name}</span>
                          {(() => { const n = Object.values(item.boards ?? {}).filter(b => b.is_active).length; return <span className="text-xs text-gray-400 -mt-2">{n} sub board{n !== 1 ? 's' : ''}</span>; })()}
                          <span className={`text-xs font-bold ${style.textColor} opacity-0 group-hover:opacity-100 transition-opacity -mt-1`}>Open board →</span>
                        </button>
                      );
                    })
                  )}

                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Board Modal — full page overlay matching main layout */}
      {showBoardModal && (
        <div className="fixed inset-0 z-50 flex">

          {/* Slim left rail */}
          <div className="hidden md:flex flex-col items-center w-36 bg-white border-r border-gray-200 flex-shrink-0 pt-3 pb-4 px-3">
            <div className="w-full flex items-center justify-center pb-3">
              {orgLogoUrl ? (
                <img src={orgLogoUrl} alt="Logo" className="w-full max-h-20 object-contain" />
              ) : (
                <div className="h-16 w-full bg-[#E8EFFD] animate-pulse rounded-lg"></div>
              )}
            </div>
          </div>

          {/* Main panel — the whole panel scrolls; only the header stays pinned */}
          <div ref={scrollRef} onScroll={handleResultsScroll} className="flex-1 flex flex-col bg-[#F5F8FD] overflow-y-auto">

            {/* Header */}
            <header className="sticky top-0 bg-white border-b border-gray-200 px-5 flex items-center gap-4 w-full z-30 flex-shrink-0 min-h-[56px]">
              <nav className="flex-1 flex justify-center gap-8 self-stretch">
                <a href="/Container" className="flex items-center text-sm font-medium text-slate-500 border-b-2 border-transparent hover:text-[#2563EB] transition-colors">{t('header.consultant')}</a>
                <a href="/CXO" className="flex items-center text-sm font-semibold text-[#2563EB] border-b-2 border-[#2563EB]">{t('header.cxo')}</a>
              </nav>
              <div className="flex items-center gap-3 flex-shrink-0">
                <div className="relative">
                  <button
                    onClick={() => setShowBoardDropdown(v => !v)}
                    className="flex items-center gap-2.5 pl-1.5 pr-2 py-1 rounded-full hover:bg-[#E8EFFD] transition-colors"
                  >
                    <div className="w-8 h-8 rounded-full bg-[#2563EB] text-white flex items-center justify-center text-xs font-semibold flex-shrink-0">
                      {userData.userName ? userData.userName.charAt(0).toUpperCase() : <UserIcon className="w-3.5 h-3.5" />}
                    </div>
                    <span className="hidden sm:flex flex-col items-start leading-tight text-left max-w-[180px]">
                      <span className="text-sm font-semibold text-slate-800 truncate max-w-full">{userData.userName || 'Account'}</span>
                      <span className="text-xs text-slate-500 truncate max-w-full">{userData.email}</span>
                    </span>
                    <span className="w-8 h-8 rounded-full border border-[#DCE5F5] bg-white flex items-center justify-center text-slate-500" title="Settings">
                      <Settings className="w-4 h-4" />
                    </span>
                  </button>
                  {showBoardDropdown && (
                    <div className="absolute right-0 mt-2 w-72 bg-white border border-[#DCE5F5] rounded-2xl shadow-lg z-[200] overflow-hidden">
                      <div className="flex items-center gap-3 px-4 py-3.5">
                        <div className="w-9 h-9 rounded-full bg-[#2563EB] text-white flex items-center justify-center text-sm font-semibold flex-shrink-0">
                          {userData.userName ? userData.userName.charAt(0).toUpperCase() : <UserIcon className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-900 truncate">{userData.userName || 'N/A'}</p>
                          <p className="text-xs text-gray-500 truncate">{userData.email || 'N/A'}</p>
                        </div>
                      </div>
                      <div className="border-t border-gray-100">
                        <button onClick={() => { setShowBoardDropdown(false); handleSettingsClick(); }} className="w-full flex items-center gap-2.5 px-4 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 transition-colors">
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

            {/* Breadcrumb + Back / Clear */}
            <div className="px-6 pt-4 pb-3 flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 text-sm text-slate-500 min-w-0 flex-1">
                <span onClick={handleCloseBoardModal} className="text-[#2563EB] hover:underline cursor-pointer font-medium">{t('header.cxo')}</span>
                {isDemoBoard ? (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="text-slate-600 font-medium">Demo Reference</span>
                    <ChevronRight className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="text-slate-800 font-semibold truncate">{demoBoardName}</span>
                  </>
                ) : (
                  <>
                    {selectedMainBoard && (
                      <>
                        <ChevronRight className="w-3.5 h-3.5 flex-shrink-0" />
                        <span onClick={handleCloseBoardModal} className="text-[#2563EB] hover:underline cursor-pointer font-medium truncate">
                          {selectedMainBoard.name}
                        </span>
                      </>
                    )}
                    {selectedBoardId && selectedMainBoard?.boards[selectedBoardId] && (
                      <>
                        <ChevronRight className="w-3.5 h-3.5 flex-shrink-0" />
                        <span className="text-slate-800 font-semibold truncate">{selectedMainBoard.boards[selectedBoardId].name}</span>
                      </>
                    )}
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  onClick={handleCloseBoardModal}
                  className="flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-[#DCE5F5] rounded-lg hover:bg-[#F0F5FE] transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Back
                </button>
                <button
                  onClick={() => { setNewPromptName(""); setPromptHeader(""); setSelectedPrompt(null); setRunResult(null); setIsRunClicked(false); }}
                  className="px-3.5 py-1.5 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors border border-red-200"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* Title input */}
            <div className="mx-6 mb-3 relative">
              <input
                type="text"
                value={promptHeader}
                maxLength={PROMPT_HEADER_MAX}
                onChange={e => setPromptHeader(e.target.value)}
                placeholder="Prompt header"
                className="w-full pl-4 pr-16 py-2.5 text-sm font-semibold text-[#1E3A8A] placeholder-[#2563EB]/50 bg-[#E8EFFD] border-2 border-[#2563EB] rounded-xl outline-none focus:ring-4 focus:ring-[#2563EB]/15"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-medium text-[#2563EB]/70 pointer-events-none" title="Characters remaining">
                {PROMPT_HEADER_MAX - promptHeader.length}
              </span>
            </div>

            {/* Prompt composer */}
            <div className="mx-6 mb-5 bg-[#1E3A8A] rounded-2xl flex items-end p-3 gap-2.5 shadow-lg">
              <textarea
                ref={textareaRef}
                rows={1}
                className="flex-1 self-center bg-white text-slate-800 placeholder-slate-400 text-sm outline-none min-w-0 rounded-xl px-4 py-2.5 border-0 resize-none leading-relaxed"
                placeholder="Dynamic Prompt Entry..."
                value={newPromptName}
                onChange={e => setNewPromptName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleRunPrompt(); } }}
              />
              <button
                onClick={handleVoiceInput}
                title="Click to speak"
                className={`flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center transition-colors ${isListening ? 'bg-green-500 hover:bg-green-600' : 'bg-white/10 hover:bg-white/20'} text-white`}
              >
                <FiMic className="text-lg" />
              </button>
              <button
                onClick={handleRePrompt}
                disabled={isLoading}
                className="flex-shrink-0 px-4 py-2 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                Re Prompt
              </button>
              <button
                ref={runButtonRef}
                onClick={handleRunPrompt}
                disabled={!newPromptName.trim() || isLoading}
                title="Run"
                className="flex-shrink-0 w-10 h-10 flex items-center justify-center border-2 border-white text-white rounded-full hover:bg-white hover:text-[#1E3A8A] focus:outline-none focus-visible:ring-4 focus-visible:ring-white/40 disabled:opacity-[0.45] disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-white transition-colors"
              >
                {isLoading ? <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>
              <button
                onClick={handleSavePrompt}
                disabled={!newPromptName.trim() || isLoading}
                className="flex-shrink-0 px-4 py-2 bg-white text-[#1E3A8A] hover:bg-[#E8EFFD] rounded-lg text-xs font-semibold disabled:opacity-[0.45] disabled:cursor-not-allowed disabled:hover:bg-white transition-colors"
              >
                Save
              </button>
            </div>

            {/* Results area */}
            <div className="px-6 pb-20">
              {isRunningPrompt && <div className="mb-4"><RunningPrompt onStop={handleStopRun} /></div>}
              {/* Tabs + actions row */}
              <div className="flex items-center gap-2 mb-4 flex-wrap">
                {isRunClicked && runResult && (
                  <div className="inline-flex items-center p-1 bg-white border border-[#DCE5F5] rounded-full">
                    {['message', 'table', 'charts'].map(tab => {
                      const hasData = tab === 'message'
                        ? (runResult?.message?.length ?? 0) > 0
                        : tab === 'table'
                          ? (runResult?.table?.columns?.length ?? 0) > 0
                          : (runResult?.charts?.length ?? 0) > 0;
                      return (
                        <button key={tab}
                          disabled={!hasData}
                          onClick={() => hasData && setActiveTab(tab)}
                          className={`px-5 py-1.5 rounded-full text-sm font-medium transition-colors ${!hasData ? 'text-slate-300 cursor-not-allowed' : activeTab === tab ? 'bg-[#2563EB] text-white shadow-sm' : 'text-slate-600 hover:bg-[#E8EFFD]'}`}>
                          {tab.charAt(0).toUpperCase() + tab.slice(1)}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="ml-auto flex gap-2">
                  {isRunClicked && runResult && activeTab === 'table' && runResult.table?.columns?.length > 0 && (
                    <button onClick={downloadExcel} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors"><FileSpreadsheet className="w-4 h-4" /> Download Excel</button>
                  )}
                  {isRunClicked && runResult && (
                    <button onClick={() => setShowDownloadModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors"><FileText className="w-4 h-4" /> Download PPT</button>
                  )}
                  <button onClick={handleViewPromptsClick} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#2563EB] bg-white border-2 border-[#2563EB] hover:bg-[#E8EFFD] rounded-lg transition-colors"><MessageSquare className="w-4 h-4" /> View Prompts</button>
                </div>
              </div>

              {!(isRunClicked && runResult) && (() => {
                const fileName = isDemoBoard
                  ? demoBoardName
                  : (selectedBoardId && selectedMainBoard?.boards[selectedBoardId]?.name) || 'this board';
                const suggestions = prompts.slice(0, 3);
                const applySuggestion = (p: Prompt) => {
                  setNewPromptName(p.prompt_text);
                  setPromptHeader(headerFor(String(p.id)) || p.prompt_title || '');
                  setSelectedPrompt(p);
                  // Run is enabled once the prompt text lands; focus it on the next tick.
                  setTimeout(() => runButtonRef.current?.focus(), 0);
                };
                return (
                  <div className="bg-white border-2 border-dashed border-[#B7CBF5] rounded-2xl px-6 py-14 flex flex-col items-center text-center">
                    <div className="relative w-[92px] h-[92px] rounded-3xl bg-[#E8EFFD] flex items-center justify-center mb-5">
                      <MessageCircle className="w-10 h-10 text-[#2563EB]" strokeWidth={1.8} />
                      <Sparkles className="w-5 h-5 text-[#2563EB] absolute top-5 right-5" fill="currentColor" />
                    </div>
                    <h2 className="text-2xl font-semibold text-slate-800 mb-2">Ask a question about {fileName}</h2>
                    <p className="text-sm text-slate-500 mb-6">Type a prompt above and press Run, or use View Prompts to pick a saved one.</p>
                    {suggestions.length > 0 && (
                      <div className="flex flex-wrap justify-center gap-2.5 max-w-3xl">
                        {suggestions.map(p => {
                          const chipText = headerFor(String(p.id)) || p.prompt_title || translatedCxoTexts[p.id] || p.prompt_text;
                          return (
                            <button
                              key={p.id}
                              onClick={() => applySuggestion(p)}
                              title={p.prompt_text}
                              className="inline-flex items-center gap-1.5 max-w-xs px-4 py-2 rounded-full border border-[#DCE5F5] bg-white text-sm text-slate-700 hover:border-[#2563EB] hover:bg-[#E8EFFD] transition-colors"
                            >
                              <Sparkles className="w-3.5 h-3.5 text-[#2563EB] flex-shrink-0" />
                              <span className="truncate">{chipText}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {isRunClicked && runResult && (
                <div>
                  {activeTab === 'message' && (
                    <div className="text-sm text-slate-700 leading-relaxed p-5 bg-white border border-[#DCE5F5] rounded-2xl">
                      {runResult?.message?.length > 0
                        ? <p>{translatedCxoResultMessages.length > 0 ? translatedCxoResultMessages[0] : runResult.message[0]}</p>
                        : <p className="text-slate-400">No message found.</p>}
                    </div>
                  )}

                  {activeTab === 'table' && (
                    runResult.table?.columns?.length > 0 ? (() => {
                      const columns = runResult.table.columns;
                      const sourceRows = translatedCxoResultData.length > 0 ? translatedCxoResultData : runResult.table.data;
                      const numericCols = columns.map((_, ci) => {
                        const vals = runResult.table.data.map(r => r[ci]).filter(v => String(v ?? '').trim() !== '');
                        return vals.length > 0 && vals.every(isNumericCell);
                      });
                      const q = tableFilter.trim().toLowerCase();
                      let rowsView = q ? sourceRows.filter(r => r.some(c => String(c ?? '').toLowerCase().includes(q))) : [...sourceRows];
                      if (tableSort) {
                        const { col, dir } = tableSort;
                        const sign = dir === 'asc' ? 1 : -1;
                        rowsView = rowsView.sort((a, b) => {
                          const av = a[col], bv = b[col];
                          if (isNumericCell(av) && isNumericCell(bv)) {
                            return (Number(String(av).replace(/,/g, '')) - Number(String(bv).replace(/,/g, ''))) * sign;
                          }
                          return String(av ?? '').localeCompare(String(bv ?? '')) * sign;
                        });
                      }
                      const pageCount = Math.max(1, Math.ceil(rowsView.length / TABLE_PAGE_SIZE));
                      const page = Math.min(tablePage, pageCount - 1);
                      const pageRows = rowsView.slice(page * TABLE_PAGE_SIZE, (page + 1) * TABLE_PAGE_SIZE);
                      const toggleSort = (ci: number) => {
                        setTablePage(0);
                        setTableSort(prev => prev?.col === ci ? (prev.dir === 'asc' ? { col: ci, dir: 'desc' } : null) : { col: ci, dir: 'asc' });
                      };
                      const renderCell = (cell: string) => {
                        const s = String(cell ?? '').trim();
                        if (/^under[\s-]*deck$/i.test(s)) return <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-700">{s}</span>;
                        if (/^on[\s-]*deck$/i.test(s)) return <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">{s}</span>;
                        return cell;
                      };
                      return (
                        <div className="bg-white border border-[#DCE5F5] rounded-2xl overflow-hidden">
                          {/* Toolbar */}
                          <div className="flex items-center gap-3 px-5 py-3.5 border-b border-[#DCE5F5] flex-wrap">
                            <h3 className="text-base font-semibold text-slate-800">Results</h3>
                            <span className="px-2.5 py-0.5 rounded-full bg-[#E8EFFD] text-[#2563EB] text-xs font-semibold">
                              {rowsView.length} records
                            </span>
                            <div className="relative ml-auto w-full sm:w-64">
                              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={tableFilter}
                                onChange={e => { setTableFilter(e.target.value); setTablePage(0); }}
                                placeholder="Filter rows..."
                                className="w-full pl-9 pr-3 py-1.5 text-sm bg-[#F5F8FD] border border-[#DCE5F5] rounded-lg outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                              />
                            </div>
                          </div>
                          {/* Table */}
                          <div className="overflow-auto" style={{ maxHeight: 'calc(100vh - 260px)', scrollbarColor: '#93c5fd #f1f1f1' }}>
                            <table className="min-w-full table-auto text-sm whitespace-nowrap border-collapse">
                              <thead className="sticky top-0 z-10 bg-[#2563EB]">
                                <tr>
                                  {columns.map((col, i) => (
                                    <th key={i} className={`px-4 py-3 text-xs font-semibold text-white uppercase tracking-wide ${numericCols[i] ? 'text-right' : 'text-left'}`}>
                                      <button onClick={() => toggleSort(i)} className={`inline-flex items-center gap-1 hover:text-blue-100 ${numericCols[i] ? 'flex-row-reverse' : ''}`}>
                                        {translatedCxoResultColumns[i] || col}
                                        {tableSort?.col === i
                                          ? (tableSort.dir === 'asc' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />)
                                          : <ChevronsUpDown className="w-3.5 h-3.5 opacity-60" />}
                                      </button>
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {pageRows.length > 0
                                  ? pageRows.map((row, ri) => (
                                      <tr key={ri} className={`${ri % 2 === 0 ? 'bg-white' : 'bg-[#F5F8FD]'} hover:bg-[#E8EFFD]`}>
                                        {row.map((cell, ci) => (
                                          <td key={ci} className={`px-4 py-2.5 border-b border-[#EEF2FA] text-slate-700 ${numericCols[ci] ? 'text-right tabular-nums' : 'text-left'}`}>{renderCell(cell)}</td>
                                        ))}
                                      </tr>
                                    ))
                                  : <tr><td colSpan={columns.length} className="text-center p-6 text-slate-400">{q ? `No rows match "${tableFilter}".` : 'No data available.'}</td></tr>}
                              </tbody>
                            </table>
                          </div>
                          {/* Pager */}
                          <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-[#DCE5F5] text-xs text-slate-500">
                            <span>
                              {rowsView.length === 0 ? '0 of 0' : `${page * TABLE_PAGE_SIZE + 1}–${Math.min((page + 1) * TABLE_PAGE_SIZE, rowsView.length)} of ${rowsView.length}`}
                            </span>
                            <div className="flex items-center gap-2">
                              <button onClick={() => setTablePage(Math.max(0, page - 1))} disabled={page === 0}
                                className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#DCE5F5] bg-white hover:bg-[#E8EFFD] disabled:opacity-40 disabled:cursor-not-allowed">
                                <ChevronLeft className="w-4 h-4" />
                              </button>
                              <span className="font-medium text-slate-700">Page {page + 1} of {pageCount}</span>
                              <button onClick={() => setTablePage(Math.min(pageCount - 1, page + 1))} disabled={page >= pageCount - 1}
                                className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#DCE5F5] bg-white hover:bg-[#E8EFFD] disabled:opacity-40 disabled:cursor-not-allowed">
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })() : (
                      <div className="text-sm text-slate-400 p-5 bg-white border border-[#DCE5F5] rounded-2xl">No table data found.</div>
                    )
                  )}

                  {activeTab === 'charts' && (
                    runResult.charts && runResult.charts.length > 0 ? (
                      <div id="cxo-charts-grid" className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                        {runResult.charts.map((chart: ChartData, i: number) => {
                          if (!['bar', 'pie', 'line'].includes(chart.chart_type)) return null;
                          return (
                            <div key={i} className="relative bg-white border border-[#DCE5F5] rounded-2xl p-5 flex flex-col">
                              <h5 className="text-sm font-semibold text-slate-800 text-center mb-3">
                                {chart.chart_type.charAt(0).toUpperCase() + chart.chart_type.slice(1)} Chart
                              </h5>
                              <button
                                onClick={() => setExpandedChartIndex(i)}
                                title="Expand"
                                className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-[#2563EB] hover:bg-[#E8EFFD] transition-colors"
                              >
                                <Maximize2 className="w-4 h-4" />
                              </button>
                              <div style={{ height: '300px' }}>{renderChart(chart)}</div>
                              {chart.insight && chart.insight.length > 0 && (
                                <div className="mt-4 p-3.5 bg-[#F0F5FE] border border-[#DCE5F5] rounded-xl text-xs text-slate-600">
                                  <p className="cxo-heading text-xs font-semibold text-[#1E3A8A] mb-1.5">Insights</p>
                                  <ul className="list-disc pl-4 space-y-1">{chart.insight.map((ins, j) => <li key={j}>{ins}</li>)}</ul>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-sm text-slate-400 p-5 bg-white border border-[#DCE5F5] rounded-2xl">No charts found.</div>
                    )
                  )}
                </div>
              )}
            </div>

            {showScrollTop && (
              <button
                onClick={handleScrollTop}
                className="fixed bottom-6 right-6 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs px-4 py-2 rounded-full shadow-lg transition-all z-50"
              >
                ↑ Top
              </button>
            )}
          </div>
        </div>
      )}

      {/* Expanded chart */}
      {showBoardModal && expandedChartIndex !== null && runResult?.charts?.[expandedChartIndex] && (
        <div
          className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-6 outline-none"
          onClick={() => setExpandedChartIndex(null)}
          tabIndex={-1}
          ref={(el) => el?.focus()}
          onKeyDown={(e) => {
            const total = runResult.charts.length;
            if (e.key === 'ArrowLeft' && total > 1) setExpandedChartIndex((expandedChartIndex - 1 + total) % total);
            else if (e.key === 'ArrowRight' && total > 1) setExpandedChartIndex((expandedChartIndex + 1) % total);
            else if (e.key === 'Escape') setExpandedChartIndex(null);
          }}
        >
          <div className="bg-white rounded-2xl border border-[#DCE5F5] shadow-2xl w-full max-w-5xl max-h-[92vh] overflow-y-auto p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-800">
                {runResult.charts[expandedChartIndex].chart_type.charAt(0).toUpperCase() + runResult.charts[expandedChartIndex].chart_type.slice(1)} Chart
                {runResult.charts.length > 1 && (
                  <span className="ml-2 text-sm font-medium text-slate-400">{expandedChartIndex + 1} / {runResult.charts.length}</span>
                )}
              </h3>
              <button onClick={() => setExpandedChartIndex(null)} className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative">
              <div style={{ height: '55vh' }} className={runResult.charts.length > 1 ? 'mx-12' : ''}>{renderChart(runResult.charts[expandedChartIndex])}</div>
              {runResult.charts.length > 1 && (
                <>
                  <button
                    onClick={() => setExpandedChartIndex((expandedChartIndex - 1 + runResult.charts.length) % runResult.charts.length)}
                    className="absolute left-0 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white border border-[#DCE5F5] text-[#2563EB] shadow-sm flex items-center justify-center hover:bg-[#E8EFFD] transition-colors"
                    title="Previous chart"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    onClick={() => setExpandedChartIndex((expandedChartIndex + 1) % runResult.charts.length)}
                    className="absolute right-0 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white border border-[#DCE5F5] text-[#2563EB] shadow-sm flex items-center justify-center hover:bg-[#E8EFFD] transition-colors"
                    title="Next chart"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
            {(runResult.charts[expandedChartIndex].insight?.length ?? 0) > 0 && (
              <div className="mt-5 p-4 bg-[#F0F5FE] border border-[#DCE5F5] rounded-xl text-sm text-slate-600">
                <p className="cxo-heading text-sm font-semibold text-[#1E3A8A] mb-1.5">Insights</p>
                <ul className="list-disc pl-5 space-y-1">{(runResult.charts[expandedChartIndex].insight ?? []).map((ins, j) => <li key={j}>{ins}</li>)}</ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* View Prompts drawer */}
      {showPromptsModal && (
        <>
          <div className="fixed inset-0 bg-black/10 z-[60]" onClick={handleClosePromptsModal} />
          <div className="fixed top-0 right-0 h-full w-full sm:w-[500px] bg-white border-l border-[#DCE5F5] shadow-2xl flex flex-col z-[70]">
            <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-[#DCE5F5] flex-shrink-0">
              <div>
                <h4 className="cxo-heading text-xl font-bold text-slate-800">Prompts</h4>
                <p className="text-sm text-slate-500 mt-0.5">{prompts.length} prompt{prompts.length !== 1 ? 's' : ''} saved</p>
              </div>
              <button onClick={handleClosePromptsModal} className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100" title="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-6 py-4 flex-shrink-0">
              <div className="relative">
                <input
                  type="text"
                  placeholder="Search prompts..."
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  autoFocus
                  className="w-full pl-4 pr-9 py-3 text-sm bg-white border-2 border-[#BFD3F5] rounded-xl outline-none focus:border-[#2563EB] focus:ring-4 focus:ring-[#2563EB]/10 placeholder:text-slate-400"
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
            <div className="flex-1 overflow-y-auto px-6 pb-6 pt-1">
              {promptsLoading ? (
                <div className="flex justify-center items-center h-16">
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-[#2563EB]" />
                </div>
              ) : error ? (
                <p className="text-red-500 text-xs p-2">{error}</p>
              ) : filteredPrompt.length === 0 ? (
                <div className="text-center text-slate-400 text-sm p-4">
                  {searchTerm ? `No prompts found for "${searchTerm}"` : 'No prompts found for this board.'}
                  {searchTerm && <button onClick={() => setSearchTerm('')} className="block mx-auto mt-1 text-[#2563EB] hover:underline">Clear</button>}
                </div>
              ) : (
                <div className="space-y-7">
                  {filteredPrompt.map((prompt: Prompt, index: number) => {
                    const isGenerated = cxoGeneratedPromptIds.has(String(prompt.id));
                    const gCount = filteredPrompt.slice(0, index).filter(p => cxoGeneratedPromptIds.has(String(p.id))).length + 1;
                    const nCount = filteredPrompt.slice(0, index).filter(p => !cxoGeneratedPromptIds.has(String(p.id))).length + 1;
                    const label = isGenerated ? `G${gCount}` : `${nCount}`;
                    const isSelected = selectedPrompt != null && String(selectedPrompt.id) === String(prompt.id);
                    const header = headerFor(String(prompt.id)) || translatedCxoTitles[prompt.id] || prompt.prompt_title || '';
                    const text = translatedCxoTexts[prompt.id] || prompt.prompt_text;
                    return (
                      <div key={prompt.id || index} className="relative pl-1 pb-3">
                        {/* Chat-bubble card — zooms in slightly on hover */}
                        <div
                          onClick={() => handlePromptClick(prompt)}
                          className={`relative rounded-2xl px-5 py-4 cursor-pointer transition-all duration-200 hover:scale-[1.03] hover:shadow-lg origin-left ${isSelected ? 'bg-[#2563EB] text-white shadow-md' : 'bg-[#EEF4FF] hover:bg-[#E3ECFD]'}`}
                        >
                          <h4 className={`text-base font-semibold leading-snug ${isSelected ? 'text-white' : 'text-slate-800'}`}>{header || text}</h4>
                          {header && (
                            <p className={`text-sm mt-1.5 line-clamp-3 leading-relaxed ${isSelected ? 'text-blue-50' : 'text-slate-500'}`}>{text}</p>
                          )}
                          <div className={`flex items-center justify-between gap-2 mt-3 text-xs ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>
                            <span className="truncate">Created by {prompt.user_name || 'Unknown'}</span>
                            <span className={`font-semibold flex-shrink-0 ${isSelected ? 'text-white' : 'text-[#2563EB]'}`}>{isSelected ? 'In use' : 'Use prompt'}</span>
                          </div>
                          {/* bubble tail */}
                          <span className={`absolute -bottom-2 left-10 w-4 h-4 rotate-45 ${isSelected ? 'bg-[#2563EB]' : 'bg-[#EEF4FF]'}`} />
                        </div>
                        {/* number badge, bottom-left */}
                        <div className={`absolute -bottom-1 -left-1 w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold border-2 border-white shadow-sm ${isSelected ? 'bg-[#2563EB] text-white' : 'bg-white text-slate-700 ring-1 ring-[#DCE5F5]'}`}>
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

      {/* Download Report Modal */}
      {showDownloadModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[200]">
          <div className="bg-white p-6 rounded-lg shadow-xl max-w-md w-full mx-4">
            <h3 className="text-xl font-bold text-blue-700 mb-4">Download Report Options</h3>
            <p className="font-bold mb-2">Charts Only:</p>
            <p className="mb-4">Please select the type of report you would like to download:</p>
            <div className="flex gap-2 mb-4">
              <button
                onClick={() => { setShowDownloadModal(false); downloadPPT(false, 'limited'); }}
                className="flex-1 py-2 bg-blue-600 text-white rounded font-medium hover:bg-blue-700 transition-colors"
              >
                Download
              </button>
              <button
                onClick={() => { setEmailData(d => ({ ...d, reportType: 'charts', tableOption: 'limited' })); setShowDownloadModal(false); setShowEmailModal(true); }}
                className="flex-1 py-2 bg-green-600 text-white rounded font-medium hover:bg-green-700 transition-colors"
              >
                Send via Email
              </button>
              <button
                onClick={() => { setWhatsappReportType('charts-only'); setWhatsappTableOption('limited'); setShowWhatsappModal(true); }}
                className="flex-1 py-2 bg-[#25D366] text-white rounded font-medium hover:bg-[#1ebe5d] transition-colors flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" /> WhatsApp
              </button>
            </div>
            <div className="border-t border-gray-200 pt-4 mb-4">
              <p className="font-bold mb-2">Include table data in report:</p>
              <div className="space-y-2 mb-4">
                <div className="flex items-center">
                  <input type="radio" id="cxoLimitedRows" name="cxoTableRows" value="limited" defaultChecked className="mr-2" />
                  <label htmlFor="cxoLimitedRows">First 20 rows only</label>
                </div>
                <div className="flex items-center">
                  <input type="radio" id="cxoAllRows" name="cxoTableRows" value="all" className="mr-2" />
                  <label htmlFor="cxoAllRows">All table rows</label>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    const el = document.querySelector('input[name="cxoTableRows"]:checked') as HTMLInputElement | null;
                    const opt = el ? el.value : 'limited';
                    setShowDownloadModal(false);
                    downloadPPT(true, opt);
                  }}
                  className="flex-1 py-2 bg-blue-600 text-white rounded font-medium hover:bg-blue-700 transition-colors"
                >
                  Download
                </button>
                <button
                  onClick={() => {
                    const el = document.querySelector('input[name="cxoTableRows"]:checked') as HTMLInputElement | null;
                    const opt: 'limited' | 'all' = el?.value === 'all' ? 'all' : 'limited';
                    setEmailData(d => ({ ...d, reportType: 'complete', tableOption: opt }));
                    setShowDownloadModal(false);
                    setShowEmailModal(true);
                  }}
                  className="flex-1 py-2 bg-green-600 text-white rounded font-medium hover:bg-green-700 transition-colors"
                >
                  Send via Email
                </button>
                <button
                  onClick={() => {
                    const el = document.querySelector('input[name="cxoTableRows"]:checked') as HTMLInputElement | null;
                    setWhatsappReportType('complete');
                    setWhatsappTableOption(el?.value === 'all' ? 'all' : 'limited');
                    setShowWhatsappModal(true);
                  }}
                  className="flex-1 py-2 bg-[#25D366] text-white rounded font-medium hover:bg-[#1ebe5d] transition-colors flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-4 h-4" /> WhatsApp
                </button>
              </div>
            </div>
            <button
              onClick={() => setShowDownloadModal(false)}
              className="w-full py-2 bg-gray-200 text-gray-800 rounded border border-gray-300 hover:bg-gray-300 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Send Email Modal — emails the same PPT the Download button builds */}
      {showEmailModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[200]" onClick={() => !isSendingEmail && setShowEmailModal(false)}>
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full mx-4 overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center px-5 py-4 border-b border-gray-200">
              <h2 className="text-base font-bold text-gray-900 flex items-center gap-2"><Mail className="w-4 h-4 text-[#2563EB]" /> Send Report via Email</h2>
              <button onClick={() => setShowEmailModal(false)} disabled={isSendingEmail} className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full disabled:opacity-50">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Recipient email</label>
                <input type="email" value={emailData.email} onChange={e => setEmailData({ ...emailData, email: e.target.value })} placeholder="name@company.com" autoFocus
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Subject</label>
                <input type="text" value={emailData.subject} onChange={e => setEmailData({ ...emailData, subject: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Message <span className="font-normal text-gray-400">(optional)</span></label>
                <textarea rows={3} value={emailData.message} onChange={e => setEmailData({ ...emailData, message: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 resize-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1.5">Report content</label>
                <div className="flex gap-2">
                  {([['charts', 'Charts only'], ['complete', 'Charts + table']] as const).map(([val, label]) => (
                    <button key={val} type="button" onClick={() => setEmailData({ ...emailData, reportType: val })}
                      className={`flex-1 py-2 text-xs font-semibold rounded-lg border transition-colors ${emailData.reportType === val ? 'bg-[#2563EB] border-[#2563EB] text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50'}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {emailData.reportType === 'complete' && (
                <div className="flex gap-4 text-sm text-gray-700">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="cxoEmailRows" checked={emailData.tableOption === 'limited'} onChange={() => setEmailData({ ...emailData, tableOption: 'limited' })} />
                    First 20 rows
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" name="cxoEmailRows" checked={emailData.tableOption === 'all'} onChange={() => setEmailData({ ...emailData, tableOption: 'all' })} />
                    All rows
                  </label>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t bg-gray-50">
              <button onClick={() => setShowEmailModal(false)} disabled={isSendingEmail} className="px-4 py-2 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50">Cancel</button>
              <button onClick={sendViaEmail} disabled={isSendingEmail} className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-lg hover:bg-[#1D4ED8] disabled:opacity-50 flex items-center gap-1.5">
                {isSendingEmail ? (<><div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white" />Sending...</>) : (<><Mail className="w-3.5 h-3.5" />Send Email</>)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Settings / Change Password Modal ── */}
      {showSettingsModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[210]">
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

      {/* WhatsApp Modal */}
      {showWhatsappModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[250] p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 bg-gradient-to-r from-emerald-50 to-teal-50">
              <h3 className="text-base font-bold text-emerald-700 flex items-center gap-1.5">
                <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 004.74 1.21h.01c5.46 0 9.9-4.45 9.9-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0012.04 2m0 1.67a8.23 8.23 0 018.24 8.24c0 4.54-3.7 8.23-8.24 8.23a8.2 8.2 0 01-4.19-1.15l-.3-.17-3.12.82.83-3.04-.2-.32a8.2 8.2 0 01-1.26-4.37c0-4.54 3.7-8.24 8.24-8.24m-4.52 4.31c-.16 0-.42.06-.64.3-.22.24-.85.83-.85 2.02s.87 2.35.99 2.51c.12.16 1.7 2.7 4.2 3.68 2.08.82 2.5.66 2.95.62.45-.04 1.46-.6 1.66-1.18.2-.58.2-1.07.14-1.18-.06-.1-.22-.16-.46-.28-.24-.12-1.46-.72-1.68-.8-.23-.08-.39-.12-.56.12-.16.24-.63.8-.78.96-.14.16-.28.18-.52.06-.24-.12-1.02-.38-1.94-1.2-.72-.64-1.2-1.43-1.34-1.67-.14-.24-.02-.37.11-.49.11-.11.24-.28.36-.42.12-.14.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.56-1.35-.77-1.85-.2-.48-.4-.42-.56-.43z"/></svg>
                Send via WhatsApp
              </h3>
              <button
                onClick={() => {
                  if (isSendingWhatsapp) return;
                  setShowWhatsappModal(false);
                  setWhatsappPhone('');
                }}
                className="p-1 text-gray-400 hover:text-gray-600 hover:bg-white rounded-full transition-colors"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="p-5">
              <div className="mb-3 px-3 py-2 bg-emerald-50 border-l-4 border-emerald-400 rounded-lg">
                <p className="text-xs text-emerald-800">
                  <strong>Report:</strong> {whatsappReportType === 'complete' ? 'Complete Report' : 'Charts Only'}
                  {whatsappReportType === 'complete' && (
                    <> · <strong>Table:</strong> {whatsappTableOption === 'all' ? 'All rows' : 'First 20 rows'}</>
                  )}
                </p>
              </div>

              <label htmlFor="cxoWhatsappPhone" className="block text-xs font-medium text-gray-700 mb-1">
                WhatsApp Number *
              </label>
              <input
                type="tel"
                id="cxoWhatsappPhone"
                value={whatsappPhone}
                onChange={(e) => setWhatsappPhone(e.target.value)}
                disabled={isSendingWhatsapp}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent disabled:bg-gray-50 mb-1"
                placeholder="e.g. 919876543210"
              />
              <p className="text-[11px] text-gray-400 mb-4">Include the country code, digits only.</p>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={sendViaWhatsapp}
                  disabled={isSendingWhatsapp}
                  className="flex-1 py-2 text-sm bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1.5"
                >
                  {isSendingWhatsapp ? (<><div className="animate-spin rounded-full h-3.5 w-3.5 border-2 border-white border-t-transparent" />Sending...</>) : 'Send'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowWhatsappModal(false);
                    setWhatsappPhone('');
                  }}
                  disabled={isSendingWhatsapp}
                  className="flex-1 py-2 text-sm bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 disabled:opacity-60 transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast notifications */}
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 flex flex-col gap-2 z-[200] pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg text-sm font-medium text-white animate-fade-in ${t.type === 'error' ? 'bg-red-600' : t.type === 'success' ? 'bg-emerald-600' : 'bg-blue-600'}`}>
            <span>{t.type === 'error' ? '✕' : t.type === 'success' ? '✓' : 'ℹ'}</span>
            <span>{t.message}</span>
          </div>
        ))}
      </div>

    </div>
    
  );
}
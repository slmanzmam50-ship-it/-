import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Search,
    Sparkles,
    Plus,
    Trash2,
    Edit2,
    FileSpreadsheet,
    Download,
    Upload,
    Send,
    Building2,
    Package,
    Bot,
    User,
    Loader2,
    X,
    CheckCircle2,
    Tag,
    AlertCircle,
    RotateCcw,
    LayoutGrid,
    Mic,
    MicOff,
    PhoneOff,
    Radio,
    Volume2,
    VolumeX,
    Gauge,
    Camera,
    History,
    Undo2,
    Copy,
    Share2,
    Printer,
    Receipt,
    FileText,
    Minus,
    ChevronDown,
    ChevronUp,
} from 'lucide-react';
import {
    GeminiLiveClient,
    playBase64PcmAudio,
    stopPcmPlayback,
    type LiveSessionState,
    type LiveToolDeclaration,
    type VoiceStyle,
    type SpeechRate,
} from '../utils/geminiLiveClient';
import toast from 'react-hot-toast';
import type { CompanyProductPrice, PriceAuditLog, PriceCategory, PriceProduct, PricingCompany } from '../types';
import {
    subscribeToPricingCatalogCache,
    rebuildPricingCatalogCache,
    subscribeToPriceAuditLogs,
    addPricingCompany,
    deletePricingCompany,
    addPriceProduct,
    upsertCompanyPrice,
    deleteCompanyPrice,
    bulkImportCompanyPrices,
    undoPriceAuditLog,
} from '../services/storage';
import { auth } from '../services/firebase';
import {
    computeVatBreakdown,
    inferPriceCategory,
    normalizeCompanySearchName,
    normalizePricingQuery,
    parseCompanyPricesExcelRows,
    parseChatContentBlocks,
    matchPricesFromTranscript,
    buildWhatsAppPriceMessage,
    type ParsedExcelPriceRow,
} from '../utils/operationsMath';
import {
    buildQuoteTotals,
    lineFromRawPrice,
    openPrintableQuotePdf,
    type QuotePdfLine,
} from '../utils/quotePdf';
import {
    detectMotionProductKind,
    extractProductSpecBadge,
    resolveMessagePriceVisuals,
    type DetectedPriceBundle,
    type MotionProductKind,
    type PriceComparisonSummary,
} from '../utils/chatPriceCards';
import {
    MotionProductCard,
    MotionComparisonCard,
    MotionBundleCard,
    MotionThinkingSkeleton,
} from './MotionProductCard';

const CATEGORIES: PriceCategory[] = ['زيوت', 'كفرات', 'خدمات'];

const VOICE_OPTIONS = [
    { id: 'Aoede', label: 'ناعم وواضح' },
    { id: 'Kore', label: 'دافئ ومتزن' },
    { id: 'Puck', label: 'شبابي سريع' },
    { id: 'Orus', label: 'رسمي رزين' },
] as const;

const VOICE_STYLE_OPTIONS: ReadonlyArray<{ id: VoiceStyle; label: string }> = [
    { id: 'saudi_casual', label: 'لهجة سعودية ودّية' },
    { id: 'formal_clear', label: 'فصحى واضحة' },
];

const SPEECH_RATE_OPTIONS: ReadonlyArray<SpeechRate> = [1, 1.15, 1.3];

type GeminiVoiceId = (typeof VOICE_OPTIONS)[number]['id'];

const SOURCE_LABELS: Record<string, string> = {
    ai_chat: 'مساعد AI',
    ai_live: 'مكالمة حية',
    vision: 'تصوير الكاميرا',
    manual: 'تعديل يدوي',
    excel: 'استيراد إكسل',
};

async function compressImageFileToJpeg(file: File): Promise<{ data: string; mimeType: string; previewUrl: string }> {
    const objectUrl = URL.createObjectURL(file);
    try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('تعذر تحميل الصورة'));
            el.src = objectUrl;
        });
        const maxDim = 1500;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('تعذر معالجة الصورة');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
        if (!base64) throw new Error('تعذر ضغط الصورة');
        return { data: base64, mimeType: 'image/jpeg', previewUrl: dataUrl };
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

function renderInlineBold(text: string): React.ReactNode {
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return <strong key={idx}>{part.slice(2, -2)}</strong>;
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
}

function renderFormattedReply(content: string): React.ReactNode {
    const blocks = parseChatContentBlocks(content);
    if (blocks.length === 0) return content;

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {blocks.map((block, idx) => {
                if (block.type === 'table') {
                    return (
                        <div key={idx} style={{ overflowX: 'auto', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--surface-color)' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', minWidth: '280px' }}>
                                <thead>
                                    <tr style={{ background: 'rgba(37, 99, 235, 0.09)' }}>
                                        {block.headers.map((h, hi) => (
                                            <th key={hi} style={{ padding: '7px 9px', textAlign: 'right', fontWeight: 800, borderBottom: '1px solid var(--border-color)', whiteSpace: 'nowrap' }}>
                                                {renderInlineBold(h)}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {block.rows.map((row, ri) => (
                                        <tr key={ri} style={{ background: ri % 2 === 1 ? 'rgba(148, 163, 184, 0.06)' : 'transparent' }}>
                                            {block.headers.map((_, ci) => (
                                                <td key={ci} style={{ padding: '6px 9px', borderBottom: ri === block.rows.length - 1 ? 'none' : '1px solid var(--border-color)' }}>
                                                    {renderInlineBold(row[ci] ?? '')}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    );
                }
                return (
                    <div key={idx} style={{ whiteSpace: 'pre-wrap' }}>
                        {renderInlineBold(block.text)}
                    </div>
                );
            })}
        </div>
    );
}

interface ChatExcelRow {
    companyName: string;
    productName: string;
    category: string;
    tierLabel: string;
    beforeVat: number;
    vatAmount: number;
    withVat: number;
    notes?: string;
}

interface ChatExcelAttachment {
    fileName: string;
    title: string;
    companyName?: string;
    count: number;
    rows: ChatExcelRow[];
}

interface ChatPdfAttachment {
    title: string;
    companyName?: string;
    count: number;
    rows: ChatExcelRow[];
}

interface InvoiceCartItem {
    id: string;
    productName: string;
    companyName: string;
    category: string;
    tierLabel: string;
    price: number;
    includesVat: boolean;
    quantity: number;
    notes?: string;
}

interface ChatMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    actions?: string[];
    excelAttachments?: ChatExcelAttachment[];
    pdfAttachments?: ChatPdfAttachment[];
    model?: string;
    elapsedSec?: number;
    isError?: boolean;
    imagePreview?: string;
    pdfFileName?: string;
    extractedItems?: ParsedExcelPriceRow[];
    extractedCompanyGuess?: string;
    extractedSaved?: boolean;
    priceCards?: CompanyProductPrice[];
    priceComparison?: PriceComparisonSummary | null;
    priceBundle?: DetectedPriceBundle | null;
    polarityWarning?: string | null;
}

const WELCOME_CHAT_MESSAGE: ChatMessage = {
    id: 'welcome',
    role: 'assistant',
    content:
        'مرحباً! أنا مساعد أسعار الشركات الذكي 🤖\nاسألني عن أي منتج أو شركة (مثل: "كم سعر الكفر 195/15 برجستون لشركة ون تايم؟") أو صوّر عرض سعر/فاتورة بالكاميرا لاستخراج كل الأسعار وحفظها تلقائياً.',
};

export interface CompanyPricesViewProps {
    readOnly?: boolean;
}

const CompanyPricesView: React.FC<CompanyPricesViewProps> = ({ readOnly = false }) => {
    const [companies, setCompanies] = useState<PricingCompany[]>([]);
    const [products, setProducts] = useState<PriceProduct[]>([]);
    const [prices, setPrices] = useState<CompanyProductPrice[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    // Fast lookup controls
    const [productSearch, setProductSearch] = useState('');
    const [selectedCategory, setSelectedCategory] = useState<'all' | PriceCategory>('all');
    const [selectedCompanyId, setSelectedCompanyId] = useState<string>('all');
    const [vatDisplayFocus, setVatDisplayFocus] = useState<'both' | 'withVat' | 'beforeVat'>('both');

    // View mode: AI Chat, Catalog Table, or Quick Cashier Invoice Calculator
    const [viewMode, setViewMode] = useState<'chat' | 'catalog' | 'invoice'>('chat');
    const [invoiceCompanyId, setInvoiceCompanyId] = useState<string>('all');
    const [invoicePlate, setInvoicePlate] = useState('');
    const [invoiceSearch, setInvoiceSearch] = useState('');
    const [invoiceItems, setInvoiceItems] = useState<InvoiceCartItem[]>([]);
    const [showExcelModal, setShowExcelModal] = useState(false);
    const [showCompanyModal, setShowCompanyModal] = useState(false);
    const [showPriceModal, setShowPriceModal] = useState(false);
    const [showAuditModal, setShowAuditModal] = useState(false);
    const [auditLogs, setAuditLogs] = useState<PriceAuditLog[]>([]);
    const [undoingLogId, setUndoingLogId] = useState<string | null>(null);

    // Add company form
    const [newCompanyName, setNewCompanyName] = useState('');
    const [newCompanyNotes, setNewCompanyNotes] = useState('');
    const [isSavingCompany, setIsSavingCompany] = useState(false);

    // Add/Edit product price form
    const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
    const [formProductName, setFormProductName] = useState('');
    const [formCategory, setFormCategory] = useState<PriceCategory>('كفرات');
    const [formCompanyId, setFormCompanyId] = useState('');
    const [formNewCompanyName, setFormNewCompanyName] = useState('');
    const [formTierLabel, setFormTierLabel] = useState('الافتراضي');
    const [formPrice, setFormPrice] = useState('');
    const [formIncludesVat, setFormIncludesVat] = useState(true);
    const [formNotes, setFormNotes] = useState('');
    const [isSavingPrice, setIsSavingPrice] = useState(false);

    // Excel import state
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [excelRows, setExcelRows] = useState<ParsedExcelPriceRow[]>([]);
    const [excelSkipped, setExcelSkipped] = useState(0);
    const [excelDefaultVat, setExcelDefaultVat] = useState(true);
    const [excelRawData, setExcelRawData] = useState<Record<string, unknown>[]>([]);
    const [isImportingExcel, setIsImportingExcel] = useState(false);

    // AI Chat state
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([WELCOME_CHAT_MESSAGE]);
    const [chatInput, setChatInput] = useState('');
    const [isChatLoading, setIsChatLoading] = useState(false);
    const [streamingStatus, setStreamingStatus] = useState('');
    const [needsGeminiKey, setNeedsGeminiKey] = useState(false);
    const [liveState, setLiveState] = useState<LiveSessionState>('closed');
    const [liveModelName, setLiveModelName] = useState('');
    const [liveAudioLevel, setLiveAudioLevel] = useState(0);
    const [liveUserLine, setLiveUserLine] = useState('');
    const [liveAiLine, setLiveAiLine] = useState('');
    const [liveExplicitCards, setLiveExplicitCards] = useState<CompanyProductPrice[]>([]);
    const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
    const [voiceName, setVoiceName] = useState<GeminiVoiceId>(() => {
        if (typeof window === 'undefined') return 'Aoede';
        const saved = window.localStorage.getItem('ai_pricing_voice') as GeminiVoiceId | null;
        return VOICE_OPTIONS.some((v) => v.id === saved) && saved ? saved : 'Aoede';
    });
    const [voiceStyle, setVoiceStyle] = useState<VoiceStyle>(() => {
        if (typeof window === 'undefined') return 'saudi_casual';
        const saved = window.localStorage.getItem('ai_pricing_voice_style');
        return saved === 'formal_clear' ? 'formal_clear' : 'saudi_casual';
    });
    const [speechRate, setSpeechRate] = useState<SpeechRate>(() => {
        if (typeof window === 'undefined') return 1;
        const saved = Number(window.localStorage.getItem('ai_pricing_speech_rate'));
        return SPEECH_RATE_OPTIONS.includes(saved as SpeechRate) ? (saved as SpeechRate) : 1;
    });
    const [autoSpeak, setAutoSpeak] = useState<boolean>(() => {
        if (typeof window === 'undefined') return false;
        return window.localStorage.getItem('ai_pricing_auto_speak') === 'true';
    });
    const [groupCatalogByType, setGroupCatalogByType] = useState<boolean>(() => {
        if (typeof window === 'undefined') return true;
        return window.localStorage.getItem('cpv_group_by_type') !== 'false';
    });
    const [collapsedCatalogSections, setCollapsedCatalogSections] = useState<Record<string, boolean>>({});
    const [visionCompanyOverrides, setVisionCompanyOverrides] = useState<Record<string, string>>({});
    const [savingVisionMsgId, setSavingVisionMsgId] = useState<string | null>(null);
    const chatBottomRef = useRef<HTMLDivElement>(null);
    const visionInputRef = useRef<HTMLInputElement>(null);
    const liveClientRef = useRef<GeminiLiveClient | null>(null);
    const autoSpeakRef = useRef(autoSpeak);
    autoSpeakRef.current = autoSpeak;

    const loadCatalogViaApi = async () => {
        try {
            const idToken = await auth.currentUser?.getIdToken();
            if (!idToken) return;
            const res = await fetch('/api/ai-pricing-chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ action: 'catalog-snapshot' }),
            });
            if (!res.ok) return;
            const data = await res.json();
            if (Array.isArray(data.companies)) setCompanies(data.companies as PricingCompany[]);
            if (Array.isArray(data.products)) setProducts(data.products as PriceProduct[]);
            if (Array.isArray(data.prices)) setPrices(data.prices as CompanyProductPrice[]);
        } catch {
            // ignore transient fallback failure
        } finally {
            setIsLoading(false);
        }
    };

    const loadAuditViaApi = async () => {
        if (readOnly) return;
        try {
            const idToken = await auth.currentUser?.getIdToken();
            if (!idToken) return;
            const res = await fetch('/api/ai-pricing-chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ action: 'audit-list' }),
            });
            if (!res.ok) return;
            const data = await res.json();
            if (Array.isArray(data.logs)) setAuditLogs(data.logs as PriceAuditLog[]);
        } catch {
            // ignore transient fallback failure
        }
    };

    useEffect(() => {
        let hydrateStarted = false;
        let fallbackTriggered = false;
        const triggerFallback = () => {
            if (fallbackTriggered) return;
            fallbackTriggered = true;
            void loadCatalogViaApi();
        };

        const unsubCache = subscribeToPricingCatalogCache(
            (catalog) => {
                if (catalog) {
                    setCompanies(catalog.companies);
                    setProducts(catalog.products);
                    setPrices(catalog.prices);
                    setIsLoading(false);
                    return;
                }
                if (!hydrateStarted) {
                    hydrateStarted = true;
                    if (!readOnly) {
                        void rebuildPricingCatalogCache().then((rebuilt) => {
                            if (rebuilt) {
                                setCompanies(rebuilt.companies);
                                setProducts(rebuilt.products);
                                setPrices(rebuilt.prices);
                            }
                            setIsLoading(false);
                        });
                    } else {
                        triggerFallback();
                    }
                }
            },
            triggerFallback
        );

        const unsubAudit = readOnly
            ? () => {}
            : subscribeToPriceAuditLogs(setAuditLogs, 25, () => {
                  void loadAuditViaApi();
              });

        return () => {
            unsubCache();
            unsubAudit();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [readOnly]);

    useEffect(() => {
        if (viewMode === 'chat') {
            chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
    }, [chatMessages, viewMode]);

    useEffect(() => {
        return () => {
            liveClientRef.current?.disconnect();
            liveClientRef.current = null;
            stopPcmPlayback();
        };
    }, []);

    // Quick autocomplete product suggestions based on typed query + category
    const productSuggestions = useMemo(() => {
        const q = normalizePricingQuery(productSearch);
        if (!q) return [];
        const terms = q.split(/\s+/).filter(Boolean);
        return products
            .filter((p) => {
                if (selectedCategory !== 'all' && p.category !== selectedCategory) return false;
                const pNorm = normalizePricingQuery(p.name);
                return terms.every((t) => pNorm.includes(t));
            })
            .slice(0, 6);
    }, [products, productSearch, selectedCategory]);

    // Instant filtered price results
    const filteredPrices = useMemo(() => {
        const terms = normalizePricingQuery(productSearch).split(/\s+/).filter(Boolean);
        return prices.filter((item) => {
            if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
            if (selectedCompanyId !== 'all' && item.companyId !== selectedCompanyId) return false;
            if (terms.length > 0) {
                const haystack = normalizePricingQuery(`${item.productName} ${item.tierLabel} ${item.notes || ''}`);
                if (!terms.every((t) => haystack.includes(t))) return false;
            }
            return true;
        });
    }, [prices, productSearch, selectedCategory, selectedCompanyId]);

    const formVatPreview = useMemo(() => {
        const val = parseFloat(formPrice);
        if (!Number.isFinite(val) || val <= 0) return null;
        return computeVatBreakdown(val, formIncludesVat);
    }, [formPrice, formIncludesVat]);

    const handleSaveCompany = async (e: React.FormEvent) => {
        e.preventDefault();
        const clean = newCompanyName.trim();
        if (!clean) return;
        const dup = companies.find(
            (c) => normalizeCompanySearchName(c.name) === normalizeCompanySearchName(clean)
        );
        if (dup) {
            toast.error(`هذه الشركة مسجلة بالفعل باسم "${dup.name}"`);
            return;
        }
        setIsSavingCompany(true);
        try {
            await addPricingCompany(clean, newCompanyNotes);
            toast.success(`تمت إضافة شركة "${clean}" بنجاح`);
            setNewCompanyName('');
            setNewCompanyNotes('');
            setShowCompanyModal(false);
        } catch (err) {
            console.error(err);
            toast.error('حدث خطأ أثناء حفظ الشركة');
        } finally {
            setIsSavingCompany(false);
        }
    };

    const openAddPriceModal = (preset?: Partial<CompanyProductPrice>) => {
        if (preset?.id) {
            setEditingPriceId(preset.id);
            setFormProductName(preset.productName || '');
            setFormCategory((preset.category as PriceCategory) || 'كفرات');
            setFormCompanyId(preset.companyId || '');
            setFormNewCompanyName('');
            setFormTierLabel(preset.tierLabel || 'الافتراضي');
            setFormPrice(preset.price !== undefined ? String(preset.price) : '');
            setFormIncludesVat(preset.includesVat ?? true);
            setFormNotes(preset.notes || '');
        } else {
            setEditingPriceId(null);
            setFormProductName(productSearch.trim());
            setFormCategory(
                selectedCategory !== 'all'
                    ? selectedCategory
                    : inferPriceCategory(productSearch.trim())
            );
            setFormCompanyId(selectedCompanyId !== 'all' ? selectedCompanyId : (companies[0]?.id || '__new__'));
            setFormNewCompanyName('');
            setFormTierLabel('الافتراضي');
            setFormPrice('');
            setFormIncludesVat(true);
            setFormNotes('');
        }
        setShowPriceModal(true);
    };

    const handleSavePrice = async (e: React.FormEvent) => {
        e.preventDefault();
        const cleanProduct = formProductName.trim();
        const numericPrice = parseFloat(formPrice.replace(/[^\d.]/g, ''));
        if (!cleanProduct || !Number.isFinite(numericPrice) || numericPrice <= 0) {
            toast.error('يرجى كتابة اسم المنتج وإدخال سعر صحيح أكبر من صفر');
            return;
        }

        setIsSavingPrice(true);
        try {
            let company: PricingCompany | undefined;
            if (formCompanyId === '__new__' || !formCompanyId) {
                const newName = formNewCompanyName.trim();
                if (!newName) {
                    toast.error('يرجى اختيار شركة أو كتابة اسم شركة جديدة');
                    setIsSavingPrice(false);
                    return;
                }
                const existingCo = companies.find(
                    (c) => normalizeCompanySearchName(c.name) === normalizeCompanySearchName(newName)
                );
                company = existingCo || (await addPricingCompany(newName));
            } else {
                company = companies.find((c) => c.id === formCompanyId);
            }

            if (!company) {
                toast.error('تعذّر تحديد الشركة');
                setIsSavingPrice(false);
                return;
            }

            let product = products.find((p) => normalizePricingQuery(p.name) === normalizePricingQuery(cleanProduct));
            if (!product) {
                product = await addPriceProduct(cleanProduct, formCategory);
            }

            const tier = formTierLabel.trim() || 'الافتراضي';
            const existingTier = !editingPriceId
                ? prices.find(
                      (pr) =>
                          pr.companyId === company!.id &&
                          pr.productId === product!.id &&
                          normalizePricingQuery(pr.tierLabel || 'الافتراضي') === normalizePricingQuery(tier)
                  )
                : undefined;

            const previousSnapshot = editingPriceId
                ? prices.find((pr) => pr.id === editingPriceId) || null
                : existingTier || null;

            await upsertCompanyPrice(
                {
                    id: editingPriceId || existingTier?.id,
                    companyId: company.id,
                    companyName: company.name,
                    productId: product.id,
                    productName: product.name,
                    category: formCategory,
                    tierLabel: tier,
                    price: Math.round(numericPrice * 100) / 100,
                    includesVat: formIncludesVat,
                    notes: formNotes.trim() || undefined,
                },
                { source: 'manual', previousSnapshot }
            );

            toast.success(
                editingPriceId
                    ? 'تم تحديث السعر بنجاح'
                    : previousSnapshot
                        ? `تم تحديث السعر المسجل مسبقاً (${previousSnapshot.price} ← ${numericPrice} ر.س) بدون تكرار`
                        : 'تم حفظ السعر بنجاح'
            );
            setShowPriceModal(false);
        } catch (err) {
            console.error(err);
            toast.error('حدث خطأ أثناء حفظ السعر');
        } finally {
            setIsSavingPrice(false);
        }
    };

    const handleDownloadTemplate = async () => {
        const sampleRows = [
            {
                'المنتج': '195/15 برجستون',
                'القسم': 'كفرات',
                'الشركة': 'ون تايم',
                'الفئة': 'سيدان',
                'السعر': 299,
                'شامل الضريبة': 'نعم',
                'ملاحظات': 'شامل التركيب والترصيص',
            },
            {
                'المنتج': '195/15 برجستون',
                'القسم': 'كفرات',
                'الشركة': 'ون تايم',
                'الفئة': 'نقل / جملة',
                'السعر': 245,
                'شامل الضريبة': 'لا',
                'ملاحظات': 'قبل الضريبة 15%',
            },
            {
                'المنتج': 'زيت شل 5W30',
                'القسم': 'زيوت',
                'الشركة': 'شركة مثال',
                'الفئة': 'الافتراضي',
                'السعر': 115,
                'شامل الضريبة': 'نعم',
                'ملاحظات': '',
            },
        ];
        const { utils, writeFile } = await import('xlsx');
        const ws = utils.json_to_sheet(sampleRows);
        const wb = utils.book_new();
        utils.book_append_sheet(wb, ws, 'نموذج الأسعار');
        writeFile(wb, 'نموذج_اسعار_الشركات.xlsx');
        toast.success('تم تحميل نموذج الإكسل الجاهز');
    };

    const handleExportAllPrices = async () => {
        if (filteredPrices.length === 0) {
            toast.error('لا توجد أسعار للتصدير حالياً');
            return;
        }
        const rows = filteredPrices.map((p) => {
            const vat = computeVatBreakdown(p.price, p.includesVat);
            return {
                'المنتج': p.productName,
                'القسم': p.category,
                'الشركة': p.companyName,
                'الفئة': p.tierLabel || 'الافتراضي',
                'قبل الضريبة (ر.س)': vat.beforeVat,
                'الضريبة 15% (ر.س)': vat.vatAmount,
                'شامل الضريبة 15% (ر.س)': vat.withVat,
                'حالة الإدخال': p.includesVat ? 'شامل الضريبة' : 'قبل الضريبة',
                'ملاحظات': p.notes || '',
            };
        });
        const { utils, writeFile } = await import('xlsx');
        const ws = utils.json_to_sheet(rows);
        const wb = utils.book_new();
        utils.book_append_sheet(wb, ws, 'أسعار الشركات');
        writeFile(wb, `اسعار_الشركات_${new Date().toISOString().slice(0, 10)}.xlsx`);
        toast.success('تم تصدير كشف الأسعار بصيغة Excel');
    };

    const handleExportCatalogPdf = () => {
        if (filteredPrices.length === 0) {
            toast.error('لا توجد أسعار للطباعة حالياً');
            return;
        }
        const selectedComp =
            selectedCompanyId !== 'all' ? companies.find((c) => c.id === selectedCompanyId) : undefined;
        const ok = openPrintableQuotePdf({
            title: selectedComp ? `عرض أسعار شركة ${selectedComp.name}` : 'كشف أسعار الشركات المعتمد',
            companyName: selectedComp?.name,
            lines: filteredPrices.map((p) =>
                lineFromRawPrice(p.price, p.includesVat, {
                    productName: p.productName,
                    companyName: p.companyName,
                    category: p.category,
                    tierLabel: p.tierLabel || 'الافتراضي',
                    notes: p.notes,
                })
            ),
        });
        if (!ok) toast.error('يرجى السماح بالنوافذ المنبثقة لطباعة PDF');
    };

    const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const buffer = await file.arrayBuffer();
            const { read, utils } = await import('xlsx');
            const wb = read(buffer, { type: 'array' });
            const firstSheet = wb.Sheets[wb.SheetNames[0]];
            const raw = utils.sheet_to_json<Record<string, unknown>>(firstSheet);
            setExcelRawData(raw);
            const parsed = parseCompanyPricesExcelRows(raw, excelDefaultVat);
            setExcelRows(parsed.rows);
            setExcelSkipped(parsed.skippedCount);
            if (parsed.rows.length === 0) {
                toast.error('لم يتم العثور على صفوف صالحة. تأكد من وجود أعمدة: المنتج، الشركة، السعر');
            }
        } catch (err) {
            console.error(err);
            toast.error('تعذّر قراءة ملف الإكسل');
        } finally {
            e.target.value = '';
        }
    };

    const handleExcelDefaultVatChange = (val: boolean) => {
        setExcelDefaultVat(val);
        if (excelRawData.length > 0) {
            const parsed = parseCompanyPricesExcelRows(excelRawData, val);
            setExcelRows(parsed.rows);
            setExcelSkipped(parsed.skippedCount);
        }
    };

    const handleConfirmExcelImport = async () => {
        if (excelRows.length === 0) return;
        setIsImportingExcel(true);
        try {
            const result = await bulkImportCompanyPrices(excelRows, companies, products, prices);
            toast.success(
                `تم الاستيراد بنجاح: ${result.upsertedPrices} سعر (${result.createdProducts} منتج جديد، ${result.createdCompanies} شركة جديدة)`
            );
            setExcelRows([]);
            setExcelRawData([]);
            setExcelSkipped(0);
            setShowExcelModal(false);
        } catch (err) {
            console.error(err);
            toast.error('حدث خطأ أثناء رفع الأسعار إلى قاعدة البيانات');
        } finally {
            setIsImportingExcel(false);
        }
    };

    const upsertLiveSinglePrice = async (
        args: Record<string, unknown>,
        localCompanies: PricingCompany[],
        localProducts: PriceProduct[],
        localPrices: CompanyProductPrice[]
    ): Promise<Record<string, unknown>> => {
        const productName = String(args.productName || '').trim();
        const companyName = String(args.companyName || '').trim();
        const priceNum = Number(args.price);
        if (!productName || !companyName || !Number.isFinite(priceNum) || priceNum <= 0) {
            return { error: 'اسم المنتج واسم الشركة والسعر الصحيح مطلوبة' };
        }

        const includesVat = typeof args.includesVat === 'boolean' ? args.includesVat : true;
        const category = inferPriceCategory(productName);
        const tierLabel = String(args.tierLabel || '').trim() || 'الافتراضي';

        let company = localCompanies.find((c) => normalizePricingQuery(c.name) === normalizePricingQuery(companyName));
        if (!company) {
            company = await addPricingCompany(companyName);
            localCompanies.push(company);
        }

        let product = localProducts.find((p) => normalizePricingQuery(p.name) === normalizePricingQuery(productName));
        if (!product) {
            product = await addPriceProduct(productName, category);
            localProducts.push(product);
        }

        const existingIdx = localPrices.findIndex(
            (pr) =>
                pr.companyId === company!.id &&
                pr.productId === product!.id &&
                normalizePricingQuery(pr.tierLabel || 'الافتراضي') === normalizePricingQuery(tierLabel)
        );
        const previousSnapshot = existingIdx >= 0 ? localPrices[existingIdx] : null;

        const saved = await upsertCompanyPrice(
            {
                id: previousSnapshot?.id,
                companyId: company.id,
                companyName: company.name,
                productId: product.id,
                productName: product.name,
                category: product.category || category,
                tierLabel,
                price: priceNum,
                includesVat,
                ...(args.notes ? { notes: String(args.notes).trim() } : {}),
            },
            { source: 'ai_live', previousSnapshot }
        );
        if (existingIdx >= 0) {
            localPrices[existingIdx] = saved;
        } else {
            localPrices.push(saved);
        }

        const vat = computeVatBreakdown(priceNum, includesVat);
        return {
            success: true,
            company: company.name,
            product: product.name,
            tierLabel,
            beforeVat: vat.beforeVat,
            withVat: vat.withVat,
        };
    };

    const executeLiveToolCall = async (
        name: string,
        args: Record<string, unknown>
    ): Promise<Record<string, unknown>> => {
        const localCompanies = [...companies];
        const localProducts = [...products];
        const localPrices = [...prices];

        if (readOnly && name !== 'list_companies_and_products' && name !== 'search_prices') {
            return { error: 'غير مسموح بالتعديل من حساب الفرع (وضع القراءة فقط).' };
        }

        if (name === 'list_companies_and_products') {
            return {
                companies: localCompanies.map((c) => c.name),
                products: localProducts.slice(0, 60).map((p) => ({ name: p.name, category: p.category })),
            };
        }

        if (name === 'search_prices') {
            const pTerms = normalizePricingQuery(String(args.productQuery || '')).split(/\s+/).filter(Boolean);
            const cTerms = normalizePricingQuery(String(args.companyQuery || '')).split(/\s+/).filter(Boolean);
            const matchedItems = localPrices
                .filter((item) => {
                    const pNorm = normalizePricingQuery(item.productName);
                    const cNorm = normalizePricingQuery(item.companyName);
                    return (
                        (pTerms.length === 0 || pTerms.every((t) => pNorm.includes(t))) &&
                        (cTerms.length === 0 || cTerms.every((t) => cNorm.includes(t)))
                    );
                })
                .slice(0, 20);

            if (matchedItems.length > 0) {
                setLiveExplicitCards(matchedItems.slice(0, 4));
            }

            const matches = matchedItems.map((m) => {
                const vat = computeVatBreakdown(m.price, m.includesVat);
                return {
                    productName: m.productName,
                    companyName: m.companyName,
                    tierLabel: m.tierLabel || 'الافتراضي',
                    beforeVat: vat.beforeVat,
                    withVat: vat.withVat,
                };
            });
            return { matches };
        }

        if (name === 'add_company') {
            const rawName = String(args.name || '').trim();
            if (!rawName) return { error: 'اسم الشركة مطلوب' };
            const existing = localCompanies.find((c) => normalizePricingQuery(c.name) === normalizePricingQuery(rawName));
            if (existing) return { alreadyExists: true, company: existing.name };
            const added = await addPricingCompany(rawName, args.notes ? String(args.notes).trim() : undefined);
            return { success: true, company: added.name };
        }

        if (name === 'add_or_update_product_price') {
            return upsertLiveSinglePrice(args, localCompanies, localProducts, localPrices);
        }

        if (name === 'bulk_add_or_update_prices') {
            const items = Array.isArray(args.items) ? (args.items as Array<Record<string, unknown>>).slice(0, 30) : [];
            const results = [];
            for (const item of items) {
                results.push(await upsertLiveSinglePrice(item, localCompanies, localProducts, localPrices));
            }
            return { savedCount: results.filter((r) => r.success).length };
        }

        if (name === 'export_prices_excel' || name === 'export_prices_pdf') {
            const pTerms = normalizePricingQuery(String(args.productQuery || '')).split(/\s+/).filter(Boolean);
            const cTerms = normalizePricingQuery(String(args.companyQuery || '')).split(/\s+/).filter(Boolean);
            const catNorm = normalizePricingQuery(String(args.category || ''));
            const matchedItems = localPrices.filter((item) => {
                const pNorm = normalizePricingQuery(item.productName);
                const cNorm = normalizePricingQuery(item.companyName);
                const itemCat = normalizePricingQuery(item.category);
                return (
                    (pTerms.length === 0 || pTerms.every((t) => pNorm.includes(t))) &&
                    (cTerms.length === 0 || cTerms.every((t) => cNorm.includes(t))) &&
                    (!catNorm || itemCat.includes(catNorm))
                );
            });
            if (matchedItems.length === 0) {
                return { found: false, message: 'لا توجد أسعار مطابقة لتصديرها' };
            }
            const companyLabel = String(args.companyQuery || '').trim();
            const catLabel = String(args.category || '').trim();
            const rows: ChatExcelRow[] = matchedItems.slice(0, 500).map((m) => {
                const vat = computeVatBreakdown(m.price, m.includesVat);
                return {
                    companyName: m.companyName,
                    productName: m.productName,
                    category: m.category,
                    tierLabel: m.tierLabel || 'الافتراضي',
                    beforeVat: vat.beforeVat,
                    vatAmount: vat.vatAmount,
                    withVat: vat.withVat,
                    notes: m.notes || '',
                };
            });

            if (name === 'export_prices_pdf') {
                const title =
                    String(args.title || '').trim() ||
                    `عرض سعر رسمي${companyLabel ? ` - ${companyLabel}` : ''}${catLabel ? ` (${catLabel})` : ''}`;
                const pdfAtt: ChatPdfAttachment = {
                    title,
                    companyName: companyLabel || undefined,
                    count: rows.length,
                    rows: rows.slice(0, 250),
                };
                setChatMessages((prev) => [
                    ...prev,
                    {
                        id: `live-pdf-${Date.now()}`,
                        role: 'assistant',
                        content: `تم تجهيز ${pdfAtt.title} (${pdfAtt.count} صنف) للطباعة أو الحفظ بصيغة PDF:`,
                        pdfAttachments: [pdfAtt],
                    },
                ]);
                toast.success('تم تجهيز عرض السعر PDF في المحادثة');
                return { success: true, title: pdfAtt.title, count: pdfAtt.count };
            }

            const slug = ([companyLabel, catLabel].filter(Boolean).join('_') || 'الكل').replace(/[\\/:*?"<>|\s]+/g, '_');
            const attachment: ChatExcelAttachment = {
                fileName: `كشف_أسعار_${slug}.xlsx`,
                title: `كشف أسعار${companyLabel ? ` ${companyLabel}` : ''}${catLabel ? ` - ${catLabel}` : ''}`,
                companyName: companyLabel || undefined,
                count: rows.length,
                rows,
            };
            setChatMessages((prev) => [
                ...prev,
                {
                    id: `live-xls-${Date.now()}`,
                    role: 'assistant',
                    content: `تم تجهيز ${attachment.title} (${attachment.count} صنف) بصيغة Excel للتحميل:`,
                    excelAttachments: [attachment],
                },
            ]);
            toast.success(`تم تجهيز ملف ${attachment.fileName} في المحادثة`);
            return { success: true, fileName: attachment.fileName, count: attachment.count };
        }

        if (name === 'delete_company_price') {
            const pNorm = normalizePricingQuery(String(args.productName || ''));
            const cNorm = normalizePricingQuery(String(args.companyName || ''));
            const target = localPrices.find(
                (pr) => normalizePricingQuery(pr.productName).includes(pNorm) && normalizePricingQuery(pr.companyName).includes(cNorm)
            );
            if (!target) return { error: 'لم يتم العثور على السعر' };
            await deleteCompanyPrice(target.id, { source: 'ai_live', previousSnapshot: target });
            return { success: true, deleted: target.productName, company: target.companyName };
        }

        return { error: `Unknown tool: ${name}` };
    };

    const liveSpotlightCards = useMemo(() => {
        const autoMatched = matchPricesFromTranscript(`${liveUserLine} ${liveAiLine}`, prices, 4);
        const merged = [...liveExplicitCards];
        for (const item of autoMatched) {
            if (!merged.some((m) => m.id === item.id)) {
                merged.push(item);
            }
        }
        return merged.slice(0, 4);
    }, [liveExplicitCards, liveUserLine, liveAiLine, prices]);

    const handleDownloadExcelAttachment = async (att: ChatExcelAttachment) => {
        try {
            const sheetRows = att.rows.map((r) => ({
                الشركة: r.companyName,
                المنتج: r.productName,
                القسم: r.category,
                الفئة: r.tierLabel || 'الافتراضي',
                'السعر قبل الضريبة': r.beforeVat,
                'ضريبة 15%': r.vatAmount,
                'السعر شامل الضريبة 15%': r.withVat,
                ملاحظات: r.notes || '',
            }));
            const { utils, writeFile } = await import('xlsx');
            const ws = utils.json_to_sheet(sheetRows);
            const wb = utils.book_new();
            utils.book_append_sheet(wb, ws, 'الأسعار');
            writeFile(wb, att.fileName.endsWith('.xlsx') ? att.fileName : `${att.fileName}.xlsx`);
            toast.success(`تم تحميل ${att.fileName} بنجاح`);
        } catch {
            toast.error('تعذر إنشاء ملف الإكسل');
        }
    };

    const handleOpenPdfAttachment = (att: ChatPdfAttachment) => {
        const ok = openPrintableQuotePdf({
            title: att.title,
            companyName: att.companyName,
            lines: att.rows.map((r) => ({
                productName: r.productName,
                companyName: r.companyName,
                category: r.category,
                tierLabel: r.tierLabel || 'الافتراضي',
                quantity: 1,
                beforeVat: r.beforeVat,
                vatAmount: r.vatAmount,
                withVat: r.withVat,
                notes: r.notes,
            })),
        });
        if (!ok) toast.error('تعذر فتح نافذة PDF');
    };

    const handleAddItemToInvoice = (item: CompanyProductPrice) => {
        if (invoiceCompanyId === 'all' && item.companyId) {
            setInvoiceCompanyId(item.companyId);
        }
        setInvoiceItems((prev) => {
            const idx = prev.findIndex((x) => x.id === item.id);
            if (idx >= 0) {
                return prev.map((x, i) => (i === idx ? { ...x, quantity: x.quantity + 1 } : x));
            }
            return [
                ...prev,
                {
                    id: item.id,
                    productName: item.productName,
                    companyName: item.companyName,
                    category: item.category,
                    tierLabel: item.tierLabel || 'الافتراضي',
                    price: item.price,
                    includesVat: item.includesVat,
                    quantity: 1,
                    notes: item.notes,
                },
            ];
        });
        toast.success(`تمت إضافة "${item.productName}" للفاتورة`);
    };

    const handleAddBundleToInvoice = (bundle: DetectedPriceBundle) => {
        if (invoiceCompanyId === 'all' && bundle.lines[0]?.item.companyId) {
            setInvoiceCompanyId(bundle.lines[0].item.companyId);
        }
        setInvoiceItems((prev) => {
            const next = [...prev];
            for (const line of bundle.lines) {
                const idx = next.findIndex((x) => x.id === line.item.id);
                if (idx >= 0) {
                    next[idx] = { ...next[idx], quantity: next[idx].quantity + line.quantity };
                } else {
                    next.push({
                        id: line.item.id,
                        productName: line.item.productName,
                        companyName: line.item.companyName,
                        category: line.item.category,
                        tierLabel: line.item.tierLabel || 'الافتراضي',
                        price: line.item.price,
                        includesVat: line.item.includesVat,
                        quantity: line.quantity,
                        notes: line.item.notes,
                    });
                }
            }
            return next;
        });
        toast.success(`تمت إضافة الباقة (${bundle.totalQty} قطعة) لحاسبة الفاتورة`);
    };

    const handleShareBundleWhatsApp = (bundle: DetectedPriceBundle) => {
        const lines = [
            `🧾 *${bundle.title}*`,
            ...bundle.lines.map(
                (l, idx) =>
                    `${idx + 1}. ${l.item.productName} (${l.item.companyName}) ×${l.quantity} = ${l.lineWithVat.toFixed(2)} ر.س`
            ),
            '',
            `• قبل الضريبة: ${bundle.totalBeforeVat.toFixed(2)} ر.س`,
            `• ضريبة 15%: ${bundle.totalVat.toFixed(2)} ر.س`,
            `• *الإجمالي شامل الضريبة: ${bundle.totalWithVat.toFixed(2)} ر.س*`,
        ];
        handleShareWhatsAppText(lines.join('\n'));
    };

    const handleShareExcelWhatsApp = (att: ChatExcelAttachment | ChatPdfAttachment) => {
        const lines = [
            `📊 *${att.title}* (${att.count} صنف)`,
            ...att.rows.slice(0, 12).map((r) => `• ${r.productName}: ${r.withVat.toFixed(2)} ر.س شامل الضريبة`),
            att.rows.length > 12 ? `... و ${att.rows.length - 12} صنف آخر` : '',
        ].filter(Boolean);
        handleShareWhatsAppText(lines.join('\n'));
    };

    const handleCopyText = async (text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            toast.success('تم النسخ بنجاح');
        } catch {
            toast.error('تعذر النسخ التلقائي');
        }
    };

    const handleShareWhatsAppText = (text: string) => {
        const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleVoiceChange = (nextVoice: GeminiVoiceId) => {
        setVoiceName(nextVoice);
        window.localStorage.setItem('ai_pricing_voice', nextVoice);
    };

    const handleVoiceStyleChange = (nextStyle: VoiceStyle) => {
        setVoiceStyle(nextStyle);
        window.localStorage.setItem('ai_pricing_voice_style', nextStyle);
    };

    const handleSpeechRateChange = (nextRate: SpeechRate) => {
        setSpeechRate(nextRate);
        window.localStorage.setItem('ai_pricing_speech_rate', String(nextRate));
        liveClientRef.current?.setSpeechRate(nextRate);
    };

    const handleToggleAutoSpeak = () => {
        setAutoSpeak((prev) => {
            const next = !prev;
            window.localStorage.setItem('ai_pricing_auto_speak', String(next));
            if (!next) {
                stopPcmPlayback();
                setSpeakingMsgId(null);
            }
            toast.success(next ? 'تم تفعيل النطق التلقائي للردود 🔊' : 'تم إيقاف النطق التلقائي');
            return next;
        });
    };

    const handleVisionImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || readOnly || isChatLoading) return;

        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        let payloadMedia: { data: string; mimeType: string; previewUrl?: string; fileName?: string };

        if (isPdf) {
            if (file.size > 4_300_000) {
                toast.error('حجم ملف PDF كبير جداً (الحد الأقصى 4 ميجابايت)');
                return;
            }
            try {
                const dataUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(String(reader.result || ''));
                    reader.onerror = () => reject(new Error('تعذر قراءة ملف PDF'));
                    reader.readAsDataURL(file);
                });
                const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
                if (!base64) throw new Error('تعذر قراءة بيانات PDF');
                payloadMedia = { data: base64, mimeType: 'application/pdf', fileName: file.name };
            } catch (err) {
                toast.error(err instanceof Error ? err.message : 'تعذر قراءة ملف PDF');
                return;
            }
        } else {
            try {
                payloadMedia = await compressImageFileToJpeg(file);
            } catch (err) {
                toast.error(err instanceof Error ? err.message : 'تعذر قراءة الصورة');
                return;
            }
        }

        const userMsgId = `u-img-${Date.now()}`;
        const assistantId = `a-img-${Date.now()}`;
        const optionalNote = chatInput.trim();
        if (optionalNote) setChatInput('');

        setChatMessages((prev) => [
            ...prev,
            {
                id: userMsgId,
                role: 'user',
                content: optionalNote || (isPdf ? `📄 استخراج الأسعار من ملف PDF: ${file.name}` : '📸 تحليل قائمة أسعار / فاتورة من الكاميرا'),
                imagePreview: payloadMedia.previewUrl,
                pdfFileName: payloadMedia.fileName,
            },
            {
                id: assistantId,
                role: 'assistant',
                content: '',
            },
        ]);
        setIsChatLoading(true);
        setStreamingStatus(isPdf ? 'جاري قراءة ملف PDF واستخراج الأسعار...' : 'جاري قراءة الأصناف والأسعار من الصورة...');

        try {
            const idToken = await auth.currentUser?.getIdToken();
            if (!idToken) throw new Error('يرجى تسجيل الدخول كإدارة');

            const res = await fetch('/api/ai-pricing-chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                    action: 'vision-extract',
                    document: { mimeType: payloadMedia.mimeType, data: payloadMedia.data },
                    prompt: optionalNote,
                }),
            });
            const data = await res.json();
            if (!res.ok) {
                if (data?.needsApiKey) setNeedsGeminiKey(true);
                throw new Error(data?.error || 'تعذر قراءة الأسعار من الملف');
            }

            const items = Array.isArray(data.items) ? (data.items as ParsedExcelPriceRow[]) : [];
            const elapsedSec =
                typeof data.elapsedMs === 'number'
                    ? Math.round((data.elapsedMs / 1000) * 10) / 10
                    : undefined;

            if (data.companyNameGuess) {
                setVisionCompanyOverrides((prev) => ({ ...prev, [assistantId]: String(data.companyNameGuess) }));
            }

            setChatMessages((prev) =>
                prev.map((m) =>
                    m.id === assistantId
                        ? {
                              ...m,
                              content:
                                  items.length > 0
                                      ? `${data.summary || `تم استخراج ${items.length} صنف`}\nراجع الأسعار أدناه واضغط اعتماد للحفظ المباشر في قاعدة البيانات.`
                                      : data.summary || 'لم أجد أصنافاً واضحة بأسعار في الصورة، جرّب التصوير بشكل أوضح.',
                              extractedItems: items,
                              extractedCompanyGuess: String(data.companyNameGuess || ''),
                              extractedSaved: false,
                              model: typeof data.model === 'string' ? data.model : undefined,
                              elapsedSec,
                          }
                        : m
                )
            );
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'تعذر تحليل الصورة';
            setChatMessages((prev) =>
                prev.map((m) => (m.id === assistantId ? { ...m, content: msg, isError: true } : m))
            );
        } finally {
            setIsChatLoading(false);
            setStreamingStatus('');
        }
    };

    const handleSaveVisionItems = async (msgId: string, items: ParsedExcelPriceRow[]) => {
        if (readOnly || items.length === 0) return;
        const fallbackCompany = (visionCompanyOverrides[msgId] || '').trim();
        const normalizedRows = items
            .map((it) => ({
                ...it,
                companyName: (it.companyName || fallbackCompany).trim(),
            }))
            .filter((it) => it.companyName.length > 0);

        if (normalizedRows.length === 0) {
            toast.error('يرجى كتابة اسم الشركة في الخانة المخصصة قبل الحفظ.');
            return;
        }

        setSavingVisionMsgId(msgId);
        try {
            const res = await bulkImportCompanyPrices(normalizedRows, companies, products, prices, 'vision');
            setChatMessages((prev) =>
                prev.map((m) =>
                    m.id === msgId
                        ? {
                              ...m,
                              extractedSaved: true,
                              actions: [...(m.actions || []), `حفظ ${res.upsertedPrices} سعر من الصورة بنجاح`],
                          }
                        : m
                )
            );
            toast.success(`تم حفظ ${res.upsertedPrices} سعر من الصورة!`);
        } catch {
            toast.error('حدث خطأ أثناء حفظ الأسعار المستخرجة');
        } finally {
            setSavingVisionMsgId(null);
        }
    };

    const handleUndoAuditLog = async (logEntry: PriceAuditLog) => {
        if (readOnly || logEntry.revertedAt) return;
        setUndoingLogId(logEntry.id);
        try {
            try {
                await undoPriceAuditLog(logEntry);
            } catch {
                const idToken = await auth.currentUser?.getIdToken();
                if (!idToken) throw new Error('تعذر التراجع عن هذا التعديل');
                const res = await fetch('/api/ai-pricing-chat', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${idToken}`,
                    },
                    body: JSON.stringify({ action: 'audit-undo', logId: logEntry.id }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data?.error || 'تعذر التراجع عن هذا التعديل');
                await loadAuditViaApi();
            }
            void loadCatalogViaApi();
            toast.success('تم التراجع واسترجاع السعر السابق بنجاح');
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'تعذر التراجع عن هذا التعديل');
        } finally {
            setUndoingLogId(null);
        }
    };

    const speakMessageWithGemini = async (msgId: string, text: string, forcePlay = false) => {
        if (!forcePlay && speakingMsgId === msgId) {
            stopPcmPlayback();
            setSpeakingMsgId(null);
            return;
        }
        stopPcmPlayback();
        setSpeakingMsgId(msgId);
        try {
            const idToken = await auth.currentUser?.getIdToken();
            if (!idToken) throw new Error('يرجى تسجيل الدخول');
            const res = await fetch('/api/ai-pricing-chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ action: 'tts', text, voiceName, voiceStyle }),
            });
            const data = await res.json();
            if (!res.ok || !data?.data) {
                throw new Error(data?.error || 'تعذر تشغيل الصوت البشري');
            }
            await playBase64PcmAudio(data.data, data.mimeType, speechRate);
        } catch (err) {
            if (!forcePlay) {
                toast.error(err instanceof Error ? err.message : 'تعذر تشغيل الصوت');
            }
        } finally {
            setSpeakingMsgId((prev) => (prev === msgId ? null : prev));
        }
    };

    const stopLiveSession = () => {
        liveClientRef.current?.disconnect();
        liveClientRef.current = null;
        setLiveState('closed');
        setLiveAudioLevel(0);
    };

    const startLiveSession = async () => {
        if (liveState !== 'closed' && liveState !== 'error') return;
        stopPcmPlayback();
        setSpeakingMsgId(null);
        setLiveState('connecting');
        setLiveModelName('');
        setLiveUserLine('');
        setLiveAiLine('');
        setLiveExplicitCards([]);

        try {
            const idToken = await auth.currentUser?.getIdToken();
            if (!idToken) {
                throw new Error('يرجى إعادة تسجيل الدخول أولاً');
            }

            const res = await fetch('/api/ai-pricing-chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ action: 'live-token', voiceName, voiceStyle }),
            });
            const data = await res.json();
            if (!res.ok || !data?.wsUrl) {
                if (data?.needsApiKey) setNeedsGeminiKey(true);
                throw new Error(data?.error || 'تعذر بدء جلسة Gemini Live');
            }

            setLiveModelName(String(data.model || ''));
            const client = new GeminiLiveClient({
                wsUrl: data.wsUrl,
                model: data.model,
                serverLocked: Boolean(data.serverLocked),
                catalogSnapshot: String(data.catalogSnapshot || ''),
                tools: Array.isArray(data.tools) ? (data.tools as LiveToolDeclaration[]) : [],
                voiceName,
                voiceStyle,
                speechRate,
                readOnly,
                onStateChange: (next) => {
                    setLiveState(next);
                    if (next === 'closed') {
                        liveClientRef.current = null;
                    }
                },
                onAudioLevel: setLiveAudioLevel,
                onTranscript: (role, text, isFinal) => {
                    if (role === 'user') setLiveUserLine(text);
                    else setLiveAiLine(text);
                    if (isFinal && text.trim()) {
                        setChatMessages((prev) => [
                            ...prev,
                            {
                                id: `live-${role}-${Date.now()}`,
                                role,
                                content: text,
                                ...(role === 'assistant' ? { model: `${data.model} (Live)` } : {}),
                            },
                        ]);
                    }
                },
                onToolCall: executeLiveToolCall,
                onError: (msg) => toast.error(msg),
            });

            liveClientRef.current = client;
            await client.connect();
        } catch (err) {
            setLiveState('closed');
            liveClientRef.current = null;
            toast.error(err instanceof Error ? err.message : 'تعذر بدء الاتصال المباشر');
        }
    };

    const handleSendChat = async (overrideText?: string) => {
        const prompt = (overrideText ?? chatInput).trim();
        if (!prompt || isChatLoading) return;

        stopPcmPlayback();
        setSpeakingMsgId(null);

        const userMsg: ChatMessage = {
            id: `u-${Date.now()}`,
            role: 'user',
            content: prompt,
        };
        const nextHistory = [...chatMessages, userMsg];
        const assistantId = `a-${Date.now()}`;
        setChatMessages([
            ...nextHistory,
            {
                id: assistantId,
                role: 'assistant',
                content: '',
            },
        ]);
        if (!overrideText) setChatInput('');
        setIsChatLoading(true);
        setStreamingStatus('جاري التفكير...');

        try {
            const idToken = await auth.currentUser?.getIdToken();
            if (!idToken) {
                throw new Error('يرجى إعادة تسجيل الدخول كإدارة أولاً');
            }

            const res = await fetch('/api/ai-pricing-chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                    stream: true,
                    messages: nextHistory
                        .filter((m) => m.id !== 'welcome' && !m.isError)
                        .map((m) => ({ role: m.role, content: m.content })),
                }),
            });

            if (!res.ok || !res.body) {
                const errJson = await res.json().catch(() => ({}));
                if (errJson?.needsApiKey) setNeedsGeminiKey(true);
                throw new Error(errJson?.error || 'تعذر الاتصال بالمساعد الذكي');
            }

            setNeedsGeminiKey(false);
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let accumulated = '';
            let activeModel: string | undefined;

            const handleEventObj = (ev: Record<string, unknown>) => {
                if (ev.type === 'meta' && typeof ev.model === 'string') {
                    activeModel = ev.model;
                } else if (ev.type === 'status' && typeof ev.text === 'string') {
                    setStreamingStatus(ev.text);
                } else if (ev.type === 'delta' && typeof ev.text === 'string') {
                    setStreamingStatus('');
                    accumulated += ev.text;
                    setChatMessages((prev) =>
                        prev.map((m) =>
                            m.id === assistantId
                                ? { ...m, content: accumulated, ...(activeModel ? { model: activeModel } : {}) }
                                : m
                        )
                    );
                } else if (ev.type === 'done') {
                    setStreamingStatus('');
                    const elapsedSec =
                        typeof ev.elapsedMs === 'number'
                            ? Math.round((ev.elapsedMs / 1000) * 10) / 10
                            : undefined;
                    const doneModel = typeof ev.model === 'string' ? ev.model : activeModel;
                    const actions = Array.isArray(ev.actions) ? (ev.actions as string[]) : [];
                    const excelExports = Array.isArray(ev.excelExports) ? (ev.excelExports as ChatExcelAttachment[]) : [];
                    const pdfExports = Array.isArray(ev.pdfExports) ? (ev.pdfExports as ChatPdfAttachment[]) : [];
                    const serverMatched = Array.isArray(ev.matchedCards)
                        ? (ev.matchedCards as Array<Record<string, unknown>>)
                        : [];
                    if (actions.length > 0) {
                        void loadCatalogViaApi();
                        void loadAuditViaApi();
                    }
                    const finalContent =
                        accumulated ||
                        (excelExports.length > 0 || pdfExports.length > 0
                            ? 'تم تجهيز الملفات المطلوبة أدناه:'
                            : 'تم التنفيذ.');
                    const visuals = resolveMessagePriceVisuals({
                        userText: prompt,
                        assistantText: finalContent,
                        serverMatched,
                        catalogPrices: prices,
                    });
                    setChatMessages((prev) =>
                        prev.map((m) =>
                            m.id === assistantId
                                ? {
                                      ...m,
                                      content: finalContent,
                                      actions,
                                      excelAttachments: excelExports.length > 0 ? excelExports : m.excelAttachments,
                                      pdfAttachments: pdfExports.length > 0 ? pdfExports : m.pdfAttachments,
                                      priceCards: visuals.cards,
                                      priceComparison: visuals.comparison,
                                      priceBundle: visuals.bundle,
                                      polarityWarning: visuals.polarityWarning,
                                      model: doneModel,
                                      elapsedSec,
                                  }
                                : m
                        )
                    );
                    if (autoSpeakRef.current && finalContent && liveState === 'closed') {
                        void speakMessageWithGemini(assistantId, finalContent, true);
                    }
                } else if (ev.type === 'error') {
                    throw new Error(typeof ev.error === 'string' ? ev.error : 'حدث خطأ أثناء الرد');
                }
            };

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
                let sepIdx;
                while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
                    const block = buffer.slice(0, sepIdx);
                    buffer = buffer.slice(sepIdx + 2);
                    for (const line of block.split('\n')) {
                        const trimmed = line.trim();
                        if (!trimmed.startsWith('data:')) continue;
                        const payload = trimmed.slice(5).trim();
                        if (!payload) continue;
                        try {
                            handleEventObj(JSON.parse(payload) as Record<string, unknown>);
                        } catch (parseErr) {
                            if (parseErr instanceof Error && parseErr.message && !parseErr.message.includes('JSON')) {
                                throw parseErr;
                            }
                        }
                    }
                }
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'حدث خطأ غير متوقع';
            setChatMessages((prev) =>
                prev.map((m) =>
                    m.id === assistantId
                        ? { ...m, content: msg, isError: true }
                        : m
                )
            );
        } finally {
            setIsChatLoading(false);
            setStreamingStatus('');
        }
    };

    const isLiveActive = liveState !== 'closed' && liveState !== 'error';
    const showWelcomeHero = chatMessages.length <= 1 && !isChatLoading;
    const sampleCompanyName = companies[0]?.name || 'بالحمر';

    const adjustTextareaHeight = (el: HTMLTextAreaElement | null) => {
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 116)}px`;
    };

    const renderModeHeader = () => (
        <div className="cpv-header">
            <div className="cpv-header-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div
                        style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: '11px',
                            background: 'var(--grad-ai)',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            boxShadow: '0 4px 12px rgba(37, 99, 235, 0.24)',
                        }}
                    >
                        <Sparkles size={18} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 900, fontSize: '14.5px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span>أسعار الشركات AI</span>
                            <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: 'rgba(148,163,184,0.14)', color: 'var(--text-secondary)' }}>
                                {companies.length} شركة • {prices.length} سعر
                            </span>
                            {readOnly && (
                                <span style={{ fontSize: '10.5px', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: 'rgba(16, 185, 129, 0.14)', color: 'var(--success)' }}>
                                    للفواتير فقط
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                <div className="cpv-tools-row">
                    {viewMode === 'chat' && (
                        <>
                            <div className="cpv-icon-pill" style={{ padding: '0 8px' }}>
                                <Volume2 size={14} color="var(--primary-color)" />
                                <select
                                    value={voiceName}
                                    onChange={(e) => handleVoiceChange(e.target.value as GeminiVoiceId)}
                                    style={{
                                        border: 'none',
                                        background: 'transparent',
                                        color: 'var(--text-primary)',
                                        fontSize: '11.5px',
                                        fontWeight: 700,
                                        outline: 'none',
                                        cursor: 'pointer',
                                    }}
                                    title="نبرة الصوت البشري"
                                    aria-label="نبرة الصوت البشري"
                                >
                                    {VOICE_OPTIONS.map((v) => (
                                        <option key={v.id} value={v.id}>
                                            {v.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="cpv-icon-pill" style={{ padding: '0 8px' }}>
                                <select
                                    value={voiceStyle}
                                    onChange={(e) => handleVoiceStyleChange(e.target.value as VoiceStyle)}
                                    style={{
                                        border: 'none',
                                        background: 'transparent',
                                        color: 'var(--text-primary)',
                                        fontSize: '11.5px',
                                        fontWeight: 700,
                                        outline: 'none',
                                        cursor: 'pointer',
                                    }}
                                    title="أسلوب التحدث والنطق"
                                    aria-label="أسلوب التحدث والنطق"
                                >
                                    {VOICE_STYLE_OPTIONS.map((s) => (
                                        <option key={s.id} value={s.id}>
                                            {s.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <button
                                type="button"
                                onClick={() => {
                                    const nextIdx = (SPEECH_RATE_OPTIONS.indexOf(speechRate) + 1) % SPEECH_RATE_OPTIONS.length;
                                    handleSpeechRateChange(SPEECH_RATE_OPTIONS[nextIdx]);
                                }}
                                className="cpv-icon-pill"
                                style={{ padding: '0 9px', gap: '4px', fontSize: '11.5px', fontWeight: 800 }}
                                title="تغيير سرعة النطق الصوتي"
                                aria-label="سرعة النطق الصوتي"
                            >
                                <Gauge size={13} color="var(--primary-color)" />
                                <span dir="ltr">{speechRate}x</span>
                            </button>

                            <button
                                type="button"
                                onClick={handleToggleAutoSpeak}
                                className="cpv-icon-pill"
                                style={{
                                    padding: '0 10px',
                                    gap: '5px',
                                    fontSize: '11.5px',
                                    fontWeight: 800,
                                    background: autoSpeak ? 'var(--ai-soft-bg)' : undefined,
                                    borderColor: autoSpeak ? 'var(--ai-soft-border)' : undefined,
                                    color: autoSpeak ? 'var(--ai-accent)' : 'var(--text-secondary)',
                                }}
                                title="تفعيل أو إيقاف قراءة الردود بالصوت تلقائياً"
                            >
                                {autoSpeak ? <Volume2 size={14} /> : <VolumeX size={14} />}
                                <span className="mobile-hide">{autoSpeak ? 'نطق تلقائي' : 'صامت'}</span>
                            </button>
                        </>
                    )}

                    {!readOnly && (
                        <button
                            type="button"
                            onClick={() => {
                                setShowAuditModal(true);
                                void loadAuditViaApi();
                            }}
                            className="cpv-icon-pill"
                            title="سجل التغييرات والتراجع"
                        >
                            <History size={14} />
                            <span>السجل</span>
                            {auditLogs.length > 0 && (
                                <span style={{ fontSize: '10.5px', padding: '0 5px', borderRadius: '999px', background: 'rgba(59, 130, 246, 0.14)', color: 'var(--primary-color)' }}>
                                    {auditLogs.length}
                                </span>
                            )}
                        </button>
                    )}

                    {viewMode === 'chat' && chatMessages.length > 1 && !isLiveActive && (
                        <button
                            type="button"
                            onClick={() => setChatMessages([WELCOME_CHAT_MESSAGE])}
                            className="cpv-icon-pill"
                            title="محادثة جديدة"
                            aria-label="محادثة جديدة"
                        >
                            <RotateCcw size={14} />
                            <span className="mobile-hide">جديد</span>
                        </button>
                    )}
                </div>
            </div>

            {/* Unified 4-Mode Switcher Bar */}
            <div className="cpv-mode-bar" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }} role="tablist" aria-label="أوضاع أسعار الشركات">
                <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'chat' && !isLiveActive}
                    className={`cpv-mode-btn ${viewMode === 'chat' && !isLiveActive ? 'active' : ''}`}
                    onClick={() => {
                        if (isLiveActive) stopLiveSession();
                        setViewMode('chat');
                    }}
                >
                    <Bot size={15} />
                    <span>المساعد</span>
                </button>

                <button
                    type="button"
                    role="tab"
                    aria-selected={isLiveActive}
                    className={`cpv-mode-btn ${isLiveActive ? 'active-live' : ''}`}
                    onClick={() => {
                        setViewMode('chat');
                        if (isLiveActive) {
                            stopLiveSession();
                        } else {
                            void startLiveSession();
                        }
                    }}
                >
                    {isLiveActive ? <PhoneOff size={15} /> : <Radio size={15} />}
                    <span>{isLiveActive ? 'إنهاء' : 'Live'}</span>
                </button>

                <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'invoice'}
                    className={`cpv-mode-btn ${viewMode === 'invoice' ? 'active' : ''}`}
                    onClick={() => {
                        if (isLiveActive) stopLiveSession();
                        setViewMode('invoice');
                    }}
                >
                    <Receipt size={15} />
                    <span>فاتورة{invoiceItems.length > 0 ? ` (${invoiceItems.length})` : ''}</span>
                </button>

                <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'catalog'}
                    className={`cpv-mode-btn ${viewMode === 'catalog' ? 'active' : ''}`}
                    onClick={() => {
                        if (isLiveActive) stopLiveSession();
                        setViewMode('catalog');
                    }}
                >
                    <LayoutGrid size={15} />
                    <span>الجدول</span>
                </button>
            </div>
        </div>
    );

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', direction: 'rtl' }}>
            {viewMode === 'chat' ? (
                /* Modern Unified AI Workspace (Chat + Live + Excel Attachments) */
                <div className="glass cpv-shell">
                    {renderModeHeader()}

                    {needsGeminiKey && (
                        <div style={{ margin: '10px 14px 0', padding: '9px 12px', borderRadius: '11px', background: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.4)', fontSize: '12px', lineHeight: 1.5 }}>
                            ⚠️ مفتاح <code style={{ fontWeight: 800 }}>GEMINI_API_KEY</code> غير مفعّل أو مفقود في Vercel.
                        </div>
                    )}

                    {isLiveActive ? (
                        /* True Gemini Live Real-Time Bidirectional Voice Mode */
                        <div
                            style={{
                                flex: 1,
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '24px 18px',
                                background: 'radial-gradient(circle at 50% 38%, rgba(37, 99, 235, 0.12), transparent 70%)',
                                textAlign: 'center',
                                gap: '16px',
                                overflowY: 'auto',
                            }}
                        >
                            <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--primary-color)', background: 'rgba(37, 99, 235, 0.1)', padding: '6px 14px', borderRadius: '999px' }}>
                                {liveState === 'connecting' && 'جاري الاتصال بـ Gemini Live...'}
                                {liveState === 'listening' && 'متصل مباشرة — تكلّم الآن بحرية'}
                                {liveState === 'speaking' && 'المساعد يتحدث بصوته الطبيعي... (يمكنك مقاطعته في أي لحظة)'}
                                {liveState === 'muted' && 'الميكروفون مكتوم مؤقتاً'}
                            </div>

                            {/* Glowing Interactive Orb */}
                            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '6px 0' }}>
                                <div
                                    style={{
                                        width: `${130 + Math.round(liveAudioLevel * 38)}px`,
                                        height: `${130 + Math.round(liveAudioLevel * 38)}px`,
                                        borderRadius: '50%',
                                        background:
                                            liveState === 'speaking'
                                                ? 'radial-gradient(circle, rgba(16, 185, 129, 0.35), rgba(37, 99, 235, 0.12) 70%)'
                                                : 'radial-gradient(circle, rgba(37, 99, 235, 0.3), rgba(79, 70, 229, 0.08) 70%)',
                                        transition: 'width 0.12s ease, height 0.12s ease',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <div
                                        style={{
                                            width: '94px',
                                            height: '94px',
                                            borderRadius: '50%',
                                            background:
                                                liveState === 'speaking'
                                                    ? 'linear-gradient(135deg, #10b981, #2563eb)'
                                                    : liveState === 'muted'
                                                        ? '#64748b'
                                                        : 'var(--grad-ai)',
                                            color: '#fff',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            boxShadow: '0 12px 30px rgba(37, 99, 235, 0.28)',
                                        }}
                                    >
                                        {liveState === 'connecting' ? (
                                            <Loader2 size={36} className="animate-spin" />
                                        ) : liveState === 'muted' ? (
                                            <MicOff size={36} />
                                        ) : (
                                            <Radio size={36} />
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Live Transcript Subtitles (Streaming Word-by-Word) + Spotlight Price Cards */}
                            <div style={{ width: '100%', maxWidth: '640px', display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto', maxHeight: '220px' }}>
                                {liveModelName && (
                                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)', opacity: 0.78, direction: 'ltr' }}>
                                        {liveModelName} • {VOICE_OPTIONS.find((v) => v.id === voiceName)?.label || voiceName} • {speechRate}x
                                    </div>
                                )}
                                {liveUserLine && (
                                    <div
                                        style={{
                                            fontSize: '13px',
                                            color: 'var(--text-secondary)',
                                            fontWeight: 700,
                                            padding: '6px 12px',
                                            borderRadius: '10px',
                                            background: 'rgba(148, 163, 184, 0.1)',
                                        }}
                                    >
                                        أنت: «{liveUserLine}»
                                    </div>
                                )}
                                {liveAiLine && (
                                    <div
                                        style={{
                                            fontSize: '14.5px',
                                            color: 'var(--text-primary)',
                                            fontWeight: 800,
                                            lineHeight: 1.6,
                                            padding: '8px 14px',
                                            borderRadius: '12px',
                                            background: 'var(--ai-soft-bg)',
                                            border: '1px solid var(--ai-soft-border)',
                                        }}
                                    >
                                        {liveAiLine}
                                        {liveState === 'speaking' && (
                                            <span style={{ display: 'inline-block', marginInlineStart: '6px', color: 'var(--ai-accent)', fontSize: '12px' }}>●</span>
                                        )}
                                    </div>
                                )}

                                {liveSpotlightCards.length > 0 && (
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(235px, 1fr))', gap: '8px', marginTop: '4px', textAlign: 'right' }}>
                                        {liveSpotlightCards.map((card) => (
                                            <MotionProductCard
                                                key={card.id}
                                                item={card}
                                                compact
                                                onAddToInvoice={handleAddItemToInvoice}
                                                onCopyQuote={(entry) => void handleCopyText(buildWhatsAppPriceMessage(entry))}
                                                onShareWhatsApp={(entry) => handleShareWhatsAppText(buildWhatsAppPriceMessage(entry))}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Hands-Free Live Controls */}
                            <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
                                <button
                                    type="button"
                                    disabled={liveState === 'connecting'}
                                    onClick={() => liveClientRef.current?.setMuted(liveState !== 'muted')}
                                    style={{
                                        height: '46px',
                                        padding: '0 16px',
                                        borderRadius: '14px',
                                        border: '1px solid var(--border-color)',
                                        background: liveState === 'muted' ? 'rgba(245, 158, 11, 0.14)' : 'var(--bg-color)',
                                        color: liveState === 'muted' ? 'var(--accent-orange)' : 'var(--text-primary)',
                                        fontWeight: 800,
                                        fontSize: '13.5px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                    }}
                                >
                                    {liveState === 'muted' ? <><Mic size={18} /> فتح الميكروفون</> : <><MicOff size={18} /> كتم</>}
                                </button>
                                {liveState === 'speaking' && (
                                    <button
                                        type="button"
                                        onClick={() => liveClientRef.current?.interruptSpeech()}
                                        style={{
                                            height: '46px',
                                            padding: '0 16px',
                                            borderRadius: '14px',
                                            border: '1px solid rgba(245, 158, 11, 0.45)',
                                            background: 'rgba(245, 158, 11, 0.16)',
                                            color: 'var(--accent-orange)',
                                            fontWeight: 900,
                                            fontSize: '13.5px',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                        }}
                                        title="إيقاف صوت المساعد فوراً والاستماع لك"
                                    >
                                        <VolumeX size={18} /> قاطع / اسكت
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        const nextIdx = (SPEECH_RATE_OPTIONS.indexOf(speechRate) + 1) % SPEECH_RATE_OPTIONS.length;
                                        handleSpeechRateChange(SPEECH_RATE_OPTIONS[nextIdx]);
                                    }}
                                    style={{
                                        height: '46px',
                                        padding: '0 14px',
                                        borderRadius: '14px',
                                        border: '1px solid var(--border-color)',
                                        background: 'var(--bg-color)',
                                        color: 'var(--text-primary)',
                                        fontWeight: 800,
                                        fontSize: '13px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                    }}
                                    title="سرعة صوت المساعد أثناء المكالمة"
                                >
                                    <Gauge size={16} color="var(--primary-color)" />
                                    <span dir="ltr">{speechRate}x</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={stopLiveSession}
                                    style={{
                                        height: '46px',
                                        padding: '0 18px',
                                        borderRadius: '14px',
                                        border: 'none',
                                        background: 'var(--error)',
                                        color: '#ffffff',
                                        fontWeight: 800,
                                        fontSize: '13.5px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                    }}
                                >
                                    <PhoneOff size={18} /> إنهاء المكالمة
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            {showWelcomeHero ? (
                                /* Clean Gemini-Style Centered Welcome Hero */
                                <div className="cpv-welcome-wrap">
                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', maxWidth: '480px' }}>
                                        <div
                                            style={{
                                                width: '56px',
                                                height: '56px',
                                                borderRadius: '18px',
                                                background: 'var(--grad-ai)',
                                                color: '#fff',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                boxShadow: '0 12px 26px rgba(37, 99, 235, 0.24)',
                                            }}
                                        >
                                            <Bot size={28} />
                                        </div>
                                        <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900, color: 'var(--text-primary)' }}>
                                            كيف أساعدك في الأسعار اليوم؟
                                        </h3>
                                        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                                            استعلام فوري مع ضريبة 15%، تصدير كشوف Excel قابلة للتحميل، قراءة فواتير الكاميرا، أو محادثة صوتية مباشرة.
                                        </p>
                                    </div>

                                    <div className="cpv-welcome-grid">
                                        <button
                                            type="button"
                                            className="cpv-welcome-card"
                                            onClick={() => void handleSendChat(`كم سعر الكفر 195/15 برجستون لشركة ${sampleCompanyName}؟`)}
                                        >
                                            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(59, 130, 246, 0.12)', color: 'var(--primary-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                <Search size={17} />
                                            </div>
                                            <div>
                                                <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-primary)' }}>استعلام فوري عن سعر</div>
                                                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>عرض السعر قبل وبعد الضريبة مع التوافر</div>
                                            </div>
                                        </button>

                                        <button
                                            type="button"
                                            className="cpv-welcome-card"
                                            onClick={() => void handleSendChat(`أريد كشف أسعار شركة ${sampleCompanyName} إكسل`)}
                                        >
                                            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                <FileSpreadsheet size={17} />
                                            </div>
                                            <div>
                                                <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-primary)' }}>تصدير كشف أسعار Excel</div>
                                                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>إرفاق ملف .xlsx جاهز للتحميل في المحادثة</div>
                                            </div>
                                        </button>

                                        {!readOnly ? (
                                            <button
                                                type="button"
                                                className="cpv-welcome-card"
                                                onClick={() => visionInputRef.current?.click()}
                                            >
                                                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(245, 158, 11, 0.12)', color: 'var(--accent-orange)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                    <Camera size={17} />
                                                </div>
                                                <div>
                                                    <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-primary)' }}>تصوير فاتورة أو عرض سعر</div>
                                                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>استخراج كل الأصناف وحفظها تلقائياً</div>
                                                </div>
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                className="cpv-welcome-card"
                                                onClick={() => void handleSendChat('اعرض الشركات والمنتجات المسجلة')}
                                            >
                                                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(245, 158, 11, 0.12)', color: 'var(--accent-orange)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                    <Building2 size={17} />
                                                </div>
                                                <div>
                                                    <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-primary)' }}>استعراض كل الشركات</div>
                                                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>قائمة الشركات المتعاقدة والمنتجات المتاحة</div>
                                                </div>
                                            </button>
                                        )}

                                        <button
                                            type="button"
                                            className="cpv-welcome-card"
                                            onClick={() => void startLiveSession()}
                                        >
                                            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'var(--ai-soft-bg)', color: 'var(--ai-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                <Radio size={17} />
                                            </div>
                                            <div>
                                                <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-primary)' }}>مكالمة صوتية مباشرة Live</div>
                                                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>اسأل بصوتك بصوت بشري طبيعي فوري</div>
                                            </div>
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                /* Clean Streaming Chat Thread */
                                <div style={{ flex: 1, overflowY: 'auto', padding: '12px 12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                    {chatMessages.filter((m) => m.id !== 'welcome').map((msg) => (
                                        <div
                                            key={msg.id}
                                            style={{
                                                alignSelf: msg.role === 'user' ? 'flex-start' : 'flex-end',
                                                maxWidth: 'min(94%, 720px)',
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '5px',
                                            }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700, padding: '0 4px' }}>
                                                {msg.role === 'user' ? <User size={12} /> : <Sparkles size={12} color="var(--ai-accent)" />}
                                                <span>{msg.role === 'user' ? 'أنت' : 'المساعد الذكي'}</span>
                                            </div>

                                            <div
                                                style={{
                                                    padding: '12px 15px',
                                                    borderRadius: msg.role === 'user' ? '16px 16px 16px 4px' : '16px 16px 4px 16px',
                                                    background: msg.isError
                                                        ? 'rgba(239, 68, 68, 0.11)'
                                                        : msg.role === 'user'
                                                            ? 'var(--grad-primary)'
                                                            : 'var(--bg-color)',
                                                    color: msg.isError
                                                        ? 'var(--error)'
                                                        : msg.role === 'user'
                                                            ? '#ffffff'
                                                            : 'var(--text-primary)',
                                                    border: msg.role === 'user' ? 'none' : '1px solid var(--border-color)',
                                                    fontSize: '14px',
                                                    lineHeight: 1.65,
                                                }}
                                            >
                                                {msg.pdfFileName && (
                                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 9px', borderRadius: '8px', background: 'rgba(255,255,255,0.16)', fontSize: '12px', fontWeight: 700, marginBottom: '6px' }}>
                                                        <FileText size={14} /> <span dir="ltr">{msg.pdfFileName}</span>
                                                    </div>
                                                )}
                                                {msg.imagePreview && (
                                                    <img
                                                        src={msg.imagePreview}
                                                        alt="صورة عرض السعر"
                                                        style={{ width: '100%', maxHeight: '210px', objectFit: 'cover', borderRadius: '10px', marginBottom: '8px', display: 'block' }}
                                                    />
                                                )}
                                                {msg.content ? (
                                                    msg.role === 'assistant' ? renderFormattedReply(msg.content) : (
                                                        <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                                                    )
                                                ) : (
                                                    <MotionThinkingSkeleton status={streamingStatus} />
                                                )}

                                                {/* Battery L/R Polarity Advisory Alert */}
                                                {msg.role === 'assistant' && msg.polarityWarning && (
                                                    <div
                                                        style={{
                                                            marginTop: '8px',
                                                            padding: '8px 10px',
                                                            borderRadius: '10px',
                                                            background: 'rgba(245, 158, 11, 0.12)',
                                                            border: '1px solid rgba(245, 158, 11, 0.35)',
                                                            color: 'var(--accent-orange)',
                                                            fontSize: '12px',
                                                            fontWeight: 800,
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '6px',
                                                        }}
                                                    >
                                                        <AlertCircle size={15} style={{ flexShrink: 0 }} />
                                                        <span>{msg.polarityWarning}</span>
                                                    </div>
                                                )}

                                                {/* Ready-to-Invoice Quantity Bundle Card */}
                                                {msg.role === 'assistant' && msg.priceBundle && (
                                                    <MotionBundleCard
                                                        bundle={msg.priceBundle}
                                                        onAddBundleToInvoice={handleAddBundleToInvoice}
                                                        onShareBundleWhatsApp={handleShareBundleWhatsApp}
                                                    />
                                                )}

                                                {/* Smart Multi-Company Price Comparison Card */}
                                                {msg.role === 'assistant' && msg.priceComparison && (
                                                    <MotionComparisonCard
                                                        summary={msg.priceComparison}
                                                        onAddToInvoice={handleAddItemToInvoice}
                                                    />
                                                )}

                                                {/* Animated Motion-Graphic Product Cards inside Chat */}
                                                {msg.role === 'assistant' && msg.priceCards && msg.priceCards.length > 0 && (
                                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(235px, 1fr))', gap: '8px', marginTop: '10px' }}>
                                                        {msg.priceCards.map((card) => (
                                                            <MotionProductCard
                                                                key={`${msg.id}-${card.id}`}
                                                                item={card}
                                                                compact={msg.priceCards!.length > 1}
                                                                onAddToInvoice={handleAddItemToInvoice}
                                                                onCopyQuote={(entry) => void handleCopyText(buildWhatsAppPriceMessage(entry))}
                                                                onShareWhatsApp={(entry) => handleShareWhatsAppText(buildWhatsAppPriceMessage(entry))}
                                                            />
                                                        ))}
                                                    </div>
                                                )}

                                                {/* Downloadable In-Chat Excel Attachments */}
                                                {msg.excelAttachments && msg.excelAttachments.length > 0 && (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                        {msg.excelAttachments.map((att, idx) => (
                                                            <div key={`${att.fileName}-${idx}`} className="cpv-excel-card">
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                    <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.16)', color: 'var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                                        <FileSpreadsheet size={19} />
                                                                    </div>
                                                                    <div style={{ flex: 1, minWidth: 0 }}>
                                                                        <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                                            {att.title}
                                                                        </div>
                                                                        <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                                                                            <span dir="ltr">{att.fileName}</span> • {att.count} صنف
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => void handleDownloadExcelAttachment(att)}
                                                                        style={{ flex: 1, background: 'var(--success)', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: '9px', fontSize: '12.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', cursor: 'pointer' }}
                                                                    >
                                                                        <Download size={14} /> تحميل ملف Excel (.xlsx)
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleShareExcelWhatsApp(att)}
                                                                        style={{ background: 'var(--surface-color)', color: 'var(--success)', border: '1px solid rgba(16, 185, 129, 0.35)', padding: '8px 11px', borderRadius: '9px', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}
                                                                    >
                                                                        <Share2 size={13} /> واتساب
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}

                                                {/* Printable Official PDF Quote Cards */}
                                                {msg.pdfAttachments && msg.pdfAttachments.length > 0 && (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                                                        {msg.pdfAttachments.map((att, idx) => (
                                                            <div
                                                                key={`${att.title}-${idx}`}
                                                                style={{
                                                                    padding: '11px 12px',
                                                                    borderRadius: '13px',
                                                                    background: 'rgba(37, 99, 235, 0.08)',
                                                                    border: '1px solid rgba(37, 99, 235, 0.28)',
                                                                    display: 'flex',
                                                                    flexDirection: 'column',
                                                                    gap: '9px',
                                                                }}
                                                            >
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                    <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'rgba(37, 99, 235, 0.16)', color: 'var(--primary-color)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                                                        <FileText size={19} />
                                                                    </div>
                                                                    <div style={{ flex: 1, minWidth: 0 }}>
                                                                        <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-primary)' }}>
                                                                            {att.title}
                                                                        </div>
                                                                        <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                                                                            وثيقة رسمية شاملة الضريبة 15% • {att.count} صنف
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleOpenPdfAttachment(att)}
                                                                        style={{ flex: 1, background: 'var(--primary-color)', color: '#fff', border: 'none', padding: '8px 12px', borderRadius: '9px', fontSize: '12.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', cursor: 'pointer' }}
                                                                    >
                                                                        <Printer size={14} /> معاينة وحفظ / طباعة PDF
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleShareExcelWhatsApp(att)}
                                                                        style={{ background: 'var(--surface-color)', color: 'var(--success)', border: '1px solid rgba(16, 185, 129, 0.35)', padding: '8px 11px', borderRadius: '9px', fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}
                                                                    >
                                                                        <Share2 size={13} /> واتساب
                                                                    </button>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}

                                                {msg.extractedItems && msg.extractedItems.length > 0 && (
                                                    <div style={{ marginTop: '10px', padding: '10px', borderRadius: '12px', background: 'var(--surface-color)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                        <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--primary-color)' }}>
                                                            الأصناف المستخرجة ({msg.extractedItems.length}):
                                                        </div>
                                                        {!msg.extractedSaved && (
                                                            <div>
                                                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '3px' }}>
                                                                    الشركة (تُطبق على أي صنف لم يظهر له اسم شركة في الصورة):
                                                                </label>
                                                                <input
                                                                    type="text"
                                                                    value={visionCompanyOverrides[msg.id] ?? msg.extractedCompanyGuess ?? ''}
                                                                    onChange={(e) => setVisionCompanyOverrides((prev) => ({ ...prev, [msg.id]: e.target.value }))}
                                                                    placeholder="مثال: ون تايم"
                                                                    style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '13px' }}
                                                                />
                                                            </div>
                                                        )}
                                                        <div style={{ maxHeight: '170px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                                            {msg.extractedItems.map((it, idx) => {
                                                                const vat = computeVatBreakdown(it.price, it.includesVat);
                                                                return (
                                                                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', padding: '5px 8px', borderRadius: '8px', background: 'var(--bg-color)' }}>
                                                                        <div>
                                                                            <strong>{it.productName}</strong>{' '}
                                                                            <span style={{ color: 'var(--text-secondary)', fontSize: '11px' }}>
                                                                                ({it.companyName || visionCompanyOverrides[msg.id] || 'بدون شركة'})
                                                                            </span>
                                                                        </div>
                                                                        <span style={{ fontWeight: 800, color: 'var(--success)' }}>{vat.withVat.toFixed(2)} ر.س</span>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                        {!msg.extractedSaved && (
                                                            <button
                                                                type="button"
                                                                disabled={savingVisionMsgId === msg.id}
                                                                onClick={() => void handleSaveVisionItems(msg.id, msg.extractedItems || [])}
                                                                style={{ background: 'var(--success)', color: '#fff', border: 'none', padding: '9px 12px', borderRadius: '10px', fontWeight: 800, fontSize: '13px' }}
                                                            >
                                                                {savingVisionMsgId === msg.id ? 'جاري الحفظ...' : `اعتماد وحفظ ${msg.extractedItems.length} صنف الآن`}
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Clean Action Footer Below Assistant Reply */}
                                            {msg.role === 'assistant' && !msg.isError && msg.content && (
                                                <div className="cpv-msg-actions">
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => void speakMessageWithGemini(msg.id, msg.content)}
                                                            className="cpv-msg-action-btn speak"
                                                            title="استماع بصوت Gemini الطبيعي"
                                                        >
                                                            {speakingMsgId === msg.id ? <Loader2 size={12} className="animate-spin" /> : <Volume2 size={12} />}
                                                            <span>{speakingMsgId === msg.id ? 'جاري النطق' : 'استماع'}</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => void handleCopyText(msg.content)}
                                                            className="cpv-msg-action-btn"
                                                            title="نسخ الرد"
                                                        >
                                                            <Copy size={12} />
                                                            <span>نسخ</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleShareWhatsAppText(msg.content)}
                                                            className="cpv-msg-action-btn whatsapp"
                                                            title="مشاركة عبر واتساب"
                                                        >
                                                            <Share2 size={12} />
                                                            <span>واتساب</span>
                                                        </button>
                                                    </div>
                                                    {msg.elapsedSec !== undefined && (
                                                        <span className="mobile-hide" style={{ fontSize: '10.5px', color: 'var(--text-secondary)', opacity: 0.65, direction: 'ltr' }}>
                                                            {msg.elapsedSec}s
                                                        </span>
                                                    )}
                                                </div>
                                            )}

                                            {msg.actions && msg.actions.length > 0 && (
                                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                                    {msg.actions.map((act, i) => (
                                                        <span
                                                            key={i}
                                                            style={{
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                gap: '4px',
                                                                fontSize: '11px',
                                                                fontWeight: 700,
                                                                padding: '3px 8px',
                                                                borderRadius: '8px',
                                                                background: 'rgba(16, 185, 129, 0.14)',
                                                                color: 'var(--success)',
                                                            }}
                                                        >
                                                            <CheckCircle2 size={11} /> {act}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                    <div ref={chatBottomRef} />
                                </div>
                            )}

                            {/* Modern Pill Composer */}
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    void handleSendChat();
                                }}
                                className="cpv-composer-wrap"
                            >
                                <input
                                    ref={visionInputRef}
                                    type="file"
                                    accept="image/*,application/pdf,.pdf"
                                    style={{ display: 'none' }}
                                    onChange={(e) => void handleVisionImageSelect(e)}
                                />
                                <div className="cpv-composer-pill">
                                    <textarea
                                        rows={1}
                                        value={chatInput}
                                        onChange={(e) => {
                                            setChatInput(e.target.value);
                                            adjustTextareaHeight(e.target);
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault();
                                                void handleSendChat();
                                            }
                                        }}
                                        placeholder={readOnly ? 'اسأل عن سعر أو اطلب PDF / Excel لشركة...' : 'اسأل أو اطلب PDF / Excel أو ارفع صورة أو ملف PDF...'}
                                        style={{
                                            flex: 1,
                                            minHeight: '38px',
                                            maxHeight: '116px',
                                            padding: '8px 10px',
                                            borderRadius: '14px',
                                            border: 'none',
                                            background: 'transparent',
                                            color: 'var(--text-primary)',
                                            fontSize: '14.5px',
                                            lineHeight: 1.45,
                                            resize: 'none',
                                            outline: 'none',
                                        }}
                                    />
                                    {!readOnly && (
                                        <button
                                            type="button"
                                            disabled={isChatLoading}
                                            onClick={() => visionInputRef.current?.click()}
                                            className="cpv-composer-circle"
                                            style={{
                                                border: '1px solid rgba(16, 185, 129, 0.35)',
                                                background: 'rgba(16, 185, 129, 0.12)',
                                                color: 'var(--success)',
                                                opacity: isChatLoading ? 0.5 : 1,
                                            }}
                                            title="رفع صورة فاتورة أو ملف PDF لاستخراج الأسعار"
                                            aria-label="رفع صورة أو ملف PDF"
                                        >
                                            <Camera size={17} />
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        disabled={isChatLoading}
                                        onClick={() => void startLiveSession()}
                                        className="cpv-composer-circle"
                                        style={{
                                            border: '1px solid var(--ai-soft-border)',
                                            background: 'var(--ai-soft-bg)',
                                            color: 'var(--ai-accent)',
                                            opacity: isChatLoading ? 0.5 : 1,
                                        }}
                                        title="بدء محادثة صوتية مباشرة (Live)"
                                        aria-label="بدء محادثة صوتية مباشرة"
                                    >
                                        <Radio size={17} />
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isChatLoading || !chatInput.trim()}
                                        className="cpv-composer-circle"
                                        style={{
                                            border: 'none',
                                            background: 'var(--grad-primary)',
                                            color: '#fff',
                                            opacity: isChatLoading || !chatInput.trim() ? 0.5 : 1,
                                        }}
                                        aria-label="إرسال"
                                    >
                                        <Send size={16} />
                                    </button>
                                </div>
                            </form>
                        </>
                    )}
                </div>
            ) : viewMode === 'invoice' ? (
                /* Quick Cashier Invoice Calculator */
                (() => {
                    const selectedInvCompany = invoiceCompanyId !== 'all' ? companies.find((c) => c.id === invoiceCompanyId) : undefined;
                    const invoicePdfLines: QuotePdfLine[] = invoiceItems.map((it) =>
                        lineFromRawPrice(it.price, it.includesVat, {
                            productName: it.productName,
                            companyName: it.companyName,
                            category: it.category,
                            tierLabel: it.tierLabel,
                            quantity: it.quantity,
                            notes: it.notes,
                        })
                    );
                    const totals = buildQuoteTotals(invoicePdfLines);
                    const invSearchTerms = normalizePricingQuery(invoiceSearch).split(/\s+/).filter(Boolean);
                    const quickCandidates = prices
                        .filter((p) => {
                            if (invoiceCompanyId !== 'all' && p.companyId !== invoiceCompanyId) return false;
                            if (invSearchTerms.length === 0) return true;
                            const hay = normalizePricingQuery(`${p.productName} ${p.companyName} ${p.tierLabel || ''}`);
                            return invSearchTerms.every((t) => hay.includes(t));
                        })
                        .slice(0, 12);

                    const buildInvoiceWhatsApp = () => {
                        const header = `🧾 *ملخص فاتورة${selectedInvCompany ? ` - ${selectedInvCompany.name}` : ''}*${invoicePlate ? `\n🚗 اللوحة: ${invoicePlate}` : ''}`;
                        const body = invoicePdfLines.map(
                            (l, i) => `${i + 1}. ${l.productName} ×${l.quantity || 1} = ${(l.withVat * (l.quantity || 1)).toFixed(2)} ر.س`
                        );
                        const footer = `\n• قبل الضريبة: ${totals.totalBeforeVat.toFixed(2)} ر.س\n• ضريبة 15%: ${totals.totalVat.toFixed(2)} ر.س\n• *الإجمالي شامل الضريبة: ${totals.totalWithVat.toFixed(2)} ر.س*`;
                        return [header, '', ...body, footer].join('\n');
                    };

                    return (
                        <>
                            <div className="glass" style={{ borderRadius: '20px', border: '1px solid var(--border-color)', overflow: 'hidden', background: 'var(--surface-color)' }}>
                                {renderModeHeader()}
                                <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '10px' }}>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, marginBottom: '4px', color: 'var(--text-secondary)' }}>الشركة</label>
                                            <select
                                                value={invoiceCompanyId}
                                                onChange={(e) => setInvoiceCompanyId(e.target.value)}
                                                style={{ width: '100%', padding: '9px 11px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '13.5px', fontWeight: 700 }}
                                            >
                                                <option value="all">جميع الشركات</option>
                                                {companies.map((c) => (
                                                    <option key={c.id} value={c.id}>{c.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div>
                                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 800, marginBottom: '4px', color: 'var(--text-secondary)' }}>رقم اللوحة / المرجع (اختياري)</label>
                                            <input
                                                type="text"
                                                value={invoicePlate}
                                                onChange={(e) => setInvoicePlate(e.target.value)}
                                                placeholder="مثال: أ ب ج 1234"
                                                style={{ width: '100%', padding: '9px 11px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '13.5px' }}
                                            />
                                        </div>
                                    </div>

                                    <div style={{ position: 'relative' }}>
                                        <Search size={16} color="var(--primary-color)" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
                                        <input
                                            type="text"
                                            value={invoiceSearch}
                                            onChange={(e) => setInvoiceSearch(e.target.value)}
                                            placeholder="ابحث لإضافة صنف أو خدمة للفاتورة..."
                                            style={{ width: '100%', padding: '10px 36px 10px 12px', borderRadius: '11px', border: '1.5px solid rgba(37, 99, 235, 0.25)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '14px' }}
                                        />
                                    </div>

                                    {quickCandidates.length > 0 && (
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '8px', maxHeight: '210px', overflowY: 'auto' }}>
                                            {quickCandidates.map((cand) => {
                                                const v = computeVatBreakdown(cand.price, cand.includesVat);
                                                return (
                                                    <button
                                                        key={cand.id}
                                                        type="button"
                                                        onClick={() => handleAddItemToInvoice(cand)}
                                                        style={{
                                                            textAlign: 'right',
                                                            padding: '9px 11px',
                                                            borderRadius: '11px',
                                                            border: '1px solid var(--border-color)',
                                                            background: 'var(--bg-color)',
                                                            display: 'flex',
                                                            justifyContent: 'space-between',
                                                            alignItems: 'center',
                                                            gap: '8px',
                                                            cursor: 'pointer',
                                                        }}
                                                    >
                                                        <div style={{ minWidth: 0 }}>
                                                            <div style={{ fontWeight: 800, fontSize: '12.5px', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cand.productName}</div>
                                                            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{cand.companyName} • {cand.tierLabel || 'الافتراضي'}</div>
                                                        </div>
                                                        <div style={{ fontWeight: 900, fontSize: '12.5px', color: 'var(--success)', flexShrink: 0 }}>
                                                            +{v.withVat.toFixed(2)}
                                                        </div>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Selected Invoice Cart & Totals */}
                            <div className="glass" style={{ padding: '16px', borderRadius: '20px', background: 'var(--surface-color)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <strong style={{ fontSize: '14.5px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                        <Receipt size={17} color="var(--primary-color)" /> بنود الفاتورة ({totals.totalQty} قطعة)
                                    </strong>
                                    {invoiceItems.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => setInvoiceItems([])}
                                            style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', border: 'none', padding: '5px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                                        >
                                            مسح الكل
                                        </button>
                                    )}
                                </div>

                                {invoiceItems.length === 0 ? (
                                    <div style={{ textAlign: 'center', padding: '24px 12px', color: 'var(--text-secondary)', fontSize: '13px' }}>
                                        اختر الأصناف من القائمة أعلاه (أو من بطاقات جدول الأسعار) لحساب الفاتورة وإصدار PDF أو إكسل فوراً.
                                    </div>
                                ) : (
                                    <>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                            {invoiceItems.map((it) => {
                                                const v = computeVatBreakdown(it.price, it.includesVat);
                                                const lineTotal = (v.withVat * it.quantity).toFixed(2);
                                                return (
                                                    <div key={it.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '10px 12px', borderRadius: '12px', background: 'var(--bg-color)', border: '1px solid var(--border-color)' }}>
                                                        <div style={{ flex: 1, minWidth: '170px' }}>
                                                            <div style={{ fontWeight: 800, fontSize: '13.5px' }}>{it.productName}</div>
                                                            <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                                                                {it.companyName} • الوحدة: {v.beforeVat.toFixed(2)} قبل / {v.withVat.toFixed(2)} شامل
                                                            </div>
                                                        </div>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                            <button
                                                                type="button"
                                                                onClick={() => setInvoiceItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, quantity: Math.max(1, x.quantity - 1) } : x)))}
                                                                style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface-color)', color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                                            >
                                                                <Minus size={13} />
                                                            </button>
                                                            <span style={{ minWidth: '24px', textAlign: 'center', fontWeight: 900 }}>{it.quantity}</span>
                                                            <button
                                                                type="button"
                                                                onClick={() => setInvoiceItems((prev) => prev.map((x) => (x.id === it.id ? { ...x, quantity: x.quantity + 1 } : x)))}
                                                                style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface-color)', color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                                                            >
                                                                <Plus size={13} />
                                                            </button>
                                                        </div>
                                                        <div style={{ fontWeight: 900, color: 'var(--success)', minWidth: '88px', textAlign: 'left' }}>
                                                            {lineTotal} ر.س
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => setInvoiceItems((prev) => prev.filter((x) => x.id !== it.id))}
                                                            style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--error)', border: 'none', borderRadius: '8px', padding: '6px', cursor: 'pointer' }}
                                                            aria-label="إزالة الصنف"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', padding: '12px', borderRadius: '13px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
                                            <div>
                                                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>قبل الضريبة</div>
                                                <div style={{ fontSize: '16px', fontWeight: 900 }}>{totals.totalBeforeVat.toFixed(2)} ر.س</div>
                                            </div>
                                            <div>
                                                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: 700 }}>الضريبة (15%)</div>
                                                <div style={{ fontSize: '16px', fontWeight: 900 }}>{totals.totalVat.toFixed(2)} ر.س</div>
                                            </div>
                                            <div>
                                                <div style={{ fontSize: '11.5px', color: 'var(--success)', fontWeight: 800 }}>الإجمالي النهائي</div>
                                                <div style={{ fontSize: '18px', fontWeight: 900, color: 'var(--success)' }}>{totals.totalWithVat.toFixed(2)} ر.س</div>
                                            </div>
                                        </div>

                                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    openPrintableQuotePdf({
                                                        title: `فاتورة / عرض سعر${selectedInvCompany ? ` - ${selectedInvCompany.name}` : ''}`,
                                                        companyName: selectedInvCompany?.name || invoiceItems[0]?.companyName,
                                                        customerRef: invoicePlate || undefined,
                                                        lines: invoicePdfLines,
                                                    })
                                                }
                                                style={{ flex: 1, background: 'var(--primary-color)', color: '#fff', border: 'none', padding: '10px 14px', borderRadius: '11px', fontWeight: 800, fontSize: '13px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', cursor: 'pointer' }}
                                            >
                                                <Printer size={15} /> طباعة / PDF رسمي
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void handleDownloadExcelAttachment({
                                                        fileName: `فاتورة_${selectedInvCompany?.name || 'سريعة'}.xlsx`,
                                                        title: `فاتورة${selectedInvCompany ? ` ${selectedInvCompany.name}` : ''}`,
                                                        count: invoicePdfLines.length,
                                                        rows: invoicePdfLines.map((l) => ({
                                                            companyName: l.companyName || '-',
                                                            productName: `${l.productName} (×${l.quantity || 1})`,
                                                            category: l.category || '-',
                                                            tierLabel: l.tierLabel || 'الافتراضي',
                                                            beforeVat: Number((l.beforeVat * (l.quantity || 1)).toFixed(2)),
                                                            vatAmount: Number((l.vatAmount * (l.quantity || 1)).toFixed(2)),
                                                            withVat: Number((l.withVat * (l.quantity || 1)).toFixed(2)),
                                                            notes: l.notes,
                                                        })),
                                                    })
                                                }
                                                style={{ background: 'rgba(16,185,129,0.12)', color: 'var(--success)', border: '1px solid rgba(16,185,129,0.35)', padding: '10px 12px', borderRadius: '11px', fontWeight: 800, fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}
                                            >
                                                <FileSpreadsheet size={15} /> Excel
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleShareWhatsAppText(buildInvoiceWhatsApp())}
                                                style={{ background: 'rgba(16,185,129,0.12)', color: 'var(--success)', border: 'none', padding: '10px 12px', borderRadius: '11px', fontWeight: 800, fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}
                                            >
                                                <Share2 size={14} /> واتساب
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => void handleCopyText(buildInvoiceWhatsApp())}
                                                style={{ background: 'var(--bg-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', padding: '10px 12px', borderRadius: '11px', fontWeight: 700, fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '5px', cursor: 'pointer' }}
                                            >
                                                <Copy size={14} /> نسخ
                                            </button>
                                        </div>
                                    </>
                                )}
                            </div>
                        </>
                    );
                })()
            ) : (
                <>
                    {/* Same Unified Top Header + Catalog Actions Bar */}
                    <div className="glass" style={{ borderRadius: '20px', border: '1px solid var(--border-color)', overflow: 'hidden', background: 'var(--surface-color)' }}>
                        {renderModeHeader()}
                        <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                            <div style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <Tag size={15} color="var(--primary-color)" />
                                {readOnly ? 'تصفح أسعار الشركات المعتمدة (قراءة فقط)' : 'إدارة الأسعار، الشركات، واستيراد Excel'}
                            </div>

                            <div className="cpv-catalog-toolbar">
                                {!readOnly && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => openAddPriceModal()}
                                            style={{
                                                background: 'var(--grad-primary)',
                                                color: '#ffffff',
                                                border: 'none',
                                                padding: '8px 13px',
                                                borderRadius: '10px',
                                                fontWeight: 800,
                                                fontSize: '12.5px',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                            }}
                                        >
                                            <Plus size={15} /> إضافة سعر / منتج
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => setShowExcelModal(true)}
                                            style={{
                                                background: 'rgba(16, 185, 129, 0.12)',
                                                color: 'var(--success)',
                                                border: '1px solid rgba(16, 185, 129, 0.35)',
                                                padding: '8px 12px',
                                                borderRadius: '10px',
                                                fontWeight: 800,
                                                fontSize: '12.5px',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                            }}
                                        >
                                            <FileSpreadsheet size={15} /> استيراد Excel
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => setShowCompanyModal(true)}
                                            style={{
                                                background: 'var(--bg-color)',
                                                color: 'var(--text-primary)',
                                                border: '1px solid var(--border-color)',
                                                padding: '8px 12px',
                                                borderRadius: '10px',
                                                fontWeight: 700,
                                                fontSize: '12.5px',
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                gap: '5px',
                                            }}
                                        >
                                            <Building2 size={14} /> + شركة
                                        </button>
                                    </>
                                )}

                                <button
                                    type="button"
                                    onClick={handleExportCatalogPdf}
                                    style={{
                                        background: 'rgba(37, 99, 235, 0.1)',
                                        color: 'var(--primary-color)',
                                        border: '1px solid rgba(37, 99, 235, 0.28)',
                                        padding: '8px 11px',
                                        borderRadius: '10px',
                                        fontWeight: 800,
                                        fontSize: '12.5px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                    }}
                                    title="طباعة أو حفظ كشف الأسعار PDF"
                                >
                                    <Printer size={14} /> <span>PDF</span>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => void handleExportAllPrices()}
                                    style={{
                                        background: 'var(--bg-color)',
                                        color: 'var(--text-secondary)',
                                        border: '1px solid var(--border-color)',
                                        padding: '8px 11px',
                                        borderRadius: '10px',
                                        fontWeight: 700,
                                        fontSize: '12.5px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px',
                                    }}
                                    title="تصدير كشف الأسعار بالكامل Excel"
                                >
                                    <Download size={14} /> <span className="mobile-hide">Excel</span>
                                </button>
                            </div>
                        </div>
                    </div>

            {/* Instant Lookup Box: 1) Write Product -> 2) Select Company Underneath -> Price appears immediately */}
            <div
                className="glass"
                style={{
                    background: 'var(--surface-color)',
                    border: '1.5px solid rgba(37, 99, 235, 0.22)',
                    borderRadius: '18px',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                }}
            >
                {/* Step 1: Product Search + Category Pills */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <div style={{ position: 'relative', flex: '1 1 260px' }}>
                            <Search
                                size={17}
                                color="var(--primary-color)"
                                style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                            />
                            <input
                                type="text"
                                className="search-pill"
                                style={{ paddingRight: '38px', height: '44px' }}
                                placeholder="اكتب اسم المنتج أو المقاس... (مثال: 195/15 برجستون أو زيت 5W30)"
                                value={productSearch}
                                onChange={(e) => setProductSearch(e.target.value)}
                            />
                            {productSearch && (
                                <button
                                    type="button"
                                    className="map-input-clear"
                                    onClick={() => setProductSearch('')}
                                    aria-label="مسح البحث"
                                >
                                    <X size={13} />
                                </button>
                            )}
                        </div>

                        <div className="segmented-toggle" style={{ height: '44px' }}>
                            {(['all', ...CATEGORIES] as const).map((cat) => (
                                <button
                                    key={cat}
                                    type="button"
                                    className={`toggle-btn ${selectedCategory === cat ? 'active' : ''}`}
                                    onClick={() => setSelectedCategory(cat)}
                                >
                                    {cat === 'all' ? 'الكل' : cat}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Product Quick Suggestions */}
                    {productSuggestions.length > 0 && (
                        <div className="pills-row" style={{ maxWidth: '100%', padding: '2px 0' }}>
                            {productSuggestions.map((p) => (
                                <button
                                    key={p.id}
                                    type="button"
                                    className="pill-btn"
                                    onClick={() => setProductSearch(p.name)}
                                >
                                    <Package size={12} color="var(--primary-color)" />
                                    <span>{p.name}</span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {/* Step 2: Select Company Underneath */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '8px', borderTop: '1px solid var(--border-color)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                        <span style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <Building2 size={14} color="var(--accent-orange)" /> حدد الشركة لعرض السعر الفوري:
                        </span>

                        <div className="segmented-toggle" style={{ height: '32px' }}>
                            <button
                                type="button"
                                className={`toggle-btn ${vatDisplayFocus === 'both' ? 'active' : ''}`}
                                style={{ fontSize: '11px', padding: '0 8px' }}
                                onClick={() => setVatDisplayFocus('both')}
                            >
                                شامل وقبل 15%
                            </button>
                            <button
                                type="button"
                                className={`toggle-btn ${vatDisplayFocus === 'withVat' ? 'active' : ''}`}
                                style={{ fontSize: '11px', padding: '0 8px' }}
                                onClick={() => setVatDisplayFocus('withVat')}
                            >
                                شامل الضريبة
                            </button>
                            <button
                                type="button"
                                className={`toggle-btn ${vatDisplayFocus === 'beforeVat' ? 'active' : ''}`}
                                style={{ fontSize: '11px', padding: '0 8px' }}
                                onClick={() => setVatDisplayFocus('beforeVat')}
                            >
                                قبل الضريبة
                            </button>
                        </div>
                    </div>

                    <div className="pills-row" style={{ maxWidth: '100%', padding: '2px 0' }}>
                        <button
                            type="button"
                            className={`pill-btn ${selectedCompanyId === 'all' ? 'active' : ''}`}
                            onClick={() => setSelectedCompanyId('all')}
                        >
                            كل الشركات ({companies.length})
                        </button>
                        {companies.map((c) => (
                            <button
                                key={c.id}
                                type="button"
                                className={`pill-btn ${selectedCompanyId === c.id ? 'active' : ''}`}
                                onClick={() => setSelectedCompanyId(c.id)}
                            >
                                {c.name}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Instant Results Count & Category Grouping Control (#10) */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 700, gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span>النتائج المطابقة: {filteredPrices.length} سعر</span>
                    <button
                        type="button"
                        onClick={() => {
                            setGroupCatalogByType((prev) => {
                                const next = !prev;
                                window.localStorage.setItem('cpv_group_by_type', String(next));
                                return next;
                            });
                        }}
                        className={`admin-pill-chip ${groupCatalogByType ? 'active' : ''}`}
                        style={{ height: '30px', fontSize: '11.5px', padding: '0 10px' }}
                    >
                        <Tag size={12} /> {groupCatalogByType ? 'مرتب حسب النوع ✓' : 'ترتيب حسب النوع'}
                    </button>
                </div>
                {!readOnly && selectedCompanyId !== 'all' && (
                    <button
                        type="button"
                        onClick={() => {
                            const co = companies.find((c) => c.id === selectedCompanyId);
                            if (co && window.confirm(`حذف شركة "${co.name}" وجميع أسعارها؟`)) {
                                void deletePricingCompany(co.id).then(() => {
                                    setSelectedCompanyId('all');
                                    toast.success('تم حذف الشركة وأسعارها');
                                });
                            }
                        }}
                        style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', border: 'none', padding: '4px 10px', borderRadius: '8px', fontSize: '11.5px', fontWeight: 700 }}
                    >
                        <Trash2 size={12} /> حذف الشركة المحددة
                    </button>
                )}
            </div>

            {/* Price Results Grid */}
            {isLoading ? (
                <div className="glass" style={{ padding: '24px', borderRadius: '16px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                    جاري تحميل قائمة الأسعار...
                </div>
            ) : filteredPrices.length === 0 ? (
                <div className="glass" style={{ padding: '32px 20px', borderRadius: '18px', textAlign: 'center', background: 'var(--surface-color)', border: '1px solid var(--border-color)' }}>
                    <AlertCircle size={36} color="var(--text-secondary)" style={{ opacity: 0.4, marginBottom: '10px' }} />
                    <div style={{ fontWeight: 800, fontSize: '15px', marginBottom: '6px' }}>لا توجد أسعار مطابقة حالياً</div>
                    <p style={{ margin: '0 0 16px', fontSize: '13px', color: 'var(--text-secondary)' }}>
                        {readOnly ? 'جرّب البحث بكلمة أخرى أو تواصل مع الإدارة لإضافة السعر.' : 'أضف أسعاراً يدوياً، أو ارفع كشف Excel دفعة واحدة، أو اطلب من الذكاء الاصطناعي إضافتها فوراً.'}
                    </p>
                    {!readOnly && (
                        <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={() => openAddPriceModal()}
                                style={{ background: 'var(--grad-primary)', color: '#fff', border: 'none', padding: '9px 16px', borderRadius: '10px', fontWeight: 800, fontSize: '13px' }}
                            >
                                + إضافة سعر للمنتج
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowExcelModal(true)}
                                style={{ background: 'rgba(16,185,129,0.14)', color: 'var(--success)', border: '1px solid rgba(16,185,129,0.35)', padding: '9px 16px', borderRadius: '10px', fontWeight: 800, fontSize: '13px' }}
                            >
                                رفع ملف Excel
                            </button>
                        </div>
                    )}
                </div>
            ) : (() => {
                const renderCatalogPriceCard = (item: CompanyProductPrice) => {
                    const vat = computeVatBreakdown(item.price, item.includesVat);
                    const kind = detectMotionProductKind(item.productName, item.category);
                    const specBadge = extractProductSpecBadge(item.productName, kind);
                    return (
                        <div
                            key={item.id}
                            className="mobile-data-card"
                            style={{ justifyContent: 'space-between', gap: '10px' }}
                        >
                            <div className="mobile-card-header" style={{ paddingBottom: '8px' }}>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ fontWeight: 900, fontSize: '15px', color: 'var(--text-primary)' }}>
                                        {item.productName}
                                    </div>
                                    <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--primary-color)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                        <span>{item.companyName}</span>
                                        <span style={{ color: 'var(--text-secondary)' }}>•</span>
                                        <span style={{ background: 'rgba(245,158,11,0.14)', color: 'var(--accent-orange)', padding: '1px 7px', borderRadius: '7px', fontSize: '11px' }}>
                                            {item.tierLabel || 'الافتراضي'}
                                        </span>
                                        {specBadge && (
                                            <span style={{ background: 'rgba(37, 99, 235, 0.1)', color: 'var(--primary-color)', padding: '1px 7px', borderRadius: '7px', fontSize: '10.5px', direction: 'ltr' }}>
                                                {specBadge}
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <span style={{
                                    background: 'rgba(37, 99, 235, 0.1)',
                                    color: 'var(--primary-color)',
                                    padding: '3px 9px',
                                    borderRadius: '8px',
                                    fontSize: '11px',
                                    fontWeight: 800,
                                    flexShrink: 0,
                                }}>
                                    {item.category}
                                </span>
                            </div>

                            {/* Price Breakdown Box */}
                            <div style={{
                                background: 'var(--bg-color)',
                                borderRadius: '12px',
                                padding: '10px 12px',
                                border: '1px solid var(--border-color)',
                                display: 'grid',
                                gridTemplateColumns: vatDisplayFocus === 'both' ? '1fr 1fr' : '1fr',
                                gap: '8px',
                            }}>
                                {(vatDisplayFocus === 'both' || vatDisplayFocus === 'beforeVat') && (
                                    <div>
                                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>قبل الضريبة</div>
                                        <div style={{ fontSize: '16px', fontWeight: 900, color: 'var(--text-primary)' }}>
                                            {vat.beforeVat.toFixed(2)} <span style={{ fontSize: '11px', fontWeight: 700 }}>ر.س</span>
                                        </div>
                                    </div>
                                )}
                                {(vatDisplayFocus === 'both' || vatDisplayFocus === 'withVat') && (
                                    <div>
                                        <div style={{ fontSize: '11px', color: 'var(--success)', fontWeight: 700 }}>شامل الضريبة 15%</div>
                                        <div style={{ fontSize: '17px', fontWeight: 900, color: 'var(--success)' }}>
                                            {vat.withVat.toFixed(2)} <span style={{ fontSize: '11px', fontWeight: 700 }}>ر.س</span>
                                        </div>
                                    </div>
                                )}
                                <div style={{ gridColumn: '1 / -1', fontSize: '11px', color: 'var(--text-secondary)', borderTop: '1px dashed var(--border-color)', paddingTop: '5px', display: 'flex', justifyContent: 'space-between' }}>
                                    <span>قيمة الضريبة (15%): {vat.vatAmount.toFixed(2)} ر.س</span>
                                    <span>الأصل المدخل: {item.includesVat ? 'شامل' : 'قبل'}</span>
                                </div>
                            </div>

                            {item.notes && (
                                <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                                    📝 {item.notes}
                                </div>
                            )}

                            <div className="mobile-card-actions" style={{ paddingTop: '6px' }}>
                                <button
                                    type="button"
                                    onClick={() => handleAddItemToInvoice(item)}
                                    style={{ flex: 1, background: 'var(--ai-soft-bg)', color: 'var(--ai-accent)', border: 'none', padding: '7px 8px', borderRadius: '9px', fontSize: '12px', fontWeight: 800 }}
                                    title="إضافة لحاسبة الفاتورة السريعة"
                                >
                                    <Receipt size={12} /> للفاتورة
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void handleCopyText(buildWhatsAppPriceMessage(item))}
                                    style={{ flex: 1, background: 'var(--bg-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', padding: '7px 8px', borderRadius: '9px', fontSize: '12px', fontWeight: 700 }}
                                >
                                    <Copy size={12} /> نسخ
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleShareWhatsAppText(buildWhatsAppPriceMessage(item))}
                                    style={{ flex: 1, background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success)', border: 'none', padding: '7px 8px', borderRadius: '9px', fontSize: '12px', fontWeight: 800 }}
                                >
                                    <Share2 size={12} /> واتساب
                                </button>
                                {!readOnly && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => openAddPriceModal(item)}
                                            style={{ flex: 1, background: 'rgba(37, 99, 235, 0.1)', color: 'var(--primary-color)', border: 'none', padding: '7px 10px', borderRadius: '9px', fontSize: '12px', fontWeight: 800 }}
                                        >
                                            <Edit2 size={13} /> تعديل
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                openAddPriceModal({
                                                    productName: item.productName,
                                                    category: item.category,
                                                    companyId: item.companyId,
                                                    tierLabel: '',
                                                    price: item.price,
                                                    includesVat: item.includesVat,
                                                });
                                            }}
                                            style={{ background: 'rgba(245, 158, 11, 0.12)', color: 'var(--accent-orange)', border: 'none', padding: '7px 10px', borderRadius: '9px', fontSize: '12px', fontWeight: 800 }}
                                        >
                                            <Plus size={13} /> سعر آخر
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (window.confirm(`حذف سعر "${item.productName}" لشركة "${item.companyName}"؟`)) {
                                                    void deleteCompanyPrice(item.id, { source: 'manual', previousSnapshot: item }).then(() => toast.success('تم حذف السعر (يمكنك التراجع من السجل)'));
                                                }
                                            }}
                                            style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--error)', border: 'none', padding: '7px 10px', borderRadius: '9px', fontSize: '12px', fontWeight: 800 }}
                                            aria-label="حذف السعر"
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    );
                };

                if (!groupCatalogByType) {
                    return (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 290px), 1fr))', gap: '12px' }}>
                            {filteredPrices.map(renderCatalogPriceCard)}
                        </div>
                    );
                }

                const sectionOrder: Array<{ kind: MotionProductKind; title: string; badgeBg: string; badgeColor: string }> = [
                    { kind: 'tire', title: '🛞 كفرات وإطارات', badgeBg: 'rgba(37, 99, 235, 0.12)', badgeColor: 'var(--primary-color)' },
                    { kind: 'battery', title: '🔋 بطاريات', badgeBg: 'rgba(16, 185, 129, 0.12)', badgeColor: 'var(--success)' },
                    { kind: 'oil', title: '🛢️ زيوت وسوائل', badgeBg: 'rgba(245, 158, 11, 0.14)', badgeColor: 'var(--accent-orange)' },
                    { kind: 'service', title: '🔧 صيانة وخدمات', badgeBg: 'rgba(139, 92, 246, 0.12)', badgeColor: '#7c3aed' },
                ];

                const bucketMap = new Map<MotionProductKind, CompanyProductPrice[]>();
                filteredPrices.forEach((p) => {
                    const k = detectMotionProductKind(p.productName, p.category);
                    const arr = bucketMap.get(k) || [];
                    arr.push(p);
                    bucketMap.set(k, arr);
                });

                return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        {sectionOrder.map((sec) => {
                            const items = bucketMap.get(sec.kind) || [];
                            if (items.length === 0) return null;
                            const isCollapsed = !!collapsedCatalogSections[sec.kind];
                            return (
                                <div key={sec.kind} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    <button
                                        type="button"
                                        className="cpv-category-divider"
                                        onClick={() => setCollapsedCatalogSections((prev) => ({ ...prev, [sec.kind]: !prev[sec.kind] }))}
                                        style={{ cursor: 'pointer', width: '100%' }}
                                    >
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                            <span>{sec.title}</span>
                                            <span style={{ fontSize: '11.5px', fontWeight: 800, padding: '2px 9px', borderRadius: '999px', background: sec.badgeBg, color: sec.badgeColor }}>
                                                {items.length} صنف
                                            </span>
                                        </span>
                                        {isCollapsed ? <ChevronDown size={17} color="var(--text-secondary)" /> : <ChevronUp size={17} color="var(--text-secondary)" />}
                                    </button>
                                    {!isCollapsed && (
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 290px), 1fr))', gap: '12px' }}>
                                            {items.map(renderCatalogPriceCard)}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                );
            })()}
                </>
            )}

            {/* Add Company Modal */}
            {showCompanyModal && (
                <div className="branch-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowCompanyModal(false); }}>
                    <div className="branch-modal-card animate-scale-up" style={{ maxWidth: '420px', padding: '22px' }}>
                        <button type="button" onClick={() => setShowCompanyModal(false)} className="branch-modal-close">
                            <X size={18} />
                        </button>
                        <h3 style={{ margin: '0 0 16px', fontSize: '1.15rem', fontWeight: 800 }}>➕ إضافة شركة تسعير جديدة</h3>
                        <form onSubmit={handleSaveCompany} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                                <label style={{ display: 'block', marginBottom: '5px', fontSize: '13px', fontWeight: 700 }}>اسم الشركة</label>
                                <input
                                    type="text"
                                    required
                                    value={newCompanyName}
                                    onChange={(e) => setNewCompanyName(e.target.value)}
                                    placeholder="مثال: ون تايم"
                                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '15px' }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '5px', fontSize: '13px', fontWeight: 700 }}>ملاحظات (اختياري)</label>
                                <input
                                    type="text"
                                    value={newCompanyNotes}
                                    onChange={(e) => setNewCompanyNotes(e.target.value)}
                                    placeholder="تفاصيل العقد أو الخصم..."
                                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '14px' }}
                                />
                            </div>
                            {(() => {
                                const cleanCo = newCompanyName.trim();
                                const dupCo = cleanCo
                                    ? companies.find((c) => normalizeCompanySearchName(c.name) === normalizeCompanySearchName(cleanCo))
                                    : undefined;
                                if (!dupCo) return null;
                                return (
                                    <div style={{ background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)', color: 'var(--accent-orange)', borderRadius: '10px', padding: '8px 10px', fontSize: '12px', fontWeight: 800 }}>
                                        ⚠️ هذه الشركة مسجّلة مسبقاً باسم «{dupCo.name}»؛ لن يتم تكرارها.
                                    </div>
                                );
                            })()}

                            <button
                                type="submit"
                                disabled={isSavingCompany}
                                style={{ background: 'var(--grad-primary)', color: '#fff', border: 'none', padding: '12px', borderRadius: '12px', fontWeight: 800, fontSize: '14.5px' }}
                            >
                                {isSavingCompany ? 'جاري الحفظ...' : 'حفظ الشركة'}
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* Add / Edit Product Price Modal */}
            {showPriceModal && (
                <div className="branch-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowPriceModal(false); }}>
                    <div className="branch-modal-card animate-scale-up" style={{ maxWidth: '480px', padding: '22px' }}>
                        <button type="button" onClick={() => setShowPriceModal(false)} className="branch-modal-close">
                            <X size={18} />
                        </button>
                        <h3 style={{ margin: '0 0 14px', fontSize: '1.15rem', fontWeight: 800 }}>
                            {editingPriceId ? '✏️ تعديل سعر المنتج' : '➕ إضافة منتج / سعر لشركة'}
                        </h3>
                        <form onSubmit={handleSavePrice} style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
                            <div>
                                <label style={{ display: 'block', marginBottom: '4px', fontSize: '12.5px', fontWeight: 700 }}>اسم المنتج أو المقاس</label>
                                <input
                                    type="text"
                                    required
                                    value={formProductName}
                                    onChange={(e) => {
                                        setFormProductName(e.target.value);
                                        if (!editingPriceId) {
                                            setFormCategory(inferPriceCategory(e.target.value));
                                        }
                                    }}
                                    placeholder="مثال: 195/15 برجستون"
                                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '15px' }}
                                />
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '12.5px', fontWeight: 700 }}>القسم</label>
                                    <select
                                        value={formCategory}
                                        onChange={(e) => setFormCategory(e.target.value as PriceCategory)}
                                        style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '14px' }}
                                    >
                                        {CATEGORIES.map((c) => (
                                            <option key={c} value={c}>{c}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '12.5px', fontWeight: 700 }}>فئة السعر (عند تعدد الأسعار)</label>
                                    <input
                                        type="text"
                                        value={formTierLabel}
                                        onChange={(e) => setFormTierLabel(e.target.value)}
                                        placeholder="سيدان / نقل / الافتراضي"
                                        style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '14px' }}
                                    />
                                </div>
                            </div>

                            <div>
                                <label style={{ display: 'block', marginBottom: '4px', fontSize: '12.5px', fontWeight: 700 }}>الشركة</label>
                                <select
                                    value={formCompanyId}
                                    onChange={(e) => setFormCompanyId(e.target.value)}
                                    style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '14px' }}
                                >
                                    {companies.map((c) => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                    <option value="__new__">+ إنشاء شركة جديدة...</option>
                                </select>
                            </div>

                            {formCompanyId === '__new__' && (
                                <div>
                                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '12.5px', fontWeight: 700 }}>اسم الشركة الجديدة</label>
                                    <input
                                        type="text"
                                        required
                                        value={formNewCompanyName}
                                        onChange={(e) => setFormNewCompanyName(e.target.value)}
                                        placeholder="اكتب اسم الشركة..."
                                        style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--primary-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '14.5px' }}
                                    />
                                </div>
                            )}

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', alignItems: 'end' }}>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '4px', fontSize: '12.5px', fontWeight: 700 }}>السعر (ر.س)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0.01"
                                        required
                                        value={formPrice}
                                        onChange={(e) => setFormPrice(e.target.value)}
                                        placeholder="299"
                                        style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '15px', fontWeight: 800 }}
                                    />
                                </div>
                                <div className="segmented-toggle" style={{ width: '100%', height: '42px' }}>
                                    <button
                                        type="button"
                                        className={`toggle-btn ${formIncludesVat ? 'active' : ''}`}
                                        style={{ flex: 1, fontSize: '12px' }}
                                        onClick={() => setFormIncludesVat(true)}
                                    >
                                        شامل 15%
                                    </button>
                                    <button
                                        type="button"
                                        className={`toggle-btn ${!formIncludesVat ? 'active' : ''}`}
                                        style={{ flex: 1, fontSize: '12px' }}
                                        onClick={() => setFormIncludesVat(false)}
                                    >
                                        قبل الضريبة
                                    </button>
                                </div>
                            </div>

                            {formVatPreview && (
                                <div style={{ background: 'rgba(16, 185, 129, 0.09)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '12px', padding: '10px 12px', fontSize: '12.5px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                                    <span>قبل الضريبة: <strong>{formVatPreview.beforeVat.toFixed(2)}</strong> ر.س</span>
                                    <span>الضريبة 15%: <strong>{formVatPreview.vatAmount.toFixed(2)}</strong> ر.س</span>
                                    <span style={{ color: 'var(--success)', fontWeight: 900 }}>الإجمالي: {formVatPreview.withVat.toFixed(2)} ر.س</span>
                                </div>
                            )}

                            <div>
                                <label style={{ display: 'block', marginBottom: '4px', fontSize: '12.5px', fontWeight: 700 }}>ملاحظات (اختياري)</label>
                                <input
                                    type="text"
                                    value={formNotes}
                                    onChange={(e) => setFormNotes(e.target.value)}
                                    placeholder="مثال: شامل التركيب"
                                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontSize: '14px' }}
                                />
                            </div>

                            {!editingPriceId && (() => {
                                const pMatch = formProductName.trim();
                                const tierMatch = formTierLabel.trim() || 'الافتراضي';
                                const foundExisting = pMatch && formCompanyId && formCompanyId !== '__new__'
                                    ? prices.find(
                                          (pr) =>
                                              pr.companyId === formCompanyId &&
                                              normalizePricingQuery(pr.productName) === normalizePricingQuery(pMatch) &&
                                              normalizePricingQuery(pr.tierLabel || 'الافتراضي') === normalizePricingQuery(tierMatch)
                                      )
                                    : undefined;
                                if (!foundExisting) return null;
                                return (
                                    <div style={{ background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)', color: 'var(--accent-orange)', borderRadius: '10px', padding: '8px 10px', fontSize: '12px', fontWeight: 800 }}>
                                        ⚠️ هذا الصنف مسجّل مسبقاً لهذه الشركة ({foundExisting.price} ر.س)؛ الحفظ سيُحدّث السعر الحالي دون تكرار.
                                    </div>
                                );
                            })()}

                            <button
                                type="submit"
                                disabled={isSavingPrice}
                                style={{ background: 'var(--grad-primary)', color: '#fff', border: 'none', padding: '12px', borderRadius: '12px', fontWeight: 800, fontSize: '15px', marginTop: '4px' }}
                            >
                                {isSavingPrice ? 'جاري الحفظ...' : 'حفظ السعر'}
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* Excel Bulk Import Modal */}
            {showExcelModal && (
                <div className="branch-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowExcelModal(false); }}>
                    <div className="branch-modal-card animate-scale-up" style={{ maxWidth: '580px', padding: '22px' }}>
                        <button type="button" onClick={() => setShowExcelModal(false)} className="branch-modal-close">
                            <X size={18} />
                        </button>
                        <h3 style={{ margin: '0 0 6px', fontSize: '1.15rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <FileSpreadsheet size={20} color="var(--success)" /> استيراد كشف أسعار Excel دفعة واحدة
                        </h3>
                        <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                            أضف مئات المنتجات وأسعار الشركات في ثوانٍ! الأعمدة المدعومة: <strong>المنتج</strong>، <strong>الشركة</strong>، <strong>السعر</strong> (واختيارياً: <strong>القسم</strong>، <strong>الفئة</strong>، <strong>شامل الضريبة</strong>، <strong>ملاحظات</strong>).
                        </p>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
                            <button
                                type="button"
                                onClick={() => void handleDownloadTemplate()}
                                style={{ flex: 1, background: 'var(--bg-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', padding: '10px 12px', borderRadius: '11px', fontSize: '13px', fontWeight: 700 }}
                            >
                                <Download size={15} /> تحميل نموذج إكسل جاهز
                            </button>
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                style={{ flex: 1, background: 'var(--grad-primary)', color: '#fff', border: 'none', padding: '10px 12px', borderRadius: '11px', fontSize: '13px', fontWeight: 800 }}
                            >
                                <Upload size={15} /> اختيار ملف Excel / CSV
                            </button>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept=".xlsx,.xls,.csv"
                                onChange={handleExcelFileChange}
                                style={{ display: 'none' }}
                            />
                        </div>

                        {/* Default VAT Assumption when Excel sheet omits VAT column */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '10px 12px', borderRadius: '12px', background: 'var(--bg-color)', border: '1px solid var(--border-color)', marginBottom: '12px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '12px', fontWeight: 700 }}>إذا لم يُذكر عمود الضريبة بالملف، اعتبر السعر:</span>
                            <div className="segmented-toggle" style={{ height: '32px' }}>
                                <button
                                    type="button"
                                    className={`toggle-btn ${excelDefaultVat ? 'active' : ''}`}
                                    style={{ fontSize: '11.5px', padding: '0 10px' }}
                                    onClick={() => handleExcelDefaultVatChange(true)}
                                >
                                    شامل 15%
                                </button>
                                <button
                                    type="button"
                                    className={`toggle-btn ${!excelDefaultVat ? 'active' : ''}`}
                                    style={{ fontSize: '11.5px', padding: '0 10px' }}
                                    onClick={() => handleExcelDefaultVatChange(false)}
                                >
                                    قبل الضريبة
                                </button>
                            </div>
                        </div>

                        {excelRows.length > 0 && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                <div style={{ fontSize: '12.5px', fontWeight: 800, color: 'var(--success)' }}>
                                    ✅ جاهز للاستيراد: {excelRows.length} سطر {excelSkipped > 0 ? `(تم تخطي ${excelSkipped} سطر غير مكتمل)` : ''}
                                </div>
                                <div style={{ maxHeight: '220px', overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: '12px', padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                    {excelRows.slice(0, 25).map((r, i) => {
                                        const vat = computeVatBreakdown(r.price, r.includesVat);
                                        return (
                                            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '12px', padding: '6px 8px', borderRadius: '8px', background: 'var(--bg-color)' }}>
                                                <div style={{ minWidth: 0, flex: 1 }}>
                                                    <strong>{r.productName}</strong> • <span style={{ color: 'var(--primary-color)' }}>{r.companyName}</span> ({r.tierLabel})
                                                </div>
                                                <div style={{ fontWeight: 800, color: 'var(--success)', flexShrink: 0 }}>
                                                    {vat.withVat.toFixed(2)} ر.س
                                                </div>
                                            </div>
                                        );
                                    })}
                                    {excelRows.length > 25 && (
                                        <div style={{ textAlign: 'center', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                                            ... و {excelRows.length - 25} صفوف أخرى
                                        </div>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    disabled={isImportingExcel}
                                    onClick={handleConfirmExcelImport}
                                    style={{ background: 'var(--success)', color: '#fff', border: 'none', padding: '12px', borderRadius: '12px', fontWeight: 800, fontSize: '14.5px' }}
                                >
                                    {isImportingExcel ? 'جاري الحفظ...' : `اعتماد وحفظ ${excelRows.length} سعر الآن`}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Price Audit Log & Instant Undo Modal */}
            {!readOnly && showAuditModal && (
                <div className="branch-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowAuditModal(false); }}>
                    <div className="branch-modal-card animate-scale-up" style={{ maxWidth: '560px', maxHeight: '85dvh', display: 'flex', flexDirection: 'column', padding: '20px' }}>
                        <button type="button" onClick={() => setShowAuditModal(false)} className="branch-modal-close">
                            <X size={18} />
                        </button>
                        <h3 style={{ margin: '0 0 6px', fontSize: '1.15rem', fontWeight: 900, display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <History size={20} color="var(--primary-color)" /> سجل تغييرات الأسعار والتراجع
                        </h3>
                        <p style={{ margin: '0 0 14px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                            آخر 25 تعديل (عبر الذكاء الاصطناعي، المكالمة الحية، الكاميرا، أو اليدوي) مع إمكانية التراجع بضغطة واحدة.
                        </p>

                        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {auditLogs.length === 0 ? (
                                <div style={{ textAlign: 'center', padding: '28px', color: 'var(--text-secondary)', fontSize: '13px' }}>
                                    لا توجد تغييرات مسجلة بعد.
                                </div>
                            ) : (
                                auditLogs.map((log) => {
                                    const canUndo =
                                        log.action !== 'undo' &&
                                        !log.revertedAt &&
                                        Boolean(log.previousSnapshot || log.newSnapshot);
                                    return (
                                        <div
                                            key={log.id}
                                            style={{
                                                padding: '10px 12px',
                                                borderRadius: '12px',
                                                background: 'var(--bg-color)',
                                                border: '1px solid var(--border-color)',
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                gap: '10px',
                                                flexWrap: 'wrap',
                                            }}
                                        >
                                            <div style={{ flex: 1, minWidth: '180px' }}>
                                                <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--text-primary)' }}>
                                                    {log.summary}
                                                </div>
                                                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '3px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                                    <span style={{ background: 'rgba(37, 99, 235, 0.1)', color: 'var(--primary-color)', padding: '1px 7px', borderRadius: '6px', fontWeight: 700 }}>
                                                        {SOURCE_LABELS[log.source] || log.source}
                                                    </span>
                                                    <span>
                                                        {new Date(log.createdAt).toLocaleString('ar-SA', { dateStyle: 'short', timeStyle: 'short' })}
                                                    </span>
                                                    {log.revertedAt && (
                                                        <span style={{ color: 'var(--accent-orange)', fontWeight: 700 }}>• تم التراجع</span>
                                                    )}
                                                </div>
                                            </div>
                                            {canUndo && (
                                                <button
                                                    type="button"
                                                    disabled={undoingLogId === log.id}
                                                    onClick={() => void handleUndoAuditLog(log)}
                                                    style={{
                                                        background: 'rgba(245, 158, 11, 0.14)',
                                                        color: 'var(--accent-orange)',
                                                        border: '1px solid rgba(245, 158, 11, 0.35)',
                                                        padding: '6px 11px',
                                                        borderRadius: '9px',
                                                        fontWeight: 800,
                                                        fontSize: '12px',
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    <Undo2 size={13} /> {undoingLogId === log.id ? 'جاري...' : 'تراجع'}
                                                </button>
                                            )}
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CompanyPricesView;

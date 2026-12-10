import React from 'react';
import { Copy, Share2, Receipt, Award, Sparkles, Search, Calculator, FileSpreadsheet, PackagePlus } from 'lucide-react';
import type { CompanyProductPrice } from '../types';
import { computeVatBreakdown } from '../utils/operationsMath';
import {
    detectMotionProductKind,
    extractProductSpecBadge,
    type DetectedPriceBundle,
    type MotionProductKind,
    type PriceComparisonSummary,
} from '../utils/chatPriceCards';

const KIND_META: Record<
    MotionProductKind,
    {
        label: string;
        accent: string;
        softBg: string;
        softBorder: string;
    }
> = {
    tire: {
        label: 'كفر / إطار',
        accent: '#2563eb',
        softBg: 'rgba(37, 99, 235, 0.1)',
        softBorder: 'rgba(37, 99, 235, 0.28)',
    },
    oil: {
        label: 'زيت / فلتر',
        accent: '#d97706',
        softBg: 'rgba(245, 158, 11, 0.12)',
        softBorder: 'rgba(245, 158, 11, 0.32)',
    },
    battery: {
        label: 'بطارية',
        accent: '#059669',
        softBg: 'rgba(16, 185, 129, 0.12)',
        softBorder: 'rgba(16, 185, 129, 0.32)',
    },
    service: {
        label: 'خدمة صيانة',
        accent: '#4f46e5',
        softBg: 'rgba(79, 70, 229, 0.1)',
        softBorder: 'rgba(79, 70, 229, 0.28)',
    },
};

export const ProductMotionGlyph: React.FC<{ kind: MotionProductKind; size?: number }> = ({ kind, size = 44 }) => {
    const meta = KIND_META[kind];

    return (
        <div
            className={`mp-glyph-box mp-glyph-${kind}`}
            style={{
                width: `${size}px`,
                height: `${size}px`,
                background: meta.softBg,
                borderColor: meta.softBorder,
                color: meta.accent,
            }}
            aria-hidden="true"
        >
            {kind === 'tire' && (
                <svg viewBox="0 0 48 48" width={size * 0.72} height={size * 0.72} className="mp-svg-tire">
                    <circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" strokeWidth="6.5" strokeDasharray="5 3" />
                    <circle cx="24" cy="24" r="14" fill="none" stroke="currentColor" strokeWidth="1.8" opacity="0.55" />
                    <circle cx="24" cy="24" r="6" fill="currentColor" opacity="0.25" stroke="currentColor" strokeWidth="2" />
                    <line x1="24" y1="10" x2="24" y2="38" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    <line x1="10" y1="24" x2="38" y2="24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    <line x1="14.5" y1="14.5" x2="33.5" y2="33.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    <line x1="33.5" y1="14.5" x2="14.5" y2="33.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
            )}

            {kind === 'oil' && (
                <svg viewBox="0 0 48 48" width={size * 0.74} height={size * 0.74}>
                    <rect x="13" y="13" width="20" height="26" rx="4" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="2.4" />
                    <path d="M18 13V9h7l3 4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M27 18h4v13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
                    <path
                        className="mp-svg-oil-drop"
                        d="M23 20c0 0-5 5.6-5 8.8a5 5 0 0 0 10 0c0-3.2-5-8.8-5-8.8z"
                        fill="currentColor"
                    />
                </svg>
            )}

            {kind === 'battery' && (
                <svg viewBox="0 0 48 48" width={size * 0.74} height={size * 0.74}>
                    <rect x="8" y="15" width="32" height="22" rx="4" fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth="2.4" />
                    <rect x="13" y="11" width="6" height="4" rx="1.2" fill="currentColor" />
                    <rect x="29" y="11" width="6" height="4" rx="1.2" fill="currentColor" />
                    <path
                        className="mp-svg-battery-bolt"
                        d="M25.5 19l-5 8h4.2l-1.2 6 5-8h-4.2l1.2-6z"
                        fill="currentColor"
                    />
                </svg>
            )}

            {kind === 'service' && (
                <svg viewBox="0 0 48 48" width={size * 0.74} height={size * 0.74}>
                    <g className="mp-svg-gear-main">
                        <circle cx="20" cy="24" r="7" fill="none" stroke="currentColor" strokeWidth="2.5" />
                        <circle cx="20" cy="24" r="11" fill="none" stroke="currentColor" strokeWidth="3.2" strokeDasharray="4 4.6" />
                    </g>
                    <g className="mp-svg-gear-sub">
                        <circle cx="34" cy="17" r="4.5" fill="none" stroke="currentColor" strokeWidth="2" />
                        <circle cx="34" cy="17" r="7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="3 3.4" />
                    </g>
                </svg>
            )}
        </div>
    );
};

interface MotionProductCardProps {
    item: CompanyProductPrice;
    compact?: boolean;
    onAddToInvoice: (item: CompanyProductPrice) => void;
    onCopyQuote: (item: CompanyProductPrice) => void;
    onShareWhatsApp: (item: CompanyProductPrice) => void;
}

export const MotionProductCard: React.FC<MotionProductCardProps> = ({
    item,
    compact = false,
    onAddToInvoice,
    onCopyQuote,
    onShareWhatsApp,
}) => {
    const kind = detectMotionProductKind(item.productName, item.category);
    const meta = KIND_META[kind];
    const specBadge = extractProductSpecBadge(item.productName, kind);
    const vat = computeVatBreakdown(item.price, item.includesVat);
    const basePct = vat.withVat > 0 ? Math.min(95, Math.max(60, Math.round((vat.beforeVat / vat.withVat) * 100))) : 87;

    return (
        <div
            className="mp-card animate-slide-up"
            style={{
                padding: compact ? '10px 11px' : '12px 13px',
                borderColor: meta.softBorder,
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <ProductMotionGlyph kind={kind} size={compact ? 40 : 46} />
                <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', marginBottom: '3px' }}>
                        <span
                            style={{
                                fontSize: '10.5px',
                                fontWeight: 800,
                                padding: '2px 7px',
                                borderRadius: '999px',
                                background: meta.softBg,
                                color: meta.accent,
                            }}
                        >
                            {meta.label}
                        </span>
                        {specBadge && (
                            <span
                                dir="ltr"
                                style={{
                                    fontSize: '10.5px',
                                    fontWeight: 800,
                                    padding: '2px 7px',
                                    borderRadius: '999px',
                                    background: 'var(--bg-color)',
                                    border: '1px solid var(--border-color)',
                                    color: 'var(--text-primary)',
                                }}
                            >
                                {specBadge}
                            </span>
                        )}
                    </div>
                    <div
                        style={{
                            fontWeight: 900,
                            fontSize: compact ? '13px' : '14px',
                            color: 'var(--text-primary)',
                            lineHeight: 1.35,
                        }}
                    >
                        {item.productName}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: 700, marginTop: '2px' }}>
                        {item.companyName}
                        {item.tierLabel && item.tierLabel !== 'الافتراضي' ? ` • ${item.tierLabel}` : ''}
                    </div>
                </div>
            </div>

            {/* Visual Price + VAT Split Progress Bar */}
            <div className="mp-vat-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
                    <div>
                        <span style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700 }}>قبل الضريبة: </span>
                        <strong style={{ fontSize: '13px', color: 'var(--primary-color)' }}>{vat.beforeVat.toFixed(2)} ر.س</strong>
                    </div>
                    <div>
                        <span style={{ fontSize: '11px', color: 'var(--success)', fontWeight: 800 }}>شامل 15%: </span>
                        <strong style={{ fontSize: compact ? '15px' : '16.5px', fontWeight: 900, color: 'var(--success)' }}>
                            {vat.withVat.toFixed(2)} ر.س
                        </strong>
                    </div>
                </div>
                <div className="mp-vat-track" title={`الأصل ${vat.beforeVat.toFixed(2)} ر.س + الضريبة ${vat.vatAmount.toFixed(2)} ر.س`}>
                    <div className="mp-vat-base" style={{ width: `${basePct}%` }} />
                    <div className="mp-vat-tax" style={{ width: `${100 - basePct}%` }} />
                </div>
            </div>

            {/* Instant Card Actions */}
            <div style={{ display: 'flex', gap: '6px' }}>
                <button
                    type="button"
                    onClick={() => onAddToInvoice(item)}
                    className="mp-action-btn invoice"
                    title="إضافة إلى حاسبة الفاتورة"
                >
                    <Receipt size={12} /> + للفاتورة
                </button>
                <button
                    type="button"
                    onClick={() => onShareWhatsApp(item)}
                    className="mp-action-btn whatsapp"
                    title="مشاركة عبر واتساب"
                >
                    <Share2 size={12} /> واتساب
                </button>
                <button
                    type="button"
                    onClick={() => onCopyQuote(item)}
                    className="mp-action-btn"
                    title="نسخ العرض"
                >
                    <Copy size={12} /> نسخ
                </button>
            </div>
        </div>
    );
};

interface ComparisonCardProps {
    summary: PriceComparisonSummary;
    onAddToInvoice: (item: CompanyProductPrice) => void;
}

export const MotionComparisonCard: React.FC<ComparisonCardProps> = ({ summary, onAddToInvoice }) => {
    const kind = detectMotionProductKind(summary.title, summary.offers[0]?.item.category);

    return (
        <div className="mp-compare-card animate-slide-up">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                    <ProductMotionGlyph kind={kind} size={36} />
                    <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '12.5px', fontWeight: 900, color: 'var(--text-primary)' }}>
                            مقارنة الأسعار: {summary.title}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                            {summary.offers.length} شركات • التوفير حتى {summary.maxSavings.toFixed(2)} ر.س
                        </div>
                    </div>
                </div>
                <span className="mp-best-pill">
                    <Award size={12} /> الأوفر {summary.bestPriceWithVat.toFixed(2)} ر.س
                </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {summary.offers.map((offer) => (
                    <div
                        key={offer.item.id}
                        className={`mp-compare-row ${offer.isBest ? 'is-best' : ''}`}
                    >
                        <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <strong style={{ fontSize: '12.5px', color: 'var(--text-primary)' }}>
                                    {offer.item.companyName}
                                </strong>
                                {offer.isBest ? (
                                    <span style={{ fontSize: '10px', fontWeight: 900, padding: '1px 7px', borderRadius: '999px', background: 'rgba(16, 185, 129, 0.16)', color: 'var(--success)' }}>
                                        الأوفر
                                    </span>
                                ) : (
                                    <span style={{ fontSize: '10.5px', fontWeight: 700, color: 'var(--accent-orange)' }}>
                                        +{offer.diffAmount.toFixed(2)} ر.س (+{offer.diffPercent}%)
                                    </span>
                                )}
                            </div>
                            <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                قبل: {offer.beforeVat.toFixed(2)} ر.س • ضريبة: {offer.vatAmount.toFixed(2)} ر.س
                            </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                            <strong style={{ fontSize: '13.5px', fontWeight: 900, color: offer.isBest ? 'var(--success)' : 'var(--text-primary)' }}>
                                {offer.withVat.toFixed(2)} ر.س
                            </strong>
                            <button
                                type="button"
                                onClick={() => onAddToInvoice(offer.item)}
                                style={{
                                    border: 'none',
                                    background: 'var(--ai-soft-bg)',
                                    color: 'var(--ai-accent)',
                                    padding: '5px 8px',
                                    borderRadius: '8px',
                                    fontSize: '11px',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                }}
                                title="إضافة للفاتورة"
                            >
                                + فاتورة
                            </button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

interface BundleCardProps {
    bundle: DetectedPriceBundle;
    onAddBundleToInvoice: (bundle: DetectedPriceBundle) => void;
    onShareBundleWhatsApp: (bundle: DetectedPriceBundle) => void;
}

export const MotionBundleCard: React.FC<BundleCardProps> = ({
    bundle,
    onAddBundleToInvoice,
    onShareBundleWhatsApp,
}) => (
    <div
        className="mp-compare-card animate-slide-up"
        style={{ borderColor: 'rgba(16, 185, 129, 0.35)' }}
    >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.14)', color: 'var(--success)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <PackagePlus size={18} />
                </div>
                <div>
                    <div style={{ fontWeight: 900, fontSize: '13px', color: 'var(--text-primary)' }}>{bundle.title}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 700 }}>
                        {bundle.totalQty} قطعة • شامل الضريبة 15%
                    </div>
                </div>
            </div>
            <span className="mp-best-pill" style={{ fontSize: '12px' }}>
                {bundle.totalWithVat.toFixed(2)} ر.س
            </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            {bundle.lines.map((line) => (
                <div
                    key={line.item.id}
                    className="mp-compare-row"
                    style={{ padding: '7px 9px' }}
                >
                    <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '12px', color: 'var(--text-primary)' }}>
                            {line.item.productName}{' '}
                            <span style={{ color: 'var(--primary-color)' }} dir="ltr">×{line.quantity}</span>
                        </div>
                        <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)' }}>
                            {line.item.companyName} • الوحدة {line.unitWithVat.toFixed(2)} ر.س
                        </div>
                    </div>
                    <strong style={{ fontSize: '12.5px', fontWeight: 900, color: 'var(--success)', flexShrink: 0 }}>
                        {line.lineWithVat.toFixed(2)} ر.س
                    </strong>
                </div>
            ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: 'var(--text-secondary)', padding: '2px 4px' }}>
            <span>قبل الضريبة: <strong>{bundle.totalBeforeVat.toFixed(2)} ر.س</strong></span>
            <span>الضريبة (15%): <strong>{bundle.totalVat.toFixed(2)} ر.س</strong></span>
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
            <button
                type="button"
                onClick={() => onAddBundleToInvoice(bundle)}
                className="mp-action-btn invoice"
                style={{ flex: 2, padding: '8px 10px', fontSize: '12px' }}
            >
                <Receipt size={13} /> إضافة الباقة للفاتورة
            </button>
            <button
                type="button"
                onClick={() => onShareBundleWhatsApp(bundle)}
                className="mp-action-btn whatsapp"
                style={{ padding: '8px 10px', fontSize: '12px' }}
            >
                <Share2 size={13} /> واتساب
            </button>
        </div>
    </div>
);

export const MotionThinkingSkeleton: React.FC<{ status?: string }> = ({ status }) => {
    const label = status || 'جاري التفكير والبحث...';
    const Icon = label.includes('قاعدة') || label.includes('تنفيذ')
        ? Calculator
        : label.includes('ملف') || label.includes('كشف')
            ? FileSpreadsheet
            : label.includes('بحث')
                ? Search
                : Sparkles;

    return (
        <div className="mp-thinking-wrap">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 800, color: 'var(--primary-color)' }}>
                <span className="mp-thinking-icon">
                    <Icon size={14} />
                </span>
                <span>{label}</span>
            </div>
            <div className="mp-shimmer-line" style={{ width: '92%' }} />
            <div className="mp-shimmer-line" style={{ width: '74%' }} />
        </div>
    );
};

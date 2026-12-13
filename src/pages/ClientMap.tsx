import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import { useSearchParams, useParams, Navigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Language } from '../services/translations';
import { subscribeToBranches, addNavigationIntent, subscribeToAllActiveNavigators, subscribeToCategories, subscribeToServiceRequest, addServiceRequestRating } from '../services/storage';
import { escapeHtml, sanitizeImageUrl, buildDriverTicketText } from '../utils/operationsMath';
import {
    isBranchCurrentlyOpen as isCurrentlyOpen,
    formatWorkingHoursLabel,
    getBranchTimeRemaining as getTimeRemaining,
} from '../utils/workingHours';
import { useBackTrap } from '../hooks/useBackTrap';
import { translations } from '../services/translations';
import type { Branch, Category, ServiceRequest } from '../types';
import { Navigation, MessageCircle, Fuel, Wrench, Zap, CircleDashed, ShieldCheck, Car, Layers, Search, MapPin, Share2, AlertCircle, BarChart2, Phone, Clock, ChevronUp, ChevronLeft, X, SortAsc, Star, Loader2, Map as MapIcon, List, Plus, Minus, Compass, QrCode, Maximize2, Minimize2 } from 'lucide-react';
import toast from 'react-hot-toast';
import LocationLoader from '../components/LocationLoader';
import RequestStepTracker from '../components/RequestStepTracker';
import QRCode from 'qrcode';

interface RecentDriverRequest {
    id: string;
    plateNumber: string;
    serviceDescription: string;
    updatedAt: number;
}

const RECENT_REQUESTS_KEY = 'recent_driver_requests';

// Fix typical React Leaflet icon issue
delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl;
L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
    iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// ============================================================
// #10 - Custom user location marker (blue pulsing dot)
// ============================================================
const createUserIcon = () => L.divIcon({
    className: 'custom-user-marker',
    html: `
        <div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
            <div style="position:absolute;width:24px;height:24px;border-radius:50%;background:rgba(59,130,246,0.25);animation:userPulse 2s infinite;"></div>
            <div style="width:14px;height:14px;background:#3b82f6;border-radius:50%;border:3px solid white;box-shadow:0 0 8px rgba(59,130,246,0.8);position:relative;z-index:1;"></div>
        </div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12]
});

// Branch status circular marker with branch image and pointer pin
const createBranchIcon = (branch: Branch, isOpen: boolean, activeRequest?: ServiceRequest | null) => {
    const statusColor = branch.status === 'تحت الصيانة' ? '#f97316' : (isOpen ? '#10b981' : '#ef4444');
    
    // Check if this branch is targeted by activeRequest
    let isTargeted = true;
    let hasRequest = false;
    if (activeRequest) {
        hasRequest = true;
        isTargeted = activeRequest.targetBranchIds?.includes('all') || activeRequest.targetBranchIds?.includes(branch.id);
    }

    const shadowStyle = hasRequest 
        ? (isTargeted ? 'box-shadow: 0 0 15px #f59e0b, 0 0 0 3px #f59e0b; animation: userPulse 2s infinite;' : 'filter: grayscale(85%) opacity(0.45);')
        : '';
    
    // SVG store icon placeholder if no image is present
    const placeholderSvg = `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${hasRequest && !isTargeted ? '#64748b' : statusColor}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 20px; height: 20px; display: block;">
            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
            <polyline points="9 22 9 12 15 12 15 22"></polyline>
        </svg>
    `;

    const safeBranchName = escapeHtml(branch.name);
    const safeImageUrl = sanitizeImageUrl(branch.imageUrl);

    const htmlContent = `
        <div class="custom-branch-marker-container" style="${shadowStyle}">
            <div class="marker-circle" style="border-color: ${hasRequest && !isTargeted ? '#64748b' : statusColor};">
                ${safeImageUrl 
                    ? `<img src="${safeImageUrl}" alt="${safeBranchName}" class="marker-img" referrerpolicy="no-referrer" />`
                    : `<div class="marker-placeholder">${placeholderSvg}</div>`
                }
            </div>
            <div class="marker-pin" style="background-color: ${hasRequest && !isTargeted ? '#64748b' : statusColor};"></div>
        </div>
    `;

    return L.divIcon({
        className: 'custom-branch-leaflet-icon',
        html: htmlContent,
        iconSize: [46, 56],
        iconAnchor: [23, 56], // Tip of pin points to coordinates
        popupAnchor: [0, -56]
    });
};




const getCategoryIcon = (name: string) => {
    const n = name.trim();
    if (n.includes('زيت') || n.includes('Oil')) return <Fuel size={12} />;
    if (n.includes('ميكانيكا') || n.includes('Mech')) return <Wrench size={12} />;
    if (n.includes('كهرباء') || n.includes('Elec')) return <Zap size={12} />;
    if (n.includes('إطارات') || n.includes('كفرات') || n.includes('Tire')) return <CircleDashed size={12} />;
    if (n.includes('فحص') || n.includes('Check')) return <ShieldCheck size={12} />;
    if (n.includes('صيانة') || n.includes('Service')) return <Car size={12} />;
    return <Layers size={12} />;
};

const EmptyState: React.FC<{ message: string; subMessage?: string }> = ({ message, subMessage }) => (
    <div className="empty-state-container animate-fade-in">
        <AlertCircle className="empty-state-icon" />
        <div className="empty-state-title">{message}</div>
        {subMessage && <div className="empty-state-desc">{subMessage}</div>}
    </div>
);

// ============================================================
// #11 - Track open popup to zoom in/out on open/close
// ============================================================
const MapController: React.FC<{
    center: [number, number];
    zoom: number;
    onPopupOpen: () => void;
    onPopupClose: () => void;
}> = ({ center, zoom, onPopupOpen, onPopupClose }) => {
    const map = useMap();
    const [lat, lng] = center;
    const lastAppliedRef = useRef<{ lat: number; lng: number; zoom: number } | null>(null);

    useEffect(() => {
        if (!map) return;
        const prev = lastAppliedRef.current;
        if (!prev) {
            lastAppliedRef.current = { lat, lng, zoom };
            return;
        }
        const latChanged = Math.abs(prev.lat - lat) > 1e-6;
        const lngChanged = Math.abs(prev.lng - lng) > 1e-6;
        const zoomChanged = prev.zoom !== zoom;
        if (latChanged || lngChanged || zoomChanged) {
            lastAppliedRef.current = { lat, lng, zoom };
            map.stop();
            map.flyTo([lat, lng], zoom, { duration: 0.65, easeLinearity: 0.25 });
        }
    }, [lat, lng, zoom, map]);

    useMapEvents({
        popupopen: onPopupOpen,
        popupclose: onPopupClose,
    });
    return null;
};

const MapQuickControls: React.FC<{ onResetView: () => void; lang: Language }> = ({ onResetView, lang }) => {
    const map = useMap();
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (containerRef.current) {
            L.DomEvent.disableClickPropagation(containerRef.current);
            L.DomEvent.disableScrollPropagation(containerRef.current);
        }
    }, []);

    return (
        <div ref={containerRef} className="map-quick-controls">
            <button
                type="button"
                className="map-quick-btn"
                onClick={() => map.zoomIn()}
                aria-label={lang === 'ar' ? 'تكبير الخريطة' : 'Zoom in'}
                title={lang === 'ar' ? 'تكبير' : 'Zoom in'}
            >
                <Plus size={18} />
            </button>
            <button
                type="button"
                className="map-quick-btn"
                onClick={() => map.zoomOut()}
                aria-label={lang === 'ar' ? 'تصغير الخريطة' : 'Zoom out'}
                title={lang === 'ar' ? 'تصغير' : 'Zoom out'}
            >
                <Minus size={18} />
            </button>
            <button
                type="button"
                className="map-quick-btn"
                onClick={() => {
                    onResetView();
                    map.stop();
                    map.flyTo([24.7136, 46.6753], 5, { duration: 0.65 });
                }}
                aria-label={lang === 'ar' ? 'إعادة عرض كل المملكة' : 'Reset overview'}
                title={lang === 'ar' ? 'عرض كل الفروع' : 'Reset overview'}
            >
                <Compass size={18} />
            </button>
        </div>
    );
};

// Branch open/hours helpers imported from ../utils/workingHours

// ============================================================
// #4 - Branch Detail Modal (full-screen card)
// ============================================================
const BranchDetailModal: React.FC<{
    branch: Branch;
    lang: Language;
    congestionLevel: { text: string; class: string; color: string };
    onClose: () => void;
    onNavigate: () => void;
    onShare: () => void;
    onImageClick: (url: string) => void;
    routeInfo?: { distance: string, duration: string, branchId: string } | null;
}> = ({ branch, lang, congestionLevel, onClose, onNavigate, onShare, onImageClick, routeInfo }) => {
    const open = isCurrentlyOpen(branch);
    const timeRem = getTimeRemaining(branch, lang);
    const is24h = !!branch.workingHours?.is24Hours;

    return (
        <div className="branch-modal-overlay animate-fade-in" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="branch-modal-card animate-slide-up">
                {/* Mobile Bottom Sheet Grabber */}
                <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '8px', paddingBottom: branch.imageUrl ? '6px' : 0 }}>
                    <div style={{ width: '40px', height: '4px', borderRadius: '999px', background: 'var(--border-color)' }} />
                </div>

                <button
                    onClick={onClose}
                    className="branch-modal-close"
                    aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                    style={branch.imageUrl ? {
                        background: 'rgba(15, 23, 42, 0.72)',
                        color: '#ffffff',
                        backdropFilter: 'blur(6px)'
                    } : undefined}
                >
                    <X size={19} />
                </button>

                {branch.imageUrl && (
                    <div
                        onClick={() => onImageClick(branch.imageUrl!)}
                        style={{ position: 'relative', height: '190px', overflow: 'hidden', borderRadius: '18px 18px 0 0', cursor: 'zoom-in', margin: '0 6px' }}
                    >
                        <img src={branch.imageUrl} alt={branch.name} referrerPolicy="no-referrer" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        <div style={{
                            position: 'absolute',
                            inset: 0,
                            background: 'linear-gradient(180deg, rgba(15,23,42,0.05) 45%, rgba(15,23,42,0.72) 100%)',
                            display: 'flex',
                            alignItems: 'flex-end',
                            justifyContent: 'space-between',
                            padding: '10px 12px',
                        }}>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                <span style={{
                                    padding: '4px 10px',
                                    borderRadius: '999px',
                                    fontWeight: 800,
                                    fontSize: '11.5px',
                                    background: branch.status === 'تحت الصيانة'
                                        ? 'rgba(249, 115, 22, 0.92)'
                                        : open ? 'rgba(16, 185, 129, 0.92)' : 'rgba(239, 68, 68, 0.92)',
                                    color: '#ffffff',
                                }}>
                                    {branch.status === 'تحت الصيانة'
                                        ? (lang === 'ar' ? 'تحت الصيانة' : 'Under Maint.')
                                        : open ? (lang === 'ar' ? 'مفتوح الآن' : 'Open Now') : (lang === 'ar' ? 'مغلق الآن' : 'Closed')}
                                </span>
                                {is24h && (
                                    <span style={{ padding: '4px 10px', borderRadius: '999px', fontWeight: 900, fontSize: '11.5px', background: 'rgba(37, 99, 235, 0.92)', color: '#ffffff' }}>
                                        24 ساعة
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                <div style={{ padding: '1rem 1.2rem calc(1.2rem + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', paddingInlineEnd: branch.imageUrl ? 0 : '36px' }}>
                        <div style={{ minWidth: 0 }}>
                            <h2 style={{ margin: '0 0 4px', fontSize: '1.25rem', fontWeight: 900, lineHeight: 1.35, color: 'var(--text-primary)' }}>{branch.name}</h2>
                            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.45, display: 'flex', alignItems: 'center', gap: '5px' }}>
                                <MapPin size={13} color="var(--primary-color)" style={{ flexShrink: 0 }} />
                                <span>{branch.address}</span>
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={onShare}
                            style={{
                                background: 'rgba(245, 158, 11, 0.12)',
                                color: 'var(--accent-orange)',
                                border: '1px solid rgba(245, 158, 11, 0.35)',
                                width: '38px',
                                height: '38px',
                                borderRadius: '11px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0,
                            }}
                            title={lang === 'ar' ? 'مشاركة الفرع' : 'Share branch'}
                            aria-label={lang === 'ar' ? 'مشاركة الفرع' : 'Share branch'}
                        >
                            <Share2 size={16} />
                        </button>
                    </div>

                    {/* Routing Info from OSRM */}
                    {routeInfo && routeInfo.branchId === branch.id && (
                        <div style={{
                            background: 'var(--grad-primary)', color: 'white', padding: '10px 12px', borderRadius: '12px',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontWeight: 700, fontSize: '13.5px',
                            boxShadow: '0 4px 12px rgba(37, 99, 235, 0.28)'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <Navigation size={16} />
                                <span>{lang === 'ar' ? 'المسافة:' : 'Distance:'} {routeInfo.distance}</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <Clock size={16} />
                                <span>{lang === 'ar' ? 'الوقت:' : 'Time:'} {routeInfo.duration}</span>
                            </div>
                        </div>
                    )}

                    {/* Status + Time Remaining (always visible clearly when no hero image, and timeRem always shown) */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        {!branch.imageUrl && (
                            <span style={{
                                padding: '5px 12px', borderRadius: '999px', fontWeight: 800, fontSize: '12.5px',
                                background: branch.status === 'تحت الصيانة'
                                    ? 'rgba(249, 115, 22, 0.15)'
                                    : open
                                        ? 'rgba(16,185,129,0.15)'
                                        : 'rgba(239,68,68,0.15)',
                                color: branch.status === 'تحت الصيانة'
                                    ? '#f97316'
                                    : open
                                        ? 'var(--success)'
                                        : 'var(--error)'
                            }}>
                                {branch.status === 'تحت الصيانة'
                                    ? (lang === 'ar' ? '🟠 تحت الصيانة' : '🟠 Under Maint.')
                                    : open
                                        ? (lang === 'ar' ? '🟢 مفتوح الآن' : '🟢 Open Now')
                                        : (lang === 'ar' ? '🔴 مغلق الآن' : '🔴 Closed Now')}
                            </span>
                        )}
                        {!branch.imageUrl && is24h && (
                            <span style={{ padding: '5px 10px', borderRadius: '999px', fontWeight: 900, fontSize: '12px', background: 'rgba(37,99,235,0.12)', color: 'var(--primary-color)' }}>
                                24 ساعة
                            </span>
                        )}
                        {timeRem && (
                            <span style={{ fontSize: '12.5px', display: 'inline-flex', alignItems: 'center', gap: '5px', color: 'var(--text-secondary)', fontWeight: 700, background: 'var(--bg-color)', padding: '5px 10px', borderRadius: '999px', border: '1px solid var(--border-color)' }}>
                                <Clock size={13} color="var(--primary-color)" /> {timeRem}
                            </span>
                        )}
                    </div>

                    {/* Info Grid */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <div style={{ background: 'var(--bg-color)', border: '1px solid var(--border-color)', padding: '10px 12px', borderRadius: '13px' }}>
                            <p style={{ margin: '0 0 3px', fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>{lang === 'ar' ? 'ساعات العمل' : 'Working Hours'}</p>
                            <p style={{ margin: 0, fontSize: '13px', fontWeight: 800, color: is24h ? 'var(--primary-color)' : 'var(--text-primary)' }}>{formatWorkingHoursLabel(branch.workingHours, lang)}</p>
                        </div>
                        <div style={{ background: 'var(--bg-color)', border: '1px solid var(--border-color)', padding: '10px 12px', borderRadius: '13px' }}>
                            <p style={{ margin: '0 0 3px', fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>{lang === 'ar' ? 'الازدحام' : 'Congestion'}</p>
                            <p style={{ margin: 0, fontSize: '13px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '5px', color: congestionLevel.color || 'var(--text-primary)' }}><BarChart2 size={14} /> {congestionLevel.text}</p>
                        </div>
                        {branch.phone && (
                            <div style={{ background: 'var(--bg-color)', border: '1px solid var(--border-color)', padding: '10px 12px', borderRadius: '13px' }}>
                                <p style={{ margin: '0 0 3px', fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>{lang === 'ar' ? 'الهاتف' : 'Phone'}</p>
                                <p style={{ margin: 0, fontSize: '13px', fontWeight: 800, direction: 'ltr', textAlign: lang === 'ar' ? 'right' : 'left' }}>{branch.phone}</p>
                            </div>
                        )}
                        {branch.managerName && (
                            <div style={{ background: 'var(--bg-color)', border: '1px solid var(--border-color)', padding: '10px 12px', borderRadius: '13px' }}>
                                <p style={{ margin: '0 0 3px', fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>{lang === 'ar' ? 'المسؤول' : 'Manager'}</p>
                                <p style={{ margin: 0, fontSize: '13px', fontWeight: 800 }}>{branch.managerName}</p>
                            </div>
                        )}
                    </div>

                    {/* Categories */}
                    {branch.categories && branch.categories.length > 0 && (
                        <div>
                            <p style={{ margin: '0 0 6px', fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 700 }}>{lang === 'ar' ? 'الخدمات المتوفرة' : 'Services'}</p>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                {branch.categories.map((cat, i) => (
                                    <span key={i} style={{ background: 'rgba(37,99,235,0.09)', color: 'var(--primary-color)', border: '1px solid rgba(37,99,235,0.18)', padding: '4px 10px', borderRadius: '999px', fontSize: '11.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        {getCategoryIcon(cat)} {cat}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Thumb-Friendly Primary Action Buttons */}
                    <div style={{ display: 'grid', gridTemplateColumns: branch.phone ? '1.25fr 1fr 1fr' : '1fr', gap: '8px', marginTop: '4px' }}>
                        <button onClick={onNavigate} style={{ background: 'var(--grad-primary)', color: 'white', border: 'none', minHeight: '46px', padding: '10px 12px', borderRadius: '13px', fontWeight: 900, fontSize: '13.5px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', boxShadow: '0 6px 16px rgba(37, 99, 235, 0.25)' }}>
                            <Navigation size={16} /> {lang === 'ar' ? 'ابدأ الاتجاه' : 'Directions'}
                        </button>
                        {branch.phone && (
                            <>
                                <a href={`https://wa.me/966${branch.phone.startsWith('0') ? branch.phone.substring(1) : branch.phone}`} target="_blank" rel="noreferrer" style={{ background: '#25D366', color: 'white', textDecoration: 'none', minHeight: '46px', padding: '10px 8px', borderRadius: '13px', fontWeight: 800, fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}>
                                    <MessageCircle size={15} /> {lang === 'ar' ? 'واتساب' : 'WhatsApp'}
                                </a>
                                <a href={`tel:${branch.phone}`} style={{ background: 'rgba(16,185,129,0.14)', color: 'var(--success)', textDecoration: 'none', minHeight: '46px', padding: '10px 8px', borderRadius: '13px', fontWeight: 800, fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', border: '1px solid rgba(16,185,129,0.45)' }}>
                                    <Phone size={15} /> {lang === 'ar' ? 'اتصال' : 'Call'}
                                </a>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

const normalizeArabic = (str: string): string => {
    if (!str) return '';
    return str
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\u064B-\u0652]/g, '') // remove diacritics
        .replace(/(^|\s)ال/g, '$1') // remove 'ال' definition prefix
        .replace(/\s+/g, ' ') // normalize spaces
        .trim();
};

const normalizeArabicSimple = (str: string): string => {
    if (!str) return '';
    return str
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[\u064B-\u0652]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
};

const formatDuration = (mins: number, lang: Language): string => {
    if (mins < 60) return `${mins} ${lang === 'ar' ? 'دقيقة' : 'min'}`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (m === 0) return `${h} ${lang === 'ar' ? 'ساعة' : 'hr'}`;
    if (lang === 'ar') {
        // Use RLM (Right-to-Left Mark) to force proper Arabic rendering (Hours then minutes in RTL flow)
        return `\u200F${h} ساعة و ${m} دقيقة\u200F`;
    }
    return `${h} hr and ${m} m`;
};

const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371;
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    const straightLine = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return straightLine * 1.35; // Winding factor for realistic driving distance
};

// ============================================================
// MAIN COMPONENT
// ============================================================
const ClientMap: React.FC = () => {
    const isWorkerDevice = localStorage.getItem('is_worker_device') === 'true';
    const isCurrentlyWorker = localStorage.getItem('logged_worker_id') !== null;
    const [rawBranches, setRawBranches] = useState<Branch[]>([]);
    const [fetchedRequest, setFetchedRequest] = useState<ServiceRequest | null>(null);
    const [customLocInput, setCustomLocInput] = useState('');
    const [categories, setCategories] = useState<Category[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    // #3 - Use CustomEvent instead of setInterval for language
    const [lang, setLang] = useState<Language>(() => {
        const urlLang = new URLSearchParams(window.location.search).get('lang');
        if (urlLang === 'ar' || urlLang === 'en') {
            localStorage.setItem('lang', urlLang);
            return urlLang as Language;
        }
        return (localStorage.getItem('lang') as Language) || 'ar';
    });
    const [userLoc, setUserLoc] = useState<[number, number] | null>(null);
    const [mapCenter, setMapCenter] = useState<[number, number]>([24.7136, 46.6753]);
    const [mapZoom, setMapZoom] = useState<number>(5);
    const lastAutoSearchKeyRef = useRef<string>('');
    const [categoryFilter, setCategoryFilter] = useState<string>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [geocodedSearchLoc, setGeocodedSearchLoc] = useState<[number, number] | null>(null);
    const [congestionData, setCongestionData] = useState<Record<string, number>>({});
    const [viewMode, setViewMode] = useState<'map' | 'list'>('map');
    // #6 - Sort state
    const [sortBy, setSortBy] = useState<'default' | 'open' | 'nearest' | 'name'>('default');
    // #4 - Branch detail modal
    const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
    const [showSortMenu, setShowSortMenu] = useState(false);
    const [showNearestSheet, setShowNearestSheet] = useState(false);
    const [nearestSheetMode, setNearestSheetMode] = useState<'half' | 'full'>('half');
    // #11 - Track popup open state for zoom behavior
    const [popupOpen, setPopupOpen] = useState(false);
    const [isLocatingLoc, setIsLocatingLoc] = useState(false);
    const prevMapZoomRef = useRef<number>(5);
    const [lightboxImage, setLightboxImage] = useState<string | null>(null);

    const [showMapQrModal, setShowMapQrModal] = useState(false);
    const [mapQrUrl, setMapQrUrl] = useState('');



    const [showRatingModal, setShowRatingModal] = useState(false);
    const [ratingValue, setRatingValue] = useState(5);
    const [ratingComment, setRatingComment] = useState('');
    const [isSubmittingRating, setIsSubmittingRating] = useState(false);
    
    // OSRM Route Info
    const [routeInfo, setRouteInfo] = useState<{distance: string, duration: string, branchId: string} | null>(null);

    const t = translations[lang];

    // #3 - CustomEvent-based language switching (replaces setInterval)
    useEffect(() => {
        const handleLangChange = () => {
            const newLang = (localStorage.getItem('lang') as Language) || 'ar';
            setLang(newLang);
        };
        window.addEventListener('langChange', handleLangChange);
        return () => window.removeEventListener('langChange', handleLangChange);
    }, []);

    const { branchRef } = useParams<{ branchRef?: string }>();
    const [searchParams] = useSearchParams();
    const handledBranchRef = useRef<string | null>(null);
    const cardSwipeRef = useRef<{ branchId: string; startX: number; startY: number; swiped: boolean } | null>(null);
    const cardLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const cardLongPressFiredRef = useRef(false);
    const [driverRequestId, setDriverRequestId] = useState(searchParams.get('request') || searchParams.get('requestId') || '');
    const [showRqInput, setShowRqInput] = useState(() => Boolean(searchParams.get('request') || searchParams.get('requestId')));
    const [showOnlyTargeted, setShowOnlyTargeted] = useState(false);
    const [recentRequests, setRecentRequests] = useState<RecentDriverRequest[]>(() => {
        try {
            const raw = localStorage.getItem(RECENT_REQUESTS_KEY);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed.slice(0, 4) : [];
        } catch {
            return [];
        }
    });

    // Subscribe to branches & categories
    useEffect(() => {
        const unsubBranches = subscribeToBranches((data) => {
            setRawBranches(data);
            setIsLoading(false);
        });
        const unsubCategories = subscribeToCategories(setCategories);
        return () => {
            unsubBranches();
            unsubCategories();
        };
    }, []);

    // Smart Short Link (/b/:branchRef) — auto-focus and open branch card
    useEffect(() => {
        if (!branchRef || rawBranches.length === 0) return;
        if (handledBranchRef.current === branchRef) return;
        const decodedRef = decodeURIComponent(branchRef).trim().toLowerCase();
        const matched = rawBranches.find((b) => {
            const slug = b.name.trim().replace(/\s+/g, '-').toLowerCase();
            return b.id.toLowerCase() === decodedRef || slug === decodedRef;
        });
        if (matched) {
            handledBranchRef.current = branchRef;
            setMapCenter([matched.latitude, matched.longitude]);
            setMapZoom(16);
            setSelectedBranch(matched);
        }
    }, [branchRef, rawBranches]);

    // Subscribe only to the specific request ID in URL/input (avoids leaking other companies' requests)
    useEffect(() => {
        const reqId = driverRequestId.trim();
        if (!reqId) return;
        const unsubReq = subscribeToServiceRequest(reqId, (req) => {
            setFetchedRequest(req);
            if (req) {
                setRecentRequests((prev) => {
                    const next: RecentDriverRequest[] = [
                        {
                            id: req.id,
                            plateNumber: req.plateNumber,
                            serviceDescription: req.serviceDescription,
                            updatedAt: Date.now(),
                        },
                        ...prev.filter((item) => item.id !== req.id),
                    ].slice(0, 4);
                    try {
                        localStorage.setItem(RECENT_REQUESTS_KEY, JSON.stringify(next));
                    } catch {
                        // Ignore storage quota issues
                    }
                    return next;
                });
            }
        });
        return () => unsubReq();
    }, [driverRequestId]);

    const activeRequest = driverRequestId.trim() ? fetchedRequest : null;

    const handleShareRequestTicket = async (request: ServiceRequest) => {
        const text = buildDriverTicketText(request, window.location.origin, branches);
        if (navigator.share) {
            try {
                await navigator.share({
                    title: `${lang === 'ar' ? 'تذكرة طلب' : 'Service Ticket'} #${request.id}`,
                    text,
                });
                return;
            } catch {
                // Fall back to WhatsApp/clipboard
            }
        }
        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
    };

    const stateRef = React.useRef({ selectedBranch, showSortMenu, showMapQrModal, showRatingModal, lightboxImage, showNearestSheet });
    stateRef.current = { selectedBranch, showSortMenu, showMapQrModal, showRatingModal, lightboxImage, showNearestSheet };

    const depth = (selectedBranch ? 1 : 0) + (showSortMenu ? 1 : 0) + (showMapQrModal ? 1 : 0) + (showRatingModal ? 1 : 0) + (lightboxImage ? 1 : 0) + (showNearestSheet ? 1 : 0);
    useBackTrap(depth, () => {
        const s = stateRef.current;
        if (s.lightboxImage) setLightboxImage(null);
        else if (s.showRatingModal) setShowRatingModal(false);
        else if (s.showMapQrModal) setShowMapQrModal(false);
        else if (s.showSortMenu) setShowSortMenu(false);
        else if (s.showNearestSheet) setShowNearestSheet(false);
        else if (s.selectedBranch) setSelectedBranch(null);
    });

    useEffect(() => {
        if (activeRequest && showMapQrModal) {
            QRCode.toDataURL(activeRequest.id, { width: 400, margin: 2 })
                .then(url => setMapQrUrl(url))
                .catch(err => console.error(err));
        }
    }, [activeRequest, showMapQrModal]);

    const branches = React.useMemo(() => {
        let hiddenIds: string[] = [];

        // 1. From active request metadata (drivers / links)
        if (activeRequest && activeRequest.companyHiddenBranchIds) {
            hiddenIds = [...hiddenIds, ...activeRequest.companyHiddenBranchIds];
        }

        // 2. From URL parameter (company clicking "View on map" button)
        const hiddenBranchesParam = searchParams.get('hiddenBranches');
        if (hiddenBranchesParam) {
            const paramIds = hiddenBranchesParam.split(',').map(id => id.trim()).filter(Boolean);
            hiddenIds = [...hiddenIds, ...paramIds];
        }

        if (hiddenIds.length > 0) {
            return rawBranches.filter(b => !hiddenIds.includes(b.id));
        }

        return rawBranches;
    }, [rawBranches, activeRequest, searchParams]);

    const typeParam = searchParams.get('type');
    const isCompanyOrAdmin = typeParam === 'company' || typeParam === 'admin';

    // Watch for completed requests to prompt for feedback/rating
    useEffect(() => {
        if (activeRequest && (activeRequest.status === 'completed' || activeRequest.status === 'partial')) {
            const alreadyRated = localStorage.getItem(`rated_${activeRequest.id}`);
            if (!alreadyRated && !activeRequest.rating) {
                const t = setTimeout(() => setShowRatingModal(true), 0);
                return () => clearTimeout(t);
            }
        }
    }, [activeRequest]);

    const handleSubmitRating = async () => {
        if (!activeRequest) return;
        setIsSubmittingRating(true);
        try {
            await addServiceRequestRating(activeRequest.id, ratingValue, ratingComment);
            localStorage.setItem(`rated_${activeRequest.id}`, 'true');
            toast.success(lang === 'ar' ? 'شكراً لتقييمك! آرائكم تساعدنا على تقديم الأفضل دائماً. ✅' : 'Thank you for your rating! Your feedback helps us improve. ✅');
            setShowRatingModal(false);
            setRatingComment('');
            setRatingValue(5);
            setDriverRequestId(''); // Clear active request ID to return to clean map
        } catch (error) {
            console.error("Error submitting rating:", error);
            toast.error(lang === 'ar' ? 'حدث خطأ أثناء إرسال التقييم. حاول مرة أخرى.' : 'Error submitting rating. Try again.');
        } finally {
            setIsSubmittingRating(false);
        }
    };

    // Auto-locate driver for smart routing if request parameter exists
    useEffect(() => {
        if (activeRequest && !userLoc && navigator.geolocation && branches.length > 0) {
            navigator.geolocation.getCurrentPosition(
                (pos) => {
                    const loc: [number, number] = [pos.coords.latitude, pos.coords.longitude];
                    setUserLoc(loc);
                    setSortBy('nearest'); // automatically sort by nearest
                    
                    // Filter targeted branches
                    const targeted = branches.filter(b => activeRequest.targetBranchIds?.includes('all') || activeRequest.targetBranchIds?.includes(b.id));
                    if (targeted.length > 0) {
                        const sorted = targeted
                            .map(b => ({ ...b, dist: calculateDistance(loc[0], loc[1], b.latitude, b.longitude) }))
                            .sort((a, b) => a.dist - b.dist);
                        const nearest = sorted[0];
                        setMapCenter([nearest.latitude, nearest.longitude]);
                        setMapZoom(13);
                        toast.success(lang === 'ar' ? `توجيه ذكي: تم تحديد موقعك وتوجيهك لأقرب الفروع المحددة لطلبك! 📍` : `Smart Routing: Location found. Nearest targeted branch sorted first.`);
                    }
                },
                () => {},
                { enableHighAccuracy: true, timeout: 5000 }
            );
        }
    }, [activeRequest, branches, userLoc, lang]);

    // Handle deep linking from shared links (?branch=id) -> Redirect directly to Google Maps
    useEffect(() => {
        const branchId = searchParams.get('branch');
        if (branchId && branches.length > 0) {
            const target = branches.find(b => b.id === branchId);
            if (target) {
                const mapsUrl = target.mapUrl || `https://www.google.com/maps/search/?api=1&query=${target.latitude},${target.longitude}`;
                window.location.replace(mapsUrl);
            }
        }
    }, [searchParams, branches]);

    // Debounced geocoding effect for searchQuery
    useEffect(() => {
        const query = searchQuery.trim();
        if (!query) {
            setGeocodedSearchLoc(null);
            return;
        }

        const timer = setTimeout(async () => {
            try {
                const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=sa`);
                const data = await response.json();
                if (data && data.length > 0) {
                    const first = data[0];
                    const lat = parseFloat(first.lat);
                    const lon = parseFloat(first.lon);
                    setGeocodedSearchLoc([lat, lon]);
                } else {
                    setGeocodedSearchLoc(null);
                }
            } catch {
                setGeocodedSearchLoc(null);
            }
        }, 600); // 600ms debounce
        return () => clearTimeout(timer);
    }, [searchQuery]);

    useEffect(() => {
        const unsub = subscribeToAllActiveNavigators((counts) => {
            setCongestionData(counts);
        });
        return () => unsub();
    }, []);





    const handleParseCustomLoc = async () => {
        const input = customLocInput.trim();
        if (!input) return;

        const performGeocode = async (queryStr: string, toastId?: string) => {
            const currentToastId = toastId || toast.loading(lang === 'ar' ? 'جاري البحث عن الموقع...' : 'Searching for location...');
            try {
                const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(queryStr)}`);
                const data = await response.json();
                if (data && data.length > 0) {
                    const first = data[0];
                    const loc: [number, number] = [parseFloat(first.lat), parseFloat(first.lon)];
                    setUserLoc(loc);
                    setMapCenter(loc);
                    setMapZoom(13);
                    setSortBy('nearest');
                    toast.success(lang === 'ar' ? `تم تحديد الموقع: ${first.display_name.split(',')[0]} ✅` : `Location set: ${first.display_name.split(',')[0]} ✅`, { id: currentToastId });
                } else {
                    toast.error(lang === 'ar' ? 'لم نتمكن من العثور على هذا الموقع.' : 'Could not find this location.', { id: currentToastId });
                }
            } catch {
                toast.error(lang === 'ar' ? 'خطأ في الاتصال بخدمة البحث.' : 'Error connecting to search service.', { id: currentToastId });
            }
        };

        // If it's a shortened google maps link, resolve it first
        if (input.includes("goo.gl") || input.includes("maps.app.goo.gl")) {
            const toastId = toast.loading(lang === 'ar' ? 'جاري تحليل رابط موقع العميل...' : 'Analyzing client location link...');
            
            const tryBackendResolve = async () => {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 6000);
                try {
                    const res = await fetch(`/api/resolve-short-url?url=${encodeURIComponent(input)}`, { signal: controller.signal });
                    clearTimeout(timeoutId);
                    if (!res.ok) throw new Error();
                    const data = await res.json();
                    if (data.latitude && data.longitude) {
                        const loc: [number, number] = [data.latitude, data.longitude];
                        setUserLoc(loc);
                        setMapCenter(loc);
                        setMapZoom(13);
                        setSortBy('nearest');
                        setShowNearestSheet(true);
                        toast.success(lang === 'ar' ? 'تم تحديد موقع العميل بنجاح عبر السيرفر! ✅' : 'Location resolved successfully via server! ✅', { id: toastId });
                        return true;
                    }
                    return false;
                } catch {
                    clearTimeout(timeoutId);
                    return false;
                }
            };

            const fetchHTML = async () => {
                const fetchWithTimeout = async (url: string, timeout = 4000) => {
                    const controller = new AbortController();
                    const id = setTimeout(() => controller.abort(), timeout);
                    try {
                        const response = await fetch(url, { signal: controller.signal });
                        clearTimeout(id);
                        return response;
                    } catch (error) {
                        clearTimeout(id);
                        throw error;
                    }
                };

                try {
                    const res = await fetchWithTimeout(`https://corsproxy.io/?${encodeURIComponent(input)}`, 4000);
                    if (!res.ok) throw new Error();
                    return await res.text();
                } catch {
                    const res = await fetchWithTimeout(`https://api.allorigins.win/raw?url=${encodeURIComponent(input)}`, 4000);
                    if (!res.ok) throw new Error("Redirect lookup failed");
                    return await res.text();
                }
            };

            const resolveLink = async () => {
                const resolvedViaBackend = await tryBackendResolve();
                if (resolvedViaBackend) return;

                try {
                    const html = await fetchHTML();
                    
                    // A. Exact pin coordinates match
                    const pinMatch = html.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
                    if (pinMatch) {
                        const resolvedLat = parseFloat(pinMatch[1]);
                        const resolvedLng = parseFloat(pinMatch[2]);
                        const loc: [number, number] = [resolvedLat, resolvedLng];
                        setUserLoc(loc);
                        setMapCenter(loc);
                        setMapZoom(13);
                        setSortBy('nearest');
                        setShowNearestSheet(true);
                        toast.success(lang === 'ar' ? 'تم تحديد موقع العميل بنجاح من الدبوس! ✅' : 'Location resolved from exact pin! ✅', { id: toastId });
                        return;
                    }

                    // B. Fallback coordinate matches
                    const coordMatch = html.match(/ll=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/) ||
                                       html.match(/@(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/) ||
                                       html.match(/center=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/) ||
                                       html.match(/markers=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/);

                    if (coordMatch) {
                        const resolvedLat = parseFloat(coordMatch[1]);
                        const resolvedLng = parseFloat(coordMatch[2]);
                        
                        // Sanity check to avoid Null Island (0,0) or NaN
                        if (!isNaN(resolvedLat) && !isNaN(resolvedLng) && (resolvedLat !== 0 || resolvedLng !== 0)) {
                            const loc: [number, number] = [resolvedLat, resolvedLng];
                            setUserLoc(loc);
                            setMapCenter(loc);
                            setMapZoom(13);
                            setSortBy('nearest');
                            setShowNearestSheet(true);
                            toast.success(lang === 'ar' ? 'تم تحديد موقع العميل بنجاح! ✅' : 'Location resolved successfully! ✅', { id: toastId });
                            return;
                        }
                    }

                    // C. Fallback og:url match
                    const ogUrlMatch = html.match(/property="og:url"\s+content="([^"]+)"/i) || 
                                     html.match(/content="([^"]+)"\s+property="og:url"/i);
                    
                    if (ogUrlMatch && ogUrlMatch[1]) {
                        const resolvedUrl = ogUrlMatch[1];
                        const resolvedMatch = resolvedUrl.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
                                              resolvedUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
                                              resolvedUrl.match(/[?&/](?:q|query|loc|place|dir|ll|cbll|addr)=?(-?\d+\.\d+)[,\s/|;]+(-?\d+\.\d+)/);
                        if (resolvedMatch) {
                            const resolvedLat = parseFloat(resolvedMatch[1]);
                            const resolvedLng = parseFloat(resolvedMatch[2]);
                            
                            if (!isNaN(resolvedLat) && !isNaN(resolvedLng) && (resolvedLat !== 0 || resolvedLng !== 0)) {
                                const loc: [number, number] = [resolvedLat, resolvedLng];
                                setUserLoc(loc);
                                setMapCenter(loc);
                                setMapZoom(12);
                                setSortBy('nearest');
                                setShowNearestSheet(true);
                                toast.success(lang === 'ar' ? 'تم تحديد موقع العميل بنجاح! ✅' : 'Location resolved successfully! ✅', { id: toastId });
                                return;
                            }
                        }
                    }

                    toast.dismiss(toastId);
                    toast.error(lang === 'ar' ? 'لم نتمكن من استخراج الإحداثيات تلقائياً. جاري البحث عن اسم المكان...' : 'Could not extract coordinates automatically. Searching location name...');
                    await performGeocode(input, toastId);
                } catch {
                    toast.dismiss(toastId);
                    await performGeocode(input, toastId);
                }
            };

            resolveLink();
            return;
        }

        // Try extracting coordinates directly from text
        let lat: number | null = null;
        let lng: number | null = null;

        // Pattern A: @lat,lng
        const matchAt = input.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
        if (matchAt) {
            lat = parseFloat(matchAt[1]);
            lng = parseFloat(matchAt[2]);
        } else {
            const matchQuery = input.match(/[?&/](?:q|query|loc|place|dir|ll|cbll|addr)=?(-?\d+\.\d+)[,\s/|;]+(-?\d+\.\d+)/);
            if (matchQuery) {
                lat = parseFloat(matchQuery[1]);
                lng = parseFloat(matchQuery[2]);
            } else {
                const matchPlain = input.match(/^[\s]*(-?\d+\.\d+)[,\s/|;]+(-?\d+\.\d+)[\s]*$/);
                if (matchPlain) {
                    lat = parseFloat(matchPlain[1]);
                    lng = parseFloat(matchPlain[2]);
                }
            }
        }

        if (lat !== null && lng !== null) {
            const loc: [number, number] = [lat, lng];
            setUserLoc(loc);
            setMapCenter(loc);
            setMapZoom(13);
            setSortBy('nearest');
            toast.success(lang === 'ar' ? 'تم تحديد موقع العميل المخصص وفرز الفروع القريبة!' : 'Custom location set and nearby branches sorted!');
        } else {
            // Address search fallback
            await performGeocode(input);
        }
    };

    const handleClearCustomLoc = () => {
        setUserLoc(null);
        setCustomLocInput('');
        setSortBy('default');
        toast.success(lang === 'ar' ? 'تم إعادة تعيين الموقع.' : 'Location reset.');
    };

    // ─── Smart 3-phase geolocation ────────────────────────────────────────
    const locateAndCenter = async (loc: [number, number]) => {
        setUserLoc(loc);
        const openBranches = branches.filter(b => isCurrentlyOpen(b));
        const allBranches = branches;
        const pool = openBranches.length > 0 ? openBranches : allBranches;
        if (pool.length > 0) {
            const sorted = pool
                .map(b => ({ ...b, dist: calculateDistance(loc[0], loc[1], b.latitude, b.longitude) }))
                .sort((a, b) => a.dist - b.dist);
            const nearest = sorted[0];
            
            // Try fetching real route from OSRM
            try {
                const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${loc[1]},${loc[0]};${nearest.longitude},${nearest.latitude}?overview=false`);
                const data = await res.json();
                if (data.routes && data.routes.length > 0) {
                    const distKm = (data.routes[0].distance / 1000).toFixed(1);
                    const durMins = Math.ceil(data.routes[0].duration / 60);
                    setRouteInfo({
                        distance: `${distKm} ${lang === 'ar' ? 'كم' : 'km'}`,
                        duration: `${durMins} ${lang === 'ar' ? 'دقيقة' : 'min'}`,
                        branchId: nearest.id
                    });
                    
                    const label = openBranches.length > 0
                        ? (lang === 'ar' ? `أقرب فرع مفتوح: ${nearest.name} (${distKm} كم | ${durMins} دقيقة)` : `Nearest open: ${nearest.name} (${distKm} km | ${durMins} min)`)
                        : (lang === 'ar' ? `أقرب فرع: ${nearest.name} (${distKm} كم | ${durMins} دقيقة)` : `Nearest: ${nearest.name} (${distKm} km | ${durMins} min)`);
                    toast.success(label, { id: 'locate-toast', duration: 4000 });
                } else {
                    // Fallback to straight line
                    fallbackLocate(nearest, openBranches);
                }
            } catch {
                // Fallback to straight line on API error
                fallbackLocate(nearest, openBranches);
            }

            prevMapZoomRef.current = mapZoom;
            setMapCenter(loc);
            setMapZoom(12);
            setNearestSheetMode('half');
            setShowNearestSheet(true); // Open the flexible nearest branches bar
        } else {
            toast.success(lang === 'ar' ? 'تم تحديد موقعك' : 'Location found', { id: 'locate-toast' });
            setMapCenter(loc);
            setMapZoom(12);
            setNearestSheetMode('half');
            setShowNearestSheet(true);
        }
        setIsLocatingLoc(false);
    };

    const fallbackLocate = (nearest: Branch & { dist: number }, openBranches: Branch[]) => {
        const distKm = nearest.dist.toFixed(1);
        const estMins = Math.ceil(nearest.dist / 0.66);
        const formattedDur = formatDuration(estMins, lang);
        
        const label = openBranches.length > 0
            ? (lang === 'ar' ? `أقرب فرع مفتوح: ${nearest.name} (${distKm} كم)` : `Nearest open: ${nearest.name} (${distKm} km)`)
            : (lang === 'ar' ? `أقرب فرع: ${nearest.name} (${distKm} كم)` : `Nearest: ${nearest.name} (${distKm} km)`);
        toast.success(label, { id: 'locate-toast', duration: 4000 });
        setRouteInfo({
            distance: `${distKm} ${lang === 'ar' ? 'كم' : 'km'}`,
            duration: `~${formattedDur}`,
            branchId: nearest.id
        });
    };

    const tryIPFallback = async () => {
        try {
            const res = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(6000) });
            if (!res.ok) throw new Error('IP lookup failed');
            const data = await res.json();
            if (data.latitude && data.longitude) {
                const loc: [number, number] = [data.latitude, data.longitude];
                toast.loading(
                    lang === 'ar' ? '⚠️ موقع تقريبي عبر الشبكة' : '⚠️ Approximate location via network',
                    { id: 'locate-toast', duration: 3000 }
                );
                locateAndCenter(loc);
            } else {
                throw new Error('No coords');
            }
        } catch {
            setIsLocatingLoc(false);
            toast.error(
                lang === 'ar'
                    ? '⚠️ تعذّر تحديد الموقع الجغرافي. يرجى التأكد من تشغيل الـ GPS بالهاتف، والنقر على رمز قفل الأمان بجانب رابط الموقع في الأعلى لتغيير صلاحية الموقع (Location) إلى "السماح" (Allow).'
                    : '⚠️ Geolocation failed. Please ensure GPS is enabled, and click the security lock icon next to the browser URL to set Location permission to "Allow".',
                { id: 'locate-toast', duration: 8000 }
            );
        }
    };

    // Removed tryLowAccuracy to speed up geolocation

    const handleLocateMe = () => {
        setIsLocatingLoc(true);
        if (!navigator.geolocation) {
            tryIPFallback();
            return;
        }
        
        // Phase 1: High accuracy GPS
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                locateAndCenter([pos.coords.latitude, pos.coords.longitude]);
            },
            (err) => {
                // PERMISSION_DENIED → no point retrying
                if (err.code === 1) {
                    setIsLocatingLoc(false);
                    toast.error(
                        lang === 'ar'
                            ? 'يرجى السماح بالوصول للموقع من إعدادات المتصفح'
                            : 'Please allow location access in browser settings',
                        { id: 'locate-toast', duration: 5000 }
                    );
                    return;
                }
                // Phase 2: immediate IP fallback for speed
                tryIPFallback();
            },
            { enableHighAccuracy: true, maximumAge: 0, timeout: 4000 }
        );
    };



    const handleNavigate = useCallback(async (branch: Branch) => {
        let etaMinutes = 15;
        if (userLoc) {
            const distance = calculateDistance(userLoc[0], userLoc[1], branch.latitude, branch.longitude);
            etaMinutes = Math.max(5, Math.ceil(distance / 0.66));
        } else {
            // Silently request geolocation for future uses
            if (navigator.geolocation) {
                navigator.geolocation.getCurrentPosition(
                    (pos) => setUserLoc([pos.coords.latitude, pos.coords.longitude]),
                    () => {},
                    { enableHighAccuracy: false, timeout: 5000 }
                );
            }
        }
        
        toast.loading(lang === 'ar' ? 'جاري تجهيز المسار...' : 'Planning route...', { id: 'nav-toast' });
        try {
            await addNavigationIntent(branch.id, etaMinutes);
            const etaMsg = lang === 'ar' ? `الوقت المقدر: ${etaMinutes} دقيقة` : `ETA: ${etaMinutes} mins`;
            toast.success(etaMsg, { id: 'nav-toast' });
            setCongestionData(prev => ({ ...prev, [branch.id]: (prev[branch.id] || 0) + 1 }));
            window.open(`https://www.google.com/maps/dir/?api=1&destination=${branch.latitude},${branch.longitude}`, '_blank');
        } catch {
            window.open(`https://www.google.com/maps/dir/?api=1&destination=${branch.latitude},${branch.longitude}`, '_blank');
        }
    }, [userLoc, lang]);

    const handleShare = async (branch: Branch) => {
        const mapsUrl = branch.mapUrl || `https://www.google.com/maps/search/?api=1&query=${branch.latitude},${branch.longitude}`;
        
        // Build rich text description with bold styling for WhatsApp
        const lines = [
            `🛠️ *${branch.name}*`,
            `📍 *${lang === 'ar' ? 'العنوان' : 'Address'}:* ${branch.address}`,
            branch.phone ? `📞 *${lang === 'ar' ? 'الجوال' : 'Phone'}:* ${branch.phone}` : '',
            branch.managerName ? `👤 *${lang === 'ar' ? 'المسؤول' : 'Manager'}:* ${branch.managerName}` : '',
            branch.workingHours ? `⏰ *${lang === 'ar' ? 'الدوام' : 'Hours'}:* ${formatWorkingHoursLabel(branch.workingHours, lang)}` : '',
            branch.categories && branch.categories.length > 0 ? `⚙️ *${lang === 'ar' ? 'الخدمات' : 'Services'}:* ${branch.categories.join(' - ')}` : '',
            `\n${lang === 'ar' ? 'سلمان زمام الخالدي لخدمة السيارات' : 'Salman Al-Khalidi Auto Service'}`
        ].filter(Boolean);

        const shareText = lines.join('\n');
        const fullTextWithMap = `${shareText}\n🔗 ${lang === 'ar' ? 'موقع قوقل ماب' : 'Google Maps'}: ${mapsUrl}`;

        if (navigator.share) {
            if (branch.imageUrl && typeof navigator.canShare === 'function') {
                try {
                    const fetchImageBlob = async (url: string): Promise<Blob | null> => {
                        try {
                            const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
                            if (res.ok) {
                                const b = await res.blob();
                                if (b.type.startsWith('image/')) return b;
                            }
                        } catch {
                            // fallback to same-origin proxy for CORS-restricted images
                        }
                        if (/^https?:\/\//i.test(url)) {
                            try {
                                const proxyRes = await fetch(`/api/fetch-map-image?url=${encodeURIComponent(url)}`, {
                                    signal: AbortSignal.timeout(4000)
                                });
                                if (proxyRes.ok) {
                                    const b = await proxyRes.blob();
                                    if (b.type.startsWith('image/')) return b;
                                }
                            } catch {
                                // ignore proxy failure
                            }
                        }
                        return null;
                    };

                    const blob = await fetchImageBlob(branch.imageUrl);
                    if (blob) {
                        const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
                        const file = new File([blob], `branch-${branch.id}.${ext}`, { type: blob.type || 'image/jpeg' });
                        if (navigator.canShare({ files: [file] })) {
                            await navigator.share({
                                files: [file],
                                title: branch.name,
                                text: fullTextWithMap
                            });
                            return;
                        }
                    }
                } catch (err) {
                    if ((err as { name?: string })?.name === 'AbortError') return;
                }
            }

            try {
                await navigator.share({
                    title: branch.name,
                    text: shareText,
                    url: mapsUrl
                });
            } catch { /* ignore */ }
        } else {
            navigator.clipboard.writeText(fullTextWithMap);
            toast.success(lang === 'ar' ? 'تم نسخ رابط قوقل ماب وتفاصيل الفرع بنجاح!' : 'Google Maps link and details copied successfully!');
        }
    };

    // Filter branches based on the active request's targeted branches if selected
    const targetedBranches = useMemo(() => (
        activeRequest && showOnlyTargeted
            ? branches.filter(b => activeRequest.targetBranchIds?.includes('all') || activeRequest.targetBranchIds?.includes(b.id))
            : branches
    ), [activeRequest, showOnlyTargeted, branches]);

    // #5 - Enhanced search including categories (tolerant to Arabic spelling variations like ة/ه, أ/ا, etc.)
    const filteredBranches = useMemo(() => targetedBranches.filter(branch => {
        const queryText = searchQuery.trim();
        if (!queryText) {
            const matchesCategory = categoryFilter === 'all' || branch.categories?.includes(categoryFilter);
            return matchesCategory;
        }

        // Clean punctuation from text for seamless matching (e.g. commas, dashes)
        const cleanString = (s: string) => s.replace(/[,.\-/]/g, ' ');

        // Split query into individual words/terms to support multi-word search (e.g. "الدمام العمامرة")
        const terms = queryText.split(/\s+/).filter(Boolean);

        // For a branch to match, every search term must match at least one field in the branch
        const matchesSearch = terms.every(term => {
            const q = normalizeArabic(term);
            const qSimple = normalizeArabicSimple(term);

            const nameClean = cleanString(branch.name);
            const addressClean = cleanString(branch.address);
            const managerClean = cleanString(branch.managerName || '');

            return (
                normalizeArabic(nameClean).includes(q) ||
                normalizeArabic(addressClean).includes(q) ||
                branch.categories?.some(c => normalizeArabic(cleanString(c)).includes(q)) ||
                normalizeArabic(managerClean).includes(q) ||
                // Fallback simple matches (without Al- prefix removal)
                normalizeArabicSimple(nameClean).includes(qSimple) ||
                normalizeArabicSimple(addressClean).includes(qSimple) ||
                branch.categories?.some(c => normalizeArabicSimple(cleanString(c)).includes(qSimple)) ||
                normalizeArabicSimple(managerClean).includes(qSimple)
            );
        });
        // Check geographic distance match if geocoded location is available
        let matchesGeocode = false;
        if (geocodedSearchLoc) {
            const dist = calculateDistance(geocodedSearchLoc[0], geocodedSearchLoc[1], branch.latitude, branch.longitude);
            // 25km radius covers any city/neighborhood level searches
            if (dist <= 25) {
                matchesGeocode = true;
            }
        }

        const matchesCategory = categoryFilter === 'all' || branch.categories?.includes(categoryFilter);
        return (matchesSearch || matchesGeocode) && matchesCategory;
    }), [targetedBranches, searchQuery, categoryFilter, geocodedSearchLoc]);

    // #6 - Sort filtered branches
    const sortedBranches = useMemo(() => [...filteredBranches].sort((a, b) => {
        if (sortBy === 'open') {
            const aOpen = isCurrentlyOpen(a) ? 0 : 1;
            const bOpen = isCurrentlyOpen(b) ? 0 : 1;
            return aOpen - bOpen;
        }
        if (sortBy === 'nearest' && userLoc) {
            return calculateDistance(userLoc[0], userLoc[1], a.latitude, a.longitude) -
                calculateDistance(userLoc[0], userLoc[1], b.latitude, b.longitude);
        }
        if (sortBy === 'name') {
            return a.name.localeCompare(b.name, 'ar');
        }
        return 0;
    }), [filteredBranches, sortBy, userLoc]);

    // Automatically zoom/center ONCE per query or geocoded result so the map stops cleanly after finding a city/branch
    useEffect(() => {
        const query = searchQuery.trim();
        if (!query) {
            lastAutoSearchKeyRef.current = '';
            return;
        }

        if (sortedBranches.length > 0) {
            // Prioritize matching the location/address first (city/neighborhood), then fall back to matching branch name
            const bestMatch = sortedBranches.find(b =>
                normalizeArabic(b.address).includes(normalizeArabic(query)) ||
                normalizeArabicSimple(b.address).includes(normalizeArabicSimple(query))
            ) || sortedBranches.find(b =>
                normalizeArabic(b.name).includes(normalizeArabic(query)) ||
                normalizeArabicSimple(b.name).includes(normalizeArabicSimple(query))
            ) || sortedBranches[0];

            const key = `b:${normalizeArabicSimple(query)}:${bestMatch.id}`;
            if (lastAutoSearchKeyRef.current === key) return;
            lastAutoSearchKeyRef.current = key;
            setMapCenter([bestMatch.latitude, bestMatch.longitude]);
            setMapZoom(13);
        } else if (geocodedSearchLoc) {
            const key = `g:${normalizeArabicSimple(query)}:${geocodedSearchLoc[0].toFixed(5)},${geocodedSearchLoc[1].toFixed(5)}`;
            if (lastAutoSearchKeyRef.current === key) return;
            lastAutoSearchKeyRef.current = key;
            setMapCenter([geocodedSearchLoc[0], geocodedSearchLoc[1]]);
            setMapZoom(12);
        }
    }, [searchQuery, geocodedSearchLoc, sortedBranches]);

    const getCongestionLevel = (branchId: string) => {
        const count = congestionData[branchId] || 0;
        if (count < 2) return { text: lang === 'ar' ? 'هادئ' : 'Quiet', class: 'congestion-quiet', color: 'var(--success)' };
        if (count < 5) return { text: lang === 'ar' ? 'متوسط' : 'Busy', class: 'congestion-busy', color: '#fbbf24' };
        return { text: lang === 'ar' ? 'مزدحم' : 'Crowded', class: 'congestion-crowded', color: 'var(--error)' };
    };

    // #11 - Popup open/close tracking (preserve user zoom instead of snapping back to overview zoom)
    const handlePopupOpen = useCallback(() => {
        prevMapZoomRef.current = mapZoom;
        setPopupOpen(true);
    }, [mapZoom]);

    const handlePopupClose = useCallback(() => {
        if (popupOpen) {
            setPopupOpen(false);
        }
    }, [popupOpen]);

    // #9 - Dark mode tile URL
    const [isDark, setIsDark] = useState(() =>
        document.documentElement.classList.contains('dark') ||
        (!document.documentElement.classList.contains('light') && window.matchMedia('(prefers-color-scheme: dark)').matches)
    );

    useEffect(() => {
        const observer = new MutationObserver(() => {
            setIsDark(
                document.documentElement.classList.contains('dark') ||
                (!document.documentElement.classList.contains('light') && window.matchMedia('(prefers-color-scheme: dark)').matches)
            );
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        return () => observer.disconnect();
    }, []);

    const tileUrl = isDark
        ? 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=ar&style=feature:all|element:labels.text.fill|color:0xffffff&style=feature:all|element:geometry|color:0x1e2130'
        : 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=ar';

    if (isWorkerDevice || isCurrentlyWorker) {
        return <Navigate to={isCurrentlyWorker ? '/worker' : '/login?type=worker'} replace />;
    }

    if (isLoading) {
        return (
            <div style={{ padding: '0 15px', marginTop: '20px' }}>
                {[1, 2, 3].map(i => (
                    <div key={i} className="glass" style={{ marginBottom: '15px', padding: '15px', borderRadius: '15px' }}>
                        <div className="skeleton skeleton-title" style={{ width: '40%' }}></div>
                        <div className="skeleton skeleton-text" style={{ width: '80%' }}></div>
                        <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                            <div className="skeleton-circle skeleton"></div>
                            <div className="skeleton-circle skeleton"></div>
                        </div>
                    </div>
                ))}
            </div>
        );
    }

    const sortLabels: Record<string, string> = {
        default: lang === 'ar' ? 'الافتراضي' : 'Default',
        open: lang === 'ar' ? 'المفتوح أولاً' : 'Open First',
        nearest: lang === 'ar' ? 'الأقرب' : 'Nearest',
        name: lang === 'ar' ? 'الاسم' : 'Name',
    };

    return (
        <div className="client-map-shell">
            {/* Compact Mobile-First Header Controls */}
            <div className="branch-directory-header">
                <div className="map-controls-stack">
                    {/* Single Sleek Top Row: Search + RQ Toggle + Sort + Map/List */}
                    <div className="map-search-row">
                        <div className="search-pill-container">
                            <Search
                                style={{
                                    position: 'absolute',
                                    right: '11px',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    color: 'var(--primary-color)',
                                    pointerEvents: 'none'
                                }}
                                size={16}
                            />
                            <input
                                className="search-pill"
                                type="text"
                                placeholder={lang === 'ar' ? 'مدينة، حي، مركز...' : 'City, area, branch...'}
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                            />
                            {searchQuery && (
                                <button
                                    type="button"
                                    aria-label={lang === 'ar' ? 'مسح البحث' : 'Clear search'}
                                    className="map-input-clear"
                                    onClick={() => setSearchQuery('')}
                                >
                                    <X size={13} />
                                </button>
                            )}
                        </div>

                        {/* Request ID (RQ) Compact Toggle */}
                        <button
                            type="button"
                            className={`map-compact-btn ${(showRqInput || driverRequestId.trim()) ? 'active-rq' : ''}`}
                            onClick={() => setShowRqInput(v => !v)}
                            title={lang === 'ar' ? 'إدخال رقم الطلب' : 'Enter Request ID'}
                            aria-label={lang === 'ar' ? 'رقم الطلب' : 'Request ID'}
                        >
                            <Car size={15} />
                            <span className="mobile-hide" style={{ fontSize: '12px', fontWeight: 800 }}>RQ</span>
                        </button>

                        {/* Sort Dropdown */}
                        <div style={{ position: 'relative' }}>
                            <button
                                type="button"
                                className="map-compact-btn"
                                onClick={() => setShowSortMenu(!showSortMenu)}
                                title={sortLabels[sortBy]}
                                aria-label={lang === 'ar' ? 'الترتيب' : 'Sort'}
                            >
                                <SortAsc size={15} color="var(--primary-color)" />
                                <span className="mobile-hide" style={{ fontSize: '12px', fontWeight: 700 }}>{sortLabels[sortBy]}</span>
                            </button>
                            {showSortMenu && (
                                <div className="map-sort-menu">
                                    {(['default', 'open', 'nearest', 'name'] as const).map(opt => (
                                        <button
                                            key={opt}
                                            type="button"
                                            onClick={() => { setSortBy(opt); setShowSortMenu(false); }}
                                            style={{
                                                display: 'block',
                                                width: '100%',
                                                padding: '9px 12px',
                                                background: sortBy === opt ? 'var(--grad-accent)' : 'transparent',
                                                color: sortBy === opt ? '#ffffff' : 'var(--text-primary)',
                                                border: 'none',
                                                borderRadius: '9px',
                                                textAlign: lang === 'ar' ? 'right' : 'left',
                                                fontWeight: 700,
                                                cursor: 'pointer',
                                                fontSize: '13px'
                                            }}
                                        >
                                            {sortLabels[opt]}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Segmented Map / List Toggle */}
                        <div className="segmented-toggle" role="tablist" aria-label={lang === 'ar' ? 'وضع العرض' : 'View Mode'}>
                            <button
                                type="button"
                                className={`toggle-btn ${viewMode === 'map' ? 'active' : ''}`}
                                onClick={() => setViewMode('map')}
                                title={lang === 'ar' ? 'خريطة' : 'Map'}
                            >
                                <MapIcon size={15} />
                                <span className="mobile-hide">{lang === 'ar' ? 'خريطة' : 'Map'}</span>
                            </button>
                            <button
                                type="button"
                                className={`toggle-btn ${viewMode === 'list' ? 'active' : ''}`}
                                onClick={() => setViewMode('list')}
                                title={lang === 'ar' ? 'قائمة' : 'List'}
                            >
                                <List size={15} />
                                <span className="mobile-hide">{lang === 'ar' ? 'قائمة' : 'List'}</span>
                            </button>
                        </div>
                    </div>

                    {/* Optional Expandable Request ID Input + Saved Recent Requests */}
                    {(showRqInput || driverRequestId.trim() !== '') && (
                        <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
                            <div className="map-utility-row">
                                <div className="map-rq-wrap" style={{ flex: 1 }}>
                                    <Car
                                        style={{
                                            position: 'absolute',
                                            right: '10px',
                                            top: '50%',
                                            transform: 'translateY(-50%)',
                                            color: 'var(--accent-orange)',
                                            pointerEvents: 'none'
                                        }}
                                        size={15}
                                    />
                                    <input
                                        className="map-rq-input"
                                        type="text"
                                        placeholder={lang === 'ar' ? 'ادخل رقم الطلب (RQ) لتتبع مسارك...' : 'Enter Request ID (RQ)...'}
                                        value={driverRequestId}
                                        onChange={(e) => setDriverRequestId(e.target.value)}
                                    />
                                    {driverRequestId && (
                                        <button
                                            type="button"
                                            aria-label={lang === 'ar' ? 'مسح رقم الطلب' : 'Clear request ID'}
                                            className="map-input-clear"
                                            style={{ left: '6px', width: '22px', height: '22px' }}
                                            onClick={() => setDriverRequestId('')}
                                        >
                                            <X size={12} />
                                        </button>
                                    )}
                                </div>
                            </div>

                            {recentRequests.length > 0 && !driverRequestId.trim() && (
                                <div className="pills-row" style={{ padding: 0 }}>
                                    {recentRequests.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => setDriverRequestId(item.id)}
                                            style={{
                                                padding: '4px 10px',
                                                borderRadius: '999px',
                                                border: '1px solid rgba(245, 158, 11, 0.35)',
                                                background: 'rgba(245, 158, 11, 0.1)',
                                                color: 'var(--text-primary)',
                                                fontSize: '11.5px',
                                                fontWeight: 700,
                                                whiteSpace: 'nowrap',
                                                flexShrink: 0
                                            }}
                                        >
                                            <Car size={11} color="var(--accent-orange)" />
                                            <span>{item.id}</span>
                                            {item.plateNumber && (
                                                <span style={{ opacity: 0.72, fontWeight: 600 }}>• {item.plateNumber}</span>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Compact Category Filter Chips + Result Count */}
                    <div className="pills-row">
                        <button
                            type="button"
                            className={`pill-btn ${categoryFilter === 'all' ? 'active' : ''}`}
                            onClick={() => setCategoryFilter('all')}
                        >
                            <Layers size={12} />
                            <span>{lang === 'ar' ? `الكل (${targetedBranches.length})` : `All (${targetedBranches.length})`}</span>
                        </button>
                        {categories.map(cat => (
                            <button
                                type="button"
                                key={cat.id}
                                className={`pill-btn ${categoryFilter === cat.name ? 'active' : ''}`}
                                onClick={() => setCategoryFilter(cat.name)}
                            >
                                {getCategoryIcon(cat.name)}
                                <span>{cat.name}</span>
                            </button>
                        ))}
                    </div>

                    {/* Set Custom Location (ضع الموقع) - Only visible to logged in Admin or Company Accounts */}
                    {isCompanyOrAdmin && (
                        <div className="map-utility-row">
                            <input
                                type="text"
                                className="map-rq-input"
                                style={{ flex: 1, height: '36px', padding: '0 12px', fontSize: '12.5px' }}
                                placeholder={lang === 'ar' ? 'ضع رابط موقع العميل أو الإحداثيات هنا...' : 'Paste client location link or coordinates...'}
                                value={customLocInput}
                                onChange={(e) => setCustomLocInput(e.target.value)}
                            />
                            <button
                                type="button"
                                onClick={handleParseCustomLoc}
                                style={{
                                    background: 'var(--grad-accent)',
                                    color: '#ffffff',
                                    border: 'none',
                                    padding: '0 14px',
                                    borderRadius: '10px',
                                    fontWeight: 700,
                                    fontSize: '12px',
                                    cursor: 'pointer',
                                    whiteSpace: 'nowrap',
                                    height: '36px'
                                }}
                            >
                                {lang === 'ar' ? 'تحديد' : 'Locate'}
                            </button>
                            {userLoc && (
                                <button
                                    type="button"
                                    onClick={handleClearCustomLoc}
                                    style={{
                                        background: 'rgba(239, 68, 68, 0.14)',
                                        color: 'var(--error)',
                                        border: '1px solid rgba(239, 68, 68, 0.35)',
                                        padding: '0 10px',
                                        borderRadius: '10px',
                                        fontWeight: 700,
                                        fontSize: '11px',
                                        cursor: 'pointer',
                                        height: '36px',
                                        whiteSpace: 'nowrap'
                                    }}
                                >
                                    {lang === 'ar' ? 'إعادة تعيين' : 'Reset'}
                                </button>
                            )}
                        </div>
                    )}

                    {/* Compact Active Request Strip + Live Step Tracker */}
                    {activeRequest && (
                        <div className="active-request-strip" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '4px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flexWrap: 'wrap' }}>
                                    <span style={{
                                        background: 'rgba(245, 158, 11, 0.16)',
                                        color: 'var(--accent-orange)',
                                        padding: '2px 8px',
                                        borderRadius: '8px',
                                        fontSize: '11.5px',
                                        fontWeight: 800
                                    }}>
                                        {activeRequest.id}
                                    </span>
                                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--text-primary)' }}>
                                        {activeRequest.plateNumber}
                                    </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                                    <button
                                        type="button"
                                        onClick={() => setShowOnlyTargeted(v => !v)}
                                        style={{
                                            background: showOnlyTargeted ? 'var(--grad-primary)' : 'var(--surface-elevated)',
                                            color: showOnlyTargeted ? '#ffffff' : 'var(--text-secondary)',
                                            border: `1px solid ${showOnlyTargeted ? 'transparent' : 'var(--border-color)'}`,
                                            padding: '4px 9px',
                                            borderRadius: '8px',
                                            fontSize: '11px',
                                            fontWeight: 700
                                        }}
                                    >
                                        {lang === 'ar' ? (showOnlyTargeted ? 'المستهدفة' : 'كل الفروع') : (showOnlyTargeted ? 'Targeted' : 'All')}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleShareRequestTicket(activeRequest)}
                                        style={{
                                            background: 'rgba(16, 185, 129, 0.12)',
                                            color: 'var(--success)',
                                            border: '1px solid rgba(16, 185, 129, 0.35)',
                                            padding: '4px 8px',
                                            borderRadius: '8px',
                                            fontSize: '11px',
                                            fontWeight: 800
                                        }}
                                        title={lang === 'ar' ? 'مشاركة التذكرة' : 'Share Ticket'}
                                    >
                                        <Share2 size={13} />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setShowMapQrModal(true)}
                                        style={{
                                            background: 'rgba(37, 99, 235, 0.12)',
                                            color: 'var(--primary-color)',
                                            border: '1px solid rgba(37, 99, 235, 0.3)',
                                            padding: '4px 9px',
                                            borderRadius: '8px',
                                            fontSize: '11px',
                                            fontWeight: 800
                                        }}
                                    >
                                        <QrCode size={13} /> QR
                                    </button>
                                </div>
                            </div>
                            <RequestStepTracker request={activeRequest} lang={lang} compact />
                        </div>
                    )}
                </div>
            </div>

            <div style={{ flex: 1, position: 'relative', overflow: 'hidden', height: '100%', display: 'flex', flexDirection: 'column' }}>
                {viewMode === 'map' ? (
                    <MapContainer center={mapCenter} zoom={mapZoom} maxZoom={20} style={{ height: '100%', width: '100%', zIndex: 1 }} zoomControl={false}>
                        {/* #9 - MapController also handles popup zoom events */}
                        <MapController
                            center={mapCenter}
                            zoom={mapZoom}
                            onPopupOpen={handlePopupOpen}
                            onPopupClose={handlePopupClose}
                        />
                        <MapQuickControls
                            lang={lang}
                            onResetView={() => {
                                setMapCenter([24.7136, 46.6753]);
                                setMapZoom(5);
                            }}
                        />
                        {/* #9 - Dark-mode aware tile layer */}
                        <TileLayer
                            attribution='&copy; Google Maps'
                            url={tileUrl}
                            maxZoom={20}
                        />
                        {/* #10 - Custom user location marker */}
                        {userLoc && (
                            <Marker position={userLoc} icon={createUserIcon()}>
                                <Popup>{lang === 'ar' ? '📍 موقعك الحالي' : '📍 Your Location'}</Popup>
                            </Marker>
                        )}
                        {(() => {
                            const usedCoords = new Set<string>();
                            return sortedBranches.map(b => {
                                const open = isCurrentlyOpen(b);
                                let lat = b.latitude;
                                let lng = b.longitude;
                                const coordKey = `${lat.toFixed(5)},${lng.toFixed(5)}`;
                                
                                if (usedCoords.has(coordKey)) {
                                    const count = Array.from(usedCoords).filter(k => k === coordKey).length + 1;
                                    lat += (Math.sin(count * 2.5) * 0.00018);
                                    lng += (Math.cos(count * 2.5) * 0.00018);
                                }
                                usedCoords.add(coordKey);

                                return (
                                    <Marker
                                        key={b.id}
                                        position={[lat, lng]}
                                        icon={createBranchIcon(b, open, activeRequest)}
                                        zIndexOffset={b.imageUrl ? 1000 : 0}
                                        eventHandlers={{
                                            click: () => {
                                                prevMapZoomRef.current = mapZoom;
                                                setMapCenter([b.latitude, b.longitude]);
                                                setMapZoom(15);
                                            }
                                        }}
                                    >
                                    <Popup className="premium-popup">
                                        <div style={{ width: 'min(268px, 72vw)', direction: lang === 'ar' ? 'rtl' : 'ltr', color: 'var(--text-primary)' }}>
                                            <h3 style={{ margin: '0 0 8px', color: 'var(--primary-color)', fontSize: '15.5px', fontWeight: 800, lineHeight: 1.3 }}>{b.name}</h3>
                                            {b.imageUrl && (
                                                <div
                                                    onClick={() => setLightboxImage(b.imageUrl || null)}
                                                    style={{ height: '108px', width: '100%', marginBottom: '8px', borderRadius: '12px', overflow: 'hidden', cursor: 'zoom-in', border: '1px solid var(--border-color)' }}
                                                >
                                                    <img src={b.imageUrl} alt={b.name} referrerPolicy="no-referrer" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                                </div>
                                            )}

                                            {/* #2 Smart open/close indicator */}
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '4px' }}>
                                                <span style={{
                                                    fontSize: '11px', fontWeight: 800, padding: '3px 10px', borderRadius: '12px',
                                                    background: b.status === 'تحت الصيانة'
                                                        ? 'rgba(249, 115, 22, 0.15)'
                                                        : open
                                                            ? 'rgba(16,185,129,0.15)'
                                                            : 'rgba(239,68,68,0.15)',
                                                    color: b.status === 'تحت الصيانة'
                                                        ? '#f97316'
                                                        : open
                                                            ? 'var(--success)'
                                                            : 'var(--error)'
                                                }}>
                                                    {b.status === 'تحت الصيانة'
                                                        ? (lang === 'ar' ? '🟠 تحت الصيانة' : '🟠 Maint.')
                                                        : open ? (lang === 'ar' ? '🟢 مفتوح' : '🟢 Open') : (lang === 'ar' ? '🔴 مغلق' : '🔴 Closed')}
                                                </span>
                                                <span style={{ fontSize: '11px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '3px', fontWeight: 600 }}>
                                                    <Clock size={11} /> {formatWorkingHoursLabel(b.workingHours, lang)}
                                                </span>
                                            </div>

                                            <p style={{ fontSize: '12px', margin: '0 0 6px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>{b.address}</p>

                                            {/* #7 - Phone display */}
                                            {b.phone && (
                                                <p style={{ fontSize: '12px', margin: '0 0 8px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px', direction: 'ltr', justifyContent: lang === 'ar' ? 'flex-end' : 'flex-start', color: 'var(--text-primary)' }}>
                                                    <Phone size={12} /> {b.phone}
                                                </p>
                                            )}

                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '10px' }}>
                                                {b.categories?.map((cat, i) => (
                                                    <span key={i} style={{ background: 'var(--bg-color)', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', padding: '3px 8px', borderRadius: '12px', fontSize: '10.5px', display: 'flex', alignItems: 'center', gap: '3px', fontWeight: 600 }}>
                                                        {getCategoryIcon(cat)} {cat}
                                                    </span>
                                                ))}
                                            </div>

                                            {/* 3 action buttons including #1 Call */}
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                                                <button onClick={() => handleNavigate(b)} style={{ background: 'var(--grad-primary)', color: 'white', border: 'none', padding: '9px 4px', borderRadius: '10px', fontSize: '11px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', minHeight: '36px' }}>
                                                    <Navigation size={12} /> {t.directions}
                                                </button>
                                                <a href={`https://wa.me/966${b.phone?.startsWith('0') ? b.phone.substring(1) : b.phone}`} target="_blank" rel="noreferrer" style={{ background: '#25D366', color: 'white', textDecoration: 'none', padding: '9px 4px', borderRadius: '10px', fontSize: '11px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', minHeight: '36px' }}>
                                                    <MessageCircle size={12} /> {t.whatsapp}
                                                </a>
                                                {/* #1 - Call button */}
                                                <a href={`tel:${b.phone}`} style={{ background: 'rgba(16,185,129,0.14)', color: 'var(--success)', textDecoration: 'none', padding: '9px 4px', borderRadius: '10px', fontSize: '11px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', border: '1px solid var(--success)', minHeight: '36px' }}>
                                                    <Phone size={12} /> {lang === 'ar' ? 'اتصال' : 'Call'}
                                                </a>
                                            </div>

                                            {/* Details button that opens modal & Share button */}
                                            <div style={{ display: 'flex', gap: '6px', marginTop: '7px' }}>
                                                <button
                                                    onClick={() => setSelectedBranch(b)}
                                                    style={{ flex: 1.5, background: 'rgba(59,130,246,0.1)', color: 'var(--primary-color)', border: '1px solid rgba(59,130,246,0.35)', padding: '8px', borderRadius: '10px', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', minHeight: '36px' }}
                                                >
                                                    📋 {lang === 'ar' ? 'تفاصيل أكثر' : 'More Details'}
                                                </button>
                                                <button
                                                    onClick={() => handleShare(b)}
                                                    style={{ flex: 1, background: 'rgba(245,158,11,0.12)', color: 'var(--accent-orange)', border: '1px solid rgba(245,158,11,0.35)', padding: '8px', borderRadius: '10px', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px', minHeight: '36px' }}
                                                >
                                                    <Share2 size={12} /> {lang === 'ar' ? 'مشاركة' : 'Share'}
                                                </button>
                                            </div>
                                        </div>
                                    </Popup>
                                </Marker>
                            );
                        });
                        })()}
                    </MapContainer>
                ) : (
                    // ============================================================
                    // LIST VIEW
                    // ============================================================
                    <div style={{ padding: '12px 12px 28px', overflowY: 'auto', height: '100%', width: '100%', maxWidth: '760px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '12px', WebkitOverflowScrolling: 'touch' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                {lang === 'ar' ? `النتائج: ${sortedBranches.length} فرع` : `Showing ${sortedBranches.length} branches`}
                            </span>
                            <button
                                type="button"
                                onClick={handleLocateMe}
                                disabled={isLocatingLoc}
                                style={{
                                    background: 'var(--grad-accent)',
                                    color: '#ffffff',
                                    border: 'none',
                                    borderRadius: '10px',
                                    padding: '7px 14px',
                                    fontSize: '12.5px',
                                    fontWeight: 800,
                                    minHeight: '36px'
                                }}
                            >
                                {isLocatingLoc ? <Loader2 size={14} className="animate-spin" /> : <Navigation size={14} />}
                                <span>{userLoc ? (lang === 'ar' ? 'تحديث موقعي' : 'Update Location') : t.locate_me}</span>
                            </button>
                        </div>

                        {sortedBranches.length === 0 ? (
                            <EmptyState
                                message={lang === 'ar' ? 'لا توجد فروع مطابقة' : 'No matching branches'}
                                subMessage={lang === 'ar' ? 'جرب البحث بكلمات مختلفة أو تغيير التصفية' : 'Try different search terms or change filters'}
                            />
                        ) : sortedBranches.map(b => {
                            const open = isCurrentlyOpen(b);
                            const timeRem = getTimeRemaining(b, lang);
                            const distKm = userLoc ? calculateDistance(userLoc[0], userLoc[1], b.latitude, b.longitude) : null;
                            return (
                                <div
                                    key={b.id}
                                    className="branch-list-card"
                                    onTouchStart={(e) => {
                                        const touch = e.touches[0];
                                        if (!touch) return;
                                        cardLongPressFiredRef.current = false;
                                        cardSwipeRef.current = {
                                            branchId: b.id,
                                            startX: touch.clientX,
                                            startY: touch.clientY,
                                            swiped: false
                                        };
                                        if (cardLongPressTimerRef.current) clearTimeout(cardLongPressTimerRef.current);
                                        cardLongPressTimerRef.current = setTimeout(() => {
                                            cardLongPressFiredRef.current = true;
                                            handleShare(b);
                                        }, 550);
                                    }}
                                    onTouchMove={(e) => {
                                        const touch = e.touches[0];
                                        const state = cardSwipeRef.current;
                                        if (!touch || !state) return;
                                        if (Math.abs(touch.clientX - state.startX) > 12 || Math.abs(touch.clientY - state.startY) > 12) {
                                            if (cardLongPressTimerRef.current) {
                                                clearTimeout(cardLongPressTimerRef.current);
                                                cardLongPressTimerRef.current = null;
                                            }
                                        }
                                    }}
                                    onTouchEnd={(e) => {
                                        if (cardLongPressTimerRef.current) {
                                            clearTimeout(cardLongPressTimerRef.current);
                                            cardLongPressTimerRef.current = null;
                                        }
                                        const touch = e.changedTouches[0];
                                        const state = cardSwipeRef.current;
                                        if (!touch || !state || state.branchId !== b.id) return;
                                        const dx = touch.clientX - state.startX;
                                        const dy = touch.clientY - state.startY;
                                        if (Math.abs(dx) > 75 && Math.abs(dy) < 48) {
                                            state.swiped = true;
                                            if (dx > 0) {
                                                toast.success(lang === 'ar' ? 'جاري فتح الاتجاهات...' : 'Opening directions...');
                                                handleNavigate(b);
                                            } else if (b.phone) {
                                                const waPhone = b.phone.startsWith('0') ? b.phone.substring(1) : b.phone;
                                                toast.success(lang === 'ar' ? 'جاري فتح واتساب الفرع...' : 'Opening branch WhatsApp...');
                                                window.open(`https://wa.me/966${waPhone}`, '_blank', 'noreferrer');
                                            }
                                        }
                                    }}
                                    onClick={() => {
                                        if (cardLongPressFiredRef.current) {
                                            cardLongPressFiredRef.current = false;
                                            return;
                                        }
                                        if (cardSwipeRef.current?.swiped) {
                                            cardSwipeRef.current.swiped = false;
                                            return;
                                        }
                                        setSelectedBranch(b);
                                    }}
                                >
                                    {b.imageUrl && (
                                        <div style={{ height: '150px', width: '100%', marginBottom: '12px', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                                            <img src={b.imageUrl} alt={b.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                        </div>
                                    )}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px', alignItems: 'flex-start', gap: '8px' }}>
                                        <h3 style={{ margin: 0, flex: 1, fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.35 }}>{b.name}</h3>
                                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: 0 }}>
                                            <span style={{
                                                padding: '3px 10px', borderRadius: '12px', fontWeight: 800, fontSize: '11px', whiteSpace: 'nowrap',
                                                background: b.status === 'تحت الصيانة'
                                                    ? 'rgba(249, 115, 22, 0.16)'
                                                    : open
                                                        ? 'rgba(16,185,129,0.16)'
                                                        : 'rgba(239,68,68,0.16)',
                                                color: b.status === 'تحت الصيانة'
                                                    ? '#f97316'
                                                    : open
                                                        ? 'var(--success)'
                                                        : 'var(--error)'
                                            }}>
                                                {b.status === 'تحت الصيانة'
                                                    ? (lang === 'ar' ? '🟠 تحت الصيانة' : '🟠 Maint.')
                                                    : open ? (lang === 'ar' ? '🟢 مفتوح' : '🟢 Open') : (lang === 'ar' ? '🔴 مغلق' : '🔴 Closed')}
                                            </span>
                                            <div className={`congestion-badge ${getCongestionLevel(b.id).class}`}>
                                                <BarChart2 size={11} /> {getCongestionLevel(b.id).text}
                                            </div>
                                        </div>
                                    </div>

                                    <p style={{ color: 'var(--text-secondary)', fontSize: '13.5px', marginBottom: '8px', lineHeight: 1.45 }}>{b.address}</p>

                                    {/* #2 + #7 - Time remaining + phone + distance */}
                                    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '10px', alignItems: 'center' }}>
                                        {distKm !== null && (
                                            <span style={{ fontSize: '12px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--primary-color)', background: 'rgba(37, 99, 235, 0.1)', padding: '2px 8px', borderRadius: '10px' }}>
                                                <Navigation size={11} /> {distKm.toFixed(1)} {lang === 'ar' ? 'كم' : 'km'}
                                            </span>
                                        )}
                                        {timeRem && (
                                            <span style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                                <Clock size={12} /> {timeRem}
                                            </span>
                                        )}
                                        {b.phone && (
                                            <span style={{ fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px', direction: 'ltr', color: 'var(--text-secondary)', fontWeight: 700 }}>
                                                <Phone size={12} /> {b.phone}
                                            </span>
                                        )}
                                    </div>

                                    {b.managerName && (
                                        <p style={{ fontSize: '12.5px', marginBottom: '10px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                                            👤 {t.manager_name}: {b.managerName}
                                        </p>
                                    )}
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
                                        {b.categories?.map((cat, i) => (
                                            <span key={i} style={{ background: 'var(--bg-color)', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', padding: '4px 10px', borderRadius: '20px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}>
                                                {getCategoryIcon(cat)} {cat}
                                            </span>
                                        ))}
                                    </div>

                                    {/* #12 - Responsive mobile action buttons */}
                                    <div className="branch-action-grid">
                                        <button onClick={(e) => { e.stopPropagation(); setMapCenter([b.latitude, b.longitude]); setMapZoom(16); setViewMode('map'); }} style={{ background: 'var(--grad-accent)', color: 'white', border: 'none', padding: '10px 8px', borderRadius: '11px', fontWeight: 800, cursor: 'pointer', fontSize: '12.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', minHeight: '42px' }}>
                                            <MapPin size={15} /> {t.map_view}
                                        </button>
                                        <button onClick={(e) => { e.stopPropagation(); handleNavigate(b); }} style={{ background: 'var(--grad-primary)', color: 'white', border: 'none', padding: '10px 8px', borderRadius: '11px', fontWeight: 800, cursor: 'pointer', fontSize: '12.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', minHeight: '42px' }}>
                                            <Navigation size={15} /> {t.directions}
                                        </button>
                                        <a href={`tel:${b.phone}`} onClick={(e) => e.stopPropagation()} style={{ background: 'rgba(16,185,129,0.14)', color: 'var(--success)', border: '1px solid rgba(16,185,129,0.4)', padding: '10px 8px', borderRadius: '11px', fontWeight: 800, cursor: 'pointer', fontSize: '12.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', textDecoration: 'none', minHeight: '42px' }}>
                                            <Phone size={15} /> {lang === 'ar' ? 'اتصال' : 'Call'}
                                        </a>
                                        <a href={`https://wa.me/966${b.phone?.startsWith('0') ? b.phone.substring(1) : b.phone}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ background: '#25D366', color: 'white', padding: '10px 8px', borderRadius: '11px', fontWeight: 800, fontSize: '12.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', textDecoration: 'none', minHeight: '42px' }}>
                                            <MessageCircle size={15} /> {t.whatsapp}
                                        </a>
                                        <button onClick={(e) => { e.stopPropagation(); handleShare(b); }} style={{ background: 'var(--bg-color)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', padding: '10px 8px', borderRadius: '11px', fontWeight: 800, cursor: 'pointer', fontSize: '12.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px', minHeight: '42px' }}>
                                            <Share2 size={15} /> {lang === 'ar' ? 'مشاركة' : 'Share'}
                                        </button>
                                    </div>
                                    <div className="branch-swipe-hint desktop-hide">
                                        <span>{lang === 'ar' ? '👉 اسحب يميناً: اتجاهات' : '👉 Swipe right: Directions'}</span>
                                        <span>{lang === 'ar' ? '👈 يساراً: واتساب • مطولاً: مشاركة' : '👈 Left: WhatsApp • Hold: Share'}</span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Floating Bottom Dock (Map Mode Only, when sheet is closed) */}
                {viewMode === 'map' && !showNearestSheet && (
                    <div className="map-bottom-dock">
                        <button
                            type="button"
                            onClick={handleLocateMe}
                            disabled={isLocatingLoc}
                            className="locate-me-btn hover-scale tap-effect"
                        >
                            {isLocatingLoc ? <Loader2 size={17} className="animate-spin" /> : <Navigation size={17} />}
                            <span>{t.locate_me}</span>
                        </button>
                        {userLoc && (
                            <button
                                type="button"
                                onClick={() => {
                                    setNearestSheetMode('half');
                                    setShowNearestSheet(true);
                                }}
                                className="reopen-nearest-btn hover-scale tap-effect"
                            >
                                <ChevronUp size={16} />
                                <span>{lang === 'ar' ? 'أقرب الفروع' : 'Nearest'}</span>
                            </button>
                        )}
                    </div>
                )}
            </div>

            {/* #4 - Branch Detail Modal */}
            {selectedBranch && (
                <BranchDetailModal
                    branch={selectedBranch}
                    lang={lang}
                    congestionLevel={getCongestionLevel(selectedBranch.id)}
                    onClose={() => setSelectedBranch(null)}
                    onNavigate={() => { handleNavigate(selectedBranch); setSelectedBranch(null); }}
                    onShare={() => handleShare(selectedBranch)}
                    onImageClick={(url) => setLightboxImage(url)}
                    routeInfo={routeInfo}
                />
            )}

            {/* Image Lightbox Preview Overlay */}
            {lightboxImage && (
                <div 
                    onClick={() => setLightboxImage(null)}
                    style={{
                        position: 'fixed',
                        top: 0,
                        left: 0,
                        width: '100vw',
                        height: '100vh',
                        background: 'rgba(0, 0, 0, 0.95)',
                        zIndex: 99999,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'zoom-out',
                        animation: 'fadeIn 0.2s ease'
                    }}
                >
                    <button 
                        onClick={() => setLightboxImage(null)}
                        style={{
                            position: 'absolute',
                            top: '20px',
                            right: '20px',
                            background: 'rgba(255,255,255,0.2)',
                            border: 'none',
                            color: 'white',
                            borderRadius: '50%',
                            width: '40px',
                            height: '40px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 'bold',
                            fontSize: '20px',
                            zIndex: 100000
                        }}
                    >
                        ✕
                    </button>
                    <img 
                        src={lightboxImage} 
                        alt="Preview" 
                        style={{
                            maxWidth: '90%',
                            maxHeight: '90%',
                            objectFit: 'contain',
                            borderRadius: '12px',
                            boxShadow: '0 10px 30px rgba(0,0,0,0.5)'
                        }}
                    />
                </div>
            )}

            <LocationLoader isActive={isLocatingLoc} lang={lang} />

            {/* Driver Feedback Rating Modal */}
            {showRatingModal && activeRequest && (
                <div style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    width: '100vw',
                    height: '100vh',
                    background: 'rgba(15, 23, 42, 0.85)',
                    backdropFilter: 'blur(8px)',
                    zIndex: 99999,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '20px',
                    boxSizing: 'border-box'
                }}>
                    <div className="glass animate-scale-up" style={{
                        width: '100%',
                        maxWidth: '440px',
                        background: 'var(--surface-elevated)',
                        border: '1.5px solid rgba(245, 158, 11, 0.45)',
                        borderRadius: '22px',
                        padding: '26px 22px',
                        color: 'var(--text-primary)',
                        textAlign: 'center',
                        boxShadow: 'var(--shadow-xl)',
                        position: 'relative'
                    }}>
                        <button 
                            onClick={() => {
                                localStorage.setItem(`rated_${activeRequest.id}`, 'skip');
                                setShowRatingModal(false);
                            }}
                            style={{
                                position: 'absolute',
                                top: '16px',
                                left: '16px',
                                background: 'var(--bg-color)',
                                border: '1px solid var(--border-color)',
                                color: 'var(--text-secondary)',
                                borderRadius: '50%',
                                width: '32px',
                                height: '32px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center'
                            }}
                        >
                            <X size={15} />
                        </button>

                        <div style={{ background: 'rgba(245, 158, 11, 0.14)', width: '64px', height: '64px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
                            <Star size={32} color="var(--accent-orange)" fill="var(--accent-orange)" />
                        </div>

                        <h3 style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                            {lang === 'ar' ? 'تم إنجاز طلبك بنجاح! 🎉' : 'Request Completed! 🎉'}
                        </h3>
                        <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', margin: '0 0 18px', lineHeight: '1.5' }}>
                            {lang === 'ar' 
                                ? `تم تقديم الخدمة لسيارتك (اللوحة: ${activeRequest.plateNumber}) بنجاح. يرجى تقييم مستوى رضاك عن الخدمة في الفروع:`
                                : `Service completed successfully for plate ${activeRequest.plateNumber}. Please rate your experience:`}
                        </p>

                        {/* Interactive Stars */}
                        <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginBottom: '20px' }}>
                            {[1, 2, 3, 4, 5].map((val) => (
                                <button
                                    key={val}
                                    onClick={() => setRatingValue(val)}
                                    style={{
                                        background: 'none',
                                        border: 'none',
                                        cursor: 'pointer',
                                        padding: '4px',
                                        transition: 'transform 0.15s ease'
                                    }}
                                    className="hover-scale"
                                >
                                    <Star 
                                        size={36} 
                                        color={val <= ratingValue ? '#eab308' : '#94a3b8'} 
                                        fill={val <= ratingValue ? '#eab308' : 'transparent'} 
                                        style={{ transition: 'all 0.15s' }}
                                    />
                                </button>
                            ))}
                        </div>

                        {/* Additional Feedback Textarea */}
                        <textarea
                            placeholder={lang === 'ar' ? 'ملاحظاتك الإضافية أو مقترحاتك للتحسين (اختياري)...' : 'Write any additional feedback (optional)...'}
                            value={ratingComment}
                            onChange={(e) => setRatingComment(e.target.value)}
                            style={{
                                width: '100%',
                                height: '84px',
                                background: 'var(--map-input-bg)',
                                border: '1px solid var(--map-input-border)',
                                borderRadius: '12px',
                                padding: '10px 12px',
                                color: 'var(--text-primary)',
                                fontSize: '16px',
                                outline: 'none',
                                resize: 'none',
                                boxSizing: 'border-box',
                                marginBottom: '18px',
                                fontFamily: 'inherit'
                            }}
                        />

                        {/* Submit Button */}
                        <button
                            onClick={handleSubmitRating}
                            disabled={isSubmittingRating}
                            style={{
                                width: '100%',
                                background: 'var(--grad-accent)',
                                color: 'white',
                                border: 'none',
                                borderRadius: '12px',
                                padding: '13px',
                                fontSize: '15px',
                                fontWeight: 800,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '8px',
                                transition: 'all 0.2s',
                                opacity: isSubmittingRating ? 0.7 : 1
                            }}
                        >
                            {isSubmittingRating ? (
                                <>
                                    <Loader2 className="animate-spin" size={16} />
                                    {lang === 'ar' ? 'جاري الإرسال...' : 'Submitting...'}
                                </>
                            ) : (
                                lang === 'ar' ? 'إرسال التقييم' : 'Submit Feedback'
                            )}
                        </button>
                    </div>
                </div>
            )}
            {/* Map QR Code Modal for Driver */}
            {showMapQrModal && activeRequest && (
                <div style={{
                    position: 'fixed',
                    top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.6)',
                    backdropFilter: 'blur(10px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 100000,
                    padding: '16px'
                }}>
                    <div className="glass animate-scale-up" style={{
                        background: 'var(--surface-color)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '24px',
                        width: '100%',
                        maxWidth: '380px',
                        padding: '24px',
                        position: 'relative',
                        boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
                        textAlign: 'center',
                        color: 'var(--text-primary)',
                        direction: 'rtl'
                    }}>
                        <button 
                            onClick={() => setShowMapQrModal(false)}
                            style={{
                                position: 'absolute',
                                top: '16px',
                                right: '16px',
                                background: 'rgba(255,255,255,0.05)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '50%',
                                width: '36px',
                                height: '36px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: 'var(--text-primary)',
                                cursor: 'pointer'
                            }}
                        >
                            <X size={18} />
                        </button>

                        <h3 style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 800 }}>رمز استجابة سريع للطلب (QR Code)</h3>
                        <p style={{ margin: '0 0 20px', fontSize: '13px', color: 'var(--text-secondary)' }}>اعرض هذا الرمز لموظف الفرع لمسحه وتأكيد الطلب</p>

                        <div style={{
                            background: 'white',
                            padding: '16px',
                            borderRadius: '16px',
                            display: 'inline-block',
                            margin: '0 auto 20px',
                            boxShadow: '0 8px 16px rgba(0,0,0,0.15)'
                        }}>
                            {mapQrUrl ? (
                                <img src={mapQrUrl} alt="QR Code" style={{ width: '220px', height: '220px', display: 'block' }} />
                            ) : (
                                <div style={{ width: '220px', height: '220px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
                                    جاري التحميل...
                                </div>
                            )}
                        </div>

                        <div style={{ marginBottom: '14px' }}>
                            <RequestStepTracker request={activeRequest} lang={lang} />
                        </div>

                        <div style={{
                            background: 'var(--bg-color)',
                            borderRadius: '16px',
                            padding: '14px',
                            marginBottom: '16px',
                            border: '1px solid var(--border-color)',
                            textAlign: 'right'
                        }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                                <span style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>رقم الطلب:</span>
                                <span style={{ fontWeight: 800, color: 'var(--accent-orange)' }}>{activeRequest.id}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                                <span style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>رقم اللوحة:</span>
                                <span style={{ fontWeight: 800 }}>{activeRequest.plateNumber}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                                <span style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>الخدمة:</span>
                                <span style={{ fontWeight: 700, fontSize: '12.5px' }}>{activeRequest.serviceDescription}</span>
                            </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                            <button
                                onClick={() => handleShareRequestTicket(activeRequest)}
                                style={{
                                    width: '100%',
                                    background: 'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
                                    color: 'white',
                                    border: 'none',
                                    padding: '12px 12px',
                                    borderRadius: '12px',
                                    fontWeight: 800,
                                    fontSize: '13.5px',
                                    cursor: 'pointer'
                                }}
                            >
                                <Share2 size={15} /> {lang === 'ar' ? 'مشاركة التذكرة' : 'Share Ticket'}
                            </button>
                            <button
                                onClick={() => setShowMapQrModal(false)}
                                style={{
                                    width: '100%',
                                    background: 'var(--grad-primary)',
                                    color: 'white',
                                    border: 'none',
                                    padding: '12px 12px',
                                    borderRadius: '12px',
                                    fontWeight: 800,
                                    fontSize: '13.5px',
                                    cursor: 'pointer'
                                }}
                            >
                                {lang === 'ar' ? 'إغلاق' : 'Close'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Flexible Non-Blocking Nearest Branches Sheet (Peek / Half / Full) */}
            {showNearestSheet && userLoc && (() => {
                const nearestList = [...filteredBranches]
                    .sort((a, b) =>
                        calculateDistance(userLoc[0], userLoc[1], a.latitude, a.longitude) -
                        calculateDistance(userLoc[0], userLoc[1], b.latitude, b.longitude)
                    )
                    .slice(0, 12);

                return (
                    <div
                        className={`nearest-sheet-wrapper mode-${nearestSheetMode}`}
                        onClick={() => {
                            if (nearestSheetMode === 'full') setNearestSheetMode('half');
                        }}
                    >
                        <div className={`nearest-sheet mode-${nearestSheetMode}`} onClick={(e) => e.stopPropagation()}>
                            {/* Compact Sheet Header + Mode Switcher */}
                            <div className="nearest-sheet-header">
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                                    <MapPin size={16} color="var(--accent-orange)" />
                                    <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 800, whiteSpace: 'nowrap' }}>
                                        {lang === 'ar' ? `أقرب الفروع (${nearestList.length})` : `Nearest (${nearestList.length})`}
                                    </h3>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                                    <button
                                        type="button"
                                        className={`sheet-mode-btn ${nearestSheetMode === 'full' ? 'active' : ''}`}
                                        onClick={() => setNearestSheetMode(nearestSheetMode === 'full' ? 'half' : 'full')}
                                        aria-label={nearestSheetMode === 'full' ? (lang === 'ar' ? 'تصغير' : 'Collapse') : (lang === 'ar' ? 'توسيع' : 'Expand')}
                                    >
                                        {nearestSheetMode === 'full' ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                                    </button>
                                    <button
                                        type="button"
                                        className="sheet-close-btn"
                                        onClick={() => setShowNearestSheet(false)}
                                        aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                                    >
                                        <X size={15} />
                                    </button>
                                </div>
                            </div>

                            <div className="bottom-sheet-content">
                                {nearestList.map((branch, idx) => {
                                    const dist = calculateDistance(userLoc[0], userLoc[1], branch.latitude, branch.longitude);
                                    const estMins = Math.ceil(dist / 0.66);
                                    const isOpen = isCurrentlyOpen(branch);

                                    return (
                                        <div
                                            key={branch.id}
                                            className="bottom-sheet-item"
                                            onClick={() => {
                                                setMapCenter([branch.latitude, branch.longitude]);
                                                setMapZoom(15);
                                                if (nearestSheetMode === 'full') setNearestSheetMode('half');
                                            }}
                                        >
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, flex: 1 }}>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                        <span style={{ fontWeight: 800, fontSize: '14px' }}>
                                                            {idx === 0 ? '⭐ ' : ''}{branch.name}
                                                        </span>
                                                        <span style={{
                                                            fontSize: '10.5px',
                                                            fontWeight: 800,
                                                            padding: '2px 7px',
                                                            borderRadius: '10px',
                                                            background: isOpen ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)',
                                                            color: isOpen ? 'var(--success)' : 'var(--error)'
                                                        }}>
                                                            {isOpen ? (lang === 'ar' ? 'مفتوح' : 'Open') : (lang === 'ar' ? 'مغلق' : 'Closed')}
                                                        </span>
                                                    </div>
                                                    <span style={{ fontSize: '12px', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {branch.address}
                                                    </span>
                                                    <div style={{ display: 'flex', gap: '8px', fontSize: '12px', color: 'var(--text-secondary)', alignItems: 'center', flexWrap: 'wrap' }}>
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: 'var(--primary-color)', fontWeight: 700 }}>
                                                            <Navigation size={11} /> {dist.toFixed(1)} {lang === 'ar' ? 'كم' : 'km'}
                                                        </span>
                                                        <span>•</span>
                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                                            <Clock size={11} /> ~{formatDuration(estMins, lang)}
                                                        </span>
                                                        {branch.phone && (
                                                            <>
                                                                <span>•</span>
                                                                <span style={{ direction: 'ltr' }}>{branch.phone}</span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>

                                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleNavigate(branch);
                                                        }}
                                                        style={{
                                                            background: 'var(--grad-primary)',
                                                            color: '#ffffff',
                                                            border: 'none',
                                                            borderRadius: '10px',
                                                            padding: '8px 10px',
                                                            fontSize: '11.5px',
                                                            fontWeight: 800
                                                        }}
                                                    >
                                                        <Navigation size={13} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setSelectedBranch(branch);
                                                        }}
                                                        style={{
                                                            width: '34px',
                                                            height: '34px',
                                                            borderRadius: '10px',
                                                            background: 'var(--surface-elevated)',
                                                            border: '1px solid var(--border-color)',
                                                            color: 'var(--primary-color)',
                                                            padding: 0
                                                        }}
                                                        aria-label={lang === 'ar' ? 'التفاصيل' : 'Details'}
                                                    >
                                                        <ChevronLeft size={18} style={{ transform: lang === 'en' ? 'rotate(180deg)' : 'none' }} />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default ClientMap;

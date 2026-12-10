import React, { useState, useEffect, useMemo } from 'react';
import type { Branch, Category } from '../types';
import { X, Save, MapPin, Search as SearchIcon, ExternalLink, Navigation, Loader2, Image as ImageIcon, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import { uploadImage } from '../services/storage';
import { auth } from '../services/firebase';
import {
    formatWorkingHoursLabel,
    isBranch24Hours,
    parse24hTo12hParts,
    parts12hTo24h,
} from '../utils/workingHours';
import {
    extractCityFromAddress,
    getAllCityOptions,
    resolveBranchCity,
} from '../utils/saudiCities';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const customIcon = L.divIcon({
    className: 'custom-dot-marker',
    html: `<div style="width: 20px; height: 20px; background: var(--primary-color); border-radius: 50%; border: 3px solid white; box-shadow: 0 0 5px rgba(0,0,0,0.5);"></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
});

const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const QUARTER_MINUTES = ['00', '15', '30', '45'];

const SCHEDULE_PRESETS: Array<{ label: string; start: string; end: string; is24Hours?: boolean }> = [
    { label: '24 ساعة (24/7)', start: '00:00', end: '23:59', is24Hours: true },
    { label: '8 ص – 10 م', start: '08:00', end: '22:00' },
    { label: '9 ص – 11 م', start: '09:00', end: '23:00' },
    { label: '8 ص – 12 ص', start: '08:00', end: '00:00' },
    { label: '1 م – 2 ص', start: '13:00', end: '02:00' },
];

const ChangeView = ({ center }: { center: [number, number] }) => {
    const map = useMap();
    useEffect(() => {
        const timer = setTimeout(() => {
            map.invalidateSize();
            map.flyTo(center, map.getZoom());
        }, 250); // Give the modal transition time to complete
        return () => clearTimeout(timer);
    }, [center, map]);
    return null;
};

const LocationMarker = ({ position, setPosition }: { position: [number, number], setPosition: (pos: [number, number]) => void }) => {
    useMapEvents({
        click(e) {
            setPosition([e.latlng.lat, e.latlng.lng]);
        },
    });
    return <Marker position={position} icon={customIcon} />;
};

interface BranchFormProps {
    branch?: Branch;
    onSave: (branch: Omit<Branch, 'id'> | Branch) => void;
    onClose: () => void;
    categories: Category[];
    existingBranches?: Branch[]; // Optional for backwards compatibility, but passed from dashboards
}

const BranchForm: React.FC<BranchFormProps> = ({ branch, onSave, onClose, categories, existingBranches = [] }) => {
    const [formData, setFormData] = useState<Omit<Branch, 'id'>>({
        name: '',
        latitude: 24.7136,
        longitude: 46.6753,
        categories: ['صيانة عامة'],
        status: 'مفتوح',
        workingHours: { start: '08:00', end: '22:00' },
        address: '',
        city: '',
        phone: '',
        mapUrl: '',
        managerName: '',
        username: '',
        password: '',
    });
    const [mapInput, setMapInput] = useState('');
    const [isSearching, setIsSearching] = useState(false);
    const [showManual, setShowManual] = useState(false);
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isFetchingImage, setIsFetchingImage] = useState(false);
    const [isCustomCity, setIsCustomCity] = useState(false);

    const cityOptions = useMemo(
        () => getAllCityOptions(branch ? [...existingBranches, branch] : existingBranches),
        [existingBranches, branch]
    );
    const cityOptionsRef = React.useRef(cityOptions);
    cityOptionsRef.current = cityOptions;

    useEffect(() => {
        if (branch) {
            // Handle legacy data: ensure categories is an array
            const legacyBranch = branch as Branch & { category?: string };
            const categories = branch.categories || (legacyBranch.category ? [legacyBranch.category] : ['صيانة عامة']);
            const resolved = resolveBranchCity(branch);
            const city = resolved !== 'أخرى' ? resolved : (branch.city || '');
            setIsCustomCity(!!city && !cityOptionsRef.current.includes(city));
            setFormData({ username: '', password: '', ...branch, categories, city });
        }
    }, [branch]);

    const detectCityIfEmpty = (currentCity: string | undefined, nextAddress: string, nextName: string, nextLat: number, nextLng: number): string => {
        if (currentCity && currentCity.trim() && currentCity.trim() !== 'أخرى') {
            return currentCity;
        }
        const detected = extractCityFromAddress(nextAddress, nextName, nextLat, nextLng);
        if (detected !== 'أخرى') {
            setIsCustomCity(!cityOptions.includes(detected));
            return detected;
        }
        return currentCity || '';
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        if (name === 'phone') {
            const englishNumbers = value.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
                                      .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
                                      .replace(/[\s-]/g, '');
            setFormData({ ...formData, phone: englishNumbers });
        } else if (name === 'start' || name === 'end') {
            setFormData({ ...formData, workingHours: { ...formData.workingHours, [name]: value } });
        } else {
            setFormData({ ...formData, [name]: name === 'latitude' || name === 'longitude' ? parseFloat(value) : value });
        }
    };

    const handleSearchAddress = async (searchQuery?: string) => {
        const query = searchQuery || mapInput;
        if (!query.trim()) return;
        setIsSearching(true);
        try {
            // Use OpenStreetMap Nominatim API (Free, no key required for low volume)
            const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}`);
            const data = await response.json();
            
            if (data && data.length > 0) {
                const first = data[0];
                const lat = parseFloat(first.lat);
                const lng = parseFloat(first.lon);
                setFormData(prev => ({
                    ...prev,
                    latitude: lat,
                    longitude: lng,
                    city: detectCityIfEmpty(prev.city, prev.address || first.display_name || '', prev.name, lat, lng),
                }));
                toast.success(`تم العثور على الموقع: ${first.display_name.split(',')[0]} ✅`);
            } else {
                toast.error("لم نتمكن من العثور على هذا العنوان.");
            }
        } catch {
            toast.error("خطأ في الاتصال بخدمة البحث.");
        } finally {
            setIsSearching(false);
        }
    };

    const handleExtractFromLink = (silent: boolean = false) => {
        const rawInput = mapInput.trim();
        if (!rawInput) return;
        const input = rawInput
            .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
            .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString());

        // Extract plain or embedded URL coordinates directly before remote calls
        const extractDirectCoords = (text: string): { lat: number; lng: number } | null => {
            const clean = text.replace(/%2C/gi, ',');
            const m =
                clean.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
                clean.match(/@(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/) ||
                clean.match(/\/(?:search|place|dir)\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/i) ||
                clean.match(/[?&/](?:q|query|loc|place|dir|ll|cbll|addr|center)=?(-?\d+\.\d+)[,\s+/|;]+(-?\d+\.\d+)/i) ||
                clean.match(/^\s*(-?\d+\.\d+)[,\s،+|/;]+(-?\d+\.\d+)\s*$/);
            if (m) {
                const lat = parseFloat(m[1]);
                const lng = parseFloat(m[2]);
                if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) {
                    return { lat, lng };
                }
            }
            const revM = clean.match(/!2d(-?\d+\.\d+)!3d(-?\d+\.\d+)/);
            if (revM) {
                const lng = parseFloat(revM[1]);
                const lat = parseFloat(revM[2]);
                if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) {
                    return { lat, lng };
                }
            }
            return null;
        };

        const isShortMapsLink = /(?:goo\.gl|maps\.app\.goo\.gl|app\.goo\.gl|g\.co)/i.test(input);
        if (isShortMapsLink) {
            setFormData(prev => ({ ...prev, mapUrl: input }));
            if (!silent) {
                setIsSearching(true);
                toast.loading('جاري تحليل الرابط واستخراج الموقع...', { id: 'extract-link' });
            }

            const tryBackendResolve = async (): Promise<{ resolved: boolean; placeName?: string }> => {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 7500);
                try {
                    const res = await fetch(`/api/resolve-short-url?url=${encodeURIComponent(input)}`, {
                        signal: controller.signal,
                    });
                    clearTimeout(timeoutId);
                    const data = await res.json().catch(() => ({}));
                    if (data?.latitude && data?.longitude) {
                        const lat = Number(data.latitude);
                        const lng = Number(data.longitude);
                        setFormData(prev => {
                            const nextAddress = prev.address || (typeof data.placeName === 'string' ? data.placeName : '');
                            return {
                                ...prev,
                                latitude: lat,
                                longitude: lng,
                                address: nextAddress,
                                city: detectCityIfEmpty(prev.city, nextAddress, prev.name, lat, lng),
                            };
                        });
                        if (!silent) {
                            toast.success(
                                data.matchedByPlaceName && data.placeName
                                    ? `تم تحديد الموقع عبر اسم المكان: ${data.placeName} ✅`
                                    : 'تم تحديد الموقع بدقة من الرابط! ✅',
                                { id: 'extract-link' }
                            );
                        }
                        return { resolved: true, placeName: data.placeName };
                    }
                    return { resolved: false, placeName: typeof data?.placeName === 'string' ? data.placeName : undefined };
                } catch {
                    clearTimeout(timeoutId);
                    return { resolved: false };
                }
            };

            const resolveLink = async () => {
                try {
                    const backendResult = await tryBackendResolve();
                    if (backendResult.resolved) return;

                    // If backend extracted a clean placeName, search OpenStreetMap with that clean name (never the raw URL!)
                    if (backendResult.placeName) {
                        setMapInput(backendResult.placeName);
                        if (!silent) toast.dismiss('extract-link');
                        await handleSearchAddress(backendResult.placeName);
                        return;
                    }

                    // Fallback CORS proxy if serverless couldn't reach URL
                    try {
                        const controller = new AbortController();
                        const timer = setTimeout(() => controller.abort(), 4500);
                        const proxyRes = await fetch(`https://corsproxy.io/?${encodeURIComponent(input)}`, { signal: controller.signal });
                        clearTimeout(timer);
                        if (proxyRes.ok) {
                            const html = await proxyRes.text();
                            const direct = extractDirectCoords(html);
                            if (direct) {
                                setFormData(prev => ({ ...prev, latitude: direct.lat, longitude: direct.lng }));
                                if (!silent) toast.success('تم تحديد الموقع من الرابط! ✅', { id: 'extract-link' });
                                return;
                            }
                        }
                    } catch {
                        // silent proxy fail
                    }

                    if (!silent) {
                        toast.error(
                            'تعذّر استخراج الإحداثيات تلقائياً من الرابط المختصر؛ حرّك الخريطة يدوياً أو الصق الإحداثيات.',
                            { id: 'extract-link' }
                        );
                    }
                } finally {
                    setIsSearching(false);
                }
            };

            void resolveLink();
            return;
        }

        const directCoords = extractDirectCoords(input);
        if (directCoords) {
            setFormData(prev => ({
                ...prev,
                latitude: directCoords.lat,
                longitude: directCoords.lng,
                mapUrl: input.startsWith('http') ? input : prev.mapUrl,
                city: detectCityIfEmpty(prev.city, prev.address, prev.name, directCoords.lat, directCoords.lng),
            }));
            if (!silent) toast.success('تم تحديد الموقع تلقائياً! ✅');
            return;
        }

        // Only search Nominatim with non-URL place/address strings
        if (!silent && !/^https?:\/\//i.test(input)) {
            void handleSearchAddress(input);
        } else if (!silent && /^https?:\/\//i.test(input)) {
            toast.error('تعذّر قراءة إحداثيات هذا الرابط؛ حرّك الخريطة يدوياً لتحديد الموقع.');
        }
    };

    const extractRef = React.useRef(handleExtractFromLink);
    extractRef.current = handleExtractFromLink;

    // Automatic trigger on paste or change
    useEffect(() => {
        const timer = setTimeout(() => {
            if (mapInput.trim().length > 10) { // Only check if enough content to be a link/coords
                extractRef.current(true); // Run silently
            }
        }, 1000); // 1 second debounce

        return () => clearTimeout(timer);
    }, [mapInput]);

    const handleGetCurrentLocation = () => {
        if (!navigator.geolocation) {
            toast.error("متصفحك لا يدعم خاصية تحديد الموقع.");
            return;
        }
        toast.loading("جاري جلب موقعك الحالي...", { id: 'geo' });
        navigator.geolocation.getCurrentPosition(
            (position) => {
                setFormData(prev => ({ ...prev, latitude: position.coords.latitude, longitude: position.coords.longitude }));
                toast.success("تم تحديد موقعك الحالي بنجاح! ✅", { id: 'geo' });
            },
            () => {
                toast.error("فشلنا في الحصول على موقعك. تأكد من تفعيل الـ GPS والسماح للمتصفح.", { id: 'geo' });
            },
            { enableHighAccuracy: true }
        );
    };



    const handleFetchGoogleImage = async () => {
        setIsFetchingImage(true);
        const toastId = toast.loading("جاري جلب الصورة من قوقل ماب...");
        try {
            // Try the official Google Places/StreetView serverless API first
            const queryVal = formData.name + ' ' + (formData.address || '');
            const apiUrl = `/api/get-google-photo?query=${encodeURIComponent(queryVal)}&lat=${formData.latitude}&lng=${formData.longitude}`;
            const idToken = await auth.currentUser?.getIdToken();
            const response = await fetch(apiUrl, {
                headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
            });
            if (!response.ok) throw new Error("Google Places API failed");
            
            const blob = await response.blob();
            if (!blob.type.startsWith('image/')) {
                throw new Error("الملف المسترجع ليس صورة صالحة.");
            }

            // Create File and set state
            const filename = `google_map_photo_${Date.now()}.jpg`;
            const file = new File([blob], filename, { type: blob.type });
            setImageFile(file);
            
            toast.success("تم جلب الصورة الرسمية من قوقل ماب بنجاح! 📸", { id: toastId });
        } catch (error: unknown) {
            console.warn("Places API failed, trying legacy scraper fallback...", error);
            try {
                const urlToFetch = mapInput.trim() || formData.mapUrl;
                if (!urlToFetch) throw new Error("No URL to scrape");
                
                const response = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(urlToFetch)}`);
                if (!response.ok) throw new Error("Scraper failed");
                const html = await response.text();
                
                const match = html.match(/property="og:image"\s+content="([^"]+)"/i) || 
                              html.match(/content="([^"]+)"\s+property="og:image"/i) ||
                              html.match(/<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i);
                
                if (match && match[1]) {
                    let imageUrl = match[1].replace(/&amp;/g, '&');
                    
                    try {
                        const urlObj = new URL(imageUrl);
                        if (urlObj.hostname.endsWith('googleusercontent.com') || urlObj.hostname.endsWith('ggpht.com')) {
                            imageUrl = imageUrl.replace(/=[ws]\d+[^&]*/g, '=s800');
                            if (!imageUrl.includes('=')) {
                                imageUrl += '=s800';
                            }
                        }
                    } catch {
                        // ignore invalid URL
                    }

                    const imgResponse = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(imageUrl)}`);
                    const blob = await imgResponse.blob();
                    if (blob.type.startsWith('image/')) {
                        const file = new File([blob], `scraped_${Date.now()}.jpg`, { type: blob.type });
                        setImageFile(file);
                        toast.success("تم جلب الصورة الاحتياطية بنجاح! 📸", { id: toastId });
                        return;
                    }
                }
                throw new Error("Scraper failed");
            } catch {
                toast.error("فشل في جلب الصورة. تأكد من صحة الرابط أو قم بالرفع اليدوي.", { id: toastId });
            }
        } finally {
            setIsFetchingImage(false);
        }
    };

    const validateForm = (): boolean => {
        // Validation 1: Phone number (Saudi format starting with 05 and length 10 digits)
        const phoneRegex = /^05\d{8}$/;
        if (!phoneRegex.test(formData.phone)) {
            toast.error('رقم الهاتف غير صحيح. يجب أن يبدأ بـ 05 ويتكون من 10 أرقام.');
            return false;
        }

        // Validation 2: Working hours check (allow 24h mode & overnight shifts ending next morning)
        if (!isBranch24Hours(formData.workingHours) && formData.workingHours.start === formData.workingHours.end) {
            toast.error('وقت الانتهاء يجب أن يختلف عن وقت البدء (أو اختر دوام 24 ساعة).');
            return false;
        }

        return true;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!validateForm()) return;

        // Duplicate Location Check (only when adding a new branch)
        if (!branch && existingBranches.length > 0) {
            // Check if any existing branch has coordinates very close to the new one (e.g. exactly same or < 0.0001 diff)
            const duplicate = existingBranches.find(b => 
                Math.abs(b.latitude - formData.latitude) < 0.00005 && 
                Math.abs(b.longitude - formData.longitude) < 0.00005
            );
            if (duplicate) {
                toast.error(`عفواً، هذا الموقع مسجل مسبقاً لفرع: ${duplicate.name}`);
                return;
            }
        }

        setIsSaving(true);
        try {
            let finalImageUrl = formData.imageUrl;
            if (imageFile) {
                toast.loading('جاري رفع الصورة...', { id: 'upload' });
                finalImageUrl = await uploadImage(imageFile, 'branches');
                toast.success('تم رفع الصورة بنجاح', { id: 'upload' });
            }

            const resolvedCity = formData.city?.trim() && formData.city.trim() !== 'أخرى'
                ? formData.city.trim()
                : extractCityFromAddress(formData.address, formData.name, formData.latitude, formData.longitude);

            const dataToSave = {
                ...formData,
                city: resolvedCity !== 'أخرى' ? resolvedCity : (formData.city || ''),
                imageUrl: finalImageUrl,
            };

            if (branch) {
                onSave({ ...dataToSave, id: branch.id } as Branch);
            } else {
                onSave(dataToSave as Omit<Branch, 'id'>);
            }
        } catch {
            toast.error('حدث خطأ أثناء حفظ الفرع. جرب لاحقاً.', { id: 'upload' });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(15px)', zIndex: 2000,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem',
            animation: 'fadeIn 0.4s cubic-bezier(0.16, 1, 0.3, 1)'
        }}>
            <div className="glass branch-form-modal">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                    <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800 }}>{branch ? 'تعديل فرع' : 'إضافة فرع جديد'}</h2>
                    <button onClick={onClose} style={{ background: 'var(--bg-color)', border: 'none', color: 'var(--text-secondary)', width: '36px', height: '36px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <X size={20} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '1rem' }}>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.9rem' }}>اسم الفرع</label>
                            <input required type="text" name="name" value={formData.name} onChange={handleChange}
                                placeholder="مثال: فرع الرياض - حي الياسمين"
                                style={{ width: '100%', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none' }} />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <label style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem' }}>المدينة</label>
                            <select required={!isCustomCity} name="city" value={isCustomCity ? 'other' : (formData.city || '')} 
                                onChange={(e) => {
                                    if (e.target.value === 'other') {
                                        setIsCustomCity(true);
                                        setFormData(prev => ({ ...prev, city: '' }));
                                    } else {
                                        setIsCustomCity(false);
                                        handleChange(e);
                                    }
                                }}
                                style={{ width: '100%', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none', appearance: 'none' }}>
                                <option value="" disabled>اختر المدينة</option>
                                {cityOptions.map(city => (
                                    <option key={city} value={city}>{city}</option>
                                ))}
                                <option value="other">أخرى (إضافة يدوية)</option>
                            </select>
                            {isCustomCity && (
                                <input required type="text" placeholder="اكتب اسم المدينة هنا..."
                                    value={formData.city} onChange={(e) => setFormData(prev => ({ ...prev, city: e.target.value }))}
                                    style={{ width: '100%', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--primary-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none', marginTop: '0.5rem' }} />
                            )}
                        </div>
                    </div>

                    {/* Intelligent Location Selection */}
                    <div style={{ background: 'var(--bg-color)', padding: '1.25rem', borderRadius: '12px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                            <label style={{ margin: 0, fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.95rem' }}>
                                <MapPin size={20} color="var(--primary-color)" />
                                موقع الفرع
                            </label>
                            {formData.mapUrl && (
                                <a href={formData.mapUrl} target="_blank" rel="noreferrer" style={{ fontSize: '12px', color: 'var(--primary-color)', display: 'flex', alignItems: 'center', gap: '4px', textDecoration: 'none', fontWeight: 600 }}>
                                    <ExternalLink size={14} /> معاينة الرابط
                                </a>
                            )}
                        </div>
                        
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                            <div style={{ flex: '1', minWidth: '200px', position: 'relative', display: 'flex', alignItems: 'center' }}>
                                <div style={{ position: 'absolute', right: '12px', color: 'var(--text-secondary)', pointerEvents: 'none' }}>
                                    <SearchIcon size={18} />
                                </div>
                                <input 
                                    type="text" 
                                    placeholder="ابحث بالعنوان أو الصق الرابط..." 
                                    value={mapInput} 
                                    onChange={(e) => setMapInput(e.target.value)}
                                    style={{ width: '100%', padding: '0.85rem 2.5rem 0.85rem 0.85rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--surface-color)', fontSize: '14px', outline: 'none' }} 
                                />
                            </div>
                            <div style={{ display: 'contents' }}>
                                <button 
                                    type="button" 
                                    onClick={() => handleExtractFromLink(false)} 
                                    disabled={isSearching}
                                    style={{ 
                                        padding: '0 1.25rem', background: 'var(--primary-color)', color: 'white', 
                                        border: 'none', borderRadius: '10px', cursor: 'pointer', 
                                        fontWeight: 'bold', fontSize: '14px', whiteSpace: 'nowrap', minHeight: '45px',
                                        flex: 1
                                    }}
                                >
                                    {isSearching ? <Loader2 className="animate-spin" size={18} /> : 'تحديد'}
                                </button>
                                <button 
                                    type="button" 
                                    onClick={handleGetCurrentLocation}
                                    title="موقعي الحالي"
                                    style={{ 
                                        width: '45px', height: '45px', background: 'var(--bg-color)', color: 'var(--primary-color)', 
                                        border: '1px solid var(--primary-color)', borderRadius: '10px', cursor: 'pointer',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center'
                                    }}
                                >
                                    <Navigation size={20} />
                                </button>
                            </div>
                        </div>

                        <div style={{ height: '220px', width: '100%', borderRadius: '12px', overflow: 'hidden', border: '2px solid var(--border-color)', position: 'relative' }}>
                            <MapContainer 
                                center={[formData.latitude || 24.7136, formData.longitude || 46.6753]} 
                                zoom={13} 
                                maxZoom={20}
                                style={{ height: '100%', width: '100%' }}
                            >
                                <ChangeView center={[formData.latitude || 24.7136, formData.longitude || 46.6753]} />
                                <TileLayer
                                    attribution='&copy; Google Maps'
                                    url="https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}&hl=ar"
                                    maxZoom={20}
                                />
                                <LocationMarker 
                                    position={[formData.latitude || 24.7136, formData.longitude || 46.6753]} 
                                    setPosition={(pos) => setFormData(prev => ({...prev, latitude: pos[0], longitude: pos[1]}))} 
                                />
                            </MapContainer>
                            <div style={{ position: 'absolute', bottom: '12px', left: '50%', transform: 'translateX(-50%)', zIndex: 1000, background: 'rgba(255,255,255,0.95)', color: 'var(--text-primary)', padding: '6px 14px', borderRadius: 'var(--radius-full)', fontSize: '11px', fontWeight: 800, whiteSpace: 'nowrap', boxShadow: 'var(--shadow-md)', border: '1px solid var(--border-color)' }}>
                                حرك الخريطة لتحديد الموقع بدقة
                            </div>
                        </div>

                        {/* Manual Entry Toggle */}
                        <div style={{ borderTop: '1px dashed var(--border-color)', paddingTop: '0.5rem' }}>
                            <button 
                                type="button" 
                                onClick={() => setShowManual(!showManual)}
                                style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '12px', cursor: 'pointer', padding: 0, textDecoration: 'underline' }}
                            >
                                {showManual ? 'إخفاء الإحداثيات' : 'أدخل الإحداثيات يدوياً'}
                            </button>
                            
                            {showManual && (
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '0.75rem' }}>
                                    <div>
                                        <label style={{ fontSize: '11px', display: 'block', marginBottom: '4px', fontWeight: 600 }}>خط العرض</label>
                                        <input type="number" step="any" name="latitude" value={formData.latitude} onChange={handleChange}
                                            style={{ width: '100%', padding: '0.5rem', fontSize: '13px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface-color)', color: 'var(--text-primary)' }} />
                                    </div>
                                    <div>
                                        <label style={{ fontSize: '11px', display: 'block', marginBottom: '4px', fontWeight: 600 }}>خط الطول</label>
                                        <input type="number" step="any" name="longitude" value={formData.longitude} onChange={handleChange}
                                            style={{ width: '100%', padding: '0.5rem', fontSize: '13px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--surface-color)', color: 'var(--text-primary)' }} />
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>

                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 700, fontSize: '0.9rem' }}>الأقسام</label>
                        <div style={{ 
                            display: 'grid', 
                            gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', 
                            gap: '0.5rem', 
                            background: 'var(--bg-color)', 
                            padding: '1rem', 
                            borderRadius: '12px', 
                            border: '1px solid var(--border-color)',
                            maxHeight: '140px',
                            overflowY: 'auto'
                        }}>
                            {categories.map(cat => (
                                <label key={cat.id} style={{ 
                                    display: 'flex', 
                                    alignItems: 'center', 
                                    gap: '8px', 
                                    cursor: 'pointer', 
                                    fontSize: '13px',
                                    padding: '6px 8px',
                                    borderRadius: '8px',
                                    background: formData.categories.includes(cat.name) ? 'rgba(59, 130, 246, 0.05)' : 'transparent',
                                    transition: 'all 0.2s'
                                }}>
                                    <input 
                                        type="checkbox" 
                                        checked={formData.categories.includes(cat.name)}
                                        onChange={(e) => {
                                            const newCats = e.target.checked 
                                                ? [...formData.categories, cat.name] 
                                                : formData.categories.filter(c => c !== cat.name);
                                            if (newCats.length === 0) {
                                                toast.error("يجب اختيار قسم واحد على الأقل");
                                                return;
                                            }
                                            setFormData({ ...formData, categories: newCats });
                                        }}
                                        style={{ cursor: 'pointer', accentColor: 'var(--primary-color)', width: '16px', height: '16px' }}
                                    />
                                    {cat.name}
                                </label>
                            ))}
                        </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.9rem' }}>الحالة</label>
                            <select name="status" value={formData.status} onChange={handleChange}
                                style={{ width: '100%', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none' }}>
                                <option value="مفتوح">مفتوح</option>
                                <option value="مغلق">مغلق</option>
                                <option value="تحت الصيانة">تحت الصيانة</option>
                            </select>
                        </div>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.9rem' }}>رقم الهاتف</label>
                            <input required type="tel" name="phone" value={formData.phone} onChange={handleChange}
                                placeholder="05xxxxxxxx"
                                style={{ width: '100%', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none' }} />
                        </div>
                    </div>

                    {/* Simplified Branch Working Hours + 24 Hours Support */}
                    <div style={{ background: 'var(--bg-color)', padding: '1rem', borderRadius: '14px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <label style={{ margin: 0, fontWeight: 800, fontSize: '0.92rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                <Clock size={17} color="var(--primary-color)" /> ساعات دوام الفرع
                            </label>
                            <div className="segmented-toggle" style={{ height: '36px' }}>
                                <button
                                    type="button"
                                    className={`toggle-btn ${!isBranch24Hours(formData.workingHours) ? 'active' : ''}`}
                                    style={{ fontSize: '12px', padding: '0 10px' }}
                                    onClick={() =>
                                        setFormData(prev => ({
                                            ...prev,
                                            workingHours: {
                                                start: prev.workingHours.start === '00:00' && prev.workingHours.is24Hours ? '08:00' : prev.workingHours.start,
                                                end: prev.workingHours.end === '23:59' && prev.workingHours.is24Hours ? '22:00' : prev.workingHours.end,
                                                is24Hours: false,
                                            },
                                        }))
                                    }
                                >
                                    دوام محدد
                                </button>
                                <button
                                    type="button"
                                    className={`toggle-btn ${isBranch24Hours(formData.workingHours) ? 'active' : ''}`}
                                    style={{ fontSize: '12px', padding: '0 10px' }}
                                    onClick={() =>
                                        setFormData(prev => ({
                                            ...prev,
                                            workingHours: { start: '00:00', end: '23:59', is24Hours: true },
                                        }))
                                    }
                                >
                                    24 ساعة (24/7)
                                </button>
                            </div>
                        </div>

                        {/* Quick One-Tap Presets */}
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {SCHEDULE_PRESETS.map((preset) => {
                                const isActive = preset.is24Hours
                                    ? isBranch24Hours(formData.workingHours)
                                    : !isBranch24Hours(formData.workingHours) &&
                                      formData.workingHours.start === preset.start &&
                                      formData.workingHours.end === preset.end;
                                return (
                                    <button
                                        key={preset.label}
                                        type="button"
                                        onClick={() =>
                                            setFormData(prev => ({
                                                ...prev,
                                                workingHours: {
                                                    start: preset.start,
                                                    end: preset.end,
                                                    is24Hours: Boolean(preset.is24Hours),
                                                },
                                            }))
                                        }
                                        style={{
                                            padding: '5px 10px',
                                            borderRadius: '999px',
                                            fontSize: '11.5px',
                                            fontWeight: 800,
                                            border: `1px solid ${isActive ? 'var(--primary-color)' : 'var(--border-color)'}`,
                                            background: isActive ? 'rgba(37, 99, 235, 0.14)' : 'var(--surface-color)',
                                            color: isActive ? 'var(--primary-color)' : 'var(--text-secondary)',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        {preset.label}
                                    </button>
                                );
                            })}
                        </div>

                        {isBranch24Hours(formData.workingHours) ? (
                            <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(16, 185, 129, 0.3)', color: 'var(--success)', fontWeight: 800, fontSize: '13px', textAlign: 'center' }}>
                                ✅ هذا الفرع يعمل طوال اليوم (مفتوح 24 ساعة - 24/7)
                            </div>
                        ) : (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                                {([
                                    { key: 'start' as const, title: 'وقت الفتح (البدء)' },
                                    { key: 'end' as const, title: 'وقت الإغلاق (الانتهاء)' },
                                ]).map(({ key, title }) => {
                                    const current = formData.workingHours[key];
                                    const parts = parse24hTo12hParts(current);
                                    const applyParts = (nextHour12: number, nextMin: string, nextPeriod: 'AM' | 'PM') => {
                                        const val24 = parts12hTo24h(nextHour12, nextMin, nextPeriod);
                                        setFormData(prev => ({
                                            ...prev,
                                            workingHours: { ...prev.workingHours, [key]: val24, is24Hours: false },
                                        }));
                                    };
                                    return (
                                        <div key={key} style={{ background: 'var(--surface-color)', border: '1px solid var(--border-color)', borderRadius: '11px', padding: '10px' }}>
                                            <div style={{ fontSize: '12px', fontWeight: 800, color: 'var(--text-secondary)', marginBottom: '6px' }}>{title}</div>
                                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                                <select
                                                    value={parts.hour12}
                                                    onChange={(e) => applyParts(Number(e.target.value), parts.minute, parts.period)}
                                                    aria-label={`${title} الساعة`}
                                                    style={{ flex: 1, padding: '8px 6px', borderRadius: '9px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontWeight: 800, fontSize: '13.5px' }}
                                                >
                                                    {HOURS_12.map(h => (
                                                        <option key={h} value={h}>{h}</option>
                                                    ))}
                                                </select>
                                                <span style={{ fontWeight: 900 }}>:</span>
                                                <select
                                                    value={parts.minute}
                                                    onChange={(e) => applyParts(parts.hour12, e.target.value, parts.period)}
                                                    aria-label={`${title} الدقائق`}
                                                    style={{ flex: 1, padding: '8px 6px', borderRadius: '9px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', fontWeight: 800, fontSize: '13.5px' }}
                                                >
                                                    {QUARTER_MINUTES.map(m => (
                                                        <option key={m} value={m}>{m}</option>
                                                    ))}
                                                </select>
                                                <div style={{ display: 'flex', borderRadius: '9px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                                                    {(['AM', 'PM'] as const).map(p => (
                                                        <button
                                                            key={p}
                                                            type="button"
                                                            onClick={() => applyParts(parts.hour12, parts.minute, p)}
                                                            style={{
                                                                padding: '8px 9px',
                                                                border: 'none',
                                                                fontSize: '12px',
                                                                fontWeight: 800,
                                                                cursor: 'pointer',
                                                                background: parts.period === p ? 'var(--primary-color)' : 'var(--bg-color)',
                                                                color: parts.period === p ? '#fff' : 'var(--text-secondary)',
                                                            }}
                                                        >
                                                            {p === 'AM' ? 'ص' : 'م'}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 700, textAlign: 'center' }}>
                            المعاينة للعملاء: <strong style={{ color: 'var(--text-primary)' }}>{formatWorkingHoursLabel(formData.workingHours, 'ar')}</strong>
                        </div>
                    </div>

                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.9rem' }}>العنوان بالتفصيل</label>
                        <input required type="text" name="address" value={formData.address} onChange={handleChange}
                            placeholder="اسم الشارع، الحي، المدينة"
                            style={{ width: '100%', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none' }} />
                    </div>

                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.9rem' }}>صورة الفرع (اختياري)</label>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', padding: '0.85rem', borderRadius: '10px', border: '1px dashed var(--primary-color)', background: 'rgba(59, 130, 246, 0.05)', color: 'var(--primary-color)', flex: 1, justifyContent: 'center' }}>
                                    <ImageIcon size={20} />
                                    <span>{imageFile ? imageFile.name : (formData.imageUrl ? 'تغيير الصورة الحالية' : 'اختر صورة من جهازك')}</span>
                                    <input 
                                        type="file" 
                                        accept="image/*" 
                                        style={{ display: 'none' }} 
                                        onChange={(e) => {
                                            if (e.target.files && e.target.files[0]) {
                                                setImageFile(e.target.files[0]);
                                            }
                                        }} 
                                    />
                                </label>
                                {(imageFile || formData.imageUrl) && (
                                    <div style={{ width: '50px', height: '50px', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                                        <img 
                                            src={imageFile ? URL.createObjectURL(imageFile) : (formData.imageUrl && (formData.imageUrl.startsWith('http://') || formData.imageUrl.startsWith('https://') || formData.imageUrl.startsWith('data:image/')) ? formData.imageUrl : '')} 
                                            alt="Preview" 
                                            style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                                        />
                                    </div>
                                )}
                            </div>
                            
                            <button
                                type="button"
                                onClick={handleFetchGoogleImage}
                                disabled={isFetchingImage}
                                style={{
                                    padding: '0.75rem',
                                    background: 'var(--navy-surface)',
                                    color: 'white',
                                    border: '1px solid var(--border-color)',
                                    borderRadius: '10px',
                                    fontSize: '0.85rem',
                                    fontWeight: 700,
                                    cursor: isFetchingImage ? 'not-allowed' : 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '8px',
                                    transition: '0.3s'
                                }}
                                className="hover-scale"
                            >
                                {isFetchingImage ? <Loader2 className="animate-spin" size={16} /> : <ImageIcon size={16} />}
                                {isFetchingImage ? 'جاري جلب الصورة...' : 'جلب صورة الغلاف تلقائياً من رابط قوقل ماب'}
                            </button>
                        </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', background: 'rgba(255,255,255,0.03)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                        <div style={{ gridColumn: 'span 2' }}>
                            <h4 style={{ margin: '0 0 8px', fontSize: '0.95rem', fontWeight: 800, color: 'var(--primary-color)' }}>🔑 بيانات تسجيل الدخول للفرع</h4>
                        </div>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.85rem' }}>اسم المستخدم</label>
                            <input type="text" name="username" value={formData.username || ''} onChange={handleChange}
                                placeholder="مثال: branch_riyadh"
                                style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none', fontSize: '13px' }} />
                        </div>
                        <div>
                            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.85rem' }}>كلمة المرور</label>
                            <input type="password" name="password" value={formData.password || ''} onChange={handleChange}
                                placeholder="أدخل كلمة المرور"
                                style={{ width: '100%', padding: '0.8rem', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none', fontSize: '13px' }} />
                        </div>
                    </div>

                    <div>
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600, fontSize: '0.9rem' }}>اسم المسؤول</label>
                        <input type="text" name="managerName" value={formData.managerName || ''} onChange={handleChange}
                            placeholder="أدخل اسم المسؤول عن الفرع"
                            style={{ width: '100%', padding: '0.85rem', borderRadius: '10px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-primary)', outline: 'none' }} />
                    </div>

                    <button type="submit" disabled={isSaving} style={{
                        marginTop: '0.8rem', padding: '1.1rem', background: 'var(--grad-primary)', color: 'white',
                        border: 'none', borderRadius: '14px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.6rem', fontWeight: 800,
                        boxShadow: '0 8px 25px rgba(59, 130, 246, 0.4)', cursor: isSaving ? 'not-allowed' : 'pointer', fontSize: '1.05rem',
                        transition: 'transform 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
                        opacity: isSaving ? 0.7 : 1
                    }} className={isSaving ? '' : 'hover-scale'}>
                        {isSaving ? <Loader2 className="animate-spin" size={22} /> : <Save size={22} />} 
                        {isSaving ? 'جاري الحفظ...' : 'حفظ بيانات الفرع'}
                    </button>
                </form>
            </div>
        </div>
    );
};

export default BranchForm;

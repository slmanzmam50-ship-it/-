import React, { useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { Activity, Clock, Flame, CheckCircle2, Wrench, Building2 } from 'lucide-react';
import type { Branch, ServiceRequest } from '../types';
import { computePeakAndBranchPerformance } from '../utils/operationsMath';

interface BranchPerformanceAnalyticsProps {
    requests: ServiceRequest[];
    branches: Branch[];
}

const BranchPerformanceAnalytics: React.FC<BranchPerformanceAnalyticsProps> = ({
    requests,
    branches,
}) => {
    const [rangeFilter, setRangeFilter] = useState<'all' | '7d' | '30d'>('30d');

    const [nowMs] = useState(() => Date.now());

    const filteredRequests = useMemo(() => {
        if (rangeFilter === 'all') return requests;
        const days = rangeFilter === '7d' ? 7 : 30;
        const cutoff = nowMs - days * 24 * 60 * 60 * 1000;
        return requests.filter((r) => (r.createdAt || 0) >= cutoff);
    }, [requests, rangeFilter, nowMs]);

    const stats = useMemo(
        () => computePeakAndBranchPerformance(filteredRequests, branches),
        [filteredRequests, branches]
    );

    const activeHoursData = useMemo(
        () => stats.peakHours.filter((h) => h.hour >= 6 && h.hour <= 23),
        [stats.peakHours]
    );

    const formatDuration = (mins: number | null) => {
        if (mins === null) return '—';
        if (mins < 60) return `${mins} دقيقة`;
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        return m > 0 ? `${h} س ${m} د` : `${h} ساعة`;
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', direction: 'rtl' }}>
            {/* Header & Period Switcher */}
            <div className="admin-header-row" style={{ margin: 0 }}>
                <div>
                    <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Activity size={22} color="var(--primary-color)" />
                        مؤشرات الذروة وأداء الفروع
                    </h2>
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
                        تحليل تلقائي لضغط الفروع، ساعات الذروة، والخدمات الأكثر طلباً
                    </p>
                </div>

                <div className="segmented-toggle" style={{ height: '38px' }}>
                    {([
                        { id: '7d', label: '7 أيام' },
                        { id: '30d', label: '30 يوماً' },
                        { id: 'all', label: 'الكل' },
                    ] as const).map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            className={`toggle-btn ${rangeFilter === item.id ? 'active' : ''}`}
                            onClick={() => setRangeFilter(item.id)}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="admin-stats-grid">
                <div className="glass balance-card" style={{ background: 'var(--surface-color)', padding: '18px', borderRadius: '16px', border: '1px solid var(--border-color)' }}>
                    <div className="balance-title" style={{ color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Building2 size={15} color="var(--primary-color)" /> إجمالي الطلبات
                    </div>
                    <div className="balance-value" style={{ fontSize: '24px', fontWeight: 900, marginTop: '6px', color: 'var(--text-primary)' }}>
                        {stats.totalRequests}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        نشط حالياً: {stats.activeCount}
                    </div>
                </div>

                <div className="glass balance-card" style={{ background: 'var(--surface-color)', padding: '18px', borderRadius: '16px', border: '1px solid var(--border-color)' }}>
                    <div className="balance-title" style={{ color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <CheckCircle2 size={15} color="var(--success)" /> معدل الإنجاز
                    </div>
                    <div className="balance-value" style={{ fontSize: '24px', fontWeight: 900, marginTop: '6px', color: 'var(--success)' }}>
                        {stats.completionRate}%
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        {stats.completedCount} طلب مكتمل
                    </div>
                </div>

                <div className="glass balance-card" style={{ background: 'var(--surface-color)', padding: '18px', borderRadius: '16px', border: '1px solid var(--border-color)' }}>
                    <div className="balance-title" style={{ color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Clock size={15} color="var(--accent-orange)" /> متوسط سرعة الإنجاز
                    </div>
                    <div className="balance-value" style={{ fontSize: '22px', fontWeight: 900, marginTop: '6px', color: 'var(--accent-orange)' }}>
                        {formatDuration(stats.avgCompletionMinutes)}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        من إنشاء الطلب حتى التنفيذ
                    </div>
                </div>

                <div className="glass balance-card" style={{ background: 'var(--surface-color)', padding: '18px', borderRadius: '16px', border: '1px solid var(--border-color)' }}>
                    <div className="balance-title" style={{ color: 'var(--text-secondary)', fontSize: '12.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Flame size={15} color="var(--error)" /> ساعة الذروة
                    </div>
                    <div className="balance-value" style={{ fontSize: '22px', fontWeight: 900, marginTop: '6px', color: 'var(--text-primary)' }}>
                        {stats.peakHour ? stats.peakHour.label : '—'}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                        {stats.peakHour ? `${stats.peakHour.count} طلبات في هذه الساعة` : 'لا توجد بيانات كافية'}
                    </div>
                </div>
            </div>

            {/* Peak Hours Bar Chart */}
            <div className="glass" style={{ background: 'var(--surface-color)', padding: '18px', borderRadius: '18px', border: '1px solid var(--border-color)' }}>
                <h3 style={{ margin: '0 0 14px', fontSize: '15.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Flame size={17} color="var(--accent-orange)" /> توزيع الطلبات حسب ساعات اليوم (الذروة)
                </h3>
                <div style={{ width: '100%', height: '240px', direction: 'ltr' }}>
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={activeHoursData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.2)" />
                            <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--text-secondary)' }} />
                            <Tooltip
                                contentStyle={{
                                    background: 'var(--surface-elevated)',
                                    border: '1px solid var(--border-color)',
                                    borderRadius: '10px',
                                    color: 'var(--text-primary)',
                                    fontSize: '12.5px',
                                    direction: 'rtl',
                                }}
                                formatter={(val) => [`${val} طلب`, 'العدد']}
                            />
                            <Bar dataKey="count" fill="var(--primary-color)" radius={[6, 6, 0, 0]} />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </div>

            {/* Two Columns: Top Branches & Most Requested Services */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '16px' }}>
                {/* Branch Performance Breakdown */}
                <div className="glass" style={{ background: 'var(--surface-color)', padding: '18px', borderRadius: '18px', border: '1px solid var(--border-color)' }}>
                    <h3 style={{ margin: '0 0 14px', fontSize: '15.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Building2 size={17} color="var(--primary-color)" /> ترتيب الفروع حسب الضغط والإنجاز
                    </h3>
                    {stats.topBranches.length === 0 ? (
                        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>لا توجد طلبات منفذة في هذه الفترة.</p>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            {stats.topBranches.slice(0, 8).map((b, idx) => (
                                <div
                                    key={b.branchId}
                                    style={{
                                        padding: '11px 12px',
                                        borderRadius: '13px',
                                        background: 'var(--bg-color)',
                                        border: '1px solid var(--border-color)',
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        gap: '10px',
                                    }}
                                >
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                        <div style={{ fontWeight: 800, fontSize: '13.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {idx + 1}. {b.branchName}
                                        </div>
                                        <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '3px', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                                            <span style={{ color: 'var(--success)', fontWeight: 700 }}>مكتمل: {b.completedCount}</span>
                                            {b.transferredCount > 0 && <span>محول: {b.transferredCount}</span>}
                                            {b.rejectedCount > 0 && <span style={{ color: 'var(--error)' }}>مرفوض: {b.rejectedCount}</span>}
                                        </div>
                                    </div>
                                    <div style={{ textAlign: 'left', flexShrink: 0 }}>
                                        <div style={{ fontWeight: 900, fontSize: '14px', color: 'var(--primary-color)' }}>
                                            {b.totalHandled} طلب
                                        </div>
                                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                            ⏱ {formatDuration(b.avgMinutes)}
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Top Services */}
                <div className="glass" style={{ background: 'var(--surface-color)', padding: '18px', borderRadius: '18px', border: '1px solid var(--border-color)' }}>
                    <h3 style={{ margin: '0 0 14px', fontSize: '15.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Wrench size={17} color="var(--accent-orange)" /> الخدمات الأكثر طلباً
                    </h3>
                    {stats.topServices.length === 0 ? (
                        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>لا توجد خدمات مسجلة في هذه الفترة.</p>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            {stats.topServices.map((srv) => (
                                <div key={srv.service} style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', fontWeight: 700 }}>
                                        <span>{srv.service}</span>
                                        <span style={{ color: 'var(--primary-color)' }}>
                                            {srv.count} ({srv.percentage}%)
                                        </span>
                                    </div>
                                    <div style={{ width: '100%', height: '8px', borderRadius: '999px', background: 'var(--bg-color)', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                                        <div
                                            style={{
                                                width: `${Math.max(6, srv.percentage)}%`,
                                                height: '100%',
                                                borderRadius: '999px',
                                                background: 'var(--grad-accent)',
                                            }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default BranchPerformanceAnalytics;

import React from 'react';
import { Check, Clock, AlertTriangle, XCircle, ArrowLeftRight, Sparkles } from 'lucide-react';
import type { ServiceRequest } from '../types';

interface RequestStepTrackerProps {
    request: ServiceRequest;
    lang?: 'ar' | 'en';
    compact?: boolean;
}

const RequestStepTracker: React.FC<RequestStepTrackerProps> = ({
    request,
    lang = 'ar',
    compact = false,
}) => {
    const isAr = lang === 'ar';
    const status = request.status;

    const step2Done = status !== 'active';
    const isFinalNegative = status === 'rejected';
    const isPartial = status === 'partial';
    const isTransferred = status === 'transferred';
    const isCompleted = status === 'completed';

    const finalLabel = isAr
        ? isCompleted
            ? 'مكتمل ومستلم'
            : isTransferred
                ? 'تم التحويل'
                : isPartial
                    ? 'إنجاز جزئي'
                    : isFinalNegative
                        ? 'مرفوض'
                        : 'بانتظار التنفيذ'
        : isCompleted
            ? 'Completed'
            : isTransferred
                ? 'Transferred'
                : isPartial
                    ? 'Partial'
                    : isFinalNegative
                        ? 'Rejected'
                        : 'At Branch';

    const finalColor = isCompleted
        ? 'var(--success)'
        : isFinalNegative
            ? 'var(--error)'
            : isTransferred
                ? 'var(--primary-color)'
                : isPartial
                    ? 'var(--accent-orange)'
                    : 'var(--text-secondary)';

    const steps = [
        {
            key: 'created',
            label: isAr ? 'تم الإنشاء' : 'Created',
            done: true,
            active: false,
            color: 'var(--success)',
            icon: <Check size={12} />,
        },
        {
            key: 'enroute',
            label: isAr ? 'جاهز للمسح' : 'Ready / QR',
            done: step2Done,
            active: status === 'active',
            color: status === 'active' ? 'var(--accent-orange)' : 'var(--success)',
            icon: status === 'active' ? <Clock size={12} /> : <Check size={12} />,
        },
        {
            key: 'final',
            label: finalLabel,
            done: isCompleted,
            active: isTransferred || isPartial || isFinalNegative,
            color: finalColor,
            icon: isFinalNegative ? (
                <XCircle size={12} />
            ) : isTransferred ? (
                <ArrowLeftRight size={12} />
            ) : isPartial ? (
                <AlertTriangle size={12} />
            ) : isCompleted ? (
                <Sparkles size={12} />
            ) : (
                <Clock size={12} />
            ),
        },
    ];

    return (
        <div
            style={{
                width: '100%',
                direction: isAr ? 'rtl' : 'ltr',
                padding: compact ? '6px 0 2px' : '12px',
                borderRadius: compact ? 0 : '14px',
                background: compact ? 'transparent' : 'var(--bg-color)',
                border: compact ? 'none' : '1px solid var(--border-color)',
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                {steps.map((step, index) => {
                    const isHighlighted = step.done || step.active;
                    return (
                        <React.Fragment key={step.key}>
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: compact ? 'row' : 'column',
                                    alignItems: 'center',
                                    gap: compact ? '5px' : '5px',
                                    minWidth: 0,
                                }}
                            >
                                <span
                                    style={{
                                        width: compact ? '20px' : '26px',
                                        height: compact ? '20px' : '26px',
                                        borderRadius: '50%',
                                        background: isHighlighted ? step.color : 'rgba(148, 163, 184, 0.18)',
                                        color: isHighlighted ? '#ffffff' : 'var(--text-secondary)',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        flexShrink: 0,
                                        boxShadow: step.active ? `0 0 0 3px rgba(245, 158, 11, 0.18)` : 'none',
                                    }}
                                >
                                    {step.icon}
                                </span>
                                <span
                                    style={{
                                        fontSize: compact ? '11px' : '11.5px',
                                        fontWeight: isHighlighted ? 800 : 600,
                                        color: isHighlighted ? 'var(--text-primary)' : 'var(--text-secondary)',
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {step.label}
                                </span>
                            </div>

                            {index < steps.length - 1 && (
                                <div
                                    style={{
                                        flex: 1,
                                        height: '2px',
                                        minWidth: '12px',
                                        borderRadius: '2px',
                                        background: steps[index + 1].done || steps[index + 1].active
                                            ? steps[index + 1].color
                                            : 'var(--border-color)',
                                        opacity: 0.75,
                                    }}
                                />
                            )}
                        </React.Fragment>
                    );
                })}
            </div>

            {!compact && (request.branchName || request.rejectionReason || request.remainingServices) && (
                <div
                    style={{
                        marginTop: '10px',
                        paddingTop: '8px',
                        borderTop: '1px solid var(--border-color)',
                        fontSize: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        textAlign: isAr ? 'right' : 'left',
                    }}
                >
                    {request.branchName && (
                        <div style={{ color: 'var(--text-secondary)', fontWeight: 700 }}>
                            {isAr ? 'الفرع المنفّذ:' : 'Branch:'}{' '}
                            <span style={{ color: 'var(--primary-color)' }}>{request.branchName}</span>
                        </div>
                    )}
                    {request.status === 'rejected' && request.rejectionReason && (
                        <div style={{ color: 'var(--error)', fontWeight: 700 }}>
                            {isAr ? 'سبب الرفض:' : 'Rejection reason:'} {request.rejectionReason}
                        </div>
                    )}
                    {request.status === 'partial' && request.remainingServices && (
                        <div style={{ color: 'var(--accent-orange)', fontWeight: 700 }}>
                            {isAr ? 'الخدمات المتبقية:' : 'Remaining services:'} {request.remainingServices}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default RequestStepTracker;

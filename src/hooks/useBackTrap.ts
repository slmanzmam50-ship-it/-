import { useEffect, useRef } from 'react';

/**
 * Integrates modal/tab navigation depth with the browser History API
 * so the hardware back button closes modals/tabs step-by-step.
 */
export function useBackTrap(depth: number, onBack: () => void): void {
    const prevDepth = useRef(0);
    const isHardwareBack = useRef(false);
    const ignoreNextPop = useRef(false);
    const onBackRef = useRef(onBack);

    useEffect(() => {
        onBackRef.current = onBack;
    }, [onBack]);

    useEffect(() => {
        if (depth > prevDepth.current) {
            window.history.pushState({ trap: depth }, '');
        } else if (depth < prevDepth.current) {
            if (isHardwareBack.current) {
                isHardwareBack.current = false;
            } else if (window.history.state?.trap) {
                ignoreNextPop.current = true;
                window.history.go(depth - prevDepth.current);
            }
        }
        prevDepth.current = depth;
    }, [depth]);

    useEffect(() => {
        const handlePopState = () => {
            if (ignoreNextPop.current) {
                ignoreNextPop.current = false;
                return;
            }
            isHardwareBack.current = true;
            onBackRef.current();
        };

        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, []);
}

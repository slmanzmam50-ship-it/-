import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildLiveVoiceInstruction,
    clampSpeechRate,
} from '../src/utils/geminiLiveClient.ts';

describe('Voice & Live Speech helpers', () => {
    it('clamps speech rates safely within [0.75, 1.5]', () => {
        assert.equal(clampSpeechRate(undefined), 1);
        assert.equal(clampSpeechRate(-2), 1);
        assert.equal(clampSpeechRate(0.2), 0.75);
        assert.equal(clampSpeechRate(1.15), 1.15);
        assert.equal(clampSpeechRate(1.3), 1.3);
        assert.equal(clampSpeechRate(4), 1.5);
    });

    it('builds localized Saudi or formal Arabic voice prompts with read-only guard', () => {
        const saudiAdmin = buildLiveVoiceInstruction('شركة بالحمر: كفر 195 = 299', 'saudi_casual', false);
        assert.equal(saudiAdmin.includes('سعودية'), true);
        assert.equal(saudiAdmin.includes('الأدوات'), true);
        assert.equal(saudiAdmin.includes('بالحمر'), true);

        const formalBranch = buildLiveVoiceInstruction('كتالوج تجريبي', 'formal_clear', true);
        assert.equal(formalBranch.includes('فصحى'), true);
        assert.equal(formalBranch.includes('وضع القراءة فقط'), true);
    });
});

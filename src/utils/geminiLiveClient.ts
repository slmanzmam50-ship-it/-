export type LiveSessionState = 'connecting' | 'listening' | 'speaking' | 'muted' | 'error' | 'closed';
export type VoiceStyle = 'saudi_casual' | 'formal_clear';
export type SpeechRate = 1 | 1.15 | 1.3;

export interface LiveToolDeclaration {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
}

export interface GeminiLiveOptions {
    wsUrl: string;
    model: string;
    serverLocked?: boolean;
    catalogSnapshot: string;
    tools: LiveToolDeclaration[];
    voiceName?: string;
    voiceStyle?: VoiceStyle;
    speechRate?: number;
    readOnly?: boolean;
    onStateChange?: (state: LiveSessionState) => void;
    onAudioLevel?: (level: number) => void;
    onTranscript?: (role: 'user' | 'assistant', text: string, isFinal: boolean) => void;
    onToolCall?: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
    onError?: (message: string) => void;
}

export function clampSpeechRate(rate?: number): number {
    const num = Number(rate);
    if (!Number.isFinite(num) || num <= 0) return 1;
    return Math.min(1.5, Math.max(0.75, num));
}

export function buildLiveVoiceInstruction(
    catalogSnapshot: string,
    voiceStyle: VoiceStyle = 'saudi_casual',
    readOnly = false
): string {
    const styleLine =
        voiceStyle === 'formal_clear'
            ? 'تحدث بعربية فصحى واضحة ومباشرة وموجزة تناسب خدمة العملاء الرسمية.'
            : 'تحدث بلهجة سعودية ودّية طبيعية ومختصرة جداً تناسب أجواء الكاشير ومركز الخدمة.';
    const capabilityLine = readOnly
        ? 'أنت في وضع القراءة فقط لحساب الفرع: أجب بدقة عن الأسعار قبل الضريبة وشامل ضريبة 15%، وإذا طلب التعديل أبلغه بلطف أن التعديل متاح للإدارة فقط.'
        : 'مهمتك: الإجابة الفورية عن أسعار الزيوت والكفرات والخدمات للشركات مع ذكر السعر قبل الضريبة وشامل ضريبة 15%، وتنفيذ أي إضافة أو تعديل أو تصدير عبر الأدوات فوراً.';

    return [
        'YOU MUST SPEAK AND RESPOND UNMISTAKABLY IN NATURAL ARABIC (المساعد الصوتي الذكي لمراكز خدمة سلمان زمام الخالدي).',
        styleLine,
        capabilityLine,
        'قواعد الذكاء التلقائي واختصارات السوق:',
        '- افهم مقاسات الكفرات مثل 195/15 و195/65/15، والبطاريات مثل 60 أمبير و555 و80D 26 L، والزيوت مثل 5W30 و20W50، والمصطلحات العامية مثل سيفون (فلتر زيت) وفحمات (أقمشة) ورن فلات وبلوف وموية رديتر، مع التنبيه عند بطاريات L (يسار) أو R (يمين) لمطابقة اتجاه القطب.',
        '- إذا طلب كمية أو باقة مثل 4 كفرات مع ترصيص أو 4 علب زيت + سيفون، احسب الإجمالي بالكمية شامل 15%.',
        '- إذا اختصر المتصل اسم شركة («تايم» ← «ون تايم»، «خط الطاقة» ← «حلول خط الطاقة»، «بالحمر» ← «سالم بالحمر») أكد الاسم الكامل، وإذا أضاف شركة أو منتجاً موجوداً مسبقاً أخبره أن النظام يمنع التكرار ويحدّث السعر السابق أو يطلب التأكيد.',
        'قواعد النطق الصوتي الواضح:',
        '- انطق الأسعار والعملات بالكلام العربي السلس (مثلاً: مئتين وتسعة وتسعين ريال، وليس أرقاماً متقطعة)، واذكر بوضوح هل المبلغ شامل أم قبل الضريبة.',
        '- انطق مقاسات الكفرات ولزوجة الزيوت بوضوح متتابع مثل: مقاس مية وخمسة وتسعين على خمسة عشر، أو زيت خمسة دبليو ثلاثين.',
        '- تجنّب قراءة الرموز أو التنسيقات الكتابية مثل النجوم أو الجداول، وقدّم الخلاصة في جملتين أو ثلاث كحد أقصى.',
        '',
        '=== الكتالوج الحالي ===',
        catalogSnapshot,
    ].join('\n');
}

function floatToInt16PcmBase64(input: Float32Array, inputSampleRate: number, targetSampleRate = 16000): string {
    let samples = input;
    if (inputSampleRate !== targetSampleRate && inputSampleRate > 0) {
        const ratio = inputSampleRate / targetSampleRate;
        const newLength = Math.max(1, Math.round(input.length / ratio));
        const resampled = new Float32Array(newLength);
        for (let i = 0; i < newLength; i += 1) {
            const srcIdx = i * ratio;
            const low = Math.floor(srcIdx);
            const high = Math.min(low + 1, input.length - 1);
            const frac = srcIdx - low;
            resampled[i] = input[low] * (1 - frac) + input[high] * frac;
        }
        samples = resampled;
    }

    const int16 = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i += 1) {
        const clamped = Math.max(-1, Math.min(1, samples[i]));
        int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }

    const bytes = new Uint8Array(int16.buffer);
    let binary = '';
    const chunkSize = 0x4000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
        binary += String.fromCharCode(...sub);
    }
    return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    const sampleCount = Math.floor(bytes.byteLength / 2);
    const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
    const float32 = new Float32Array(sampleCount);
    for (let i = 0; i < sampleCount; i += 1) {
        float32[i] = view.getInt16(i * 2, true) / 32768;
    }
    return float32;
}

let sharedTtsCtx: AudioContext | null = null;
let activeTtsSource: AudioBufferSourceNode | null = null;

export function stopPcmPlayback(): void {
    if (activeTtsSource) {
        try {
            activeTtsSource.stop();
        } catch {
            // already stopped
        }
        activeTtsSource = null;
    }
}

export async function playBase64PcmAudio(
    base64Data: string,
    mimeType = 'audio/L16;codec=pcm;rate=24000',
    playbackRate = 1
): Promise<void> {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
        throw new Error('المتصفح لا يدعم تشغيل الصوت');
    }
    stopPcmPlayback();
    if (!sharedTtsCtx || sharedTtsCtx.state === 'closed') {
        sharedTtsCtx = new AudioCtx();
    }
    if (sharedTtsCtx.state === 'suspended') {
        await sharedTtsCtx.resume();
    }

    const rateMatch = String(mimeType).match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    const floatSamples = base64PcmToFloat32(base64Data);
    if (floatSamples.length === 0) return;

    const buffer = sharedTtsCtx.createBuffer(1, floatSamples.length, sampleRate || 24000);
    buffer.copyToChannel(new Float32Array(floatSamples), 0);

    await new Promise<void>((resolve) => {
        if (!sharedTtsCtx) {
            resolve();
            return;
        }
        const src = sharedTtsCtx.createBufferSource();
        src.buffer = buffer;
        src.playbackRate.value = clampSpeechRate(playbackRate);
        src.connect(sharedTtsCtx.destination);
        activeTtsSource = src;
        src.onended = () => {
            if (activeTtsSource === src) activeTtsSource = null;
            resolve();
        };
        src.start();
    });
}

export class GeminiLiveClient {
    private ws: WebSocket | null = null;
    private captureCtx: AudioContext | null = null;
    private playbackCtx: AudioContext | null = null;
    private micStream: MediaStream | null = null;
    private processor: ScriptProcessorNode | null = null;
    private micSource: MediaStreamAudioSourceNode | null = null;
    private activeSources: Set<AudioBufferSourceNode> = new Set();
    private nextPlayTime = 0;
    private muted = false;
    private speechRate = 1;
    private setupComplete = false;
    private userTranscriptBuf = '';
    private modelTranscriptBuf = '';
    private opts: GeminiLiveOptions;

    constructor(opts: GeminiLiveOptions) {
        this.opts = opts;
        this.speechRate = clampSpeechRate(opts.speechRate);
    }

    public async connect(): Promise<void> {
        this.opts.onStateChange?.('connecting');

        if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error('المتصفح لا يدعم الوصول المباشر للميكروفون.');
        }

        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
            throw new Error('المتصفح لا يدعم Web Audio API.');
        }

        // Create and resume playback context immediately inside user gesture
        this.captureCtx = new AudioCtx();
        this.playbackCtx = new AudioCtx();
        if (this.captureCtx.state === 'suspended') await this.captureCtx.resume();
        if (this.playbackCtx.state === 'suspended') await this.playbackCtx.resume();

        // Request microphone with echo cancellation so Gemini voice doesn't feed back into mic
        this.micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
                channelCount: 1,
            },
        });

        await new Promise<void>((resolve, reject) => {
            const ws = new WebSocket(this.opts.wsUrl);
            this.ws = ws;
            let settled = false;

            const timeoutId = window.setTimeout(() => {
                if (!settled) {
                    settled = true;
                    reject(new Error('انتهت مهلة الاتصال بالبث الصوتي المباشر.'));
                }
            }, 12000);

            ws.onopen = () => {
                const modelPath = this.opts.model.startsWith('models/') ? this.opts.model : `models/${this.opts.model}`;
                const setupPayload = this.opts.serverLocked
                    ? {
                          setup: {
                              model: modelPath,
                              inputAudioTranscription: {},
                              outputAudioTranscription: {},
                          },
                      }
                    : {
                          setup: {
                              model: modelPath,
                              generationConfig: {
                                  responseModalities: ['AUDIO'],
                                  speechConfig: {
                                      voiceConfig: {
                                          prebuiltVoiceConfig: {
                                              voiceName: this.opts.voiceName || 'Aoede',
                                          },
                                      },
                                  },
                              },
                              systemInstruction: {
                                  parts: [
                                      {
                                          text: buildLiveVoiceInstruction(
                                              this.opts.catalogSnapshot,
                                              this.opts.voiceStyle || 'saudi_casual',
                                              Boolean(this.opts.readOnly)
                                          ),
                                      },
                                  ],
                              },
                              tools: [{ functionDeclarations: this.opts.tools }],
                              inputAudioTranscription: {},
                              outputAudioTranscription: {},
                          },
                      };
                ws.send(JSON.stringify(setupPayload));
            };

            ws.onmessage = (event) => {
                void this.handleServerMessage(event.data, () => {
                    if (!settled) {
                        settled = true;
                        window.clearTimeout(timeoutId);
                        resolve();
                    }
                });
            };

            ws.onerror = () => {
                if (!settled) {
                    settled = true;
                    window.clearTimeout(timeoutId);
                    reject(new Error('تعذر فتح قناة الصوت المباشر مع Gemini Live.'));
                } else {
                    this.opts.onError?.('انقطع الاتصال بالصوت المباشر');
                    this.opts.onStateChange?.('error');
                }
            };

            ws.onclose = (ev) => {
                if (!settled) {
                    settled = true;
                    window.clearTimeout(timeoutId);
                    reject(new Error(ev.reason || `تم إغلاق الجلسة (${ev.code})`));
                } else {
                    this.stopAudioInternals();
                    this.opts.onStateChange?.('closed');
                }
            };
        });

        this.startMicCapture();
        this.opts.onStateChange?.(this.muted ? 'muted' : 'listening');
    }

    public setMuted(mute: boolean): void {
        this.muted = mute;
        if (mute) {
            this.opts.onAudioLevel?.(0);
            this.opts.onStateChange?.('muted');
        } else {
            this.opts.onStateChange?.(this.activeSources.size > 0 ? 'speaking' : 'listening');
        }
    }

    public setSpeechRate(rate: number): void {
        this.speechRate = clampSpeechRate(rate);
    }

    public interruptSpeech(): void {
        this.stopPlaybackQueue();
        this.flushTranscripts();
        this.opts.onStateChange?.(this.muted ? 'muted' : 'listening');
    }

    public disconnect(): void {
        this.flushTranscripts();
        if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
            try {
                this.ws.close(1000, 'User ended live session');
            } catch {
                // ignore
            }
        }
        this.ws = null;
        this.stopAudioInternals();
        this.opts.onStateChange?.('closed');
    }

    private startMicCapture(): void {
        if (!this.captureCtx || !this.micStream) return;
        this.micSource = this.captureCtx.createMediaStreamSource(this.micStream);
        // ScriptProcessorNode keeps broad compatibility across iOS Safari & Android Chrome
        this.processor = this.captureCtx.createScriptProcessor(2048, 1, 1);

        this.processor.onaudioprocess = (ev) => {
            if (!this.setupComplete || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
            const channel = ev.inputBuffer.getChannelData(0);

            if (this.muted) {
                this.opts.onAudioLevel?.(0);
                return;
            }

            let sumSq = 0;
            for (let i = 0; i < channel.length; i += 4) {
                sumSq += channel[i] * channel[i];
            }
            const rms = Math.sqrt(sumSq / Math.max(1, channel.length / 4));
            this.opts.onAudioLevel?.(Math.min(1, rms * 5));

            const pcmBase64 = floatToInt16PcmBase64(channel, this.captureCtx?.sampleRate || 48000, 16000);
            this.ws.send(JSON.stringify({
                realtimeInput: {
                    audio: {
                        mimeType: 'audio/pcm;rate=16000',
                        data: pcmBase64,
                    },
                },
            }));
        };

        // Connect through a zero-gain node so ScriptProcessor fires without local mic playback echo
        const silentGain = this.captureCtx.createGain();
        silentGain.gain.value = 0;
        this.micSource.connect(this.processor);
        this.processor.connect(silentGain);
        silentGain.connect(this.captureCtx.destination);
    }

    private async handleServerMessage(rawData: unknown, onSetupDone: () => void): Promise<void> {
        let jsonText = '';
        if (typeof rawData === 'string') {
            jsonText = rawData;
        } else if (rawData instanceof Blob) {
            jsonText = await rawData.text();
        } else {
            return;
        }

        let msg: Record<string, unknown>;
        try {
            msg = JSON.parse(jsonText) as Record<string, unknown>;
        } catch {
            return;
        }

        if ('error' in msg && msg.error) {
            const errObj = msg.error as { message?: string };
            this.opts.onError?.(errObj?.message || 'خطأ من خادم Gemini Live');
            return;
        }

        if ('setupComplete' in msg) {
            this.setupComplete = true;
            onSetupDone();
            if (this.ws?.readyState === WebSocket.OPEN) {
                this.ws.send(JSON.stringify({
                    clientContent: {
                        turns: [
                            {
                                role: 'user',
                                parts: [{ text: 'قل أهلاً باختصار جداً بالعربية إنك تسمعني وجاهز.' }],
                            },
                        ],
                        turnComplete: true,
                    },
                }));
            }
            return;
        }

        const serverContent = msg.serverContent as Record<string, unknown> | undefined;
        if (serverContent) {
            if (serverContent.interrupted) {
                this.stopPlaybackQueue();
                this.flushTranscripts();
                this.opts.onStateChange?.(this.muted ? 'muted' : 'listening');
            }

            const inTrans = serverContent.inputTranscription as { text?: string } | undefined;
            if (inTrans?.text) {
                this.userTranscriptBuf += inTrans.text;
                this.opts.onTranscript?.('user', this.userTranscriptBuf.trim(), false);
            }

            const outTrans = serverContent.outputTranscription as { text?: string } | undefined;
            if (outTrans?.text) {
                this.modelTranscriptBuf += outTrans.text;
                this.opts.onTranscript?.('assistant', this.modelTranscriptBuf.trim(), false);
            }

            const modelTurn = serverContent.modelTurn as { parts?: Array<Record<string, unknown>> } | undefined;
            if (modelTurn?.parts) {
                for (const part of modelTurn.parts) {
                    const inline = part.inlineData as { mimeType?: string; data?: string } | undefined;
                    if (inline?.data && String(inline.mimeType || '').includes('audio')) {
                        const rateMatch = String(inline.mimeType || '').match(/rate=(\d+)/);
                        const rate = rateMatch ? Number(rateMatch[1]) : 24000;
                        this.enqueueAudioChunk(inline.data, rate || 24000);
                    }
                }
            }

            if (serverContent.turnComplete) {
                this.flushTranscripts();
                if (this.activeSources.size === 0) {
                    this.opts.onStateChange?.(this.muted ? 'muted' : 'listening');
                }
            }
        }

        const toolCall = msg.toolCall as { functionCalls?: Array<{ id: string; name: string; args?: Record<string, unknown> }> } | undefined;
        if (toolCall?.functionCalls && this.ws?.readyState === WebSocket.OPEN) {
            const functionResponses = [];
            for (const call of toolCall.functionCalls) {
                let responseObj: Record<string, unknown> = { ok: true };
                if (this.opts.onToolCall) {
                    try {
                        responseObj = await this.opts.onToolCall(call.name, call.args || {});
                    } catch (err) {
                        responseObj = { error: err instanceof Error ? err.message : 'Tool error' };
                    }
                }
                functionResponses.push({
                    id: call.id,
                    name: call.name,
                    response: { result: responseObj },
                });
            }
            this.ws.send(JSON.stringify({
                toolResponse: { functionResponses },
            }));
        }
    }

    private flushTranscripts(): void {
        const u = this.userTranscriptBuf.trim();
        if (u) {
            this.opts.onTranscript?.('user', u, true);
            this.userTranscriptBuf = '';
        }
        const m = this.modelTranscriptBuf.trim();
        if (m) {
            this.opts.onTranscript?.('assistant', m, true);
            this.modelTranscriptBuf = '';
        }
    }

    private enqueueAudioChunk(base64Data: string, sampleRate: number): void {
        if (!this.playbackCtx) return;
        if (this.playbackCtx.state === 'suspended') {
            void this.playbackCtx.resume();
        }
        const floatSamples = base64PcmToFloat32(base64Data);
        if (floatSamples.length === 0) return;

        const buffer = this.playbackCtx.createBuffer(1, floatSamples.length, sampleRate);
        buffer.copyToChannel(new Float32Array(floatSamples), 0);

        const src = this.playbackCtx.createBufferSource();
        const rate = this.speechRate;
        src.buffer = buffer;
        src.playbackRate.value = rate;
        src.connect(this.playbackCtx.destination);

        const now = this.playbackCtx.currentTime;
        const startTime = Math.max(now + 0.02, this.nextPlayTime);
        this.nextPlayTime = startTime + buffer.duration / rate;

        this.activeSources.add(src);
        this.opts.onStateChange?.('speaking');

        src.onended = () => {
            this.activeSources.delete(src);
            if (this.activeSources.size === 0) {
                this.opts.onStateChange?.(this.muted ? 'muted' : 'listening');
            }
        };

        src.start(startTime);
    }

    private stopPlaybackQueue(): void {
        for (const src of this.activeSources) {
            try {
                src.stop();
            } catch {
                // already stopped
            }
        }
        this.activeSources.clear();
        if (this.playbackCtx) {
            this.nextPlayTime = this.playbackCtx.currentTime;
        }
    }

    private stopAudioInternals(): void {
        this.stopPlaybackQueue();
        try {
            this.processor?.disconnect();
            this.micSource?.disconnect();
        } catch {
            // ignore
        }
        this.processor = null;
        this.micSource = null;

        this.micStream?.getTracks().forEach((t) => t.stop());
        this.micStream = null;

        if (this.captureCtx && this.captureCtx.state !== 'closed') {
            void this.captureCtx.close().catch(() => {});
        }
        if (this.playbackCtx && this.playbackCtx.state !== 'closed') {
            void this.playbackCtx.close().catch(() => {});
        }
        this.captureCtx = null;
        this.playbackCtx = null;
    }
}

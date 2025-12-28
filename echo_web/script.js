document.addEventListener('DOMContentLoaded', () => {
    // --- Audio Context & State ---
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    const audioCtx = new AudioContext();

    let inputBuffer = null;
    let outputBuffer = null;
    let inputSource = null;
    let outputSource = null;

    // --- DOM Elements ---
    const fileInput = document.getElementById('fileInput');
    const fileLabel = document.getElementById('fileLabel');
    const generateBtn = document.getElementById('generateBtn');

    // Sliders
    const alphaSlider = document.getElementById('alphaSlider');
    const alphaVal = document.getElementById('alphaVal');
    const delaySlider = document.getElementById('delaySlider');
    const delayVal = document.getElementById('delayVal');
    const tailSlider = document.getElementById('tailSlider');
    const tailVal = document.getElementById('tailVal');

    // Actions
    const processBtn = document.getElementById('processBtn');
    const statusLabel = document.getElementById('statusLabel');
    const playInputBtn = document.getElementById('playInputBtn');
    const playOutputBtn = document.getElementById('playOutputBtn');
    const stopBtn = document.getElementById('stopBtn');
    const saveBtn = document.getElementById('saveBtn');

    // Canvas
    const inputCanvas = document.getElementById('inputCanvas');
    const outputCanvas = document.getElementById('outputCanvas');
    const inputCtx = inputCanvas.getContext('2d');
    const outputCtx = outputCanvas.getContext('2d');

    // --- Event Listeners ---
    fileInput.addEventListener('change', handleFileUpload);
    generateBtn.addEventListener('click', generateTestSignal);
    processBtn.addEventListener('click', processAudio);

    playInputBtn.addEventListener('click', () => playAudio(inputBuffer));
    playOutputBtn.addEventListener('click', () => playAudio(outputBuffer));
    stopBtn.addEventListener('click', stopAudio);
    saveBtn.addEventListener('click', saveAudio);

    // Slider Updates
    alphaSlider.addEventListener('input', (e) => alphaVal.textContent = parseFloat(e.target.value).toFixed(2));
    delaySlider.addEventListener('input', (e) => delayVal.textContent = Math.round(e.target.value) + ' ms');
    tailSlider.addEventListener('input', (e) => tailVal.textContent = parseFloat(e.target.value).toFixed(1) + ' s');

    // --- Core Functions ---

    async function handleFileUpload(e) {
        const file = e.target.files[0];
        if (!file) return;

        statusLabel.textContent = 'Loading...';
        fileLabel.textContent = file.name;

        try {
            const arrayBuffer = await file.arrayBuffer();
            const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);

            // Convert to mono for simplicity
            inputBuffer = toMono(decodedBuffer);

            drawWaveform(inputBuffer, inputCanvas, inputCtx, '#3b82f6');
            enableControls(true);
            statusLabel.textContent = 'Audio loaded successfully';
            statusLabel.style.color = '#4ade80';
        } catch (err) {
            console.error(err);
            statusLabel.textContent = 'Error loading audio';
            statusLabel.style.color = '#f87171';
        }
    }

    function generateTestSignal() {
        stopAudio();
        statusLabel.textContent = 'Generating...';

        const Fs = 44100;
        const duration = 5;
        const length = Fs * duration;

        // Create clean buffer
        const buffer = audioCtx.createBuffer(1, length, Fs);
        const data = buffer.getChannelData(0);

        // Chirp: 200Hz to 2kHz
        for (let i = 0; i < length; i++) {
            const t = i / Fs;
            const k = (2000 - 200) / duration;
            const f = 200 + k * t / 2;
            data[i] = 0.3 * Math.sin(2 * Math.PI * f * t); // Simple linear chirp implementation
        }

        // Tone bursts
        const burstTimes = [0.5, 2.0, 3.5];
        const burstDur = 0.3;

        burstTimes.forEach((bt, idx) => {
            const startSample = Math.round(bt * Fs);
            const endSample = Math.min(startSample + Math.round(burstDur * Fs), length);
            const fBurst = 400 + 200 * idx;

            for (let i = startSample; i < endSample; i++) {
                const tLocal = (i - startSample) / Fs;
                // Envelope
                const env = Math.sin(Math.PI * tLocal / burstDur);
                data[i] += 0.4 * env * Math.sin(2 * Math.PI * fBurst * tLocal);
            }
        });

        // Normalize
        normalizeBuffer(data);

        inputBuffer = buffer;
        fileLabel.textContent = `Generated Test Signal (${duration}s)`;
        drawWaveform(inputBuffer, inputCanvas, inputCtx, '#3b82f6');
        enableControls(true);
        statusLabel.textContent = 'Test signal generated';
        statusLabel.style.color = '#4ade80';
    }

    function processAudio() {
        if (!inputBuffer) return;

        statusLabel.textContent = 'Processing...';

        // Parameters
        const alpha = parseFloat(alphaSlider.value);
        const delayMs = parseFloat(delaySlider.value);
        const tailSec = parseFloat(tailSlider.value);

        const Fs = inputBuffer.sampleRate;
        const nd = Math.round((delayMs / 1000) * Fs);
        const inputData = inputBuffer.getChannelData(0);
        const N = inputData.length;
        const totalSamples = N + Math.round(tailSec * Fs);

        // Create Output Buffer
        const outBuffer = audioCtx.createBuffer(1, totalSamples, Fs);
        const outputData = outBuffer.getChannelData(0);

        // Echo Algorithm: y[n] = x[n] + alpha * y[n - nd]
        for (let n = 0; n < totalSamples; n++) {
            const x = (n < N) ? inputData[n] : 0;
            const y_prev = (n >= nd) ? outputData[n - nd] : 0;
            outputData[n] = x + alpha * y_prev;
        }

        // Normalize Output
        normalizeBuffer(outputData);

        outputBuffer = outBuffer;

        drawWaveform(outputBuffer, outputCanvas, outputCtx, '#f97316'); // Orange

        playOutputBtn.disabled = false;
        saveBtn.disabled = false;
        statusLabel.textContent = 'Processing complete!';
        statusLabel.style.color = '#4ade80';
    }

    function playAudio(buffer) {
        if (!buffer) return;
        stopAudio();

        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(audioCtx.destination);
        source.start();

        // Track current source for stopping
        if (buffer === inputBuffer) inputSource = source;
        else outputSource = source;

        source.onended = () => {
            if (buffer === inputBuffer) inputSource = null;
            else outputSource = null;
        };
    }

    function stopAudio() {
        if (inputSource) {
            try { inputSource.stop(); } catch (e) { }
            inputSource = null;
        }
        if (outputSource) {
            try { outputSource.stop(); } catch (e) { }
            outputSource = null;
        }
    }

    // --- Helpers ---

    function toMono(buffer) {
        if (buffer.numberOfChannels === 1) return buffer;

        const channels = buffer.numberOfChannels;
        const fs = buffer.sampleRate;
        const len = buffer.length;
        const monoBuffer = audioCtx.createBuffer(1, len, fs);
        const monoData = monoBuffer.getChannelData(0);

        for (let i = 0; i < len; i++) {
            let sum = 0;
            for (let c = 0; c < channels; c++) {
                sum += buffer.getChannelData(c)[i];
            }
            monoData[i] = sum / channels;
        }
        return monoBuffer;
    }

    function normalizeBuffer(data) {
        let maxVal = 0;
        for (let i = 0; i < data.length; i++) {
            if (Math.abs(data[i]) > maxVal) maxVal = Math.abs(data[i]);
        }
        if (maxVal > 0) {
            const scale = 0.95 / maxVal;
            for (let i = 0; i < data.length; i++) {
                data[i] *= scale;
            }
        }
    }

    function drawWaveform(buffer, canvas, ctx, color) {
        const data = buffer.getChannelData(0);
        const width = canvas.width = canvas.offsetWidth;
        const height = canvas.height = canvas.offsetHeight;
        const step = Math.ceil(data.length / width);
        const amp = height / 2;

        ctx.clearRect(0, 0, width, height);
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;

        for (let i = 0; i < width; i++) {
            let min = 1.0;
            let max = -1.0;
            for (let j = 0; j < step; j++) {
                const datum = data[(i * step) + j];
                if (datum < min) min = datum;
                if (datum > max) max = datum;
            }
            ctx.moveTo(i, (1 + min) * amp);
            ctx.lineTo(i, (1 + max) * amp);
        }
        ctx.stroke();
    }

    function enableControls(enabled) {
        processBtn.disabled = !enabled;
        playInputBtn.disabled = !enabled;
        stopBtn.disabled = !enabled;
    }

    // Save to WAV (Simple implementation)
    function saveAudio() {
        if (!outputBuffer) return;

        const buffer = outputBuffer;
        const wav = audioBufferToWav(buffer);
        const blob = new Blob([new DataView(wav)], { type: 'audio/wav' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        const alpha = alphaSlider.value;
        const delay = delaySlider.value;
        a.download = `echo_alp${alpha}_del${delay}ms.wav`;
        a.click();
        URL.revokeObjectURL(url);
    }

    // Minimal WAV encoder
    function audioBufferToWav(buffer) {
        const numChannels = 1; // We only support mono export here
        const sampleRate = buffer.sampleRate;
        const format = 1; // PCM
        const bitDepth = 16;

        const bytesPerSample = bitDepth / 8;
        const blockAlign = numChannels * bytesPerSample;

        const data = buffer.getChannelData(0);
        const bufferLength = data.length;
        const byteRate = sampleRate * blockAlign;
        const dataSize = bufferLength * blockAlign;

        const bufferSize = 44 + dataSize;
        const arrayBuffer = new ArrayBuffer(bufferSize);
        const view = new DataView(arrayBuffer);

        function writeString(view, offset, string) {
            for (let i = 0; i < string.length; i++) {
                view.setUint8(offset + i, string.charCodeAt(i));
            }
        }

        // RIFF chunk
        writeString(view, 0, 'RIFF');
        view.setUint32(4, 36 + dataSize, true);
        writeString(view, 8, 'WAVE');

        // fmt chunk
        writeString(view, 12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, format, true);
        view.setUint16(22, numChannels, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, byteRate, true);
        view.setUint16(32, blockAlign, true);
        view.setUint16(34, bitDepth, true);

        // data chunk
        writeString(view, 36, 'data');
        view.setUint32(40, dataSize, true);

        // PCM samples
        let offset = 44;
        for (let i = 0; i < bufferLength; i++) {
            const s = Math.max(-1, Math.min(1, data[i]));
            view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
            offset += 2;
        }

        return arrayBuffer;
    }
});

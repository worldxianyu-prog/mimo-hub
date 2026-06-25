let currentConvId = null;
let chatHistory = [];
let chatAttachImage = null;
let chatAttachAudio = null;
let isRecording = false;
let recognition = null;

// ── Plus menu ──
function togglePlusMenu() {
    const menu = document.getElementById('plusMenu');
    menu.style.display = menu.style.display === 'none' ? 'flex' : 'none';
}

document.addEventListener('click', (e) => {
    const menu = document.getElementById('plusMenu');
    const btn = document.getElementById('plusBtn');
    if (menu && !menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
        menu.style.display = 'none';
    }
});

// ── Mic real-time speech-to-text via MiMo ASR ──
let micStream = null;
let micRecorder = null;
let micChunks = [];
let micTimer = null;
let micRecordTimer = null;
let micChunkPending = null;

function toggleMic() {
    console.log('toggleMic called, isRecording:', isRecording);
    if (isRecording) {
        stopMic();
        return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        alert('浏览器不支持录音');
        return;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
        console.log('mic stream acquired');
        micStream = stream;
        startMicSegment();
        isRecording = true;
        updateMicUI(true);
    }).catch(err => {
        console.error('mic error:', err);
        alert('无法访问麦克风: ' + err.message);
    });
}

function startMicSegment() {
    micChunks = [];
    micRecorder = new MediaRecorder(micStream);
    micRecorder.ondataavailable = (e) => { if (e.data.size > 0) micChunks.push(e.data); };
    micRecorder.onstop = () => { processMicChunk(); };
    micRecorder.start();
    micRecordTimer = setTimeout(() => {
        if (micRecorder && micRecorder.state !== 'inactive') micRecorder.stop();
        if (isRecording) startMicSegment();
        }, 3000);
}

function stopMic() {
    isRecording = false;
    updateMicUI(false);
    if (micRecordTimer) { clearTimeout(micRecordTimer); micRecordTimer = null; }
    if (micRecorder && micRecorder.state !== 'inactive') {
        micRecorder.stop();
    }
    if (micStream) { micStream.getTracks().forEach(t => t.stop()); micStream = null; }
}

function waitForMicDone() {
    if (micChunkPending) return micChunkPending;
    return Promise.resolve();
}

async function processMicChunk() {
    if (micChunks.length === 0) return;
    const blob = new Blob(micChunks, { type: 'audio/webm' });
    micChunks = [];
    if (blob.size < 1000) return;
    micChunkPending = (async () => {
        try {
            const wavBlob = await webmToWav(blob);
            const fd = new FormData();
            fd.append('audio', wavBlob, 'chunk.wav');
            const resp = await fetch('/api/asr', { method: 'POST', body: fd });
            if (!resp.ok) return;
            const data = await resp.json();
            if (data.text && data.text.trim()) {
                const el = document.getElementById('chatInput');
                el.value += data.text;
                autoResize(el);
            }
        } catch (e) {}
    })();
    await micChunkPending;
    micChunkPending = null;
}

async function webmToWav(blob) {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const buf = await blob.arrayBuffer();
    const audio = await ctx.decodeAudioData(buf);
    const ch = audio.numberOfChannels;
    const sr = audio.sampleRate;
    const len = audio.length;
    const ba = ch * 2;
    const ds = len * ba;
    const ab = new ArrayBuffer(44 + ds);
    const v = new DataView(ab);
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); v.setUint32(4, 36 + ds, true); ws(8, 'WAVE'); ws(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * ba, true); v.setUint16(32, ba, true);
    v.setUint16(34, 16, true); ws(36, 'data'); v.setUint32(40, ds, true);
    const channels = [];
    for (let i = 0; i < ch; i++) channels.push(audio.getChannelData(i));
    let off = 44;
    for (let i = 0; i < len; i++) {
        for (let c = 0; c < ch; c++) {
            const s = Math.max(-1, Math.min(1, channels[c][i]));
            v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
            off += 2;
        }
    }
    ctx.close();
    return new Blob([ab], { type: 'audio/wav' });
}

function updateMicUI(recording) {
    const btn = document.getElementById('micBtn');
    if (recording) {
        btn.classList.add('recording');
        btn.title = '点击停止录音';
    } else {
        btn.classList.remove('recording');
        btn.title = '点击录音';
    }
}

// ── Tab switching ──
document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById('panel-' + tab.dataset.tab).classList.add('active');
    });
});

document.getElementById('designSpeed')?.addEventListener('input', (e) => {
    document.getElementById('speedValue').textContent = e.target.value + 'x';
});

document.getElementById('visionFile')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = (ev) => {
            const preview = document.getElementById('visionPreview');
            preview.src = ev.target.result;
            preview.hidden = false;
        };
        reader.readAsDataURL(file);
    }
});

document.getElementById('asrFile')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
        const preview = document.getElementById('asrAudioPreview');
        preview.src = URL.createObjectURL(file);
        preview.hidden = false;
    }
});

// ── Chat attachment handlers ──
document.getElementById('chatImageFile')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    chatAttachImage = file;
    chatAttachAudio = null;
    const extra = document.getElementById('chatExtra');
    extra.style.display = 'flex';
    document.getElementById('chatFileName').textContent = '📷 ' + file.name;
    const preview = document.getElementById('chatImagePreview');
    preview.src = URL.createObjectURL(file);
    preview.style.display = 'block';
    e.target.value = '';
});

document.getElementById('chatAudioFile')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    chatAttachAudio = file;
    chatAttachImage = null;
    const extra = document.getElementById('chatExtra');
    extra.style.display = 'flex';
    document.getElementById('chatFileName').textContent = '🎤 ' + file.name;
    document.getElementById('chatImagePreview').style.display = 'none';
    e.target.value = '';
});

function clearChatAttachment() {
    chatAttachImage = null;
    chatAttachAudio = null;
    const extra = document.getElementById('chatExtra');
    extra.style.display = 'none';
    document.getElementById('chatImagePreview').style.display = 'none';
}

function showLoading(text) {
    const el = document.getElementById('loading');
    el.classList.add('active');
    if (text) el.querySelector('span').textContent = text;
}
function hideLoading() { document.getElementById('loading').classList.remove('active'); }

function addMessage(role, content) {
    const div = document.createElement('div');
    div.className = 'message ' + role;
    div.textContent = content;
    document.getElementById('chatMessages').appendChild(div);
    div.scrollIntoView({ behavior: 'smooth' });
}

function addImageMessage(role, imgSrc, text) {
    const div = document.createElement('div');
    div.className = 'message ' + role;
    const img = document.createElement('img');
    img.src = imgSrc;
    img.className = 'msg-img';
    div.appendChild(img);
    if (text) {
        const p = document.createElement('div');
        p.textContent = text;
        div.appendChild(p);
    }
    document.getElementById('chatMessages').appendChild(div);
    div.scrollIntoView({ behavior: 'smooth' });
}

// ── Sidebar ──
function toggleSidebar() {
    document.getElementById('sidebar').classList.toggle('collapsed');
}

async function loadConversations() {
    const resp = await fetch('/api/conversations');
    const list = await resp.json();
    const el = document.getElementById('convList');
    el.innerHTML = '';
    list.forEach(c => {
        const item = document.createElement('div');
        item.className = 'conv-item' + (c.id === currentConvId ? ' active' : '');
        item.innerHTML = `<span class="conv-title">${esc(c.title)}</span><button class="conv-del" data-id="${c.id}">×</button>`;
        item.querySelector('.conv-title').onclick = () => switchConversation(c.id);
        item.querySelector('.conv-del').onclick = (e) => {
            e.stopPropagation();
            deleteConversation(c.id);
        };
        el.appendChild(item);
    });
}

function esc(s) {
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
}

async function newConversation() {
    const resp = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '新对话' })
    });
    const conv = await resp.json();
    currentConvId = conv.id;
    chatHistory = [];
    document.getElementById('chatMessages').innerHTML =
        '<div class="message system">你好！我是 MiMo AI 助手。你可以输入文字、上传图片分析、或上传音频识别。</div>';
    await loadConversations();
}

async function switchConversation(cid) {
    currentConvId = cid;
    clearChatAttachment();
    const resp = await fetch('/api/conversations/' + cid);
    const data = await resp.json();
    chatHistory = data.messages || [];
    const box = document.getElementById('chatMessages');
    box.innerHTML = '';
    chatHistory.forEach(m => {
        const div = document.createElement('div');
        div.className = 'message ' + m.role;
        if (m.image) {
            const img = document.createElement('img');
            img.src = m.image;
            img.className = 'msg-img';
            div.appendChild(img);
        }
        const p = document.createElement('div');
        p.textContent = m.content;
        div.appendChild(p);
        box.appendChild(div);
    });
    box.scrollTop = box.scrollHeight;
    await loadConversations();
}

async function deleteConversation(cid) {
    await fetch('/api/conversations/' + cid, { method: 'DELETE' });
    if (cid === currentConvId) {
        currentConvId = null;
        chatHistory = [];
        document.getElementById('chatMessages').innerHTML =
            '<div class="message system">你好！我是 MiMo AI 助手。你可以输入文字、上传图片分析、或上传音频识别。</div>';
    }
    await loadConversations();
}

async function saveConversation() {
    if (!currentConvId) return;
    const firstUser = chatHistory.find(m => m.role === 'user');
    const title = firstUser ? firstUser.content.slice(0, 30) : '新对话';
    await fetch('/api/conversations/' + currentConvId, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, messages: chatHistory })
    });
    await loadConversations();
}

// ── Chat with streaming typewriter ──
async function sendChat() {
    if (isRecording) {
        stopMic();
        await waitForMicDone();
    }
    const input = document.getElementById('chatInput');
    const text = input.value.trim();
    const hasImage = !!chatAttachImage;
    const hasAudio = !!chatAttachAudio;

    if (!text && !hasImage && !hasAudio) return;
    if (!currentConvId) await newConversation();

    input.value = '';

    // Image + question → show thumbnail + question in chat, send combined text
    if (hasImage) {
        const imgObj = chatAttachImage;
        clearChatAttachment();
        showLoading('分析图片中...');
        const formData = new FormData();
        formData.append('image', imgObj);
        formData.append('question', text || '描述这张图片');
        try {
            const resp = await fetch('/api/vision', { method: 'POST', body: formData });
            const data = await resp.json();
            hideLoading();
            const q = text || '描述这张图片';
            const answer = data.choices?.[0]?.message?.content || '分析失败';
            addImageMessage('user', URL.createObjectURL(imgObj), q);
            addMessage('assistant', answer);
            chatHistory.push({ role: 'user', content: `用户发送了一张图片并问：${q}` });
            chatHistory.push({ role: 'assistant', content: answer });
            await saveConversation();
        } catch (err) {
            hideLoading();
            addImageMessage('user', URL.createObjectURL(imgObj), text || '描述这张图片');
            addMessage('assistant', '图片分析出错: ' + err.message);
        }
        return;
    }

    // Audio → transcribe, then send as text message
    if (hasAudio) {
        const audioObj = chatAttachAudio;
        clearChatAttachment();
        showLoading('识别语音中...');
        const formData = new FormData();
        formData.append('audio', audioObj);
        try {
            const resp = await fetch('/api/asr', { method: 'POST', body: formData });
            const data = await resp.json();
            hideLoading();
            const transcribed = data.text || '识别失败';
            addMessage('user', '🎤 ' + transcribed);
            chatHistory.push({ role: 'user', content: transcribed });
        } catch (err) {
            hideLoading();
            addMessage('user', '🎤 (识别出错)');
            chatHistory.push({ role: 'user', content: '语音识别出错' });
        }
        // Fall through to stream AI reply below
    }

    // Plain text
    if (!hasAudio && text) {
        addMessage('user', text);
        chatHistory.push({ role: 'user', content: text });
    }

    // Stream AI reply
    const bubble = document.createElement('div');
    bubble.className = 'message assistant';
    bubble.textContent = '...';
    document.getElementById('chatMessages').appendChild(bubble);
    bubble.scrollIntoView({ behavior: 'smooth' });

    try {
        const resp = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ messages: chatHistory, stream: true })
        });

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let full = '';
        let buf = '';

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();
            for (const line of lines) {
                if (!line.startsWith('data: ')) continue;
                const payload = line.slice(6).trim();
                if (payload === '[DONE]') break;
                try {
                    const chunk = JSON.parse(payload);
                    const delta = chunk.choices?.[0]?.delta?.content;
                    if (delta) {
                        full += delta;
                        bubble.textContent = full;
                        bubble.scrollIntoView({ behavior: 'smooth' });
                    }
                } catch (e) {}
            }
        }

        if (!full) bubble.textContent = '(空回复)';
        chatHistory.push({ role: 'assistant', content: full });
        await saveConversation();
    } catch (err) {
        bubble.textContent = '错误: ' + err.message;
    }
}

document.getElementById('chatInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendChat();
    }
});

document.getElementById('chatInput')?.addEventListener('input', function() {
    this.style.height = 'auto';
    this.style.height = Math.min(this.scrollHeight, 156) + 'px';
});

function autoResize(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 156) + 'px';
}

// ── Vision (standalone) ──
async function analyzeImage() {
    const file = document.getElementById('visionFile').files[0];
    const question = document.getElementById('visionQuestion').value.trim() || '描述这张图片';
    if (!file) { alert('请先上传图片'); return; }

    showLoading('分析图片中...');
    const formData = new FormData();
    formData.append('image', file);
    formData.append('question', question);

    try {
        const resp = await fetch('/api/vision', { method: 'POST', body: formData });
        const data = await resp.json();
        hideLoading();

        if (data.choices && data.choices[0]) {
            document.getElementById('visionResult').textContent = data.choices[0].message.content;
        } else {
            document.getElementById('visionResult').textContent = '错误: ' + (data.error?.message || JSON.stringify(data).slice(0, 300));
        }
    } catch (err) {
        hideLoading();
        document.getElementById('visionResult').textContent = '错误: ' + err.message;
    }
}

// ── TTS ──
async function generateTTS() {
    const text = document.getElementById('ttsText').value.trim();
    const model = document.getElementById('ttsModel').value;
    if (!text) { alert('请输入文字'); return; }

    showLoading('合成语音中...');
    try {
        const resp = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, model })
        });
        const data = await resp.json();
        hideLoading();

        if (data.audio) {
            const audio = document.getElementById('ttsAudio');
            audio.src = 'data:' + data.content_type + ';base64,' + data.audio;
            document.getElementById('ttsPlayer').hidden = false;
        } else {
            alert('生成失败: ' + (data.error?.message || '未知错误'));
        }
    } catch (err) {
        hideLoading();
        alert('错误: ' + err.message);
    }
}

// ── ASR (standalone) ──
async function transcribeAudio() {
    const file = document.getElementById('asrFile').files[0];
    if (!file) { alert('请先上传音频文件'); return; }

    showLoading('识别语音中...');
    const formData = new FormData();
    formData.append('audio', file);

    try {
        const resp = await fetch('/api/asr', { method: 'POST', body: formData });
        const data = await resp.json();
        hideLoading();

        if (data.text) {
            document.getElementById('asrResult').textContent = data.text;
        } else {
            document.getElementById('asrResult').textContent = '结果: ' + JSON.stringify(data).slice(0, 500);
        }
    } catch (err) {
        hideLoading();
        document.getElementById('asrResult').textContent = '错误: ' + err.message;
    }
}

// ── Voice Clone ──
async function voiceClone() {
    const refFile = document.getElementById('cloneRefAudio').files[0];
    const text = document.getElementById('cloneText').value.trim();
    if (!refFile || !text) { alert('请上传参考音频并输入文字'); return; }

    showLoading('克隆语音中...');
    const formData = new FormData();
    formData.append('reference_audio', refFile);
    formData.append('text', text);

    try {
        const resp = await fetch('/api/voice-clone', { method: 'POST', body: formData });
        const data = await resp.json();
        hideLoading();

        if (data.audio) {
            const audio = document.getElementById('cloneAudio');
            audio.src = 'data:' + data.content_type + ';base64,' + data.audio;
            document.getElementById('clonePlayer').hidden = false;
        } else {
            alert('生成失败: ' + (data.error?.message || '未知错误'));
        }
    } catch (err) {
        hideLoading();
        alert('错误: ' + err.message);
    }
}

// ── Voice Design ──
async function voiceDesign() {
    const text = document.getElementById('designText').value.trim();
    const gender = document.getElementById('designGender').value;
    const age = document.getElementById('designAge').value;
    const emotion = document.getElementById('designEmotion').value;
    const speed = document.getElementById('designSpeed').value;
    if (!text) { alert('请输入文字'); return; }

    showLoading('设计语音中...');
    try {
        const resp = await fetch('/api/voice-design', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                text,
                voice_params: { gender, age, emotion, speed: parseFloat(speed) }
            })
        });
        const data = await resp.json();
        hideLoading();

        if (data.audio) {
            const audio = document.getElementById('designAudio');
            audio.src = 'data:' + data.content_type + ';base64,' + data.audio;
            document.getElementById('designPlayer').hidden = false;
        } else {
            alert('生成失败: ' + (data.error?.message || '未知错误'));
        }
    } catch (err) {
        hideLoading();
        alert('错误: ' + err.message);
    }
}

function downloadAudio(audioId, filename) {
    const audio = document.getElementById(audioId);
    if (!audio.src) return;
    const a = document.createElement('a');
    a.href = audio.src;
    a.download = filename;
    a.click();
}

// ── Init ──
loadConversations();

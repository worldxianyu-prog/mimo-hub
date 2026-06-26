import os
import uuid
import base64
import json
import time
import requests
from flask import Flask, render_template, request, jsonify, Response, send_from_directory
from config import MIMO_API_BASE, MIMO_API_KEY, MODELS, MAX_CONTENT_LENGTH, SECRET_KEY

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
app = Flask(__name__, static_folder=os.path.join(BASE_DIR, 'static'), template_folder=os.path.join(BASE_DIR, 'templates'))
app.config['MAX_CONTENT_LENGTH'] = MAX_CONTENT_LENGTH
app.secret_key = SECRET_KEY

DATA_DIR = os.path.join(BASE_DIR, 'data')
if not os.access(BASE_DIR, os.W_OK):
    DATA_DIR = '/tmp/mimo_data'
os.makedirs(DATA_DIR, exist_ok=True)

HEADERS = {
    "Authorization": f"Bearer {MIMO_API_KEY}",
    "Content-Type": "application/json"
}


@app.after_request
def add_no_cache(response):
    response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    return response


@app.route('/')
def index():
    return render_template('index.html')


# ── Conversation CRUD ──

def _conv_path(cid):
    return os.path.join(DATA_DIR, f'{cid}.json')


def _load_conv(cid):
    p = _conv_path(cid)
    if os.path.exists(p):
        with open(p, 'r', encoding='utf-8') as f:
            return json.load(f)
    return None


def _save_conv(cid, data):
    with open(_conv_path(cid), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


@app.route('/api/conversations', methods=['GET'])
def list_conversations():
    convs = []
    for fname in os.listdir(DATA_DIR):
        if fname.endswith('.json'):
            cid = fname[:-5]
            with open(os.path.join(DATA_DIR, fname), 'r', encoding='utf-8') as f:
                data = json.load(f)
            convs.append({
                'id': cid,
                'title': data.get('title', '新对话'),
                'updated_at': data.get('updated_at', 0)
            })
    convs.sort(key=lambda x: x['updated_at'], reverse=True)
    return jsonify(convs)


@app.route('/api/conversations', methods=['POST'])
def create_conversation():
    cid = uuid.uuid4().hex[:12]
    data = {
        'title': request.json.get('title', '新对话'),
        'messages': [],
        'created_at': time.time(),
        'updated_at': time.time()
    }
    _save_conv(cid, data)
    return jsonify({'id': cid, 'title': data['title']})


@app.route('/api/conversations/<cid>', methods=['GET'])
def get_conversation(cid):
    data = _load_conv(cid)
    if not data:
        return jsonify({'error': 'not found'}), 404
    return jsonify(data)


@app.route('/api/conversations/<cid>', methods=['PUT'])
def update_conversation(cid):
    data = _load_conv(cid)
    if not data:
        return jsonify({'error': 'not found'}), 404
    updates = request.json
    if 'title' in updates:
        data['title'] = updates['title']
    if 'messages' in updates:
        data['messages'] = updates['messages']
    data['updated_at'] = time.time()
    _save_conv(cid, data)
    return jsonify({'ok': True})


@app.route('/api/conversations/<cid>', methods=['DELETE'])
def delete_conversation(cid):
    p = _conv_path(cid)
    if os.path.exists(p):
        os.remove(p)
    return jsonify({'ok': True})


# ── Chat ──

@app.route('/api/chat', methods=['POST'])
def chat():
    data = request.json
    messages = data.get('messages', [])
    model = data.get('model', MODELS['chat'])
    stream = data.get('stream', False)

    payload = {
        "model": model,
        "messages": messages,
        "stream": stream
    }

    if stream:
        def generate():
            resp = requests.post(
                f"{MIMO_API_BASE}/chat/completions",
                headers=HEADERS,
                json=payload,
                stream=True,
                timeout=120
            )
            for line in resp.iter_lines():
                if line:
                    decoded = line.decode('utf-8')
                    if decoded.startswith('data: '):
                        yield f"{decoded}\n\n"
                        if decoded.strip() == 'data: [DONE]':
                            break
        return Response(generate(), content_type='text/event-stream')
    else:
        resp = requests.post(
            f"{MIMO_API_BASE}/chat/completions",
            headers=HEADERS,
            json=payload,
            timeout=120
        )
        result = resp.json()
        if 'choices' in result and result['choices']:
            msg = result['choices'][0].get('message', {})
            msg.pop('reasoning_content', None)
        return jsonify(result)


@app.route('/api/vision', methods=['POST'])
def vision():
    image_file = request.files.get('image')
    question = request.form.get('question', '描述这张图片')

    if not image_file:
        return jsonify({"error": "请上传图片"}), 400

    img_base64 = base64.b64encode(image_file.read()).decode('utf-8')
    mime_type = image_file.content_type or 'image/jpeg'

    payload = {
        "model": MODELS['omni'],
        "messages": [{
            "role": "user",
            "content": [
                {"type": "text", "text": question},
                {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{img_base64}"}}
            ]
        }]
    }

    resp = requests.post(
        f"{MIMO_API_BASE}/chat/completions",
        headers=HEADERS,
        json=payload,
        timeout=120
    )
    return jsonify(resp.json())


@app.route('/api/tts', methods=['POST'])
def tts():
    data = request.json
    text = data.get('text', '')
    model = data.get('model', MODELS['tts'])

    if not text:
        return jsonify({"error": "请输入文字"}), 400

    payload = {
        "model": model,
        "messages": [
            {"role": "user", "content": "朗读以下文字"},
            {"role": "assistant", "content": text}
        ]
    }

    resp = requests.post(
        f"{MIMO_API_BASE}/chat/completions",
        headers=HEADERS,
        json=payload,
        timeout=120
    )

    result = resp.json()
    if 'choices' in result and result['choices']:
        audio_data = result['choices'][0].get('message', {}).get('audio', {})
        if audio_data and audio_data.get('data'):
            return jsonify({
                "audio": audio_data['data'],
                "content_type": "audio/wav"
            })
    return jsonify({"error": result.get('error', '生成失败')}), 400


@app.route('/api/asr', methods=['POST'])
def asr():
    audio_file = request.files.get('audio')
    if not audio_file:
        return jsonify({"error": "请上传音频文件"}), 400

    audio_base64 = base64.b64encode(audio_file.read()).decode('utf-8')
    ct = audio_file.content_type or ''
    fmt = 'wav'
    if 'webm' in ct: fmt = 'webm'
    elif 'ogg' in ct: fmt = 'ogg'
    elif 'mp3' in ct or 'mpeg' in ct: fmt = 'mp3'
    elif 'wav' in ct: fmt = 'wav'

    payload = {
        "model": MODELS['asr'],
        "messages": [{
            "role": "user",
            "content": [
                {"type": "input_audio", "input_audio": {
                    "data": audio_base64,
                    "format": fmt
                }}
            ]
        }]
    }

    resp = requests.post(
        f"{MIMO_API_BASE}/chat/completions",
        headers=HEADERS,
        json=payload,
        timeout=120
    )

    result = resp.json()
    if 'choices' in result and result['choices']:
        text = result['choices'][0].get('message', {}).get('content', '')
        return jsonify({"text": text})
    return jsonify({"error": result.get('error', '识别失败')}), 400


@app.route('/api/voice-clone', methods=['POST'])
def voice_clone():
    ref_audio = request.files.get('reference_audio')
    text = request.form.get('text', '')

    if not ref_audio or not text:
        return jsonify({"error": "请上传参考音频并输入文字"}), 400

    ref_base64 = base64.b64encode(ref_audio.read()).decode('utf-8')

    payload = {
        "model": MODELS['voice_clone'],
        "messages": [
            {"role": "user", "content": "请用这个声音朗读以下文字"},
            {"role": "assistant", "content": text, "audio": {"data": ref_base64}}
        ]
    }

    resp = requests.post(
        f"{MIMO_API_BASE}/chat/completions",
        headers=HEADERS,
        json=payload,
        timeout=120
    )

    result = resp.json()
    if 'choices' in result and result['choices']:
        audio_data = result['choices'][0].get('message', {}).get('audio', {})
        if audio_data and audio_data.get('data'):
            return jsonify({
                "audio": audio_data['data'],
                "content_type": "audio/wav"
            })
    return jsonify({"error": result.get('error', '克隆失败')}), 400


@app.route('/api/voice-design', methods=['POST'])
def voice_design():
    data = request.json
    text = data.get('text', '')
    voice_params = data.get('voice_params', {})

    if not text:
        return jsonify({"error": "请输入文字"}), 400

    gender = voice_params.get('gender', 'female')
    age = voice_params.get('age', 'young')
    emotion = voice_params.get('emotion', 'neutral')
    speed = voice_params.get('speed', 1.0)

    gender_cn = '男声' if gender == 'male' else '女声'
    age_cn = {'young': '年轻', 'middle': '中年', 'old': '老年'}.get(age, '年轻')
    emotion_cn = {'neutral': '中性', 'happy': '开心', 'sad': '悲伤', 'angry': '愤怒', 'gentle': '温柔'}.get(emotion, '中性')

    prompt = f"设计一个{age_cn}的{gender_cn}声音，情感为{emotion_cn}，语速{speed}倍，朗读：{text}"

    payload = {
        "model": MODELS['voice_design'],
        "messages": [{"role": "user", "content": prompt}]
    }

    resp = requests.post(
        f"{MIMO_API_BASE}/chat/completions",
        headers=HEADERS,
        json=payload,
        timeout=120
    )

    result = resp.json()
    if 'choices' in result and result['choices']:
        audio_data = result['choices'][0].get('message', {}).get('audio', {})
        if audio_data and audio_data.get('data'):
            return jsonify({
                "audio": audio_data['data'],
                "content_type": "audio/wav"
            })
    return jsonify({"error": result.get('error', '设计失败')}), 400


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=False)

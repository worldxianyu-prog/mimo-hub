import os

MIMO_API_BASE = os.environ.get("MIMO_API_BASE", "https://token-plan-cn.xiaomimimo.com/v1")
MIMO_API_KEY = os.environ.get("MIMO_API_KEY", "tp-cp17piw7me2axwsqff0upe70zaokl45x9d26z1uh3ue7ndi4")

MODELS = {
    "chat": "mimo-v2.5-pro",
    "chat_basic": "mimo-v2.5",
    "chat_pro": "mimo-v2-pro",
    "omni": "mimo-v2-omni",
    "tts": "mimo-v2.5-tts",
    "tts_v2": "mimo-v2-tts",
    "asr": "mimo-v2.5-asr",
    "voice_clone": "mimo-v2.5-tts-voiceclone",
    "voice_design": "mimo-v2.5-tts-voicedesign",
}

MAX_CONTENT_LENGTH = 50 * 1024 * 1024
SECRET_KEY = os.urandom(24).hex()

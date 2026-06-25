## MiMo Model Hub

基于小米 MiMo 全系列大模型的 Web 应用，集成对话、图像分析、语音合成、语音识别、语音克隆、语音设计等功能。

## 功能

| 功能 | 模型 | 说明 |
|------|------|------|
| AI 对话 | mimo-v2.5-pro | 流式打字机效果，多轮对话 |
| 图像分析 | mimo-v2-omni | 上传图片 + 问题，AI 分析 |
| 语音合成 | mimo-v2.5-tts | 输入文字生成语音 |
| 语音识别 | mimo-v2.5-asr | 上传音频或麦克风实时转写 |
| 语音克隆 | mimo-v2.5-tts-voiceclone | 用参考音频的声音朗读文字 |
| 语音设计 | mimo-v2.5-tts-voicedesign | 自定义音色参数生成语音 |

## 技术栈

- 后端：Python + Flask
- 前端：HTML + CSS + JavaScript
- API：MiMo Platform（OpenAI 兼容格式）

## 快速开始

```bash
# 安装依赖
pip install flask requests

# 启动服务
python3 app.py

# 访问
# http://localhost:5000
```

## 配置

编辑 `config.py`，填入你的 API Key：

```python
MIMO_API_BASE = "https://token-plan-cn.xiaomimimo.com/v1"
MIMO_API_KEY = "your-api-key-here"
```

## 项目结构

```
mimo-hub/
├── app.py              # Flask 后端
├── config.py           # API 配置
├── requirements.txt    # Python 依赖
├── data/               # 对话记录存储
├── static/
│   ├── css/style.css   # 样式
│   └── js/app.js       # 前端逻辑
└── templates/
    └── index.html      # 主页面
```

## 注意事项

- 语音识别实时转写需要在 WSL 外的浏览器中使用（或支持 getUserMedia 的环境）
- 图片分析在对话中会自动调用 vision API
- 所有对话记录持久化存储在 `data/` 目录

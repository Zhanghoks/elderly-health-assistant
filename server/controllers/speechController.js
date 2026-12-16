const { synthesizeSpeech, synthesizeSpeechStream } = require('../services/neuralSpeechService');
const { recognizeAudio } = require('../services/speechRecognitionService');
const { getSpeechCapabilities } = require('../config/speech');

exports.capabilities = (req, res) => {
  return res.json({ success: true, data: getSpeechCapabilities() });
};

exports.recognize = async (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      return res.status(415).json({
        success: false,
        message: '请上传 WAV 音频',
        error_code: 'INVALID_AUDIO_FORMAT'
      });
    }
    const result = await recognizeAudio(req.body);
    return res.json({
      success: true,
      data: {
        text: result.text,
        provider: result.provider,
        engine: result.engine,
        durationSeconds: Math.round(result.wavInfo.durationSeconds * 100) / 100,
        requestId: result.requestId
      }
    });
  } catch (error) {
    const status = error.statusCode || 502;
    if (status >= 500) console.warn('官方语音识别失败:', error.code || error.message);
    return res.status(status).json({
      success: false,
      message: error.statusCode ? error.message : '官方语音识别暂时不可用，请使用浏览器语音或文字输入',
      error_code: error.code || 'ASR_PROVIDER_UNAVAILABLE'
    });
  }
};

function sendAudio(res, audio, voice, cached, streamed) {
  res.set({
    'Content-Type': 'audio/mpeg',
    'Content-Length': audio.length,
    'Cache-Control': 'private, max-age=3600',
    'X-Speech-Provider': 'edge-neural',
    'X-Speech-Voice': voice,
    'X-Speech-Cache': cached ? 'hit' : 'miss',
    'X-Speech-Stream': streamed ? '1' : '0'
  });
  return res.status(200).send(audio);
}

function speechError(res, error) {
  if (!error.status || error.status >= 500) {
    console.warn('神经网络语音合成失败:', error.message);
  }
  if (res.headersSent) {
    res.destroy();
    return;
  }
  return res.status(error.status || 502).json({
    success: false,
    message: error.status ? error.message : '自然语音暂时不可用，请使用系统语音',
    error_code: error.status ? 'INVALID_SPEECH_TEXT' : 'NEURAL_TTS_UNAVAILABLE'
  });
}

exports.synthesize = async (req, res) => {
  const wantsStream = req.body?.stream === true;
  if (!wantsStream) {
    try {
      const { audio, cached, voice } = await synthesizeSpeech(req.body?.text);
      return sendAudio(res, audio, voice, cached, false);
    } catch (error) {
      return speechError(res, error);
    }
  }

  let session;
  try {
    session = await synthesizeSpeechStream(req.body?.text);
    if (session.audio) {
      return sendAudio(res, session.audio, session.voice, true, true);
    }

    res.status(200);
    res.set({
      'Content-Type': 'audio/mpeg',
      'Cache-Control': 'private, max-age=3600',
      'X-Speech-Provider': 'edge-neural',
      'X-Speech-Voice': session.voice,
      'X-Speech-Cache': 'miss',
      'X-Speech-Stream': '1'
    });

    const chunks = [];
    let closed = false;
    const closeSession = async () => {
      if (closed) return;
      closed = true;
      await session.close();
    };
    req.on('close', () => {
      if (!res.writableEnded) {
        session.fail(new Error('客户端已停止播报'));
        closeSession();
      }
    });

    for await (const chunk of session.audioStream) {
      const buffer = Buffer.from(chunk);
      chunks.push(buffer);
      if (!res.write(buffer)) {
        await new Promise((resolve) => res.once('drain', resolve));
      }
    }
    const audio = Buffer.concat(chunks);
    if (audio.length < 1000) throw new Error('语音服务返回了空音频');
    session.finish(audio);
    await closeSession();
    return res.end();
  } catch (error) {
    if (session && !session.audio) {
      session.fail(error);
      try { await session.close(); } catch (closeError) { /* 关闭失败不影响错误响应 */ }
    }
    return speechError(res, error);
  }
};

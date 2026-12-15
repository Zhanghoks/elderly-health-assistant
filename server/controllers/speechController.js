const { synthesizeSpeech } = require('../services/neuralSpeechService');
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

exports.synthesize = async (req, res) => {
  try {
    const { audio, cached, voice } = await synthesizeSpeech(req.body?.text);
    res.set({
      'Content-Type': 'audio/mpeg',
      'Content-Length': audio.length,
      'Cache-Control': 'private, max-age=3600',
      'X-Speech-Provider': 'edge-neural',
      'X-Speech-Voice': voice,
      'X-Speech-Cache': cached ? 'hit' : 'miss'
    });
    return res.status(200).send(audio);
  } catch (error) {
    if (!error.status || error.status >= 500) {
      console.warn('神经网络语音合成失败:', error.message);
    }
    return res.status(error.status || 502).json({
      success: false,
      message: error.status ? error.message : '自然语音暂时不可用，请使用系统语音',
      error_code: error.status ? 'INVALID_SPEECH_TEXT' : 'NEURAL_TTS_UNAVAILABLE'
    });
  }
};
